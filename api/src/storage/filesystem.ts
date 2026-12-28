/**
 * Filesystem storage layer for layouts
 * Uses folder-per-layout structure: {DATA_DIR}/{Name}-{UUID}/{name}.rackula.yaml
 */
import {
  access,
  constants,
  readdir,
  readFile,
  stat,
  mkdir,
  open,
  rm,
  rename,
} from "node:fs/promises";
import { basename, join } from "node:path";
import * as yaml from "js-yaml";
import {
  removeStaleTempFiles,
  syncDirectory,
  writeFileAtomic,
} from "./atomic-write";
import { SNAPSHOT_NAME_PATTERN } from "./snapshot-name";
import { countLayoutsInDir, countAssetsInDir } from "./quota";
import {
  LayoutFileSchema,
  isUuid,
  extractUuidFromFolderName,
  buildFolderName,
  buildYamlFilename,
  slugify,
  type LayoutListItem,
} from "../schemas/layout";
import { logger } from "../logger";

function getDataDir(): string {
  return process.env.DATA_DIR ?? "./data";
}

const SNAPSHOTS_DIR = "snapshots";
const MAX_SNAPSHOTS_PER_LAYOUT = 5;

/**
 * Filename of the one-time durable pre-carrier-migration backup, stored at the
 * layout folder root (outside snapshots/, so it is never pruned). Written once
 * on the first migrating save and read back by
 * {@link getPreCarrierBackup}.
 */
export const PRE_CARRIER_BACKUP_FILENAME = "pre-carrier-backup.yaml";

/**
 * Per-layout in-process write locks, keyed by layout uuid.
 *
 * The API is a single-process Bun container, so a chained promise per uuid
 * fully serializes the snapshot-check-through-write critical section for the
 * same layout while leaving different layouts concurrent. This closes the
 * TOCTOU window where a concurrent write landing between the snapshot stat
 * and the overwrite would be lost without being snapshotted.
 */
const layoutWriteLocks = new Map<string, Promise<void>>();

async function withLayoutLock<T>(
  key: string,
  fn: () => Promise<T>,
): Promise<T> {
  const prev = layoutWriteLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => next);
  layoutWriteLocks.set(key, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    // Drop the entry once this link is the tail of the chain, so the map
    // does not grow unbounded across distinct layouts over the process life.
    if (layoutWriteLocks.get(key) === chained) {
      layoutWriteLocks.delete(key);
    }
  }
}

/** Snapshot entry returned by {@link listSnapshots}. */
export interface SnapshotListItem {
  filename: string;
  timestamp: string;
  size: number;
}

function isSafeLegacySlug(id: string): boolean {
  if (!id || id.includes("/") || id.includes("\\") || id.includes(".")) {
    return false;
  }

  for (let i = 0; i < id.length; i += 1) {
    const code = id.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return false;
    }
  }

  return true;
}

/**
 * Ensure data directory exists
 */
export async function ensureDataDir(): Promise<void> {
  await mkdir(getDataDir(), { recursive: true });
}

/**
 * Count devices across all racks in a layout
 */
function countDevices(racks: Array<{ devices?: unknown[] }>): number {
  return racks.reduce((sum, rack) => sum + (rack.devices?.length ?? 0), 0);
}

/**
 * Find a layout folder by UUID
 * Scans DATA_DIR for folders ending with the given UUID
 * Returns the full folder path or null if not found
 */
export async function findFolderByUuid(
  uuid: string,
  customDataDir?: string,
): Promise<string | null> {
  // Validate UUID format to prevent path traversal
  if (!isUuid(uuid)) {
    return null;
  }

  const dataDir = customDataDir ?? getDataDir();
  await mkdir(dataDir, { recursive: true });
  const entries = await readdir(dataDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const extractedUuid = extractUuidFromFolderName(entry.name);
      if (extractedUuid && extractedUuid.toLowerCase() === uuid.toLowerCase()) {
        return join(dataDir, entry.name);
      }
    }
  }
  return null;
}

/** The YAML filename Rackula gives the layout stored in `folderPath`. */
function generatedYamlFilename(folderPath: string): string {
  const folderName = basename(folderPath);
  const uuid = extractUuidFromFolderName(folderName);
  return buildYamlFilename(folderName.replace(`-${uuid}`, ""));
}

/**
 * Find the .rackula.yaml file inside a layout folder
 * Returns the filename (not full path) or null if not found.
 *
 * Folder and file are both named after the layout, so the file that matches the
 * folder wins over any copy beside it. An exact match comes first, then one that
 * differs only in capitals: a case-insensitive disk can keep a file's old
 * capitals when it is replaced. Otherwise the first one found is used, such as a
 * file renamed by hand.
 * Skips the "._" sidecars macOS writes beside files on exFAT and network drives.
 */
async function findYamlInFolder(folderPath: string): Promise<string | null> {
  const files = await readdir(folderPath);
  const yamlFiles = files.filter(
    (f) => f.endsWith(".rackula.yaml") && !f.startsWith("._"),
  );
  const expected = generatedYamlFilename(folderPath);
  return (
    yamlFiles.find((f) => f === expected) ??
    yamlFiles.find((f) => f.toLowerCase() === expected) ??
    yamlFiles[0] ??
    null
  );
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

/**
 * Format a snapshot timestamp as YYYYMMDD-HHMMSS (UTC, Syncthing naming)
 */
function formatSnapshotTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
}

// Control characters (ASCII 0x00-0x1F and 0x7F) are never valid in a snapshot
// filename and must be rejected before any filesystem access.
// eslint-disable-next-line no-control-regex -- intentionally matching control chars
const CONTROL_CHAR_PATTERN = /[\x00-\x1f\x7f]/;

/**
 * Compare snapshot filenames newest-first using the embedded timestamp and
 * numeric collision suffix (no suffix sorts oldest within a timestamp).
 * Plain localeCompare would rank the suffix-less base file above its
 * suffixed siblings, inverting the order for same-timestamp snapshots.
 */
function compareSnapshotNamesDesc(a: string, b: string): number {
  const matchA = SNAPSHOT_NAME_PATTERN.exec(a);
  const matchB = SNAPSHOT_NAME_PATTERN.exec(b);
  if (!matchA || !matchB) {
    return b.localeCompare(a);
  }
  const [, timestampA = "", suffixA] = matchA;
  const [, timestampB = "", suffixB] = matchB;
  return (
    timestampB.localeCompare(timestampA) ||
    Number(suffixB ?? 0) - Number(suffixA ?? 0)
  );
}

/**
 * True for snapshot files, false for anything else in snapshots/: temp files
 * and the "._" sidecars macOS writes on exFAT and network drives.
 */
function isSnapshotFile(name: string): boolean {
  return SNAPSHOT_NAME_PATTERN.test(name) && !name.startsWith("._");
}

/** Snapshot filenames in a snapshots folder, newest first. */
async function snapshotNamesNewestFirst(
  snapshotsDir: string,
): Promise<string[]> {
  const entries = await readdir(snapshotsDir, { withFileTypes: true });
  const files: Array<{ name: string; mtimeMs: number }> = [];
  for (const entry of entries) {
    if (!entry.isFile() || !isSnapshotFile(entry.name)) continue;
    const stats = await stat(join(snapshotsDir, entry.name));
    files.push({ name: entry.name, mtimeMs: stats.mtimeMs });
  }

  files.sort(
    (a, b) => b.mtimeMs - a.mtimeMs || compareSnapshotNamesDesc(a.name, b.name),
  );
  return files.map((file) => file.name);
}

/**
 * Delete oldest snapshots so at most MAX_SNAPSHOTS_PER_LAYOUT remain
 */
async function pruneSnapshots(snapshotsDir: string): Promise<void> {
  const names = await snapshotNamesNewestFirst(snapshotsDir);
  for (const name of names.slice(MAX_SNAPSHOTS_PER_LAYOUT)) {
    await rm(join(snapshotsDir, name), { force: true });
  }
}

/**
 * Write a snapshot into {folderPath}/snapshots/{name}~YYYYMMDD-HHMMSS.yaml
 * The base name derives from the stored layout's YAML filename (already
 * sanitized by buildYamlFilename when it was written). Prunes to the
 * MAX_SNAPSHOTS_PER_LAYOUT most recent. Returns the snapshot filename, which is
 * the newest existing one when its content is the same.
 *
 * Callers must hold the layout lock: it keeps the free-name check and the write
 * together, so concurrent snapshots cannot overwrite each other.
 */
async function writeSnapshot(
  folderPath: string,
  yamlContent: string,
): Promise<string> {
  const yamlFilename = await findYamlInFolder(folderPath);
  const baseName = yamlFilename
    ? yamlFilename.replace(/\.rackula\.yaml$/i, "")
    : "untitled";

  const snapshotsDir = join(folderPath, SNAPSHOTS_DIR);
  await mkdir(snapshotsDir, { recursive: true });
  await syncDirectory(folderPath);
  await removeStaleTempFiles(snapshotsDir);

  // A retry after a failed flush finds its snapshot already in place. Storing
  // it again would push out an older one.
  const [newest] = await snapshotNamesNewestFirst(snapshotsDir);
  if (newest !== undefined) {
    // One that cannot be read counts as different, so it never blocks a save.
    const newestContent = await readFile(
      join(snapshotsDir, newest),
      "utf-8",
    ).catch(() => null);
    if (newestContent === yamlContent) {
      await syncDirectory(snapshotsDir);
      await pruneSnapshots(snapshotsDir);
      return newest;
    }
  }

  const timestamp = formatSnapshotTimestamp(new Date());
  let filename = `${baseName}~${timestamp}.yaml`;
  let suffix = 1;
  // Ask the filesystem rather than comparing listed names, because names that
  // differ only in capitals can be the same file.
  while (await fileExists(join(snapshotsDir, filename))) {
    filename = `${baseName}~${timestamp}-${suffix}.yaml`;
    suffix += 1;
  }
  await writeFileAtomic(join(snapshotsDir, filename), yamlContent);

  await pruneSnapshots(snapshotsDir);
  return filename;
}

/**
 * List snapshots for a layout, newest first
 * Returns null when the layout does not exist
 */
export async function listSnapshots(
  uuid: string,
): Promise<SnapshotListItem[] | null> {
  const folder = await findFolderByUuid(uuid);
  if (!folder) {
    return null;
  }

  const snapshotsDir = join(folder, SNAPSHOTS_DIR);
  let entries;
  try {
    entries = await readdir(snapshotsDir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }

  const snapshots: SnapshotListItem[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !isSnapshotFile(entry.name)) continue;
    const stats = await stat(join(snapshotsDir, entry.name));
    snapshots.push({
      filename: entry.name,
      timestamp: stats.mtime.toISOString(),
      size: stats.size,
    });
  }

  return snapshots.sort(
    (a, b) =>
      b.timestamp.localeCompare(a.timestamp) ||
      compareSnapshotNamesDesc(a.filename, b.filename),
  );
}

/** A snapshot filename is a bare {base}~YYYYMMDD-HHMMSS[-N].yaml with no path. */
function isSafeSnapshotFilename(filename: string): boolean {
  if (filename.includes("/") || filename.includes("\\")) {
    return false;
  }
  // Reject control characters (ASCII 0x00-0x1F and 0x7F) so a malformed name
  // returns null rather than surfacing a thrown readFile error.
  if (CONTROL_CHAR_PATTERN.test(filename)) {
    return false;
  }
  return SNAPSHOT_NAME_PATTERN.test(filename);
}

/**
 * Read a single snapshot's YAML content for a layout.
 * Returns null when the layout, the snapshots folder, or the file is missing,
 * or when the filename is not a safe snapshot name.
 */
export async function getSnapshot(
  uuid: string,
  filename: string,
): Promise<string | null> {
  if (!isSafeSnapshotFilename(filename)) {
    return null;
  }

  const folder = await findFolderByUuid(uuid);
  if (!folder) {
    return null;
  }

  try {
    return await readFile(join(folder, SNAPSHOTS_DIR, filename), "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

/**
 * Read the durable pre-carrier-migration backup for a layout.
 * Returns null when the layout folder or the backup file is missing.
 */
export async function getPreCarrierBackup(
  uuid: string,
): Promise<string | null> {
  const folder = await findFolderByUuid(uuid);
  if (!folder) {
    return null;
  }

  try {
    return await readFile(join(folder, PRE_CARRIER_BACKUP_FILENAME), "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

/**
 * Store an uploaded losing copy as a snapshot for a layout
 * Returns null when the layout does not exist
 */
export async function saveSnapshot(
  uuid: string,
  yamlContent: string,
): Promise<{ filename: string } | null> {
  return await withLayoutLock(uuid.toLowerCase(), async () => {
    const folder = await findFolderByUuid(uuid);
    if (!folder) {
      return null;
    }

    const filename = await writeSnapshot(folder, yamlContent);
    return { filename };
  });
}

/**
 * Read a legacy flat YAML file (old format: {name}.yaml directly in DATA_DIR)
 * Returns LayoutListItem with slug as ID (will become UUID on save)
 */
async function readLegacyLayout(
  filename: string,
): Promise<LayoutListItem | null> {
  const filepath = join(getDataDir(), filename);
  try {
    const content = await readFile(filepath, "utf-8");
    const parsed = yaml.load(content, { schema: yaml.JSON_SCHEMA }) as unknown;
    const metadata = LayoutFileSchema.safeParse(parsed);
    const stats = await stat(filepath);

    // Generate slug from filename (strip extension)
    const slug = filename.replace(/\.ya?ml$/i, "");

    if (metadata.success) {
      return {
        // Use slug as ID for legacy layouts (will become UUID on save)
        id: slug,
        name: metadata.data.name,
        version: metadata.data.version,
        updatedAt: stats.mtime.toISOString(),
        rackCount: metadata.data.racks?.length ?? 0,
        deviceCount: countDevices(metadata.data.racks ?? []),
        valid: true,
      };
    } else {
      return {
        id: slug,
        name: slug,
        version: "unknown",
        updatedAt: stats.mtime.toISOString(),
        rackCount: 0,
        deviceCount: 0,
        valid: false,
      };
    }
  } catch (e) {
    const slug = filename.replace(/\.ya?ml$/i, "");
    const stats = await stat(filepath).catch(() => ({ mtime: new Date() }));
    logger.warn({ err: e }, `Failed to read legacy layout: ${filename}`);
    return {
      id: slug,
      name: slug,
      version: "unknown",
      updatedAt: stats.mtime.toISOString(),
      rackCount: 0,
      deviceCount: 0,
      valid: false,
    };
  }
}

/**
 * Read a layout from a folder structure
 */
async function readLayoutFromFolder(
  folderName: string,
  yamlFilenameFromList?: string,
): Promise<LayoutListItem | null> {
  const folderPath = join(getDataDir(), folderName);
  const uuid = extractUuidFromFolderName(folderName);
  if (!uuid) return null;

  const yamlFilename =
    yamlFilenameFromList ?? (await findYamlInFolder(folderPath));
  if (!yamlFilename) return null;

  const yamlPath = join(folderPath, yamlFilename);

  try {
    const content = await readFile(yamlPath, "utf-8");
    // Use JSON_SCHEMA to prevent JavaScript tag execution (security)
    const parsed = yaml.load(content, { schema: yaml.JSON_SCHEMA }) as unknown;
    const metadata = LayoutFileSchema.safeParse(parsed);
    const stats = await stat(yamlPath);

    if (metadata.success) {
      const racks = metadata.data.racks ?? [];
      return {
        id: uuid,
        name: metadata.data.name,
        version: metadata.data.version,
        updatedAt: stats.mtime.toISOString(),
        rackCount: racks.length,
        deviceCount: countDevices(racks),
        valid: true,
      };
    } else {
      // Invalid YAML structure - include with error flag
      return {
        id: uuid,
        name: folderName.replace(`-${uuid}`, ""), // Extract human name from folder
        version: "unknown",
        updatedAt: stats.mtime.toISOString(),
        rackCount: 0,
        deviceCount: 0,
        valid: false,
      };
    }
  } catch (e) {
    // File read/parse error - include with error flag
    const stats = await stat(folderPath).catch(() => ({ mtime: new Date() }));
    logger.warn({ err: e }, `Failed to read layout from folder: ${folderName}`);
    return {
      id: uuid,
      name: folderName.replace(`-${uuid}`, ""),
      version: "unknown",
      updatedAt: stats.mtime.toISOString(),
      rackCount: 0,
      deviceCount: 0,
      valid: false,
    };
  }
}

/**
 * List all layouts in the data directory
 * Scans for folder-per-layout structure (folders ending with UUID)
 * Also includes legacy flat YAML files for backwards compatibility
 * Returns invalid files with valid: false so UI can show error badge
 */
export async function listLayouts(): Promise<LayoutListItem[]> {
  await ensureDataDir();

  const dataDir = getDataDir();
  const entries = await readdir(dataDir, { withFileTypes: true });
  const layouts: LayoutListItem[] = [];
  const migratedLegacySlugs = new Set<string>();

  // Scan for folders with UUID suffix (new folder-per-layout format)
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const uuid = extractUuidFromFolderName(entry.name);
      if (uuid) {
        const folderPath = join(dataDir, entry.name);
        const yamlFilename = await findYamlInFolder(folderPath);
        if (yamlFilename) {
          migratedLegacySlugs.add(
            yamlFilename.replace(/\.rackula\.yaml$/i, ""),
          );
        }

        const layout = await readLayoutFromFolder(
          entry.name,
          yamlFilename ?? undefined,
        );
        if (layout) {
          layouts.push(layout);
        }
      }
    }
  }

  // Also scan for old flat .yaml/.yml files (backwards compatibility)
  for (const entry of entries) {
    if (entry.isFile() && /\.ya?ml$/i.test(entry.name)) {
      const legacySlug = entry.name.replace(/\.ya?ml$/i, "");
      if (migratedLegacySlugs.has(legacySlug)) {
        continue;
      }

      const layout = await readLegacyLayout(entry.name);
      if (layout) {
        layouts.push(layout);
      }
    }
  }

  // Sort by most recently updated
  return layouts.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
}

/**
 * Check if a layout with the given UUID exists
 */
export async function layoutExists(uuid: string): Promise<boolean> {
  const folder = await findFolderByUuid(uuid);
  return folder !== null;
}

/**
 * Get a single layout by UUID or legacy slug
 * Returns the YAML content and its updatedAt (file mtime, ISO 8601),
 * or null if not found
 */
export async function getLayout(
  id: string,
): Promise<{ content: string; updatedAt: string } | null> {
  // First try UUID lookup (new format)
  if (isUuid(id)) {
    const folder = await findFolderByUuid(id);
    if (folder) {
      const yamlFilename = await findYamlInFolder(folder);
      if (yamlFilename) {
        try {
          const yamlPath = join(folder, yamlFilename);
          const handle = await open(yamlPath, "r");
          try {
            // Stat before read on the same descriptor: a write landing
            // between the two leaves the content newer than the reported
            // updatedAt, so the next echoed PUT mismatches and snapshots
            // instead of silently masking the concurrent write.
            const stats = await handle.stat();
            const content = await handle.readFile("utf-8");
            return { content, updatedAt: stats.mtime.toISOString() };
          } finally {
            await handle.close();
          }
        } catch {
          return null;
        }
      }
    }
  }

  // Fallback: try reading legacy flat file by slug
  // Validate slug to prevent path traversal (no slashes, dots, etc.)
  if (!isSafeLegacySlug(id)) {
    return null;
  }

  const dataDir = getDataDir();
  const legacyPaths = [join(dataDir, `${id}.yaml`), join(dataDir, `${id}.yml`)];

  for (const path of legacyPaths) {
    try {
      const content = await readFile(path, "utf-8");
      const stats = await stat(path);
      return { content, updatedAt: stats.mtime.toISOString() };
    } catch {
      // Continue to next
    }
  }

  return null;
}

/**
 * Migrate a legacy flat YAML file to the new folder-per-layout structure
 * Moves {slug}.yaml to {Name}-{UUID}/{name}.rackula.yaml
 */
async function migrateLegacyLayout(
  oldSlug: string,
  yamlContent: string,
): Promise<{ id: string; isNew: boolean; updatedAt: string }> {
  if (!isSafeLegacySlug(oldSlug)) {
    throw new Error("Invalid legacy layout id");
  }

  const dataDir = getDataDir();
  // Parse YAML
  let parsed: unknown;
  try {
    parsed = yaml.load(yamlContent, { schema: yaml.JSON_SCHEMA });
  } catch (e) {
    throw new Error(`Invalid YAML: ${e instanceof Error ? e.message : e}`, {
      cause: e,
    });
  }

  const layout = LayoutFileSchema.safeParse(parsed);
  if (!layout.success) {
    const issues = layout.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    // Same prefix as the non-migration save path so the route maps both to 400.
    throw new Error(`Invalid layout metadata: ${issues}`);
  }

  // Generate UUID (use metadata.id if valid, else generate new)
  const metadataId = layout.data.metadata?.id;
  const uuid =
    metadataId && isUuid(metadataId) ? metadataId : crypto.randomUUID();

  const layoutName = layout.data.metadata?.name ?? layout.data.name;
  const folderName = buildFolderName(layoutName, uuid);
  const folderPath = join(dataDir, folderName);
  const yamlFilename = buildYamlFilename(layoutName);
  const oldAssetsDir = join(dataDir, "assets", oldSlug);
  const newAssetsDir = join(folderPath, "assets");
  let assetsMoved = false;
  // Rollback may only remove a folder this attempt created. One that was already
  // there can hold assets an interrupted attempt moved.
  let removeOnRollback = false;

  try {
    // Create new folder
    const created = await mkdir(folderPath, { recursive: true });
    removeOnRollback = created !== undefined;
    await removeStaleTempFiles(folderPath);

    // Write YAML to new location
    const yamlPath = join(folderPath, yamlFilename);
    const mtime = await writeFileAtomic(yamlPath, yamlContent);

    // Move assets if they exist in old location
    try {
      await stat(oldAssetsDir);
      await rename(oldAssetsDir, newAssetsDir);
      assetsMoved = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
      // No old assets, that's fine
    }

    // Delete old flat file(s), once the new folder is sure to survive a crash
    await syncDirectory(dataDir);
    for (const ext of [".yaml", ".yml"]) {
      try {
        await rm(join(dataDir, `${oldSlug}${ext}`));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          throw error;
        }
        // File doesn't exist, that's fine
      }
    }

    return { id: uuid, isNew: false, updatedAt: mtime.toISOString() };
  } catch (error) {
    if (assetsMoved) {
      try {
        await mkdir(join(dataDir, "assets"), { recursive: true });
        await rename(newAssetsDir, oldAssetsDir);
      } catch (restoreError) {
        logger.warn(
          { err: restoreError },
          `Failed to restore legacy assets for ${oldSlug}`,
        );
        removeOnRollback = false;
      }
    }

    // Rollback: remove new folder
    if (removeOnRollback) {
      try {
        await rm(folderPath, { recursive: true, force: true });
      } catch {
        // Best effort cleanup
      }
    }
    throw error;
  }
}

/**
 * Check if a legacy flat YAML file exists for the given slug
 */
async function legacyLayoutExists(slug: string): Promise<boolean> {
  if (!isSafeLegacySlug(slug)) {
    return false;
  }

  const dataDir = getDataDir();
  for (const ext of [".yaml", ".yml"]) {
    try {
      await stat(join(dataDir, `${slug}${ext}`));
      return true;
    } catch {
      // Continue
    }
  }
  return false;
}

/**
 * Save a layout (create or update)
 * Creates folder structure: /data/{Name}-{UUID}/{name}.rackula.yaml
 * Also handles migration from legacy flat YAML format
 *
 * When `echoedUpdatedAt` (the updatedAt the client last received from the
 * server) differs from the stored copy's current updatedAt, the existing
 * YAML is copied into the layout's snapshots folder before the write, unless
 * it is identical to the new content.
 * Last write wins; the save is never rejected.
 *
 * When `options.preCarrierMigration` is set and the layout already exists, the
 * current on-disk YAML is also copied once to a durable pre-carrier-migration
 * backup ({@link PRE_CARRIER_BACKUP_FILENAME}) before the overwrite. A later
 * migrating save never clobbers an existing backup (idempotent), and it lives
 * outside snapshots/ so it is never pruned.
 *
 * Returns the layout UUID, whether it was a new layout, and the stored
 * file's updatedAt (mtime, ISO 8601) for clients to echo on the next save
 */
export async function saveLayout(
  yamlContent: string,
  existingId?: string,
  echoedUpdatedAt?: string,
  options?: { preCarrierMigration?: boolean },
): Promise<{ id: string; isNew: boolean; updatedAt: string }> {
  await ensureDataDir();

  const existingUuid =
    existingId && isUuid(existingId) ? existingId : undefined;
  const legacySlug =
    existingId && !existingUuid && isSafeLegacySlug(existingId)
      ? existingId
      : undefined;
  const isLegacyMigration = legacySlug
    ? await legacyLayoutExists(legacySlug)
    : false;

  if (isLegacyMigration && legacySlug) {
    return await migrateLegacyLayout(legacySlug, yamlContent);
  }

  // Parse YAML content with error handling
  // Use JSON_SCHEMA to prevent JavaScript tag execution (security)
  let parsed: unknown;
  try {
    parsed = yaml.load(yamlContent, { schema: yaml.JSON_SCHEMA });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    throw new Error(`Invalid YAML: ${message}`, { cause: e });
  }

  // Validate layout schema
  const layout = LayoutFileSchema.safeParse(parsed);
  if (!layout.success) {
    const issues = layout.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid layout metadata: ${issues}`);
  }

  // Determine UUID: prefer existingId (from URL) > validated metadata.id > generate new.
  // The URL uuid is authoritative; metadata.id is used only for new layouts
  // where no URL uuid is available yet.
  const metadataId = layout.data.metadata?.id;
  const validMetadataId = metadataId && isUuid(metadataId) ? metadataId : null;
  const uuid = existingUuid ?? validMetadataId ?? crypto.randomUUID();
  const layoutName = layout.data.metadata?.name ?? layout.data.name;

  const folderName = buildFolderName(layoutName, uuid);
  const yamlFilename = buildYamlFilename(layoutName);
  const folderPath = join(getDataDir(), folderName);

  // Serialize the snapshot-check-through-write critical section per layout.
  // The existing-folder lookup, snapshot decision, optional rename, and the
  // overwrite all run under one lock so a concurrent write to the same layout
  // cannot land between the snapshot stat and the overwrite (TOCTOU).
  //
  // UUIDs are matched case-insensitively (isUuid and findFolderByUuid both
  // accept any casing), so the lock key is lowercased. Without this, two
  // concurrent PUTs for the same logical layout but different UUID casing
  // (e.g. "550E8400-..." vs "550e8400-...") would acquire distinct mutex
  // entries and run concurrently, reopening the snapshot TOCTOU.
  return await withLayoutLock(uuid.toLowerCase(), async () => {
    // Check if this is a new layout
    const existingFolder = await findFolderByUuid(uuid);
    let isNew = existingFolder === null;

    // mtime of the copy this save overwrites. updatedAt is derived from the
    // file mtime, but mtime resolution is coarse (often 1ms), so two writes
    // can land on the same tick. The new write must report an mtime strictly
    // greater than the copy it replaces; otherwise the next echoed updatedAt
    // (the overwritten copy's mtime) could equal the now-stored copy's mtime,
    // making the divergence check below read the two copies as identical and
    // overwrite a diverged copy without snapshotting it.
    let overwrittenMtimeMs: number | undefined;
    let storedYamlFilename: string | undefined;

    // Pre-overwrite snapshot: when the client's echoed updatedAt does not
    // match the stored copy, the copies diverged. Capture the stored YAML
    // before overwriting it.
    if (existingFolder) {
      const existingYamlFilename = await findYamlInFolder(existingFolder);
      if (existingYamlFilename) {
        const existingYamlPath = join(existingFolder, existingYamlFilename);
        // A concurrent delete between the listing and this open leaves no copy
        // to snapshot or to outrank, so a missing file degrades to "no prior
        // copy" rather than failing the save.
        let handle;
        try {
          // Write access is needed because replacing a file, unlike writing to
          // it, would succeed even when the file is read-only.
          handle = await open(existingYamlPath, "r+");
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            throw error;
          }
          handle = undefined;
        }
        if (handle) {
          storedYamlFilename = existingYamlFilename;
          try {
            const existingStats = await handle.stat();
            overwrittenMtimeMs = existingStats.mtime.getTime();
            const diverged =
              echoedUpdatedAt !== undefined &&
              existingStats.mtime.toISOString() !== echoedUpdatedAt;
            // Read the prior bytes once when either the rolling snapshot
            // (echo divergence) or the durable pre-carrier backup needs them.
            let existingContent: string | undefined;
            if (diverged || options?.preCarrierMigration) {
              existingContent = await handle.readFile("utf-8");
            }
            // An identical copy has nothing to lose. This is a client retrying
            // a save that was written but then reported as failed.
            if (
              diverged &&
              existingContent !== undefined &&
              existingContent !== yamlContent
            ) {
              await writeSnapshot(existingFolder, existingContent);
            }
            // Durable one-time pre-carrier-migration backup. Runs against the
            // pre-rename folder (existingFolder), under the layout lock, so a
            // second migrating save never clobbers the original backup.
            if (options?.preCarrierMigration && existingContent !== undefined) {
              const backupPath = join(
                existingFolder,
                PRE_CARRIER_BACKUP_FILENAME,
              );
              if (!(await fileExists(backupPath))) {
                await writeFileAtomic(backupPath, existingContent);
              }
            }
          } finally {
            await handle.close();
          }
        }
      }
    }

    // Write into the current folder first. When the layout's name changed, the
    // new file has a new name too, and findYamlInFolder keeps choosing the old
    // one until the folder is renamed. That rename switches from the old layout
    // to the new one in a single step, so a crash leaves one or the other.
    const currentFolder = existingFolder ?? folderPath;
    const createdFolder = await mkdir(currentFolder, { recursive: true });
    if (createdFolder !== undefined) {
      isNew = true;
    }
    await removeStaleTempFiles(currentFolder);
    // A copy that already has the layout's new name is replaced too, so it must
    // be writable as well.
    const yamlPath = join(currentFolder, yamlFilename);
    if (await fileExists(yamlPath)) {
      await access(yamlPath, constants.W_OK);
    }

    // Keep mtime strictly newer than the copy this write replaces, so updatedAt
    // is monotonic per layout even when the filesystem clock has not advanced
    // since the previous write. This keeps the echoed-updatedAt divergence
    // check honest under coarse mtime resolution.
    const mtime = await writeFileAtomic(yamlPath, yamlContent, {
      newerThanMs: overwrittenMtimeMs,
      replaces: join(currentFolder, storedYamlFilename ?? yamlFilename),
    });

    if (currentFolder !== folderPath) {
      await rename(currentFolder, folderPath);
    }
    // Not only when this save created or renamed the folder: an earlier save
    // may have done so and then failed here.
    await syncDirectory(getDataDir());

    // Remove the old file, but only one that Rackula named itself. Generated
    // names are lower-case ASCII, so two different ones are never the same file.
    // A name typed by hand can be: on a case-insensitive disk Lab.rackula.yaml
    // is the lab.rackula.yaml just written. Such a file is left in place.
    if (
      existingFolder &&
      storedYamlFilename === generatedYamlFilename(existingFolder) &&
      storedYamlFilename !== yamlFilename
    ) {
      try {
        await rm(join(folderPath, storedYamlFilename), { force: true });
      } catch (error) {
        logger.warn(
          { err: error },
          `Failed to delete stale YAML file "${storedYamlFilename}" in "${folderPath}"`,
        );
      }
    }
    return { id: uuid, isNew, updatedAt: mtime.toISOString() };
  });
}

/**
 * Delete a layout by UUID
 * Removes the entire folder including assets
 */
export async function deleteLayout(uuid: string): Promise<boolean> {
  // Validate UUID to prevent path traversal attacks
  if (!isUuid(uuid)) {
    return false;
  }

  const folder = await findFolderByUuid(uuid);
  if (!folder) {
    return false;
  }

  try {
    await rm(folder, { recursive: true });
    return true;
  } catch (error) {
    // Ignore ENOENT (folder doesn't exist), rethrow other errors
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
    return false;
  }
}

/**
 * Get assets directory path for a layout by UUID
 * Returns the path to the assets folder inside the layout folder
 * Returns null if the layout folder doesn't exist
 */
export async function getLayoutAssetsDir(uuid: string): Promise<string | null> {
  const folder = await findFolderByUuid(uuid);
  if (!folder) {
    return null;
  }
  return join(folder, "assets");
}

/**
 * Count stored layouts for the layout-count quota (#2625).
 * Delegates to the shared counter so the count rule lives in one place.
 */
export async function countLayouts(): Promise<number> {
  return countLayoutsInDir(getDataDir());
}

/**
 * Count image assets stored for a layout for the per-layout asset quota (#2625).
 * A missing layout counts as zero.
 */
export async function countAssets(uuid: string): Promise<number> {
  const folder = await findFolderByUuid(uuid);
  if (!folder) {
    return 0;
  }
  return countAssetsInDir(folder);
}

// Re-export slugify from schemas for backwards compatibility
export { slugify };
