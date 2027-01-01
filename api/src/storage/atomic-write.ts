/**
 * Crash-safe file replacement for the filesystem storage layer.
 *
 * Content goes to a temp file, is flushed, and is renamed over the target, so
 * after a crash or power loss the target holds either the old or the new
 * content, never a partial one.
 */
import { randomUUID } from "node:crypto";
import type { Stats } from "node:fs";
import {
  open,
  readdir,
  rename,
  rm,
  stat,
  type FileHandle,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";

const IS_WINDOWS = process.platform === "win32";

/**
 * Temp files are named {target}.{8 hex}.tmp. The .tmp ending keeps a leftover
 * out of every scan that matches layouts, snapshots or images by extension.
 */
const TEMP_FILE_PATTERN = /\.[0-9a-f]{8}\.tmp$/;

/**
 * Endings of the temp files this process is writing now, so cleanup only
 * removes leftovers. Only the random ending is compared, because a disk may list
 * the rest of the name in another Unicode form than it was written in.
 */
const activeTempSuffixes = new Set<string>();

/** Windows refuses to rename over a file that a reader or virus scanner has open. */
const WINDOWS_BUSY_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);
const WINDOWS_RENAME_ATTEMPTS = 10;

/** Rename a file over `to`, waiting out short-lived locks on Windows. */
async function replaceFile(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "";
      if (
        !IS_WINDOWS ||
        !WINDOWS_BUSY_CODES.has(code) ||
        attempt >= WINDOWS_RENAME_ATTEMPTS
      ) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 20));
    }
  }
}

/**
 * Errors that mean a directory cannot be flushed here, rather than that a flush
 * failed: some network and FUSE filesystems reject the call, and a folder that
 * was just renamed or deleted has nothing left to flush.
 */
const DIRECTORY_SYNC_UNSUPPORTED_CODES = new Set([
  "EBADF",
  "EINVAL",
  "EISDIR",
  "ENOENT",
  "ENOSYS",
  "ENOTSUP",
  "EOPNOTSUPP",
]);

/**
 * Flush a directory so entries created or renamed in it survive power loss.
 * Does nothing where that is unsupported (always so on Windows); a real I/O
 * error is thrown, so callers never replace data on the strength of a failed
 * flush.
 */
export async function syncDirectory(dir: string): Promise<void> {
  if (IS_WINDOWS) return;
  try {
    const handle = await open(dir, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? "";
    if (!DIRECTORY_SYNC_UNSUPPORTED_CODES.has(code)) throw error;
  }
}

/**
 * Give a new file the owner and group of the one it will replace. Only root may
 * give a file away, so the owner can stay this user, but a member of the group
 * may still set that. Returns whether the group was kept.
 */
async function copyOwnership(
  handle: FileHandle,
  current: Stats,
  previous: Stats,
): Promise<boolean> {
  if (previous.uid === current.uid && previous.gid === current.gid) return true;
  for (const uid of [previous.uid, current.uid]) {
    try {
      await handle.chown(uid, previous.gid);
      return true;
    } catch {
      // Try again without changing the owner.
    }
  }
  return previous.gid === current.gid;
}

/**
 * Create an empty temp file with the mode of the file it will replace, and its
 * owner and group where permitted. This happens before any content is written,
 * so a private layout is never readable through its temp file.
 */
async function createTempFile(
  tempPath: string,
  target: string,
): Promise<FileHandle> {
  let previous;
  try {
    previous = await stat(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return await open(tempPath, "wx");
  }

  // The group bits are meant for the old file's group. Until the new file has
  // that group, its own group gets no more than everyone else does. Starting
  // narrow means that a refused chown or chmod can never widen access.
  const previousMode = previous.mode & 0o777;
  const narrowMode = previousMode & (0o707 | ((previousMode & 0o007) << 3));
  const handle = await open(tempPath, "wx", narrowMode);
  try {
    const current = await handle.stat();
    const groupKept = await copyOwnership(handle, current, previous);
    const mode = groupKept ? previousMode : narrowMode;
    // The umask may also have removed bits from the mode passed to open.
    if ((current.mode & 0o777) !== mode) {
      try {
        await handle.chmod(mode);
      } catch {
        // Mounts with a fixed owner (CIFS, exFAT, NTFS with uid=) refuse this.
        // The file then keeps the mode from open, which is no wider than asked
        // for, unless the mount ignores modes for every new file anyway.
      }
    }
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export interface AtomicWriteOptions {
  /** File whose mode and owner to keep, when it is not `path` itself. */
  replaces?: string;
  /** Guarantee the new file's mtime is strictly later than this. */
  newerThanMs?: number;
}

/**
 * Write `data` to `path`, replacing any existing file in one step.
 * Returns the mtime of the file written by this call.
 */
export async function writeFileAtomic(
  path: string,
  data: string | Uint8Array,
  options: AtomicWriteOptions = {},
): Promise<Date> {
  const suffix = `.${randomUUID().slice(0, 8)}.tmp`;
  const dir = dirname(path);
  const tempPath = join(dir, basename(path) + suffix);

  activeTempSuffixes.add(suffix);
  try {
    let mtime: Date;
    const handle = await createTempFile(tempPath, options.replaces ?? path);
    try {
      await handle.writeFile(data);
      const stats = await handle.stat();
      mtime = stats.mtime;
      if (
        options.newerThanMs !== undefined &&
        mtime.getTime() <= options.newerThanMs
      ) {
        await handle.utimes(stats.atime, new Date(options.newerThanMs + 1));
        mtime = (await handle.stat()).mtime;
      }
      await handle.sync();
    } finally {
      await handle.close();
    }
    await replaceFile(tempPath, path);
    await syncDirectory(dir);
    return mtime;
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => {});
    throw error;
  } finally {
    activeTempSuffixes.delete(suffix);
  }
}

/** Remove temp files in `dir` that a crashed process left behind. */
export async function removeStaleTempFiles(dir: string): Promise<void> {
  try {
    for (const name of await readdir(dir)) {
      const suffix = TEMP_FILE_PATTERN.exec(name)?.[0];
      if (suffix && !activeTempSuffixes.has(suffix)) {
        await rm(join(dir, name), { force: true });
      }
    }
  } catch {
    // Leftovers are harmless; never fail a save over them.
  }
}
