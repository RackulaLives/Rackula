/**
 * The server `updatedAt` the local working copy is based on. Threaded into PUTs
 * (so the server can detect divergence and snapshot) and refreshed whenever a
 * server layout is loaded or saved. A plain module variable: nothing reactive
 * depends on it, and a pure module keeps manager <-> load-pipeline cycle-free.
 */
let serverBaseUpdatedAt: string | null = null;
let serverBaseGeneration = 0;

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
