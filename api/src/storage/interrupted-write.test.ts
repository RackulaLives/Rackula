/**
 * Interrupted-write tests: a process that dies part-way through a save must
 * leave the previous copy intact and complete.
 *
 * The interruption is deterministic. A child process runs the save under a file
 * size limit (`ulimit -f`) smaller than the new content, so the kernel cuts the
 * write short part-way through, as a crash or a full disk would.
 */
import { describe, it, expect, beforeEach, afterEach, spyOn } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import type { Stats } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  findFolderByUuid,
  getLayout,
  getPreCarrierBackup,
  getSnapshot,
  listLayouts,
  listSnapshots,
  saveLayout,
  saveSnapshot,
} from "./filesystem";
import { getAsset, saveAsset } from "./assets";

const UUID = "550e8400-e29b-41d4-a716-446655440000";
const STALE_ECHO = "1999-01-01T00:00:00.000Z";
/** Comfortably above the child's limit whether the shell counts 512B or 1KiB blocks. */
const LARGE = 2 * 1024 * 1024;
const LIMIT_BLOCKS = 256;
const STORAGE_MODULE = join(import.meta.dir, "filesystem.ts");

const originalDataDir = process.env.DATA_DIR;
let testDir: string;

beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), "rackula-interrupted-"));
  process.env.DATA_DIR = testDir;
});

afterEach(async () => {
  if (originalDataDir === undefined) {
    delete process.env.DATA_DIR;
  } else {
    process.env.DATA_DIR = originalDataDir;
  }
  await rm(testDir, { recursive: true, force: true });
});

function layoutYaml(name: string, fill: string, size = 16): string {
  return `version: "1.0.0"\nname: ${name}\ndescription: ${fill.repeat(size)}\nracks: []\n`;
}

/** A layout that names its own UUID, so every migration attempt uses one folder. */
const MIGRATED_LAYOUT = `${layoutYaml("Lab", "n")}metadata:\n  id: ${UUID}\n  name: Lab\n  schema_version: "1.0"\n`;

/**
 * Run a storage call in a child process that cannot write a file past the size
 * limit. Resolves true when the call completed, false when it was cut short.
 */
async function runInterrupted(call: string): Promise<boolean> {
  const script = `
    const storage = await import(${JSON.stringify(STORAGE_MODULE)});
    const layoutYaml = ${layoutYaml.toString()};
    await storage.${call};
  `;
  const child = Bun.spawn(
    [
      "sh",
      "-c",
      `ulimit -c 0; ulimit -f ${LIMIT_BLOCKS}; exec "$0" -e "$1"`,
      process.execPath,
      script,
    ],
    {
      env: {
        ...process.env,
        DATA_DIR: testDir,
        BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
      },
      stdout: "ignore",
      stderr: "ignore",
    },
  );
  return (await child.exited) === 0;
}

async function layoutFolder(): Promise<string> {
  const folder = await findFolderByUuid(UUID);
  if (!folder) throw new Error("layout folder missing");
  return folder;
}

async function filesUnder(dir: string): Promise<string[]> {
  return (await readdir(dir, { recursive: true })).sort();
}

/** Run `fn`, calling `onSync` before every flush of a file or directory. */
async function withSync(
  onSync: (stats: Stats) => void | Promise<void>,
  fn: () => Promise<void>,
): Promise<void> {
  const probe = await open(testDir, "r");
  const proto = Object.getPrototypeOf(probe) as typeof probe;
  await probe.close();
  const realSync = proto.sync;
  const spy = spyOn(proto, "sync").mockImplementation(async function (
    this: typeof probe,
  ) {
    await onSync(await this.stat());
    return realSync.call(this);
  });
  try {
    await fn();
  } finally {
    spy.mockRestore();
  }
}

/** Run `fn`, calling `onSync` with the inode of every directory flushed. */
async function withDirectorySync(
  onSync: (inode: number) => void,
  fn: () => Promise<void>,
): Promise<void> {
  await withSync((stats) => {
    if (stats.isDirectory()) onSync(stats.ino);
  }, fn);
}

/** Fail directory flushes, or only those of the folder with `onlyInode`. */
function failWith(code: string, onlyInode?: number): (inode: number) => void {
  return (inode) => {
    if (onlyInode === undefined || inode === onlyInode) {
      throw Object.assign(new Error(code), { code });
    }
  };
}

describe.skipIf(process.platform === "win32")("interrupted save", () => {
  it("completes a small save in the child (harness check)", async () => {
    expect(
      await runInterrupted(`saveLayout(layoutYaml("Lab", "n"), "${UUID}")`),
    ).toBe(true);
    expect((await getLayout(UUID))?.content).toBe(layoutYaml("Lab", "n"));
  });

  it("keeps the previous layout when an overwrite is cut short", async () => {
    const original = layoutYaml("Lab", "o", LARGE);
    await saveLayout(original, UUID);

    expect(
      await runInterrupted(
        `saveLayout(layoutYaml("Lab", "n", ${LARGE}), "${UUID}")`,
      ),
    ).toBe(false);

    const stored = await getLayout(UUID);
    expect(stored?.content === original).toBe(true);
  });

  it("keeps the previous layout when a renaming save is cut short", async () => {
    const original = layoutYaml("Old Name", "o", LARGE);
    await saveLayout(original, UUID);

    expect(
      await runInterrupted(
        `saveLayout(layoutYaml("New Name", "n", ${LARGE}), "${UUID}")`,
      ),
    ).toBe(false);
    expect((await getLayout(UUID))?.content === original).toBe(true);

    // The retry must replace the surviving copy, not sit beside it.
    const retried = layoutYaml("New Name", "n");
    await saveLayout(retried, UUID);
    expect((await getLayout(UUID))?.content).toBe(retried);
    const yamlFiles = (await readdir(await layoutFolder())).filter((f) =>
      f.endsWith(".rackula.yaml"),
    );
    expect(yamlFiles).toEqual(["new-name.rackula.yaml"]);
  });

  it("keeps a legacy flat layout readable when its migration is cut short", async () => {
    const original = layoutYaml("Legacy", "o");
    await writeFile(join(testDir, "legacy.yaml"), original);

    expect(
      await runInterrupted(
        `saveLayout(layoutYaml("Legacy", "n", ${LARGE}), "legacy")`,
      ),
    ).toBe(false);

    const listed = await listLayouts();
    expect(listed.map((l) => [l.id, l.valid])).toEqual([["legacy", true]]);
    expect((await getLayout("legacy"))?.content).toBe(original);
  });

  it("retries the pre-carrier backup after it was cut short", async () => {
    const original = layoutYaml("Lab", "o", LARGE);
    await saveLayout(original, UUID);
    const migratingSave = `saveLayout(layoutYaml("Lab", "n"), "${UUID}", undefined, { preCarrierMigration: true })`;

    expect(await runInterrupted(migratingSave)).toBe(false);
    expect(await getPreCarrierBackup(UUID)).toBeNull();

    await saveLayout(layoutYaml("Lab", "n"), UUID, undefined, {
      preCarrierMigration: true,
    });
    expect((await getPreCarrierBackup(UUID)) === original).toBe(true);
  });

  it("does not list a snapshot that was cut short", async () => {
    await saveLayout(layoutYaml("Lab", "o", LARGE), UUID);

    expect(
      await runInterrupted(
        `saveLayout(layoutYaml("Lab", "n"), "${UUID}", "${STALE_ECHO}")`,
      ),
    ).toBe(false);

    expect(await listSnapshots(UUID)).toEqual([]);
  });
});

describe("temp files left by a crash", () => {
  const LEFTOVER = "lab.rackula.yaml.deadbeef.tmp";

  it("are ignored by reads and removed by the next save", async () => {
    await saveLayout(layoutYaml("Lab", "o"), UUID);
    const folder = await layoutFolder();
    await writeFile(join(folder, LEFTOVER), "version: ");

    expect((await getLayout(UUID))?.content).toBe(layoutYaml("Lab", "o"));
    expect((await listLayouts()).map((l) => [l.id, l.valid])).toEqual([
      [UUID, true],
    ]);

    await saveLayout(layoutYaml("Lab", "n"), UUID);
    expect(await readdir(folder)).toEqual(["lab.rackula.yaml"]);
  });

  it("are removed when a legacy migration is retried", async () => {
    await writeFile(join(testDir, "legacy.yaml"), layoutYaml("Lab", "o"));
    const folder = join(testDir, `Lab-${UUID}`);
    await mkdir(folder);
    await writeFile(join(folder, LEFTOVER), "version: ");

    await saveLayout(MIGRATED_LAYOUT, "legacy");

    expect(await readdir(folder)).toEqual(["lab.rackula.yaml"]);
  });

  it("are removed by the next image save for the same device", async () => {
    await saveLayout(layoutYaml("Lab", "o"), UUID);
    const deviceDir = join(await layoutFolder(), "assets", "server");
    await mkdir(deviceDir, { recursive: true });
    await writeFile(join(deviceDir, "front.png.deadbeef.tmp"), "partial");

    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3,
    ]);
    await saveAsset(UUID, "server", "front", png.buffer, "image/png");

    expect(await readdir(deviceDir)).toEqual(["front.png"]);
    const stored = await getAsset(UUID, "server", "front");
    expect(stored && [...stored.data]).toEqual([...png]);
  });
});

describe("a finished save", () => {
  /** Rename the stored YAML by hand, the way a user might in a file manager. */
  async function renameByHand(to: string): Promise<void> {
    const folder = await layoutFolder();
    await rename(join(folder, "lab.rackula.yaml"), join(folder, to));
  }

  async function addCopies(...names: string[]): Promise<void> {
    for (const name of names) {
      await writeFile(
        join(await layoutFolder(), name),
        layoutYaml("Copy", "c"),
      );
    }
  }

  const COPIES = ["a", "m", "z"].map((name) => `${name}.rackula.yaml`);

  // Each case starts from a saved layout called "Lab". Capitals matter because
  // "Lab.rackula.yaml" and "lab.rackula.yaml" are one file on the default
  // macOS and Windows disks, and two files on Linux.
  const CASES: Array<[string, string, () => Promise<void>]> = [
    ["a plain overwrite", "Lab", async () => {}],
    ["a name change", "New Lab", async () => {}],
    ["a capitals-only name change", "LAB", async () => {}],
    [
      "a file renamed by hand to capitals",
      "Lab",
      () => renameByHand("Lab.rackula.yaml"),
    ],
    [
      "a file renamed by hand to capitals, then a name change",
      "New Lab",
      () => renameByHand("Lab.rackula.yaml"),
    ],
    [
      "a file renamed by hand to capitals, with copies beside it",
      "Lab",
      async () => {
        await renameByHand("Lab.rackula.yaml");
        await addCopies(...COPIES);
      },
    ],
    [
      "a file renamed by hand to another name",
      "Lab",
      () => renameByHand("other.rackula.yaml"),
    ],
    [
      "a file renamed by hand to another name, then a name change",
      "New Lab",
      () => renameByHand("other.rackula.yaml"),
    ],
    ["copies beside it", "Lab", () => addCopies(...COPIES)],
    [
      "a name change with copies beside it",
      "New Lab",
      () => addCopies(...COPIES, "NEW-LAB.rackula.yaml"),
    ],
  ];

  it.each(CASES)(
    "can be read and listed after %s",
    async (_, name, prepare) => {
      await saveLayout(layoutYaml("Lab", "o"), UUID);
      await prepare();

      // Twice, because the second save starts from what the first one left.
      for (const fill of ["n", "m"]) {
        const saved = await saveLayout(layoutYaml(name, fill), UUID);

        const stored = await getLayout(UUID);
        expect(stored?.content).toBe(layoutYaml(name, fill));
        expect(stored?.updatedAt).toBe(saved.updatedAt);
        expect((await listLayouts()).map((l) => [l.id, l.name])).toEqual([
          [UUID, name],
        ]);
      }
    },
  );

  it("never deletes a file under a name Rackula did not give it", async () => {
    await saveLayout(layoutYaml("Lab", "o"), UUID);
    await renameByHand("Lab.rackula.yaml");

    await saveLayout(layoutYaml("Lab", "n"), UUID);

    // On a case-insensitive disk this path is the layout just saved. On Linux
    // it is a separate file, so this also fails there if the save deletes by
    // the name it found in the folder.
    const path = join(await layoutFolder(), "Lab.rackula.yaml");
    expect((await stat(path)).isFile()).toBe(true);
  });

  it("does not overwrite a snapshot whose name differs only in capitals", async () => {
    await saveLayout(layoutYaml("Lab", "o"), UUID);
    const now = spyOn(Date.prototype, "getUTCSeconds").mockReturnValue(7);
    try {
      await saveSnapshot(UUID, layoutYaml("Lab", "first"));
      await renameByHand("Lab.rackula.yaml");
      await saveSnapshot(UUID, layoutYaml("Lab", "second"));
    } finally {
      now.mockRestore();
    }

    const listed = (await listSnapshots(UUID)) ?? [];
    const contents = await Promise.all(
      listed.map(async (s) => await getSnapshot(UUID, s.filename)),
    );
    expect(contents.sort()).toEqual([
      layoutYaml("Lab", "first"),
      layoutYaml("Lab", "second"),
    ]);
  });
});

describe("snapshots folder", () => {
  it("neither lists nor counts files that are not snapshots, and clears leftovers", async () => {
    await saveLayout(layoutYaml("Lab", "o"), UUID);
    const first = await saveSnapshot(UUID, layoutYaml("Lab", "first"));
    const dir = join(await layoutFolder(), "snapshots");
    const leftover = join(dir, `${first!.filename}.deadbeef.tmp`);
    await writeFile(leftover, "version: ");
    for (let i = 0; i < 5; i += 1) {
      await writeFile(join(dir, `._lab~20990101-00000${i}.yaml`), "sidecar");
    }

    const listed = await listSnapshots(UUID);
    expect(listed?.map((s) => s.filename)).toEqual([first!.filename]);

    await saveSnapshot(UUID, layoutYaml("Lab", "second"));
    expect(await getSnapshot(UUID, first!.filename)).toBe(
      layoutYaml("Lab", "first"),
    );
    expect(await readdir(dir)).not.toContain(`${first!.filename}.deadbeef.tmp`);
  });

  it("keeps a snapshot inside its folder while writing it", async () => {
    await saveLayout(layoutYaml("Lab", "o"), UUID);
    const folder = await layoutFolder();

    const tempFiles: string[] = [];
    await withSync(
      async (stats) => {
        if (!stats.isFile()) return;
        const files = await filesUnder(folder);
        tempFiles.push(...files.filter((f) => f.endsWith(".tmp")));
      },
      async () => {
        await saveSnapshot(UUID, layoutYaml("Lab", "s"));
      },
    );

    expect(tempFiles.map((f) => dirname(f))).toEqual(["snapshots"]);
  });
});

describe.skipIf(process.platform === "win32")("directory flush", () => {
  it("does not overwrite the layout when its snapshot cannot be flushed", async () => {
    await saveLayout(layoutYaml("Lab", "o"), UUID);

    for (const code of ["EIO", "EACCES", "EPERM"]) {
      await withDirectorySync(failWith(code), async () => {
        await expect(
          saveLayout(layoutYaml("Lab", "n"), UUID, STALE_ECHO),
        ).rejects.toThrow(code);
      });
      expect((await getLayout(UUID))?.content).toBe(layoutYaml("Lab", "o"));
    }
  });

  it("still saves where directories cannot be flushed", async () => {
    await withDirectorySync(failWith("EINVAL"), async () => {
      await saveLayout(layoutYaml("Lab", "n"), UUID);
    });

    expect((await getLayout(UUID))?.content).toBe(layoutYaml("Lab", "n"));
  });

  it("does not overwrite the layout when the snapshots folder cannot be flushed", async () => {
    await saveLayout(layoutYaml("Lab", "o"), UUID);
    await saveSnapshot(UUID, layoutYaml("Lab", "s"));
    const snapshotsDir = await stat(join(await layoutFolder(), "snapshots"));

    await withDirectorySync(failWith("EIO", snapshotsDir.ino), async () => {
      await expect(
        saveLayout(layoutYaml("Lab", "n"), UUID, STALE_ECHO),
      ).rejects.toThrow("EIO");
    });

    expect((await getLayout(UUID))?.content).toBe(layoutYaml("Lab", "o"));
  });

  it("flushes the data folder again when a save is retried", async () => {
    const dataDir = (await stat(testDir)).ino;
    // The first name creates the layout folder and the second renames it.
    for (const name of ["Lab", "New Lab"]) {
      await withDirectorySync(failWith("EIO", dataDir), async () => {
        await expect(saveLayout(layoutYaml(name, "o"), UUID)).rejects.toThrow(
          "EIO",
        );
      });

      const flushed = new Set<number>();
      await withDirectorySync(
        (inode) => flushed.add(inode),
        async () => {
          await saveLayout(layoutYaml(name, "o"), UUID);
        },
      );
      expect(flushed.has(dataDir)).toBe(true);
    }
  });

  it("stores a snapshot once when it is retried after its flush failed", async () => {
    await saveLayout(layoutYaml("Lab", "o"), UUID);
    await saveSnapshot(UUID, layoutYaml("Lab", "first"));
    const snapshotsDir = await stat(join(await layoutFolder(), "snapshots"));
    const contents = async () => {
      const listed = (await listSnapshots(UUID)) ?? [];
      return await Promise.all(
        listed.map(async (s) => await getSnapshot(UUID, s.filename)),
      );
    };

    for (const save of [
      () => saveSnapshot(UUID, layoutYaml("Lab", "second")),
      () => saveLayout(layoutYaml("Lab", "n"), UUID, STALE_ECHO),
    ]) {
      await withDirectorySync(failWith("EIO", snapshotsDir.ino), async () => {
        await expect(save()).rejects.toThrow("EIO");
      });
      await save();
    }

    expect((await contents()).sort()).toEqual(
      ["first", "second", "o"].map((fill) => layoutYaml("Lab", fill)).sort(),
    );
  });

  it("keeps the old or new layout when a name change fails beside a copy with the new name", async () => {
    const { updatedAt } = await saveLayout(layoutYaml("Lab", "o"), UUID);
    const dataDir = (await stat(testDir)).ino;
    await writeFile(
      join(await layoutFolder(), "new-lab.rackula.yaml"),
      layoutYaml("Copy", "c"),
    );
    const renamed = layoutYaml("New Lab", "n");

    await withDirectorySync(failWith("EIO", dataDir), async () => {
      await expect(saveLayout(renamed, UUID, updatedAt)).rejects.toThrow("EIO");
    });
    expect([layoutYaml("Lab", "o"), renamed]).toContain(
      (await getLayout(UUID))?.content ?? "",
    );

    await saveLayout(renamed, UUID, updatedAt);
    expect((await getLayout(UUID))?.content).toBe(renamed);
    expect(await listSnapshots(UUID)).toEqual([]);
  });

  it("keeps images an earlier migration attempt already moved", async () => {
    await writeFile(join(testDir, "legacy.yaml"), layoutYaml("Lab", "o"));
    const image = join(testDir, `Lab-${UUID}`, "assets", "server", "front.png");
    await mkdir(dirname(image), { recursive: true });
    await writeFile(image, "image");
    const dataDir = (await stat(testDir)).ino;

    await withDirectorySync(failWith("EIO", dataDir), async () => {
      await expect(saveLayout(MIGRATED_LAYOUT, "legacy")).rejects.toThrow(
        "EIO",
      );
    });

    expect(await readFile(image, "utf-8")).toBe("image");
    expect(await readFile(join(testDir, "legacy.yaml"), "utf-8")).toBe(
      layoutYaml("Lab", "o"),
    );
  });

  it("keeps the snapshot limit when a save is retried after its flush failed", async () => {
    await saveLayout(layoutYaml("Lab", "o"), UUID);
    for (const fill of ["a", "b", "c", "d", "e"]) {
      await saveSnapshot(UUID, layoutYaml("Lab", fill));
    }
    const before = (await listSnapshots(UUID))?.length;
    const snapshotsDir = await stat(join(await layoutFolder(), "snapshots"));

    await withDirectorySync(failWith("EIO", snapshotsDir.ino), async () => {
      await expect(saveSnapshot(UUID, layoutYaml("Lab", "f"))).rejects.toThrow(
        "EIO",
      );
    });
    await saveSnapshot(UUID, layoutYaml("Lab", "f"));

    expect((await listSnapshots(UUID))?.length).toBe(before);
  });

  it("does not snapshot its own copy when a save is retried after the final flush failed", async () => {
    const { updatedAt } = await saveLayout(layoutYaml("Lab", "o"), UUID);
    const folder = await stat(await layoutFolder());

    await withDirectorySync(failWith("EIO", folder.ino), async () => {
      await expect(
        saveLayout(layoutYaml("Lab", "n"), UUID, updatedAt),
      ).rejects.toThrow("EIO");
    });
    await saveLayout(layoutYaml("Lab", "n"), UUID, updatedAt);

    expect((await getLayout(UUID))?.content).toBe(layoutYaml("Lab", "n"));
    expect(await listSnapshots(UUID)).toEqual([]);
  });
});

describe("other files beside the layout", () => {
  // Which file a directory listing returns first varies by filesystem, so each
  // case runs over several names to cover both orders.
  const NAMES = ["a", "b", "c", "d", "e", "f", "g", "h"];

  it("ignores the ._ sidecars macOS writes on exFAT and network drives", async () => {
    for (const [i, name] of NAMES.entries()) {
      const uuid = UUID.slice(0, -1) + i;
      await saveLayout(layoutYaml(name, "o"), uuid);
      const folder = await findFolderByUuid(uuid);
      const sidecar = join(folder!, `._${name}.rackula.yaml`);
      await writeFile(sidecar, "\0sidecar");

      expect((await getLayout(uuid))?.content).toBe(layoutYaml(name, "o"));
      await saveLayout(layoutYaml(name, "n"), uuid);
      expect((await getLayout(uuid))?.content).toBe(layoutYaml(name, "n"));
      expect(await readFile(sidecar, "utf-8")).toBe("\0sidecar");
    }
  });

  it("saves and reads the layout, not the hand-made copies beside it", async () => {
    await saveLayout(layoutYaml("Lab", "o"), UUID);
    for (const name of NAMES) {
      await writeFile(join(await layoutFolder(), `${name}.rackula.yaml`), name);
    }

    // Overwrite with a snapshot, then change the layout's name.
    await saveLayout(layoutYaml("Lab", "n"), UUID, STALE_ECHO);
    expect((await getLayout(UUID))?.content).toBe(layoutYaml("Lab", "n"));
    const [snapshot] = (await listSnapshots(UUID)) ?? [];
    expect(await getSnapshot(UUID, snapshot?.filename ?? "")).toBe(
      layoutYaml("Lab", "o"),
    );

    await saveLayout(layoutYaml("New Lab", "r"), UUID);
    expect((await getLayout(UUID))?.content).toBe(layoutYaml("New Lab", "r"));
    expect((await listLayouts()).map((l) => l.name)).toEqual(["New Lab"]);

    const folder = await layoutFolder();
    for (const name of NAMES) {
      expect(
        await readFile(join(folder, `${name}.rackula.yaml`), "utf-8"),
      ).toBe(name);
    }
    expect(await readdir(folder)).not.toContain("lab.rackula.yaml");
  });
});

describe("concurrent access", () => {
  it("never exposes a partial layout to a reader during overwrites", async () => {
    const a = layoutYaml("Lab", "a", LARGE);
    const b = layoutYaml("Lab", "b", LARGE);
    await saveLayout(a, UUID);
    const path = join(await layoutFolder(), "lab.rackula.yaml");

    let saving = true;
    const saves = (async () => {
      for (let i = 0; i < 10; i += 1) {
        await saveLayout(i % 2 === 0 ? b : a, UUID);
      }
    })().finally(() => {
      saving = false;
    });

    let partialReads = 0;
    while (saving) {
      const content = await readFile(path, "utf-8");
      if (content !== a && content !== b) partialReads += 1;
    }
    await saves;

    expect(partialReads).toBe(0);
  });

  it("keeps every snapshot uploaded in the same second", async () => {
    await saveLayout(layoutYaml("Lab", "o"), UUID);
    const uploads = ["a", "b", "c", "d"].map((f) => layoutYaml("Lab", f));

    const saved = await Promise.all(
      uploads.map((content) => saveSnapshot(UUID, content)),
    );

    const contents = await Promise.all(
      saved.map((s) => getSnapshot(UUID, s?.filename ?? "")),
    );
    expect(contents).toEqual(uploads);
    expect(
      (await filesUnder(await layoutFolder())).filter((f) =>
        f.endsWith(".tmp"),
      ),
    ).toEqual([]);
  });
});

describe.skipIf(process.platform === "win32")("file mode", () => {
  it("keeps the mode of the file it replaces", async () => {
    await saveLayout(layoutYaml("Lab", "o"), UUID);
    const path = join(await layoutFolder(), "lab.rackula.yaml");
    await chmod(path, 0o660);

    await saveLayout(layoutYaml("Lab", "n"), UUID);
    expect((await stat(path)).mode & 0o777).toBe(0o660);

    await saveLayout(layoutYaml("New Lab", "n"), UUID);
    const renamed = join(await layoutFolder(), "new-lab.rackula.yaml");
    expect((await stat(renamed)).mode & 0o777).toBe(0o660);
  });

  // Root may write to any file, so there is nothing to refuse.
  it.skipIf(process.getuid?.() === 0)(
    "refuses to replace a read-only layout",
    async () => {
      await saveLayout(layoutYaml("Lab", "o"), UUID);
      await chmod(join(await layoutFolder(), "lab.rackula.yaml"), 0o444);

      await expect(
        saveLayout(layoutYaml("Lab", "n"), UUID, STALE_ECHO),
      ).rejects.toThrow("EACCES");

      expect((await getLayout(UUID))?.content).toBe(layoutYaml("Lab", "o"));
      expect(await listSnapshots(UUID)).toEqual([]);
    },
  );

  it.skipIf(process.getuid?.() === 0)(
    "refuses to replace a read-only copy that has the layout's new name",
    async () => {
      await saveLayout(layoutYaml("Lab", "o"), UUID);
      const copy = join(await layoutFolder(), "new-lab.rackula.yaml");
      await writeFile(copy, "copy");
      await chmod(copy, 0o444);

      await expect(
        saveLayout(layoutYaml("New Lab", "n"), UUID),
      ).rejects.toThrow("EACCES");

      expect((await getLayout(UUID))?.content).toBe(layoutYaml("Lab", "o"));
      expect(await readFile(copy, "utf-8")).toBe("copy");
    },
  );

  it.skipIf(process.getuid?.() === 0)(
    "saves when an older snapshot cannot be read",
    async () => {
      await saveLayout(layoutYaml("Lab", "o"), UUID);
      const older = await saveSnapshot(UUID, layoutYaml("Lab", "s"));
      const snapshots = join(await layoutFolder(), "snapshots");
      await chmod(join(snapshots, older!.filename), 0o000);

      await saveLayout(layoutYaml("Lab", "n"), UUID, STALE_ECHO);

      expect((await getLayout(UUID))?.content).toBe(layoutYaml("Lab", "n"));
    },
  );

  describe("when the owner cannot be kept", () => {
    /**
     * Save over a layout with `mode` that belongs to another group, refusing
     * the first `chowns` ownership changes and, if asked, every mode change.
     */
    async function saveRefusing(
      mode: number,
      refuse: { chowns: number; chmod?: boolean },
    ) {
      await saveLayout(layoutYaml("Lab", "o"), UUID);
      const path = join(await layoutFolder(), "lab.rackula.yaml");
      const layout = await open(path, "r");
      const { uid, gid } = await layout.stat();
      const otherGroup = process.getgroups!().find((group) => group !== gid)!;
      await layout.chown(uid, otherGroup);
      await layout.chmod(mode);
      const proto = Object.getPrototypeOf(layout) as typeof layout;
      await layout.close();

      const refused = Object.assign(new Error("EPERM"), { code: "EPERM" });
      const chownSpy = spyOn(proto, "chown");
      for (let i = 0; i < refuse.chowns; i += 1) {
        chownSpy.mockRejectedValueOnce(refused);
      }
      const chmodSpy = spyOn(proto, "chmod");
      if (refuse.chmod) chmodSpy.mockRejectedValue(refused);
      try {
        await saveLayout(layoutYaml("Lab", "n"), UUID);
      } finally {
        chownSpy.mockRestore();
        chmodSpy.mockRestore();
      }
      const saved = await stat(path);
      return { mode: saved.mode & 0o777, gid: saved.gid, otherGroup };
    }

    const hasOtherGroup = (process.getgroups?.().length ?? 0) > 1;

    it.skipIf(!hasOtherGroup)("still keeps the group", async () => {
      const saved = await saveRefusing(0o664, { chowns: 1 });
      expect(saved.gid).toBe(saved.otherGroup);
      expect(saved.mode).toBe(0o664);
    });

    it.skipIf(!hasOtherGroup)(
      "gives a different group no more access than everyone else",
      async () => {
        expect((await saveRefusing(0o664, { chowns: 2 })).mode).toBe(0o644);
        expect((await saveRefusing(0o604, { chowns: 2 })).mode).toBe(0o604);
      },
    );

    it.skipIf(!hasOtherGroup)(
      "gives a different group no access even when chmod is refused too",
      async () => {
        const saved = await saveRefusing(0o660, { chowns: 2, chmod: true });
        expect(saved.mode).toBe(0o600);
      },
    );
  });

  it("still saves when the filesystem refuses chmod", async () => {
    // Mounts with a fixed owner (CIFS, exFAT, NTFS with uid=) report new files
    // as owned by someone else, so chmod fails with EPERM.
    await saveLayout(layoutYaml("Lab", "o"), UUID);
    const path = join(await layoutFolder(), "lab.rackula.yaml");
    await chmod(path, 0o666);

    const probe = await open(path, "r");
    const refusedChmod = spyOn(
      Object.getPrototypeOf(probe) as typeof probe,
      "chmod",
    ).mockRejectedValue(
      Object.assign(new Error("operation not permitted"), { code: "EPERM" }),
    );
    await probe.close();
    // This umask strips bits from 0666, so the save has to try chmod.
    const previousUmask = process.umask(0o022);
    try {
      await saveLayout(layoutYaml("Lab", "n"), UUID);
      expect(refusedChmod).toHaveBeenCalled();
    } finally {
      process.umask(previousUmask);
      refusedChmod.mockRestore();
    }

    expect((await getLayout(UUID))?.content).toBe(layoutYaml("Lab", "n"));
  });

  it("never exposes a private layout through its temp file", async () => {
    await saveLayout(layoutYaml("Lab", "o", LARGE), UUID);
    const folder = await layoutFolder();
    await chmod(join(folder, "lab.rackula.yaml"), 0o600);

    let saving = true;
    const saves = (async () => {
      for (let i = 0; i < 10; i += 1) {
        await saveLayout(layoutYaml("Lab", "n", LARGE), UUID);
      }
    })().finally(() => {
      saving = false;
    });

    const exposed = new Set<string>();
    while (saving) {
      for (const name of await readdir(folder)) {
        const stats = await stat(join(folder, name)).catch(() => null);
        if (stats && (stats.mode & 0o077) !== 0) exposed.add(name);
      }
    }
    await saves;

    expect([...exposed]).toEqual([]);
  });
});
