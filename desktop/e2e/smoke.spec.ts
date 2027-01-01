import { globSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  _electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";

const APP_URL = "rackula://app/";
const RELEASE_DIR = fileURLToPath(new URL("../release", import.meta.url));

/** Where electron-builder leaves the unpacked app, for any architecture. */
const EXECUTABLES: Partial<Record<NodeJS.Platform, string>> = {
  darwin: "mac*/Rackula.app/Contents/MacOS/Rackula",
  linux: "linux*-unpacked/rackula",
  win32: "win*-unpacked/Rackula.exe",
};

function findExecutable(): string {
  const pattern = EXECUTABLES[process.platform];
  if (!pattern) throw new Error(`No desktop build for ${process.platform}`);
  const [found, ...others] = globSync(pattern, { cwd: RELEASE_DIR });
  if (!found || others.length > 0) {
    throw new Error(
      `Expected one packaged app at ${path.join(RELEASE_DIR, pattern)}, found ${found ? others.length + 1 : 0}. Delete release/ and run electron-builder.`,
    );
  }
  return path.join(RELEASE_DIR, found);
}

/** Start the packaged app and wait until it has finished starting up. */
async function launch(
  dataDir: string,
  userDataDir: string,
  problems: string[],
): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await _electron.launch({
    executablePath: findExecutable(),
    // Playwright adds --no-sandbox on Linux without this. Users get the sandbox.
    chromiumSandbox: true,
    args: [`--user-data-dir=${userDataDir}`],
    env: { ...process.env, RACKULA_DESKTOP_DATA_DIR: dataDir },
  });
  // CSP violations are logged as console errors.
  app.context().on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  app.context().on("weberror", (webError) => {
    problems.push(String(webError.error()));
  });

  expect(
    await app.evaluate((electron) => electron.app.getPath("userData")),
  ).toBe(userDataDir);

  const page = await app.firstWindow();
  await page.waitForURL(APP_URL);
  expect(await page.evaluate(() => window.origin)).toBe("rackula://app");
  // The app forgets the blank startup page once the web app has loaded.
  await expect
    .poll(() =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]?.webContents.navigationHistory.canGoBack(),
      ),
    )
    .toBe(false);
  return { app, page };
}

/** Close the app once its last save is done, or it opens a native prompt. */
async function closeWhenSaved(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await expect(page.getByTestId("storage-status-chip")).toHaveAccessibleName(
    /^Storage status: Saved/,
  );
  await app.close();
}

/** The contents of every layout file in the data folder. */
async function readLayoutFiles(dataDir: string): Promise<string[]> {
  const files = await readdir(dataDir, { recursive: true });
  return Promise.all(
    files
      .filter((file) => file.endsWith(".rackula.yaml"))
      .map((file) => readFile(path.join(dataDir, file), "utf8")),
  );
}

test("saves a layout to disk and reloads it after restart", async () => {
  const rackName = "Smoke Test Rack";
  const dataDir = test.info().outputPath("data");
  const problems: string[] = [];

  const first = await launch(
    dataDir,
    test.info().outputPath("user-data-1"),
    problems,
  );
  await first.page.getByTestId("sidebar-tab-racks").click();
  await first.page.getByTestId("btn-new-rack").click();
  const nameInput = first.page.locator("#rack-name");
  await nameInput.fill(rackName);
  await nameInput.press("Enter");

  // The app saves on its own shortly after an edit.
  await expect
    .poll(() => readLayoutFiles(dataDir))
    .toEqual([expect.stringContaining(rackName)]);
  await closeWhenSaved(first.app, first.page);

  // A fresh user data folder, so the layout can only come from the data folder.
  const second = await launch(
    dataDir,
    test.info().outputPath("user-data-2"),
    problems,
  );
  const rack = second.page
    .getByTestId("rack-canvas")
    .getByText(rackName, { exact: true });
  await second.page.getByTestId("sidebar-tab-layouts").click();
  const savedLayout = second.page
    .getByRole("listitem")
    .filter({ hasText: "Closed" });
  await expect(savedLayout).toBeVisible();
  await expect(rack).toBeHidden();
  await savedLayout.click();
  await expect(rack).toBeVisible();
  // Opening a layout saves it again.
  await closeWhenSaved(second.app, second.page);

  expect(problems).toEqual([]);
});
