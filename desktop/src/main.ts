import path from "node:path";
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

/** Set by automated tests. Fixes the data folder for this run. */
const fixedDataDir = process.env.RACKULA_DESKTOP_DATA_DIR;

let win: BrowserWindow | undefined;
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
  savedDir: string,
): Promise<{ api: DesktopApi; dataDir: string } | null> {
  let dataDir = savedDir;
  for (;;) {
    try {
      return { api: await createDesktopApi(dataDir), dataDir };
    } catch (error) {
      showError("Rackula cannot open its data folder", error);
      const picked = fixedDataDir ? undefined : await pickFolder(dataDir);
      if (!picked) return null;
      dataDir = picked;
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
  webContents.on("will-prevent-unload", (event) => {
    if (leaving) {
      leaving.refused = true;
      return;
    }
    const choice = dialog.showMessageBoxSync(window, {
      type: "warning",
      message: "Your latest changes are still being saved.",
      buttons: ["Stay", "Leave anyway"],
      defaultId: 0,
      cancelId: 0,
    });
    // Preventing this event lets the page unload.
    if (choice === 1) event.preventDefault();
  });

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

/** Load the app and forget the blank page, so Back cannot return to it. */
async function loadAppPage(window: BrowserWindow): Promise<void> {
  await window.loadURL(APP_URL);
  window.webContents.navigationHistory.clear();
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
    throw error;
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
    await window.webContents.executeJavaScript(workingCopySwapScript(dataDir));
  } catch (error) {
    // Electron's own message only points at the renderer console.
    throw new Error(
      `Could not set aside unsaved changes before opening "${dataDir}". The app's storage may be full.`,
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
    { role: "viewMenu" },
    { role: "windowMenu" },
  ]);
}

async function start(): Promise<void> {
  const settingsFile = path.join(app.getPath("userData"), "settings.json");
  const defaults = { dataDir: path.join(app.getPath("documents"), "Rackula") };
  const savedDir =
    fixedDataDir || (await readSettings(settingsFile, defaults)).dataDir;

  const opened = await openDataFolder(savedDir);
  if (!opened) {
    app.quit();
    return;
  }
  const { api } = opened;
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
    let saved = false;
    try {
      await api.setDataDir(newDir);
      await swapWorkingCopy(window, newDir);
      await writeSettings(settingsFile, { dataDir: newDir });
      saved = true;
      await loadAppPage(window);
      dataDir = newDir;
    } catch (error) {
      if (window.isDestroyed()) return;
      try {
        await api.setDataDir(oldDir);
        // If the app page failed to load, its error page has no storage access.
        await window.loadURL(BLANK_URL);
        await swapWorkingCopy(window, oldDir);
        if (saved) await writeSettings(settingsFile, { dataDir: oldDir });
      } finally {
        showError("Could not change the data folder", error);
      }
      await loadAppPage(window);
    }
  }

  async function changeDataFolder(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const newDir = await pickFolder(dataDir, window);
      if (!newDir || newDir === dataDir) return;
      if (await leaveAppPage(window)) {
        await switchDataFolder(newDir);
      } else {
        await dialog.showMessageBox(window, {
          type: "info",
          message: "Save your changes before changing the data folder.",
        });
      }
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
  if (dataDir !== savedDir) await writeSettings(settingsFile, { dataDir });
  window.show();
  await loadAppPage(window);
  busy = false;

  if (app.isPackaged && !fixedDataDir) {
    // Read here because the getter creates the updater.
    void startUpdateChecks(electronUpdater.autoUpdater, console.error);
  }
}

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
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  // Also on macOS, where apps usually stay open without a window.
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(start).catch(quitWithError);
} else {
  app.quit();
}
