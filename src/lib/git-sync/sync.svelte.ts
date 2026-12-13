/**
 * Save the open layout to a git repository and load it back (#627).
 *
 * Conflict policy: every layout remembers the remote version it was last synced
 * with. A save only goes through when the remote file is still that version (or
 * does not exist yet). Anything else opens the conflict dialog, so a change
 * made elsewhere is never overwritten silently.
 */
import { getLayoutStore } from "$lib/stores/layout.svelte";
import { getImageStore } from "$lib/stores/images.svelte";
import { getToastStore } from "$lib/stores/toast.svelte";
import { getUIStore } from "$lib/stores/ui.svelte";
import { getWorkspaceStore } from "$lib/stores/workspace.svelte";
import { dialogStore } from "$lib/stores/dialogs.svelte";
import { beginLoad, loadFromFile } from "$lib/storage";
import { buildStandaloneYaml, LayoutTooLargeError } from "$lib/utils/archive";
import { downloadBlob } from "$lib/utils/export";
import { persistenceDebug } from "$lib/utils/debug";
import { createGitProvider } from "./platforms";
import { GitSyncError, type GitProvider, type RemoteFile } from "./provider";
import {
  loadGitSettings,
  loadGitToken,
  loadSyncBase,
  saveSyncBase,
  type GitSyncSettings,
} from "./settings";

export type GitSyncAction = "save" | "load";

interface Connection {
  settings: GitSyncSettings;
  provider: GitProvider;
}

/** The action to resume once the settings dialog has been completed. */
let pendingAction = $state<GitSyncAction | null>(null);
let conflict = $state.raw<RemoteFile | null>(null);
let busy = false;

export const gitSyncState = {
  get pendingAction() {
    return pendingAction;
  },
};

function connect(): Connection | null {
  const settings = loadGitSettings();
  const token = settings && loadGitToken(settings);
  if (!settings || !token) return null;
  return { settings, provider: createGitProvider(settings, token) };
}

function reportFailure(error: unknown): void {
  persistenceDebug.api("git sync failed: %O", error);
  const message =
    error instanceof GitSyncError || error instanceof LayoutTooLargeError
      ? error.message
      : "Git sync failed. Please try again.";
  const needsSettings =
    error instanceof GitSyncError &&
    (error.kind === "auth" ||
      error.kind === "permission" ||
      error.kind === "not-found");
  getToastStore().showToast(
    message,
    "error",
    10000,
    needsSettings
      ? { label: "Git settings", onClick: () => openGitSettings() }
      : undefined,
  );
}

/**
 * Run one git operation at a time, reporting a failure as a toast. Without
 * complete settings it opens the settings dialog, which resumes `action`.
 */
async function withConnection(
  action: GitSyncAction,
  run: (connection: Connection) => Promise<void>,
): Promise<void> {
  if (busy) {
    getToastStore().showToast("Git sync is still running", "info");
    return;
  }
  const connection = connect();
  if (!connection) {
    openGitSettings(action);
    return;
  }
  busy = true;
  try {
    await run(connection);
  } catch (error) {
    reportFailure(error);
  } finally {
    busy = false;
  }
}

/** Returns a check whether the layout open now is still open and unedited. */
function watchOpenLayout(): () => boolean {
  const workspace = getWorkspaceStore();
  // The tab's own store: two tabs can hold copies of the same layout.
  const store = workspace.activeStore;
  const { revision } = store;
  return () => workspace.activeStore === store && store.revision === revision;
}

function showConflict(remote: RemoteFile): void {
  conflict = remote;
  dialogStore.open("gitConflict");
}

/**
 * Write the open layout. `resolved` is the remote version the user chose to
 * overwrite; without it the layout's own sync base decides.
 */
async function push(
  { settings, provider }: Connection,
  resolved?: RemoteFile,
): Promise<void> {
  const layoutStore = getLayoutStore();
  const toastStore = getToastStore();
  // Captured up front: the user can edit or switch layouts during the request.
  const { layout } = layoutStore;
  const isUnchanged = watchOpenLayout();
  const layoutId = layout.metadata?.id ?? "";
  const { yaml } = await buildStandaloneYaml(
    layout,
    getImageStore().getUserImages(),
  );

  const finish = (sha: string, message: string) => {
    saveSyncBase(layoutId, settings, sha);
    if (isUnchanged()) layoutStore.markExported();
    toastStore.showToast(message, "success");
  };

  const remote = await provider.readFile();
  if (remote?.content === yaml) {
    finish(remote.sha, `${settings.path} is already up to date`);
    return;
  }
  const expectedSha = resolved?.sha ?? loadSyncBase(layoutId, settings);
  if (remote && remote.sha !== expectedSha) {
    showConflict(remote);
    return;
  }

  if (resolved && remote) {
    const name = settings.path
      .split("/")
      .pop()!
      .replace(/\.ya?ml$/i, "");
    downloadBlob(
      new Blob([remote.content], { type: "text/yaml" }),
      `${name}-remote-${remote.sha.slice(0, 7)}.yaml`,
    );
  }

  let sha: string;
  try {
    sha = await provider.writeFile({
      content: yaml,
      message: `Update ${layout.name.replace(/\s+/g, " ").trim() || "layout"}`,
      sha: remote?.sha,
    });
  } catch (error) {
    // A refused write can mean the file changed between the read and the write.
    if (error instanceof GitSyncError && error.kind === "rejected") {
      const latest = await provider.readFile();
      if (latest && latest.sha !== remote?.sha) {
        showConflict(latest);
        return;
      }
    }
    throw error;
  }
  finish(sha, `Saved to ${settings.repo}/${settings.path}`);
}

async function pull({ settings, provider }: Connection): Promise<void> {
  // Both taken before the request: a file opened or an edit made while it is
  // running is newer than this load.
  const isLatest = beginLoad();
  const isUnchanged = watchOpenLayout();
  const remote = await provider.readFile();
  if (!remote) {
    throw new GitSyncError(
      "not-found",
      `${settings.path} was not found in ${settings.repo}. Check the settings, and that the access token can reach the repository.`,
    );
  }
  // The same ingress as opening a local file: size cap, schema validation,
  // legacy migration, and image checks.
  const file = new File([remote.content], "layout.yaml", { type: "text/yaml" });
  const loaded = await loadFromFile(file, {
    successMessage: `Loaded ${settings.repo}/${settings.path}`,
    isLatest: () => isLatest() && isUnchanged(),
  });
  if (!loaded && isLatest() && !isUnchanged()) {
    getToastStore().showToast(
      "The open layout changed while loading from Git, so it was not replaced.",
      "warning",
      10000,
      { label: "Load again", onClick: () => void loadFromGit() },
    );
  }
  const layoutId = getLayoutStore().layout.metadata?.id;
  if (loaded && layoutId) saveSyncBase(layoutId, settings, remote.sha);
}

/** Open the settings dialog, optionally resuming an action when it is done. */
export function openGitSettings(action: GitSyncAction | null = null): void {
  pendingAction = action;
  dialogStore.open("gitSettings");
}

export function saveToGit(): Promise<void> {
  if (!getLayoutStore().hasRack) {
    getToastStore().showToast("No rack to save", "warning");
    return Promise.resolve();
  }
  return withConnection("save", (connection) => push(connection));
}

/**
 * Load the configured file. Loading replaces the open layout, so changes that
 * exist nowhere else need a confirmation first.
 */
export function loadFromGit(): Promise<void> {
  // Also reached from the conflict dialog, which stays usable when read-only.
  if (getUIStore().readOnly) {
    getToastStore().showToast(
      "This layout is read-only, so it was not replaced.",
      "warning",
    );
    return Promise.resolve();
  }
  if (connect() && getLayoutStore().changesSinceExport > 0) {
    dialogStore.open("gitReplace");
    return Promise.resolve();
  }
  return withConnection("load", pull);
}

/** The user confirmed replacing the open layout. */
export function replaceFromGit(): Promise<void> {
  dialogStore.close();
  return withConnection("load", pull);
}

/** The user chose their own version in the conflict dialog. */
export function overwriteRemote(): Promise<void> {
  const resolved = conflict ?? undefined;
  closeConflict();
  return withConnection("save", (connection) => push(connection, resolved));
}

/** The user chose the repository version in the conflict dialog. */
export function loadRemoteInstead(): Promise<void> {
  closeConflict();
  return loadFromGit();
}

export function closeConflict(): void {
  conflict = null;
  dialogStore.close();
}
