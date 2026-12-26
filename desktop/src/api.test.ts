import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveApiSecurityConfig } from "../../api/src/security/config";
import { createDesktopApi, prepareDataDir } from "./api";
import { desktopApiEnv } from "./api-env";

const LAYOUT_ID = "550e8400-e29b-41d4-a716-446655440000";
const OTHER_LAYOUT_ID = "660e8400-e29b-41d4-a716-446655440001";

const originalDataDir = process.env.DATA_DIR;
let root: string;
let folderA: string;
let folderB: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "rackula-desktop-test-"));
  folderA = join(root, "a");
  folderB = join(root, "b");
  await mkdir(folderA);
  await mkdir(folderB);
});

afterEach(async () => {
  if (originalDataDir === undefined) {
    delete process.env.DATA_DIR;
  } else {
    process.env.DATA_DIR = originalDataDir;
  }
  await rm(root, { recursive: true, force: true });
});

function layoutYaml(id: string): string {
  return `version: "1.0.0"\nname: Test\nmetadata:\n  id: "${id}"\n  name: Test\n  schema_version: "1.0.0"\nracks: []`;
}

function putRequest(id: string, body: BodyInit = layoutYaml(id)): Request {
  const init: RequestInit & { duplex: "half" } = {
    method: "PUT",
    headers: { "Content-Type": "text/yaml", Origin: "rackula://app" },
    body,
    duplex: "half",
  };
  return new Request(`rackula://app/api/layouts/${id}`, init);
}

/** A save that stays in flight until `finish` supplies its body. */
function heldPutRequest(id: string): { request: Request; finish: () => void } {
  let finish!: () => void;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      finish = () => {
        controller.enqueue(new TextEncoder().encode(layoutYaml(id)));
        controller.close();
      };
    },
  });
  return { request: putRequest(id, body), finish };
}

async function savedLayoutFiles(dir: string): Promise<string[]> {
  const files = await readdir(dir, { recursive: true });
  return files.filter((file) => file.endsWith(".rackula.yaml"));
}

describe("createDesktopApi", () => {
  it("saves a layout to the data folder with a rackula:// origin", async () => {
    const api = await createDesktopApi(folderA);

    const res = await api.fetch(putRequest(LAYOUT_ID));

    expect(res.ok).toBe(true);
    expect(await savedLayoutFiles(folderA)).not.toEqual([]);
  });

  it("stops reading a layout once it is over the size limit", async () => {
    const api = await createDesktopApi(folderA);
    const megabyte = new Uint8Array(1024 * 1024).fill(32);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(megabyte);
        if (++sent === 50) controller.close();
      },
    });

    const response = await api.fetch(putRequest(LAYOUT_ID, body));

    expect(response.status).toBe(413);
    expect(sent).toBeLessThan(10);
  });

  it("setDataDir switches which folder is listed", async () => {
    const api = await createDesktopApi(folderA);
    const listLayouts = async () => {
      const res = await api.fetch(new Request("rackula://app/api/layouts"));
      return ((await res.json()) as { layouts: unknown[] }).layouts;
    };
    expect((await api.fetch(putRequest(LAYOUT_ID))).ok).toBe(true);
    expect(await listLayouts()).not.toEqual([]);

    await api.setDataDir(folderB);

    expect(await listLayouts()).toEqual([]);
  });

  it("setDataDir keeps the current folder when beforeSwitch throws", async () => {
    const api = await createDesktopApi(folderA);
    const beforeSwitch = () => {
      throw new Error("not now");
    };

    await expect(api.setDataDir(folderB, { beforeSwitch })).rejects.toThrow(
      "not now",
    );

    expect((await api.fetch(putRequest(LAYOUT_ID))).ok).toBe(true);
    expect(await savedLayoutFiles(folderA)).not.toEqual([]);
    expect(await readdir(folderB)).toEqual([]);
  });

  it("setDataDir waits for an in-flight save", async () => {
    const api = await createDesktopApi(folderA);
    const held = heldPutRequest(LAYOUT_ID);
    const save = api.fetch(held.request);
    let switched = false;
    const change = api.setDataDir(folderB).then(() => {
      switched = true;
    });

    // Ample time for an unguarded switch to finish while the save is held.
    await Promise.race([change, delay(100)]);
    expect(switched).toBe(false);

    held.finish();
    expect((await save).ok).toBe(true);
    await change;
    expect(await savedLayoutFiles(folderA)).not.toEqual([]);
    expect(await readdir(folderB)).toEqual([]);
  });

  it("setDataDir also waits for a save that starts during the wait", async () => {
    const api = await createDesktopApi(folderA);
    const first = heldPutRequest(LAYOUT_ID);
    const second = heldPutRequest(OTHER_LAYOUT_ID);
    const firstSave = api.fetch(first.request);
    let switched = false;
    const change = api.setDataDir(folderB).then(() => {
      switched = true;
    });
    await delay(100);
    const secondSave = api.fetch(second.request);

    first.finish();
    expect((await firstSave).ok).toBe(true);
    await Promise.race([change, delay(100)]);
    expect(switched).toBe(false);

    second.finish();
    expect((await secondSave).ok).toBe(true);
    await change;
    expect(await readdir(folderB)).toEqual([]);
  });
});

describe("going back to the previous folder", () => {
  // chmod does not restrict Windows folders, and root ignores the mode.
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "works even if that folder is read-only by now",
    async () => {
      const api = await createDesktopApi(folderA);
      await api.setDataDir(folderB);
      await chmod(folderA, 0o555);
      try {
        await expect(api.setDataDir(folderA)).rejects.toThrow(folderA);
        expect(process.env.DATA_DIR).toBe(folderB);

        await api.setDataDir(folderA, { readOnly: true });
        expect(process.env.DATA_DIR).toBe(folderA);
      } finally {
        await chmod(folderA, 0o755);
      }
    },
  );

  it("fails if that folder is a file by now", async () => {
    const api = await createDesktopApi(folderA);
    await api.setDataDir(folderB);
    await rm(folderA, { recursive: true });
    await writeFile(folderA, "");

    await expect(api.setDataDir(folderA, { readOnly: true })).rejects.toThrow(
      folderA,
    );
    expect(process.env.DATA_DIR).toBe(folderB);
  });

  it("fails if that folder is missing by now", async () => {
    const api = await createDesktopApi(folderA);
    await api.setDataDir(folderB);
    await rm(folderA, { recursive: true });

    await expect(api.setDataDir(folderA, { readOnly: true })).rejects.toThrow(
      "Cannot find the data folder",
    );
  });
});

describe("when the data folder disappears", () => {
  it("refuses requests and does not recreate it, until it is back", async () => {
    const api = await createDesktopApi(folderA);
    const away = join(root, "away");
    await rename(folderA, away);

    expect((await api.fetch(putRequest(LAYOUT_ID))).status).toBe(503);
    expect(await readdir(root)).not.toContain("a");

    await rename(away, folderA);
    expect((await api.fetch(putRequest(LAYOUT_ID))).ok).toBe(true);
  });

  it("refuses a save whose folder disappears while it waits for its body", async () => {
    const api = await createDesktopApi(folderA);
    const held = heldPutRequest(LAYOUT_ID);
    const save = api.fetch(held.request);
    await delay(20);
    await rm(folderA, { recursive: true });
    held.finish();

    expect((await save).status).toBe(503);
    expect(await readdir(root)).not.toContain("a");
  });
});

describe("waitUntilIdle", () => {
  it("waits for running saves, including one that starts during the wait", async () => {
    const api = await createDesktopApi(folderA);
    expect(api.isIdle()).toBe(true);
    const first = heldPutRequest(LAYOUT_ID);
    const second = heldPutRequest(OTHER_LAYOUT_ID);
    const firstSave = api.fetch(first.request);
    expect(api.isIdle()).toBe(false);
    let done = false;
    const wait = api.waitUntilIdle().then(() => {
      done = true;
    });
    const secondSave = api.fetch(second.request);

    first.finish();
    expect((await firstSave).ok).toBe(true);
    await Promise.race([wait, delay(100)]);
    expect(done).toBe(false);

    second.finish();
    await wait;
    expect(api.isIdle()).toBe(true);
    expect((await secondSave).ok).toBe(true);
  });
});

describe("a missing data folder", () => {
  it("is refused at start and not recreated", async () => {
    const missing = join(root, "missing");

    await expect(createDesktopApi(missing)).rejects.toThrow(
      `Cannot find the data folder "${missing}"`,
    );

    expect(await readdir(root)).not.toContain("missing");
  });

  it("is refused by setDataDir, which keeps the current folder", async () => {
    const api = await createDesktopApi(folderA);

    await expect(api.setDataDir(join(root, "missing"))).rejects.toThrow(
      "Cannot find the data folder",
    );

    expect(await readdir(root)).not.toContain("missing");
    expect((await api.fetch(putRequest(LAYOUT_ID))).ok).toBe(true);
    expect(await savedLayoutFiles(folderA)).not.toEqual([]);
  });

  it("is created when asked for", async () => {
    const firstRun = join(root, "Documents", "Rackula");

    const api = await createDesktopApi(firstRun, { create: true });

    expect((await api.fetch(putRequest(LAYOUT_ID))).ok).toBe(true);
    expect(await savedLayoutFiles(firstRun)).not.toEqual([]);
  });
});

describe("desktopApiEnv", () => {
  it("desktop env lifts the layout limit", () => {
    expect(resolveApiSecurityConfig(desktopApiEnv(folderA)).maxLayouts).toBe(
      10000,
    );
  });
});

describe("prepareDataDir", () => {
  it("prepareDataDir rejects when the path is a file", async () => {
    const file = join(root, "x");
    await writeFile(file, "");

    await expect(prepareDataDir(file)).rejects.toThrow(file);
  });

  // chmod does not restrict Windows folders, and root ignores the mode.
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "prepareDataDir rejects when the folder is read-only",
    async () => {
      await chmod(folderA, 0o555);
      try {
        await expect(prepareDataDir(folderA)).rejects.toThrow(folderA);
      } finally {
        await chmod(folderA, 0o755);
      }
    },
  );

  it("prepareDataDir leaves nothing behind in the folder", async () => {
    await prepareDataDir(folderA);

    expect(await readdir(folderA)).toEqual([]);
  });
});
