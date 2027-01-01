import { readFile, rename, writeFile } from "node:fs/promises";

export interface Settings {
  dataDir: string;
}

/** Read settings, or null if there is no file or it cannot be used. */
export async function readSettings(file: string): Promise<Settings | null> {
  try {
    const parsed = JSON.parse(
      await readFile(file, "utf8"),
    ) as Partial<Settings> | null;
    return typeof parsed?.dataDir === "string" && parsed.dataDir
      ? { dataDir: parsed.dataDir }
      : null;
  } catch {
    return null;
  }
}

/** Write to a temp file, then rename, so a crash cannot leave half a file. */
export async function writeSettings(
  file: string,
  settings: Settings,
): Promise<void> {
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify(settings, null, 2));
  await rename(temp, file);
}
