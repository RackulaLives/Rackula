/**
 * The server `updatedAt` the local working copy is based on. Threaded into PUTs
 * (so the server can detect divergence and snapshot) and refreshed whenever a
 * server layout is loaded or saved. A plain module variable: nothing reactive
 * depends on it, and a pure module keeps manager <-> load-pipeline cycle-free.
 */
let serverBaseUpdatedAt: string | null = null;
let serverBaseGeneration = 0;
let serverSavedAt: string | null = null;

export function getServerBaseUpdatedAt(): string | null {
  return serverBaseUpdatedAt;
}

/**
 * Set the base for a working copy that was just opened, or clear it. A save
 * already on its way must not change the new base, so this starts a new
 * generation (see {@link advanceServerBase}).
 */
export function setServerBaseUpdatedAt(value: string | null): void {
  serverBaseGeneration++;
  serverBaseUpdatedAt = value;
  serverSavedAt = value;
}

/**
 * The updatedAt of the open copy's last save that finished with its images, or
 * of the copy that was opened. The base can be newer while images are still
 * being written, or after one failed.
 *
 * Use this for what outlives the tab or is shown to the user. The working copy
 * in localStorage records it, so a reload after an unfinished save still sees
 * that the server's copy differs and the next save backs it up.
 */
export function getServerSavedAt(): string | null {
  return serverSavedAt;
}

/**
 * Counts how often the base was set for a different working copy. A save
 * captures it when it starts and passes it to {@link advanceServerBase}.
 */
export function getServerBaseGeneration(): number {
  return serverBaseGeneration;
}

/**
 * Take a copy this tab just stored as the base (#3765). Does nothing when the
 * base has been set or cleared since the save started: the open copy is then
 * not based on what that save stored, and the next save must look like a
 * conflict so the server backs that version up. Never moves the base
 * backwards: saves can overlap, and an older one may settle last.
 */
export function advanceServerBase(
  updatedAt: string,
  generation: number = serverBaseGeneration,
): void {
  if (generation !== serverBaseGeneration) return;
  const current = serverBaseUpdatedAt;
  if (current !== null && Date.parse(current) > Date.parse(updatedAt)) return;
  serverBaseUpdatedAt = updatedAt;
}

/** {@link advanceServerBase} for a save whose images are stored too. */
export function completeServerSave(
  updatedAt: string,
  generation: number = serverBaseGeneration,
): void {
  advanceServerBase(updatedAt, generation);
  if (generation !== serverBaseGeneration) return;
  if (serverSavedAt && Date.parse(serverSavedAt) > Date.parse(updatedAt))
    return;
  serverSavedAt = updatedAt;
}
