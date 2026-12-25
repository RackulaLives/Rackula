import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readSettings, writeSettings } from "./settings";

const defaults = { dataDir: "/default/Rackula" };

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
  it("returns defaults when the file is missing", async () => {
    expect(await readSettings(file, defaults)).toEqual(defaults);
  });

  it("returns defaults when the file is corrupt", async () => {
    await writeFile(file, "{not json");

    expect(await readSettings(file, defaults)).toEqual(defaults);
  });

  it.each(['{"dataDir":42}', "{}", "null"])(
    "returns defaults when dataDir is not a string: %s",
    async (contents) => {
      await writeFile(file, contents);

      expect(await readSettings(file, defaults)).toEqual(defaults);
    },
  );

  it("round-trips written settings", async () => {
    await writeSettings(file, { dataDir: "/first" });
    await writeSettings(file, { dataDir: "/second" });

    expect(await readSettings(file, defaults)).toEqual({ dataDir: "/second" });
    expect(await readdir(root)).toEqual(["settings.json"]);
  });
});
