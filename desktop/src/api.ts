import { mkdir, mkdtemp, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { createApp } from "../../api/src/app";
import { desktopApiEnv } from "./api-env";

export interface DesktopApi {
  fetch: (req: Request) => Promise<Response>;
  setDataDir: (dir: string) => Promise<void>;
}

/** Create the data folder if needed and check that it can be written to. */
export async function prepareDataDir(dataDir: string): Promise<void> {
  try {
    await mkdir(dataDir, { recursive: true });
    // Probe with a real write: fs.access does not check ACLs on Windows.
    await rmdir(await mkdtemp(join(dataDir, ".rackula-write-test-")));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot use data folder "${dataDir}": ${reason}`, {
      cause: error,
    });
  }
}

/** Start the Rackula API in this process, saving layouts to `dataDir`. */
export async function createDesktopApi(dataDir: string): Promise<DesktopApi> {
  await prepareDataDir(dataDir);
  process.env.DATA_DIR = dataDir;
  const app = await createApp(desktopApiEnv(dataDir));
  const inFlight = new Set<Promise<Response>>();

  return {
    async fetch(req) {
      const response = Promise.resolve(app.fetch(req));
      inFlight.add(response);
      try {
        return await response;
      } finally {
        inFlight.delete(response);
      }
    },
    async setDataDir(dir) {
      await prepareDataDir(dir);
      // The filesystem driver re-reads DATA_DIR on every call, so switching
      // mid-request could split one save across two folders. Loop because new
      // requests can start while waiting.
      while (inFlight.size > 0) {
        await Promise.allSettled(inFlight);
      }
      process.env.DATA_DIR = dir;
    },
  };
}
