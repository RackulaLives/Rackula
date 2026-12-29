/**
 * Storage interface
 * Single entry point for persistence: API availability detection, the API
 * client, the localStorage working copy, the load pipeline, and the save
 * manager. Modules inside this directory import each other by relative
 * path; everything else imports from $lib/storage.
 */
export {
  initializePersistence,
  isApiAvailable,
  getApiAvailableState,
  getApiEverReached,
  resetAvailabilityState,
  setApiAvailable,
  probeServerForBrowserHint,
  getStorageMode,
  type StorageMode,
} from "./availability.svelte";
export {
  listSavedLayouts,
  loadSavedLayout,
  deleteSavedLayout,
  listSnapshots,
  PersistenceError,
  getServerInstanceLabel,
  type SavedLayoutItem,
  type SnapshotItem,
} from "./api";
export {
  loadSessionWithTimestamp,
  clearSession,
  isServerNewer,
  detectModeFlip,
  type ModeFlip,
} from "./working-copy";
export {
  beginLoad,
  finalizeLayoutLoad,
  loadFromApi,
  loadFromFile,
  loadWorkingCopyServerImages,
  restoreFromSnapshot,
} from "./load-pipeline";
export {
  handleLoad,
  handleSaveToServer,
  handleSaveAsArchive,
  handleExportAll,
  shouldSaveToServer,
  initPersistenceEffects,
  flushSessionSave,
  getStorageChipState,
  type SaveStatus,
  isSessionSavePending,
  isServerSavePending,
  suspendServerAutosave,
  awaitInFlightSave,
  abandonWorkingCopy,
  type CompletedSaveContext,
} from "./manager.svelte";
export { shouldWarnBeforeUnload, type UnloadRiskState } from "./unload-risk";
export {
  getServerBaseUpdatedAt,
  getServerSavedAt,
  setServerBaseUpdatedAt,
} from "./server-base";
export { uploadSnapshot } from "./api";
export {
  reconcileSession,
  applyReconcile,
  type ReconcileAction,
  type ReconcileDeps,
} from "./reconcile";
export {
  computeLayoutStatus,
  computeServerHint,
  getLayoutDurability,
  rollupDurabilities,
  setBrowserWriteFailures,
  isBrowserWriteFailed,
  browserWriteFailureReason,
  hasBrowserWriteFailures,
  clearBrowserWriteFailure,
  resetBrowserWriteFailures,
  type DurabilityStatus,
  type DurabilityKind,
  type LayoutDurability,
} from "./durability.svelte";
export {
  loadWorkspaceIndex,
  saveWorkspaceIndex,
  loadLayoutBody,
  saveLayoutBody,
  deleteLayoutBody,
  hasEverHadLayouts,
  markEverHadLayouts,
  adoptLegacyAutosave,
  getLayoutSavedAt,
  type WorkspaceIndex,
  type LibraryEntry,
  type LayoutBodyResult,
} from "./browser-workspace";
export {
  resolveBrowserLaunch,
  previousSessionUnsavedNotice,
  type BrowserLaunch,
} from "./browser-launch";
export {
  persistBrowserWorkspace,
  type PersistTab,
  type PersistResult,
} from "./browser-workspace-persist";
export {
  getTabId,
  getTwinTabGuard,
  setForeignWriteNotifier,
  type TwinTabGuard,
} from "./twin-tab-guard";
export {
  adaptLegacyLayout,
  CARRIER_2COL_SLUG,
  CARRIER_2X2_SLUG,
} from "./adapt-legacy-layout";
export {
  ensurePreCarrierBackup,
  hasPreCarrierBackup,
  restorePreCarrierBackup,
  discardPreCarrierBackup,
} from "./pre-carrier-backup";
export {
  markPreCarrierMigrationPending,
  hasPreCarrierMigrationPending,
  clearPreCarrierMigrationPending,
} from "./pre-carrier-migration-pending";
export {
  isStorageModeFromOverride,
  clearStorageModeOverride,
} from "./availability.svelte";
export {
  switchToServerMode,
  confirmServerOverwrite,
  adoptServerCopy,
} from "./server-opt-in.svelte";
export type { SwitchResult, ServerCopyInfo } from "./server-opt-in.svelte";
export {
  getServerLibrary,
  refreshServerLibrary,
  removeServerLibraryItem,
  type ServerLibraryStatus,
} from "./server-library.svelte";
