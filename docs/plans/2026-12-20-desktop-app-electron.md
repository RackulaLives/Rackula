# Desktop App (Electron) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed (macOS) installable Rackula desktop app that runs the existing API in-process over a private `rackula://` scheme and saves layouts to a normal folder.

**Architecture:** A new `desktop/` npm package. Electron's main process awaits `createApp()` from `api/src/app.ts` (filesystem driver, auth `none`) and serves both the SPA build and `/api` through `protocol.handle("rackula", ...)`; nothing listens on a TCP port. esbuild bundles main plus API into one file using the same stubs the Worker build uses. electron-builder packages the app; the release pipeline publishes installers to a releases-only repo, `RackulaLives/rackula-desktop`, which electron-updater reads.

**Tech Stack:** Electron (latest stable at implementation time), electron-builder, electron-updater, esbuild, Vitest (Node), Playwright `_electron`, TypeScript strict.

**Spec:** `docs/superpowers/specs/2026-12-20-desktop-app-electron-design.md`

## Global Constraints

- Scheme origin is exactly `rackula://app`; registered privileged with `standard`, `secure`, `supportFetchAPI`, `corsEnabled`.
- No TCP listener anywhere in the desktop app.
- `webPreferences`: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, no preload.
- API env (desktop): `NODE_ENV=production`, `RACKULA_AUTH_MODE=none`, `CORS_ORIGIN=rackula://app`, `RACKULA_MAX_LAYOUTS=10000`, `DATA_DIR=<data folder>`.
- Default data folder: `path.join(app.getPath("documents"), "Rackula")`. Settings file: `path.join(app.getPath("userData"), "settings.json")`.
- Desktop `config.js`: `window.__RACKULA_CONFIG__ = { storage: "server", shareBaseUrl: "https://count.racku.la/" };`
- Bundle aliases (copy of `api/wrangler.jsonc` `alias`, minus the filesystem driver): `@node-rs/argon2` -> `api/src/worker/argon2-stub.ts`, `pino` -> `api/src/worker/pino-stub.ts`, `@hono/bun` -> `api/src/worker/hono-bun-stub.ts`. The `@hono/bun` alias is mandatory: importing it on Node throws `Bun is not defined`.
- CSP on scheme responses equals the CSP in `deploy/security-headers.conf` byte for byte.
- Artifacts: macOS universal `.dmg` + `.zip` (hardened runtime, notarised); Windows NSIS, unsigned; Linux AppImage + `.deb`. Publish provider: GitHub, `RackulaLives/rackula-desktop` (releases only, no code). Nothing desktop is attached to releases in `RackulaLives/Rackula`.
- Desktop version = tag without `v` (CalVer `YY.M.MICRO`).
- Desktop failure never blocks `promote-gate`, `promote-prod`, or `promote-github`.
- Package manager: `desktop/` is its own npm package with its own `package-lock.json`. Do not touch the root/`api` npm/Bun split.
- Writing style for README/docs: no em or en dashes, no smart quotes, no emoji, no bold in list items. Markdown is never hard-wrapped.
- Every commit: `git commit -s`, message `type: description`, ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Use `/usr/bin/git`, one command per call. Format with the main checkout's prettier before committing: `/Users/gvns/code/projects/Rackula/Rackula/node_modules/.bin/prettier --write <files>`.

## Review Focus

1. Path traversal through the scheme, including encoded forms (`/%2e%2e/`, `/..%2f`, `/..%5c`): must never read outside the SPA directory. Test in Task 3.
2. PUT/POST bodies through the scheme handler must reach the API intact. Test in Task 3.
3. Corrupt or missing `settings.json`: app falls back to the default folder, never crashes. Test in Task 4.
4. Data folder unusable (path is a file, or not writable): a clear error, not a blank window. Test in Task 2.
5. Offline or failed update check: logged, no dialog, no unhandled rejection. Test in Task 4.

---

### Task 1: `shareBaseUrl` runtime config option

**Files:**

- Modify: `src/app.d.ts` (add `shareBaseUrl?: string` to `__RACKULA_CONFIG__`)
- Modify: `src/lib/utils/share.ts` (`generateShareUrl`, lines 640-649)
- Test: `src/tests/share.test.ts` (inside `describe("generateShareUrl")`)

**Interfaces:**

- Produces: `window.__RACKULA_CONFIG__.shareBaseUrl` honoured by `generateShareUrl(layout: Layout): string | null`.

- [ ] **Step 1: Write the failing tests** in the existing `generateShareUrl` describe block:
  - `"uses shareBaseUrl from runtime config when set"`: stub `window` with `location: { origin: "rackula://app", pathname: "/" }` and `__RACKULA_CONFIG__: { shareBaseUrl: "https://count.racku.la/" }`; expect the URL to match `/^https:\/\/count\.racku\.la\/\?l=/`.
  - `"falls back to origin and pathname when shareBaseUrl is unset"`: existing stub; expect `/^https:\/\/app\.racku\.la\/\?l=/`.
- [ ] **Step 2: Run** `npx vitest run src/tests/share.test.ts -t generateShareUrl`. Expected: first test FAILS.
- [ ] **Step 3: Implement**: in `generateShareUrl`, `baseUrl` is `window.__RACKULA_CONFIG__?.shareBaseUrl` when it is a non-empty string, else the current origin + pathname. Keep the SSR fallback.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then `npm run check` (svelte-check is not in validate) and `npm run lint`.
- [ ] **Step 5: Commit** `feat: optional shareBaseUrl runtime config for share links (#3652)`.

### Task 2: `desktop/` package and in-process API

**Files:**

- Create: `desktop/package.json` (name `rackula-desktop`, unscoped because electron-builder reuses it for the Windows install folder, updater cache and `.deb` file name; private, `"type": "module"`, `"main": "dist/main.mjs"`, scripts `test`, `build`, `dist`, `e2e`; devDeps electron, electron-builder, esbuild, vitest, typescript, @playwright/test; dep electron-updater)
- Create: `desktop/tsconfig.json` (`strict: true`, `module: "ESNext"`, `moduleResolution: "Bundler"`, `target: "ES2022"`, `noEmit: true`; esbuild does the emit)
- Create: `desktop/vitest.config.ts` (environment `node`; `resolve.alias` with the three aliases from Global Constraints)
- Create: `desktop/src/api-env.ts`
- Create: `desktop/src/api.ts`
- Test: `desktop/src/api.test.ts`
- Modify: root `.gitignore` (`desktop/dist`, `desktop/release`, `desktop/app`), root ESLint/Vitest config only if they pick up `desktop/` and fail.

**Interfaces:**

- Produces: `desktopApiEnv(dataDir: string): Record<string, string>` (exact values in Global Constraints).
- Produces: `prepareDataDir(dataDir: string): Promise<void>`: creates the folder recursively; rejects with an `Error` whose message names the path when it exists as a file or is not writable (check by creating and removing a uniquely named temp folder inside it; `fs.access` ignores ACLs on Windows).
- Produces: `createDesktopApi(dataDir: string): Promise<{ fetch: (req: Request) => Promise<Response>; setDataDir: (dir: string) => Promise<void> }>`. Sets `process.env.DATA_DIR`, calls `prepareDataDir`, awaits `createApp(desktopApiEnv(dataDir))`. `setDataDir` runs `prepareDataDir`, waits for in-flight `fetch` calls to settle, then updates `process.env.DATA_DIR`. The wait matters because the filesystem driver re-reads it on every call (`api/src/storage/filesystem.ts:30`), so a mid-request switch could split one save across two folders.

- [ ] **Step 1: Write the failing tests** in `desktop/src/api.test.ts` (each test uses a fresh `fs.mkdtemp` folder):
  - `"saves a layout to the data folder with a rackula:// origin"`: `createDesktopApi(tmp)`; send a PUT to `rackula://app/api/layouts/<id>` with header `Origin: rackula://app` and the body shape used by the PUT tests in `api/src/routes/layouts.test.ts`; expect `res.ok`; expect a file ending `.rackula.yaml` under `tmp`.
  - `"setDataDir switches which folder is listed"`: save one layout in folder A, `setDataDir(B)`, GET `/api/layouts`; expect the list to be empty.
  - `"setDataDir waits for an in-flight save"`: start a PUT without awaiting it, call `setDataDir(B)`, await both; expect the layout file under A and nothing under B.
  - `"desktop env lifts the layout limit"`: `resolveApiSecurityConfig(desktopApiEnv(tmp)).maxLayouts` equals `10000` (import from `api/src/security/config.ts`; check the exact property name there).
  - `"prepareDataDir rejects when the path is a file"`: write a file at `tmp/x`; expect `prepareDataDir(tmp + "/x")` to reject with a message containing that path.
- [ ] **Step 2: Run** `cd desktop && npm install && npx vitest run src/api.test.ts`. Expected: FAIL (modules missing). `api/node_modules` must exist (`cd api && bun install`).
- [ ] **Step 3: Implement** `api-env.ts` and `api.ts` per Interfaces. Import `createApp` from `../../api/src/app`.
- [ ] **Step 4: Run** the same command. Expected: PASS. If the Origin test fails with a CORS or origin error, inspect `api/src/security/config.ts` (`normalizeOrigin("rackula://app")` yields `"null"`; the origin policy is off with auth `none`, so a failure here is a real finding to report, not to patch around).
- [ ] **Step 5: Commit** `feat(desktop): package scaffold and in-process API (#3652)`.

### Task 3: Scheme handler

**Files:**

- Create: `desktop/src/scheme-handler.ts`
- Create: `desktop/src/csp.ts`
- Test: `desktop/src/scheme-handler.test.ts`

**Interfaces:**

- Consumes: `createDesktopApi(...).fetch` from Task 2.
- Produces: `DESKTOP_CSP: string` in `csp.ts`.
- Produces: `createSchemeHandler(opts: { apiFetch: (req: Request) => Promise<Response>; spaDir: string }): (req: Request) => Promise<Response>`.
  - `/api/*`: pass the request to `apiFetch` unchanged. Hono 5 routes `rackula://app/...` URLs correctly (verified on Node), so no URL rewrite.
  - `/__desktop/blank`: empty `text/html` document (used by Task 4's folder switch).
  - Other paths: decode, resolve against `spaDir`, refuse anything resolving outside it (404). Existing file: serve with content type from extension. Missing path with no extension: serve `spaDir/index.html`. Missing path with an extension: 404.
  - Every non-API response gets `Content-Security-Policy: DESKTOP_CSP`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.

- [ ] **Step 1: Write the failing tests** (fake `apiFetch` records the request; `spaDir` is a temp folder holding `index.html` and `assets/app.js`):
  - `"routes /api requests to the API"`: GET `rackula://app/api/health?x=1`; the recorded request URL is `rackula://app/api/health?x=1`.
  - `"forwards PUT bodies to the API"`: PUT `rackula://app/api/layouts/a` with body `"hello"`; `await recorded.text()` is `"hello"`.
  - `"serves SPA files with CSP"`: GET `/assets/app.js`; status 200, body matches, `Content-Security-Policy` equals `DESKTOP_CSP`.
  - `"falls back to index.html for app routes"`: GET `/some/route`; body is `index.html` contents.
  - `"404s a missing asset"`: GET `/assets/missing.js`; status 404.
  - `"refuses traversal"`: with a `secret` file in the parent of `spaDir`, `/..%2fsecret` and `/..%5csecret` return 404 and never contain the secret.
  - `"collapsed dot segments stay inside the web folder"`: `/../secret`, `/%2e%2e/secret`, and `/assets/%2e%2e/%2e%2e/secret` reach the handler as `/secret` (URL parsing removes the dot segments), so each returns exactly the `index.html` contents.
  - `"DESKTOP_CSP matches the web CSP"`: read `deploy/security-headers.conf`, extract the `Content-Security-Policy` value; equals `DESKTOP_CSP`.
- [ ] **Step 2: Run** `cd desktop && npx vitest run src/scheme-handler.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** per Interfaces. Use `path.resolve` plus a `startsWith(spaDir + path.sep)` check after `decodeURIComponent`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(desktop): rackula:// scheme handler (#3652)`.

### Task 4: Electron main process

**Files:**

- Create: `desktop/src/settings.ts`
- Create: `desktop/src/updater.ts`
- Create: `desktop/src/main.ts`
- Create: `desktop/src/working-copy-swap.ts`
- Test: `desktop/src/settings.test.ts`, `desktop/src/updater.test.ts`, `desktop/src/working-copy-swap.test.ts`

**Interfaces:**

- Consumes: `createDesktopApi`, `prepareDataDir` (Task 2); `createSchemeHandler` (Task 3).
- Produces: `readSettings(file: string, defaults: { dataDir: string }): Promise<{ dataDir: string }>`: missing file, unparseable JSON, or a non-string `dataDir` all return `defaults`.
- Produces: `workingCopySwapScript(dataDir: string): string` in `desktop/src/working-copy-swap.ts`: JavaScript source that makes `Rackula:autosave` (key from `src/lib/storage/working-copy.ts`) belong to `dataDir`. The key `Rackula:desktop-data-dir` records which folder the current working copy belongs to. No owner recorded: record `dataDir`, change nothing else. Same owner: no-op. Different owner: store `Rackula:autosave` under `Rackula:desktop-autosave:<owner>` (or remove that key when there is no working copy), set `Rackula:autosave` to the value under `Rackula:desktop-autosave:<dataDir>` (or remove it when there is none), then record `dataDir`. The path is embedded with `JSON.stringify`. If any write throws, the script restores the previous working copy and owner and rethrows.
- Produces: `writeSettings(file: string, settings: { dataDir: string }): Promise<void>`: write to a temp file then rename.
- Produces: `startUpdateChecks(updater: { checkForUpdatesAndNotify(): Promise<unknown>; on(event: "error", cb: (err: unknown) => void): void }, log: (msg: string, err?: unknown) => void): Promise<void>`: never rejects; logs errors from the promise and the `error` event.

- [ ] **Step 1: Write the failing tests**:
  - `settings.test.ts`: `"returns defaults when the file is missing"`, `"returns defaults when the file is corrupt"` (contents `"{not json"`), `"returns defaults when dataDir is not a string"`, `"round-trips written settings"`.
  - `updater.test.ts`: `"swallows a rejected update check and logs it"`: fake updater whose `checkForUpdatesAndNotify` rejects with `new Error("offline")`; `await expect(startUpdateChecks(fake, log)).resolves.toBeUndefined()`; `log` called with that error. `"logs updater error events"`: emit `error` through the registered callback; `log` called.
  - `working-copy-swap.test.ts` (run the script with `node:vm` against an in-memory `localStorage`): `"claims an unowned working copy without changing it"`; `"leaves the working copy alone when the folder is unchanged"`; `"sets the old folder's copy aside and starts the new folder clean"`; `"restores a folder's copy when switching back"`; `"handles quotes and backslashes in folder paths"` (`C:\\Users\\O'Brien\\"rack"`); `"keeps the working copy when storage is full"`: `setItem` throws, the script throws, and `Rackula:autosave` and the owner are unchanged.
- [ ] **Step 2: Run** `cd desktop && npx vitest run src/settings.test.ts src/updater.test.ts src/working-copy-swap.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `settings.ts`, `updater.ts`, and `working-copy-swap.ts`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Implement `main.ts`** (no unit tests; Task 5's packaged smoke covers it). Required behaviour:
  - Before `app.whenReady()`: `protocol.registerSchemesAsPrivileged` for `rackula` with the four privileges; `app.requestSingleInstanceLock()`, quit if not acquired, focus and restore the window on `second-instance`.
  - Data folder: `process.env.RACKULA_DESKTOP_DATA_DIR` if set (test hook for Task 5), else `readSettings(...).dataDir`. If `createDesktopApi` rejects (Review Focus 4), show `dialog.showErrorBox` naming the folder and offer the folder picker; quit if cancelled.
  - `protocol.handle("rackula", createSchemeHandler({ apiFetch, spaDir: path.join(app.getAppPath(), "app", "spa") }))`.
  - `BrowserWindow` with the Global Constraints `webPreferences`. Startup always loads `rackula://app/__desktop/blank`, runs `workingCopySwapScript(dataDir)`, then loads `rackula://app/`. Running it on every start covers a folder that changed outside the menu: the startup picker, a corrupt settings file, or a crash mid-switch.
  - `will-prevent-unload`: one permanent listener. Electron cancels a close or reload without any dialog when the page's `beforeunload` objects, so without this the window would silently refuse to close. During a folder switch: show "Save your changes before changing the data folder." and stay. Otherwise: `dialog.showMessageBoxSync` with "Your latest changes are still being saved." and buttons "Stay" (default) and "Leave anyway"; call `event.preventDefault()` only for "Leave anyway".
  - Closing the window quits the app on every platform.
  - `will-navigate`: allow only URLs starting `rackula://app/`. `setWindowOpenHandler`: `shell.openExternal` for `https:` URLs, always `{ action: "deny" }`.
  - App menu (default role menus plus File > "Change Data Folder..."). Flow: pick folder with `dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] })`; cancelled or same folder means no-op. Only one switch runs at a time; the menu item does nothing while one is in progress. Load `rackula://app/__desktop/blank`; if the page objects, stop there. Then `api.setDataDir(newDir)`, `executeJavaScript(workingCopySwapScript(newDir))`, `writeSettings`, and load `rackula://app/`. If any step fails, set the API back to the old folder, run `workingCopySwapScript(oldDir)`, show the error, and load `rackula://app/`.
  - The working copy is never deleted. `shouldWarnBeforeUnload` (`src/lib/storage/unload-risk.ts`) stays quiet for a dirty layout whose save already failed, so deleting the copy could destroy the only version of those changes.
  - After the window loads, when `app.isPackaged`: `startUpdateChecks(autoUpdater, console.error)`.
- [ ] **Step 6: Commit** `feat(desktop): main process, settings, updater (#3652)`.

### Task 5: Build, packaging, packaged-app smoke

**Files:**

- Create: `desktop/scripts/build.mjs`
- Create: `desktop/electron-builder.yml`
- Create: `desktop/build/entitlements.mac.plist` (the app icon is the existing `static/brand/logo-mark-512.png`, referenced from the config, not copied)
- Create: `desktop/playwright.config.ts`, `desktop/e2e/smoke.spec.ts`

**Interfaces:**

- Consumes: everything above; root `npm run build` output in `dist/`.
- Produces: `npm run build` in `desktop/` (bundle + SPA copy), `npm run dist` (electron-builder), `npm run e2e` (smoke against the unpacked app in `desktop/release/*-unpacked` or the `.app`).

- [ ] **Step 1: Write the smoke test** `desktop/e2e/smoke.spec.ts`, `"saves a layout to disk and reloads it after restart"`: create a temp data folder; `_electron.launch({ executablePath, env: { ...process.env, RACKULA_DESKTOP_DATA_DIR: tmp } })`; create a rack and save, reusing the rack-creation steps from the existing helpers in `e2e/`; expect a `.rackula.yaml` file under `tmp`; close; relaunch with the same data folder but a fresh user data folder, so the browser-side working copy cannot stand in for the file; open the saved layout; expect the rack name to be visible. Both launches use a temp user data folder so the test never touches an installed Rackula. The app starts on `/__desktop/blank`, so wait for `rackula://app/`; wait for the save to finish before closing, or the native "Leave anyway" prompt blocks the test.
- [ ] **Step 2: Implement `build.mjs`**: esbuild `src/main.ts` to `dist/main.mjs` (`platform: "node"`, `format: "esm"`, `bundle: true`, `external: ["electron"]`, the three aliases, and the banner `import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);`, without which electron-updater's CommonJS dependencies crash the bundle at launch); copy `../dist` to `app/spa`; overwrite `app/spa/config.js` with the Global Constraints contents. Fail if `../dist/index.html` is missing.
- [ ] **Step 3: Add `"productName": "Rackula"` to `desktop/package.json`**, because Electron names the user data folder from it and changing it after a release would strand users' settings. Then write `electron-builder.yml`: `appId: la.racku.desktop`, `productName: Rackula`, `icon: ../static/brand/logo-mark-512.png`, output `release`, `artifactName: ${productName}-${version}-${arch}.${ext}` (no spaces or slashes: `gh release upload` renames files with spaces, which would break the URLs in `latest.yml`), `files: [dist/**, app/**, package.json]` with `node_modules` left out because everything is bundled; `mac`: target `dmg` and `zip`, arch `universal`, `hardenedRuntime: true`, entitlements, `notarize: true`; `win`: target `nsis`; `linux`: targets `AppImage` and `deb`, category `Development`; `publish: { provider: github, owner: RackulaLives, repo: rackula-desktop }`.
- [ ] **Step 4: Run** `npm run build` at the root, then `cd desktop && npm run build && npx electron-builder --dir && npm run e2e`. Expected: smoke PASSES locally (macOS unsigned `--dir` build is fine locally; set `CSC_IDENTITY_AUTO_DISCOVERY=false` so a local build never uses the developer's signing identity).
- [ ] **Step 5: Commit** `feat(desktop): packaging and packaged-app smoke (#3652)`.

### Task 6: CI, release pipeline, docs

**Files:**

- Modify: `.github/workflows/test.yml` (new `desktop` job)
- Modify: `.github/workflows/release.yml` (new `build-desktop` and `publish-desktop` jobs; both added to `notify-failure.needs`)
- Modify: `README.md` (Desktop app section), `docs/deployment/SELF-HOSTING.md` (short pointer), `docs/deployment/RELEASE-PIPELINE.md` (desktop jobs + rollback runbook)
- Modify: `.dockerignore` (add `desktop`, or every Docker build copies it in), `.github/dependabot.yml` (npm entry for `/desktop`, so Electron security releases are picked up)
- Create: `desktop/scripts/check-release.mjs`

- [ ] **Step 0: `check-release.mjs`**: given the release folder, fail unless every file named in each `latest*.yml` exists there with the same name, size and sha512, no asset name contains a space or slash, and the packaged app contains `app-update.yml` pointing to `RackulaLives/rackula-desktop`. The app only logs updater errors, so a mismatch would otherwise go unnoticed.
- [ ] **Step 1: `test.yml` `desktop` job**: `needs: [changes, detect]`, same fail-open `if` as the `api` job plus a path check that the PR touches `desktop/**`, `api/**`, `src/**`, `static/**`, `package.json`, `package-lock.json`, or `vite.config.ts`. Ubuntu, Node 22, Bun 1 (for `api` install). Steps: root `npm ci && npm run build`; `cd api && bun install --frozen-lockfile`; `cd desktop && npm ci && npx vitest run && npm run build && npx electron-builder --linux dir`; `xvfb-run npm run e2e`. Ubuntu 24.04 blocks the unprivileged user namespaces Chromium's sandbox needs, so allow them on the runner first (`sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`); never pass `--no-sandbox`. Not a required check.
- [ ] **Step 2: `release.yml` `build-desktop`**: matrix `macos-latest`, `windows-latest`, `ubuntu-latest`, `fail-fast: false`; `needs: [validate]`; checks out the tag; installs root, `api/` and `desktop/` dependencies; sets the desktop version from the tag (`npm version <version> --no-git-tag-version --allow-same-version`); builds; runs `electron-builder --publish never`; runs `check-release.mjs` and the smoke (`xvfb-run` and the same sysctl on Linux); uploads only the installers, blockmaps and `latest*.yml` as workflow artifacts. `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` are set only on the macOS packaging step, never job-wide, so install scripts cannot read them. On macOS, package with `-c.forceCodeSigning=true`, then fail unless `codesign --verify --deep --strict` and `xcrun stapler validate` pass on the `.app`: with missing secrets electron-builder only warns, and an unsigned app must never ship. Leave a commented slot for Windows signing.
- [ ] **Step 3: `release.yml` `publish-desktop`**: `needs: [validate, build-desktop, promote-github]` with no `if`, so a failed smoke, a rejected gate, or `gate_override` skips it. `GH_TOKEN` is `secrets.DESKTOP_RELEASES_TOKEN`, `GH_REPO` is `RackulaLives/rackula-desktop`. Download the workflow artifacts; create release `$TAG` with `--draft` if it does not exist (notes: one line linking to the same tag's release in `RackulaLives/Rackula`); `gh release upload "$TAG" ... --clobber`; then `gh release edit "$TAG" --draft=false --latest`. Pass `--latest=false` instead when the repo's current latest release has a higher version, so re-running an old tag never demotes a newer one. Add `build-desktop` and `publish-desktop` to `notify-failure.needs`. Do not add either to the `needs` of any gate or promote job. No new `workflow_dispatch` input: a desktop failure is retried with `gh run rerun <run-id> --failed`.
- [ ] **Step 4: Verify** with `actionlint` if available, else `npx --yes @action-validator/cli` on both files, and confirm with `grep -n "needs:" .github/workflows/release.yml` that no gate or promote job needs a desktop job.
- [ ] **Step 5: Docs**: README "Desktop app" section (download link `https://github.com/RackulaLives/rackula-desktop/releases/latest`, so a rolled-back release is not offered; Windows SmartScreen note; on Ubuntu 24.04 and later use the `.deb`, which installs the AppArmor profile Chromium's sandbox needs and the AppImage does not; data folder location and how to change it; warning that `~/Documents` may be synced by OneDrive or iCloud and that one program should write a folder at a time; folders are interchangeable with a self-hosted `/data`). RELEASE-PIPELINE.md: desktop jobs are non-blocking and publish to `rackula-desktop` after `promote-github`; retry with `gh run rerun <run-id> --failed`; rollback runbook: `gh release edit <bad> --prerelease --repo RackulaLives/rackula-desktop` then `gh release edit <previous> --latest --repo RackulaLives/rackula-desktop`, then delete the bad release's files, because a prerelease stays listed and downloadable; apps that already have or have downloaded the bad version wait for a fix release. Required secrets list, including `DESKTOP_RELEASES_TOKEN` and its expiry.
- [ ] **Step 6: Commit** `ci(desktop): PR smoke and non-blocking release jobs (#3652)` and `docs(desktop): install, data folder, release runbook (#3652)`.

## Handoff notes for the user

- Create the public repo `RackulaLives/rackula-desktop` with a README (it needs one commit before a release can be tagged) and issues disabled. Do this before merging Task 6, so the README download link resolves.
- Create a fine-grained token limited to that repo (Contents: read and write) and save it here as `DESKTOP_RELEASES_TOKEN`. When it expires, `publish-desktop` fails and opens a CI Alert issue; the web release is unaffected.
- Add the five macOS secrets to the repo before the first tagged release: `CSC_LINK` (base64 Developer ID Application `.p12`), `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.
- Fork PRs cannot read these secrets; the PR smoke job does not need them.
