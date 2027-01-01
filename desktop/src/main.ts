import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { app, BrowserWindow, dialog, Menu, protocol, shell } from "electron";
import electronUpdater from "electron-updater";
import { createDesktopApi, type DesktopApi } from "./api";
import { createSchemeHandler } from "./scheme-handler";
import { readSettings, writeSettings } from "./settings";
import { startUpdateChecks } from "./updater";
import { workingCopySwapScript } from "./working-copy-swap";

const APP_URL = "rackula://app/";
const BLANK_URL = "rackula://app/__desktop/blank";
/** Chromium's code for a cancelled navigation, which is not a failure. */
const ERR_ABORTED = -3;
const OTHER_PAGE_ERROR = "Another page was loading. Try again.";
/** How long a quit waits for running API requests. */
const QUIT_WAIT_MS = 10_000;
/**
 * What the web app uses: the Copy buttons, and reading and writing the files
 * that the user picks in its Open and Save dialogs. All else is denied.
 */
const ALLOWED_PERMISSIONS = ["clipboard-sanitized-write", "fileSystem"];

/** Set by automated tests. Fixes the data folder for this run. */
const fixedDataDir = process.env.RACKULA_DESKTOP_DATA_DIR;

let win: BrowserWindow | undefined;
/** Set once the API has started. */
let runningApi: DesktopApi | undefined;
/** True during startup and while changing the data folder. */
let busy = true;
/** Set while leaving the app page to change the data folder. */
let leaving: { refused: boolean } | null = null;

function showError(title: string, error: unknown): void {
  console.error(title, error);
  const message = error instanceof Error ? error.message : String(error);
  dialog.showErrorBox(title, message);
}

function quitWithError(error: unknown): void {
  // Closing the window cancels whatever was running. That is not an error.
  if (win?.isDestroyed()) return;
  showError("Rackula has to close", error);
  app.quit();
}

let quitWait: "none" | "waiting" | "over" = "none";

/** Hold the quit while requests are running, so no layout file is cut short. */
function waitForRequests(event: Electron.Event): void {
  const api = runningApi;
  if (!api || api.isIdle() || quitWait === "over") return;
  event.preventDefault();
  if (quitWait === "waiting") return;
  quitWait = "waiting";
  void Promise.race([api.waitUntilIdle(), setTimeout(QUIT_WAIT_MS)]).then(
    () => {
      quitWait = "over";
      if (!api.isIdle()) {
        // A read or write stuck in the system blocks every normal exit.
        app.once("quit", () => process.kill(process.pid, "SIGKILL"));
      }
      app.quit();
    },
  );
}

async function pickFolder(
  defaultPath: string,
  parent?: BrowserWindow,
): Promise<string | undefined> {
  const options: Electron.OpenDialogOptions = {
    title: "Choose a Data Folder",
    defaultPath,
    properties: ["openDirectory", "createDirectory"],
  };
  const { filePaths } = await (parent
    ? dialog.showOpenDialog(parent, options)
    : dialog.showOpenDialog(options));
  return filePaths[0];
}

/** Start the API, offering another folder for as long as one cannot be used. */
async function openDataFolder(
  firstDir: string,
  createFirst: boolean,
): Promise<{ api: DesktopApi; dataDir: string } | null> {
  let dataDir = firstDir;
  let create = createFirst;
  for (;;) {
    try {
      return { api: await createDesktopApi(dataDir, { create }), dataDir };
    } catch (error) {
      showError("Rackula cannot open its data folder", error);
      const picked = fixedDataDir ? undefined : await pickFolder(dataDir);
      if (!picked) return null;
      dataDir = picked;
      create = false;
    }
  }
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const { webContents } = window;

  webContents.session.setPermissionRequestHandler(
    (_webContents, permission, callback) =>
      callback(ALLOWED_PERMISSIONS.includes(permission)),
  );
  webContents.session.setPermissionCheckHandler((_webContents, permission) =>
    ALLOWED_PERMISSIONS.includes(permission),
  );

  webContents.on("will-navigate", (event) => {
    if (!event.url.startsWith(APP_URL)) event.preventDefault();
  });
  webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https:")) {
      shell.openExternal(url).catch((error: unknown) => {
        console.error("Could not open link:", error);
      });
    }
    return { action: "deny" };
  });

  // Electron shows no dialog of its own when the page objects to unloading:
  // the close or reload would just silently not happen.
  // The save may be running or failing, so the wording has to fit both.
  webContents.on("will-prevent-unload", (event) => {
    const choice = dialog.showMessageBoxSync(window, {
      type: "warning",
      ...(leaving
        ? {
            message: "Some changes are not saved to the current folder yet.",
            detail:
              "If you change folders now, Rackula sets them aside and restores them when you switch back to this folder. Images you just added or replaced may be lost.",
            buttons: ["Stay", "Change anyway"],
          }
        : {
            message: "Some changes are not saved to the data folder yet.",
            detail:
              "If you leave now, Rackula will try to restore them next time it opens. Images you just added or replaced may be lost.",
            buttons: ["Stay", "Leave anyway"],
          }),
      defaultId: 0,
      cancelId: 0,
    });
    // Preventing this event lets the page unload.
    if (choice === 1) event.preventDefault();
    else if (leaving) leaving.refused = true;
  });

  // Neither the blank page nor the app page may be reached by going Back.
  webContents.on("did-navigate", () => webContents.navigationHistory.clear());

  // Covers reloads. While busy, whoever called loadURL reports the failure.
  webContents.on("did-fail-load", (_event, code, reason, url, isMainFrame) => {
    if (busy || !isMainFrame || code === ERR_ABORTED) return;
    showError(
      "Rackula could not load",
      `${reason} (${url})\n\nChoose View > Reload to try again.`,
    );
  });

  return window;
}

/**
 * Fail unless the blank page is showing. The folder and the working copy must
 * not change under the web app, which could then save a layout to the wrong
 * folder.
 */
function requireBlankPage({ webContents }: BrowserWindow): void {
  // Not getURL(), which can be the URL of a page that is still on its way.
  if (
    webContents.mainFrame.url !== BLANK_URL ||
    webContents.isLoadingMainFrame()
  ) {
    throw new Error(OTHER_PAGE_ERROR);
  }
}

/** Leave the app page. Resolves to false if the page objects and stays. */
async function leaveAppPage(window: BrowserWindow): Promise<boolean> {
  const attempt = { refused: false };
  leaving = attempt;
  try {
    await window.loadURL(BLANK_URL);
    return true;
  } catch (error) {
    // Electron emits will-prevent-unload before it rejects the load.
    if (attempt.refused) return false;
    throw new Error(OTHER_PAGE_ERROR, { cause: error });
  } finally {
    leaving = null;
  }
}

/** Run on the blank page, so the web app cannot write its copy meanwhile. */
async function swapWorkingCopy(
  window: BrowserWindow,
  dataDir: string,
): Promise<void> {
  try {
    await window.webContents.executeJavaScript(
      workingCopySwapScript(dataDir, BLANK_URL),
    );
  } catch (error) {
    // Electron's own message only points at the renderer console.
    throw new Error(
      `Could not set aside unsaved changes before opening "${dataDir}". Another page was loading, or the app's storage is full.`,
      { cause: error },
    );
  }
}

function buildMenu(changeDataFolder: () => void): Menu {
  const isMac = process.platform === "darwin";
  return Menu.buildFromTemplate([
    ...(isMac ? [{ role: "appMenu" as const }] : []),
    {
      label: "File",
      submenu: [
        {
          label: "Change Data Folder...",
          enabled: !fixedDataDir,
          click: changeDataFolder,
        },
        { type: "separator" },
        { role: isMac ? "close" : "quit" },
      ],
    },
    { role: "editMenu" },
    {
      // The viewMenu role, but without reloads while busy: they would cancel
      // the page load that is under way.
      label: "View",
      submenu: [
        {
          label: "Reload",
          accelerator: "CmdOrCtrl+R",
          click: () => {
            if (!busy && !win?.isDestroyed()) win?.webContents.reload();
          },
        },
        {
          label: "Force Reload",
          accelerator: "Shift+CmdOrCtrl+R",
          click: () => {
            if (!busy && !win?.isDestroyed())
              win?.webContents.reloadIgnoringCache();
          },
        },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
  ]);
}

async function start(): Promise<void> {
  const settingsFile = path.join(app.getPath("userData"), "settings.json");
  const savedDir = fixedDataDir
    ? undefined
    : (await readSettings(settingsFile))?.dataDir;

  // Only a folder that was never used may be created.
  const opened = await openDataFolder(
    savedDir ??
      (fixedDataDir || path.join(app.getPath("documents"), "Rackula")),
    savedDir === undefined,
  );
  if (!opened) {
    app.quit();
    return;
  }
  const { api } = opened;
  runningApi = api;
  let { dataDir } = opened;

  protocol.handle(
    "rackula",
    createSchemeHandler({
      apiFetch: api.fetch,
      spaDir: path.join(app.getAppPath(), "app", "spa"),
    }),
  );

  const window = createWindow();
  win = window;

  async function switchDataFolder(newDir: string): Promise<void> {
    const oldDir = dataDir;
    let swapped = false;
    let saved = false;
    try {
      if (!(await leaveAppPage(window))) return;
      await api.setDataDir(newDir, {
        beforeSwitch: () => requireBlankPage(window),
      });
      await swapWorkingCopy(window, newDir);
      swapped = true;
      await writeSettings(settingsFile, { dataDir: newDir });
      saved = true;
      await window.loadURL(APP_URL);
      dataDir = newDir;
    } catch (error) {
      if (window.isDestroyed()) return;
      try {
        // The app page may be showing, or an error page without storage access.
        if (swapped) await window.loadURL(BLANK_URL);
        // The old folder may be read-only: that can be why the user switches.
        await api.setDataDir(oldDir, { readOnly: true });
        if (swapped) await swapWorkingCopy(window, oldDir);
        if (saved) await writeSettings(settingsFile, { dataDir: oldDir });
      } finally {
        showError("Could not change the data folder", error);
      }
      // If the app page never went away, it still holds the unsaved changes.
      if (swapped || window.webContents.mainFrame.url !== APP_URL) {
        await window.loadURL(APP_URL);
      }
    }
  }

  async function changeDataFolder(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const newDir = await pickFolder(dataDir, window);
      if (!newDir || newDir === dataDir) return;
      await switchDataFolder(newDir);
    } catch (error) {
      quitWithError(error);
    } finally {
      busy = false;
    }
  }

  Menu.setApplicationMenu(buildMenu(() => void changeDataFolder()));

  // The folder can change without the menu: picked above, a lost settings
  // file, or a crash during a switch. So check the working copy every time.
  await window.loadURL(BLANK_URL);
  await swapWorkingCopy(window, dataDir);
  // Saved on the first start too, so a later start knows the folder was used.
  if (!fixedDataDir && dataDir !== savedDir) {
    await writeSettings(settingsFile, { dataDir });
  }
  window.show();
  await window.loadURL(APP_URL);
  busy = false;

  if (app.isPackaged && !fixedDataDir) {
    // Read here because the getter creates the updater.
    void startUpdateChecks(electronUpdater.autoUpdater, console.error);
  }
}

// Windows shows notifications only for an app with the appId in
// electron-builder.yml.
app.setAppUserModelId("la.racku.desktop");

protocol.registerSchemesAsPrivileged([
  {
    scheme: "rackula",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

if (app.requestSingleInstanceLock()) {
  app.on("second-instance", () => {
    // The window is gone while a quit waits for requests.
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  // Also on macOS, where apps usually stay open without a window.
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", waitForRequests);
  app.whenReady().then(start).catch(quitWithError);
} else {
  app.quit();
}
