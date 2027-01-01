import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readSettings, writeSettings } from "./settings";

let root: string;
let file: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "rackula-settings-test-"));
  file = join(root, "settings.json");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("settings", () => {
  it("returns null when the file is missing", async () => {
    expect(await readSettings(file)).toBeNull();
  });

  it("returns null when the file is corrupt", async () => {
    await writeFile(file, "{not json");

    expect(await readSettings(file)).toBeNull();
  });

  it.each(['{"dataDir":42}', '{"dataDir":""}', "{}", "null"])(
    "returns null when dataDir is not a usable string: %s",
    async (contents) => {
      await writeFile(file, contents);

      expect(await readSettings(file)).toBeNull();
    },
  );

  it("round-trips written settings", async () => {
    await writeSettings(file, { dataDir: "/first" });
    await writeSettings(file, { dataDir: "/second" });

    expect(await readSettings(file)).toEqual({ dataDir: "/second" });
    expect(await readdir(root)).toEqual(["settings.json"]);
  });
});
