import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(
  new URL("../scripts/check-release.mjs", import.meta.url),
);
const INSTALLER = "Rackula-26.12.3-x64.exe";
const UPDATE_CONFIG = "win-unpacked/resources/app-update.yml";

let releaseDir: string;

beforeEach(async () => {
  releaseDir = await mkdtemp(path.join(tmpdir(), "rackula-check-release-"));
  await write(INSTALLER, "installer");
  await write("latest.yml", manifest(INSTALLER, "installer"));
  await write(UPDATE_CONFIG, updateConfig("rackula-desktop"));
});

afterEach(async () => {
  await rm(releaseDir, { recursive: true, force: true });
});

async function write(file: string, content: string): Promise<void> {
  const target = path.join(releaseDir, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content);
}

/** An update manifest like electron-builder's, for a file with this content. */
function manifest(name: string, content: string): string {
  const sha512 = createHash("sha512").update(content).digest("base64");
  return [
    "version: 26.12.3",
    "files:",
    `  - url: ${name}`,
    `    sha512: ${sha512}`,
    `    size: ${content.length}`,
    `path: ${name}`,
    `sha512: ${sha512}`,
  ].join("\n");
}

function updateConfig(repo: string): string {
  return `owner: RackulaLives\nrepo: ${repo}\nprovider: github\n`;
}

function check(): { status: number | null; output: string } {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [SCRIPT, releaseDir],
    { encoding: "utf8" },
  );
  return { status, output: stdout + stderr };
}

function expectFailure(...messages: string[]): void {
  const { status, output } = check();
  expect(status).toBe(1);
  for (const message of messages) expect(output).toContain(message);
}

describe("check-release", () => {
  it("passes when every manifest matches the files beside it", async () => {
    await write("Rackula-26.12.3-amd64.deb", "deb");
    await write(
      "latest-linux.yml",
      manifest("Rackula-26.12.3-amd64.deb", "deb"),
    );

    const { status, output } = check();

    expect(output).toContain(INSTALLER);
    expect(status).toBe(0);
  });

  it("fails when a listed file is missing", async () => {
    await rm(path.join(releaseDir, INSTALLER));
    expectFailure(INSTALLER, "missing");
  });

  it("fails when a file has a different size", async () => {
    await write(INSTALLER, "installer, but longer");
    expectFailure(INSTALLER, "size");
  });

  it("fails when a file has different content of the same size", async () => {
    await write(INSTALLER, "INSTALLER");
    expectFailure(INSTALLER, "sha512");
  });

  it("checks the file named at the top level of a manifest", async () => {
    const [current] = manifest(INSTALLER, "installer").split("\npath:");
    await write("latest.yml", `${current}\npath: old.exe\nsha512: abc\n`);
    expectFailure("old.exe", "missing");
  });

  it.each(["Rackula Setup.exe", "@rackula/desktop.exe"])(
    "fails when an asset is named %j",
    async (name) => {
      await write(name, "installer");
      await write("latest.yml", manifest(`"${name}"`, "installer"));
      expectFailure(name, "space or slash");
    },
  );

  it("fails when a file missing from the manifests has a space", async () => {
    await write("Rackula Setup.exe.blockmap", "blockmap");
    expectFailure("Rackula Setup.exe.blockmap", "space or slash");
  });

  it("fails when there is no manifest", async () => {
    await rm(path.join(releaseDir, "latest.yml"));
    expectFailure("latest*.yml");
  });

  it("fails when a manifest lists no files", async () => {
    await write("latest.yml", "version: 26.12.3\n");
    expectFailure("latest.yml");
  });

  it("fails when the packaged app has no app-update.yml", async () => {
    await rm(path.join(releaseDir, UPDATE_CONFIG));
    expectFailure("app-update.yml");
  });

  it("fails when app-update.yml points to another repo", async () => {
    await write(UPDATE_CONFIG, updateConfig("Rackula"));
    expectFailure("app-update.yml", "RackulaLives/rackula-desktop");
  });

  it("finds app-update.yml inside a macOS app", async () => {
    await rm(path.join(releaseDir, "win-unpacked"), { recursive: true });
    await write(
      "mac-universal/Rackula.app/Contents/Resources/app-update.yml",
      updateConfig("rackula-desktop"),
    );
    expect(check().status).toBe(0);
  });
});
