/**
 * JavaScript that makes the web app's working copy belong to `dataDir`. The
 * web app keeps one global copy, so without this a layout from one folder
 * would be saved into another. A copy that belongs to a different folder is
 * set aside under that folder's own key, never deleted.
 */
export function workingCopySwapScript(dataDir: string): string {
  return `(() => {
  // The key in src/lib/storage/working-copy.ts.
  const COPY = "Rackula:autosave";
  const OWNER = "Rackula:desktop-data-dir";
  const setAside = (dir) => "Rackula:desktop-autosave:" + dir;
  const put = (key, value) =>
    value === null
      ? localStorage.removeItem(key)
      : localStorage.setItem(key, value);

  const next = ${JSON.stringify(dataDir)};
  const owner = localStorage.getItem(OWNER);
  if (owner === next) return;
  if (owner === null) return put(OWNER, next);

  const copy = localStorage.getItem(COPY);
  try {
    put(setAside(owner), copy);
    put(COPY, localStorage.getItem(setAside(next)));
    put(OWNER, next);
  } catch (error) {
    put(COPY, copy);
    put(OWNER, owner);
    throw error;
  }
})()`;
}
