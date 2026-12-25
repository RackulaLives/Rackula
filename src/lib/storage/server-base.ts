/**
 * The server `updatedAt` the local working copy is based on. Threaded into PUTs
 * (so the server can detect divergence and snapshot) and refreshed whenever a
 * server layout is loaded or saved. A plain module variable: nothing reactive
 * depends on it, and a pure module keeps manager <-> load-pipeline cycle-free.
 */
let serverBaseUpdatedAt: string | null = null;
export function getServerBaseUpdatedAt(): string | null {
  return serverBaseUpdatedAt;
}
export function setServerBaseUpdatedAt(value: string | null): void {
  if (value === null) serverBaseGeneration++;
  serverBaseUpdatedAt = value;
}

/**
 * Counts how often the base was cleared. A save captures this when it starts:
 * if the count has moved by the time it settles, the working copy is no longer
 * based on what that save stored, so its updatedAt must not become the base
 * (#3765).
 */
let serverBaseGeneration = 0;
export function getServerBaseGeneration(): number {
  return serverBaseGeneration;
}
