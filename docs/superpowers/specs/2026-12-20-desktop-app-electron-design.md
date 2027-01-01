---
status: approved
issue: 3652
---

# Desktop app (Electron) design

## Intent

Issue #3652: a user spent a week fighting Docker Desktop and asked for a click-and-run installer. Today, anyone who wants Rackula outside a browser tab, or wants layouts as real files on disk, has to run Docker or an LXC. That is fine for homelabbers and a wall for everyone else.

The desktop app removes that wall: a single-user Rackula you install and open like any other program, that works offline and saves to an ordinary folder. Homelabbers keep Docker and LXC; this is for people who do not run servers.

## Goals

- Installable app for macOS, Windows, and Linux, with auto-update. Signed and notarised on macOS; Windows unsigned for now.
- Works fully offline. No account, no login, no Docker, no browser.
- Layouts saved as files in a normal folder, in the same on-disk format the self-hosted server writes, so a folder can move between desktop and server.
- Reuses the existing API and its storage driver. No second implementation of storage, validation, or migrations.
- Ships from the same `v*` tag as each web release, with the same CalVer version.

## Non-goals

- Sync with a server or with count.racku.la.
- Multi-user, auth, or remote access to the desktop app.
- Tray or menu-bar mode, file associations, deep links.
- Mac App Store or Microsoft Store listings.
- Importing browser-storage layouts automatically. Users export from the web app and import into the desktop app with the existing file flows.

## Anti-goals

These would make it a failure even if it technically works:

- The app opens a localhost port that other processes or browser pages can reach.
- Desktop storage diverges from the server's on-disk format or validation rules.
- A desktop-only fork of UI behaviour that has to be kept in step by hand.
- An unsigned or un-notarised macOS build that Gatekeeper blocks.
- A desktop build reaching users without passing its own packaged-app smoke on every OS.

## Constraints

- Prior-release data must load (Development Philosophy in CLAUDE.md). The desktop app inherits this because it uses the same driver and migrations; the upgrade corpus already covers the on-disk format.
- The API storage layer (`api/src/storage/`) has no Bun-only APIs and runs on Node. `createApp()` (`api/src/app.ts`) returns a Hono app whose `fetch` takes a standard `Request` and returns a `Response`.
- The SPA reaches the API through relative `/api` paths (`src/lib/storage/api.ts`) and picks its storage mode from `window.__RACKULA_CONFIG__` (`static/config.js`).
- Root uses npm; `api/` uses Bun (see package manager split memory). The desktop package must not unify these.
- Release pipeline is stage, gate, promote (`.github/workflows/release.yml`). A promoted GitHub release flips from prerelease to latest in `promote-github`.

## Approaches

1. Electron, API in-process (chosen). Electron's main process imports `createApp()` with the filesystem driver and serves both the SPA and `/api` through a custom privileged scheme. Chromium on every platform matches what CI and Playwright already test. Mature signing and auto-update (electron-builder, electron-updater). Cost: installers around 100 MB or more.
2. Tauri with a `bun build --compile` API sidecar. Small shell, but the Bun binary adds 60 to 90 MB, so the size win mostly disappears. Renders in WKWebView, WebView2, and WebKitGTK: three engines, with WebKitGTK weakest for heavy SVG.
3. Tauri with storage rewritten in Rust. Smallest installers, but duplicates storage, YAML safety, asset sniffing, and quota logic that must keep passing the storage contract suite. That drift is exactly what the driver seam exists to prevent.

The user chose approach 1.

## Design

### Shape

- New top-level `desktop/` package (npm), containing the Electron main process, packaging config, and desktop tests.
- The SPA is the normal production build (`npm run build` at the root), copied into the app bundle with a `config.js` that sets `{ storage: "server" }`.
- The API is bundled from `api/src/` into a single Node-compatible file at build time, configured with the filesystem driver and auth mode `none`. `createApp()` is async; await it before registering the scheme handler. The `@node-rs/argon2` native addon is not included; it is only loaded by dynamic import when auth mode is `local` (`api/src/app.ts:316`), so the bundler must leave that import unresolved or stubbed. `@hono/bun` is pulled in by `api/src/security/rate-limit-middleware.ts` and must be aliased to `api/src/worker/hono-bun-stub.ts`, as the Worker build does: importing it outside Bun throws. With no peer address the rate limiter skips itself.

### No network port

- The main process registers a privileged custom scheme, `rackula://app/`, as `standard`, `secure`, `supportFetchAPI`, and `corsEnabled`, so the SPA gets a stable secure origin with working `fetch` and `localStorage`.
- `protocol.handle("rackula", ...)` routes requests: paths under `/api/` go to `app.fetch(request)`; everything else is served from the bundled SPA with history fallback to `index.html`.
- Nothing listens on a TCP port. Other local processes and web pages cannot reach the API, so no write token or session is needed.
- Responses from the scheme carry the CSP and security headers from `deploy/security-headers.conf` where they apply to a local origin (adjust `connect-src` and friends for `rackula:`).

### Electron hardening

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. No preload unless a feature below needs one, and then only a minimal, typed bridge.
- Block navigation and new windows to anything outside `rackula://app/`; open external links in the system browser.
- `app.requestSingleInstanceLock()`: a second launch focuses the existing window. Two instances must never write the same folder.
- Quitting waits up to 10 seconds for API requests that are still running, so a normal quit does not cut a layout file short. A save that is stuck for longer, or a crash, still can: the shared storage driver overwrites files in place. Making it write a temporary file and rename it is separate work, because self-hosted servers need it too.
- Page permissions are denied except the two the web app uses: clipboard write, and file system access for its own Open and Save dialogs, and the `RunAsNode` and `NODE_OPTIONS` fuses are off, so other software cannot run code under the app's signed identity.

### Storage

- Data folder default: `~/Documents/Rackula` (platform documents path via `app.getPath("documents")`). Created on first run only. If a folder the app has used before is missing, it says so and offers the folder picker, because recreating it empty would make a moved folder or a disconnected drive look like lost layouts (Claude's call).
- Data folder is changeable from an app menu item ("Change Data Folder...") using a native folder dialog. The choice persists in a small settings file under `app.getPath("userData")`. Changing it points the API at the new `DATA_DIR` (read per call, `api/src/storage/filesystem.ts:30`) and reloads the window.
- The SPA keeps one global working copy in localStorage (`Rackula:autosave`, `src/lib/storage/working-copy.ts`). It must never carry one folder's layout into another. If a save is pending, in flight, or failing, a native dialog warns the user and offers "Stay" (default) or "Change anyway"; refusing outright would trap a user whose folder has become read-only. When the switch goes ahead, the working copy is set aside for the old folder and the new folder starts with its own, so nothing is carried across and nothing is deleted: a layout whose save failed comes back when the user returns to that folder (Claude's call).
- On-disk format is exactly the server's: per-layout folders, YAML, `assets/{deviceId}/{face}.{ext}`, snapshots. A folder copied from a self-hosted `/data` opens in the app, and the reverse.
- The server's per-asset size, per-layout asset count, and 1 MB YAML cap apply unchanged. The layout count limit is raised: the desktop sets `RACKULA_MAX_LAYOUTS=10000` (the parser's maximum, `api/src/security/config.ts:484-492`), since 100 is a shared-server guard and a desktop user owns their disk (Claude's call).
- A working copy belongs to a folder path, so a different folder that takes over the same path counts as the same folder, as when a backup is restored there (Claude's call). Telling them apart would need an ID file in the shared format. If the new folder does not have the layout, the working copy is restored as an extra layout, without its images, which stay in the old folder. If it has a layout with the same ID, the web app's normal reconciliation applies at startup (`src/lib/storage/reconcile.ts`). A working copy with no recorded server base is snapshotted and the folder's layout is opened, whichever is newer. If that snapshot fails, the working copy is kept instead, with a warning to reload. Otherwise, if the folder's layout is newer, the same happens; if the working copy is newer, it is kept, and the folder's layout is snapshotted on the next save. If the folder's layout has the same timestamp the working copy was based on, as in an exact copy of the old folder, the working copy is kept and the next save overwrites it without a snapshot. A snapshot can push out that layout's oldest one. Mounting another drive at the path while the app is running does not reload the page, so nothing is reconciled: the next save goes to that drive. It overwrites a layout with the same ID, without a snapshot if the working copy has no recorded server base or the timestamps match.
- If the data folder disappears while the app is running, for example because its drive is disconnected, API requests fail with 503 until it is back. The web app then shows it is offline and keeps changes in the working copy. Without this, the shared driver would recreate the folder on the disk underneath and report the save as successful. The folder is checked when a request starts, when its body has arrived, and after the driver is done, so a drive that drops during a write and is still gone afterwards also gives an error, though a stray copy of the layout can stay on the disk underneath. Three cases are not covered. If the drive drops and returns between two checks, the save counts as successful but is on the disk underneath, hidden by the drive. If someone moves or deletes the folder on the same disk in the moment the driver is writing, the driver recreates it and the save counts as successful, with the layout in the new folder. Comparing file IDs would catch this, but they are not stable on every network drive, so it could fail good saves. And if the data folder is itself a mount point and its drive is missing when the app starts, the empty directory underneath opens as an empty data folder.
- Replacing a device image is a delete followed by an upload in the web app. Leaving between the two, by quitting or changing folders during a save, loses the image. The working copy holds no images, so both warnings say so.
- One writer per folder. The single-instance lock covers two copies of the app; a second writer (cloud sync client, a server sharing the folder over a NAS, another machine) is out of scope. The README warns that `~/Documents` may be cloud-synced (OneDrive Known Folder Move, iCloud Desktop and Documents) and that sync conflict copies can confuse the layout scan (Claude's call).

### Share links

`generateShareUrl` builds links from `window.location.origin` (`src/lib/utils/share.ts:640-649`), which would produce unusable `rackula://app/?l=...` links. Add an optional `shareBaseUrl` to `window.__RACKULA_CONFIG__`; when set, share links use it. The desktop `config.js` sets it to `https://count.racku.la/`, so a link shared from the app opens on the web. This is a general config option, not a desktop fork (Claude's call). Incoming `?l=` links still open only on the web; deep links stay a non-goal.

### Updates

- electron-updater checks `RackulaLives/rackula-desktop` for its latest published release. The pipeline publishes there only after `promote-github` succeeds, so an app cannot auto-update to a version that has not passed the release gate.
- Update flow: download in the background, prompt to restart. No forced updates.
- Downgrades are not supported (same one-way migration rule as the server).

### Packaging and signing

| Platform | Artifacts | Signing |
| --- | --- | --- |
| macOS | Universal `.dmg` and `.zip` (zip feeds the updater) | Developer ID Application certificate, hardened runtime, notarised via the user's Apple Developer account |
| Windows | NSIS installer | Unsigned for now (user decision). SmartScreen warning documented in the README. Leave a clear pipeline slot for Azure Trusted Signing later |
| Linux | AppImage and `.deb` | None (AppImage updates via electron-updater) |

### Release pipeline

- A new `build-desktop` job in `release.yml`, parallel to `stage-docker` and `stage-lxc`, builds on `macos-latest`, `windows-latest`, and `ubuntu-latest` and runs the packaged-app smoke (below) on each OS against the built artifacts.
- Installers are published to a separate public repo, `RackulaLives/rackula-desktop`, not to the main release (user decision: a cleaner release page). It holds releases and a README only: no code, issues disabled, README pointing to the main repo for source, changelog, and bug reports. The app code and version stay in this repo.
- A `publish-desktop` job runs after all three smokes pass and after `promote-github` succeeds. It creates the release as a draft, uploads the installers, blockmaps, and `latest*.yml` updater manifests, then publishes it, so the updater never sees a half-uploaded release. An untested or unapproved desktop build never reaches users.
- Desktop does not block the release (user decision). `promote-gate` keeps needing only `gate-docker` and `gate-lxc`. An Apple notarisation outage or a flaky desktop smoke never holds up count.racku.la, Docker, or LXC.
- If desktop fails, nothing is published to `rackula-desktop`: its latest release stays the previous good one, so downloads and update checks keep working. Re-running the failed jobs of that release run publishes it later. `notify-failure` includes the desktop jobs, so a failure still opens a CI Alert issue.
- The default `GITHUB_TOKEN` cannot write to another repo, so `publish-desktop` uses a `DESKTOP_RELEASES_TOKEN` secret: a fine-grained token limited to `rackula-desktop` with Contents read and write.
- Desktop version comes from the tag (`v26.12.3` gives `26.12.3`). Note: CalVer `YY.M.MICRO` is valid semver for electron-updater comparisons.
- Secrets: `CSC_LINK`, `CSC_KEY_PASSWORD` (Developer ID cert), `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.
- PR CI (Claude's call): a path-filtered job in the PR workflow builds the desktop app and runs the packaged-app smoke on Linux only when `desktop/**`, `api/**`, or the root build inputs change, so a Node-incompatible API change fails at PR time, not at tag time. All three OSes run only at release.
- The updater treats a missing or failed update check as "no update": log it, never show an error dialog. An installed app must keep working whatever state the latest release is in.

### Rolling back a bad desktop release

`rollback-prod.yml` only moves the Cloudflare Worker version; it never touches desktop releases. Procedure (Claude's call, a runbook section in `docs/deployment/RELEASE-PIPELINE.md`, no new workflow): in `rackula-desktop`, mark the bad release as prerelease and mark the previous release `--latest`, so new installs and not-yet-updated apps get the good build; apps that already updated stay on the bad build until a fix release ships, because downgrades are not supported. The web release is unaffected.

### Testing

Worth testing (per the TDD protocol):

- Scheme routing: `/api/*` reaches Hono, SPA paths fall back to `index.html`, paths outside the bundle are refused (no path traversal out of the SPA directory).
- Data folder change: the API reads the new folder; layouts from the old folder are not shown; a pending save warns before the switch; a set-aside working copy returns with its folder.
- Share links use `shareBaseUrl` when set and the current origin otherwise.
- Packaged-app smoke via Playwright's Electron support, run on all three OSes in CI: launch, create a layout, save, assert the YAML exists in the data folder, relaunch, assert it loads.

Not worth testing: window sizing, menu labels, installer contents. The storage driver already has its contract suite; do not re-test it through the desktop app.

## Builder calls

Left to the builder, or decided by Claude during design and open to correction:

- Bundler for the API (esbuild or Vite library mode) and for the main process.
- Exact electron-builder config, icon generation from the coffin logo assets, window-state persistence.
- Which security headers translate to the custom scheme, as long as CSP stays at least as strict as the web build for script and object sources.
- README and SELF-HOSTING.md gain a short "Desktop app" section; wording follows the writing-style rules.
