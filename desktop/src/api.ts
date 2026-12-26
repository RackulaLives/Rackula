import {
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rmdir,
  stat,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { createApp } from "../../api/src/app";
import { desktopApiEnv } from "./api-env";

export interface DesktopApi {
  fetch: (req: Request) => Promise<Response>;
  /** `beforeSwitch` runs right before the switch and can stop it by throwing. */
  setDataDir: (
    dir: string,
    options?: { readOnly?: boolean; beforeSwitch?: () => void },
  ) => Promise<void>;
  /** True if no request is running. */
  isIdle: () => boolean;
  /** Resolves once no request is running, however long that takes. */
  waitUntilIdle: () => Promise<void>;
}

/**
 * Check that the data folder exists and, unless `readOnly` is set, that it can
 * be written to. A missing folder is an error unless `create` is set: creating
 * it empty would make a moved folder or a disconnected drive look like lost
 * layouts.
 */
export async function prepareDataDir(
  dataDir: string,
  { create = false, readOnly = false } = {},
): Promise<void> {
  try {
    if (create) await mkdir(dataDir, { recursive: true });
    if (readOnly) {
      await readdir(dataDir);
      return;
    }
    // Probe with a real write: fs.access does not check ACLs on Windows.
    await rmdir(await mkdtemp(join(dataDir, ".rackula-write-test-")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(
        `Cannot find the data folder "${dataDir}". If it is on an external or network drive, connect it and open Rackula again, or choose another folder.`,
        { cause: error },
      );
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot use data folder "${dataDir}": ${reason}`, {
      cause: error,
    });
  }
}

/**
 * The device that `dataDir` would be on if its drive were disconnected, or
 * null if it is on the system drive.
 */
async function deviceBelow(dataDir: string): Promise<number | null> {
  let dir = await realpath(dataDir);
  const { dev } = await stat(dir);
  while (dirname(dir) !== dir) {
    dir = dirname(dir);
    const below = (await stat(dir)).dev;
    if (below !== dev) return below;
  }
  return null;
}

/** Start the Rackula API in this process, saving layouts to `dataDir`. */
export async function createDesktopApi(
  dataDir: string,
  options?: { create?: boolean },
): Promise<DesktopApi> {
  await prepareDataDir(dataDir, options);
  process.env.DATA_DIR = dataDir;
  const app = await createApp(desktopApiEnv(dataDir));
  const inFlight = new Set<Promise<Response>>();
  let below = await deviceBelow(dataDir);

  /**
   * The filesystem driver creates a missing data folder. With the drive
   * disconnected, that would save to the disk underneath and report success.
   */
  async function isDataDirConnected(): Promise<boolean> {
    try {
      return (await stat(process.env.DATA_DIR!)).dev !== below;
    } catch {
      return false;
    }
  }

  async function handle(req: Request): Promise<Response> {
    let connected = await isDataDirConnected();
    if (connected) {
      // Check again when the body has arrived, just before the API saves it.
      const body = req.body?.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          async flush(controller) {
            connected = await isDataDirConnected();
            if (!connected) controller.error(new Error("Data folder is gone"));
          },
        }),
      );
      const init: RequestInit & { duplex: "half" } = { body, duplex: "half" };
      const response = await app.fetch(body ? new Request(req, init) : req);
      // And after it: a save to a folder that the driver recreated on the disk
      // underneath must not count as saved.
      if (connected && (await isDataDirConnected())) return response;
    }
    // The web app then shows it is offline and keeps changes in its own copy.
    return Response.json(
      { error: "The data folder is not available" },
      { status: 503 },
    );
  }

  const isIdle = () => inFlight.size === 0;
  // Loop because new requests can start while waiting.
  async function waitUntilIdle(): Promise<void> {
    while (!isIdle()) await Promise.allSettled(inFlight);
  }

  return {
    isIdle,
    waitUntilIdle,
    async fetch(req) {
      const response = handle(req);
      inFlight.add(response);
      try {
        return await response;
      } finally {
        inFlight.delete(response);
      }
    },
    async setDataDir(dir, options) {
      await prepareDataDir(dir, options);
      const newBelow = await deviceBelow(dir);
      // The filesystem driver re-reads DATA_DIR on every call, so switching
      // mid-request could split one save across two folders. Check again after
      // waiting, so nothing can start between the check and the switch.
      while (!isIdle()) await waitUntilIdle();
      options?.beforeSwitch?.();
      process.env.DATA_DIR = dir;
      below = newBelow;
    },
  };
}
