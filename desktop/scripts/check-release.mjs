/**
 * Check a folder built by electron-builder before it is published:
 *   node scripts/check-release.mjs release
 *
 * The app only logs updater errors, so a manifest that does not match its
 * files, or an app that looks for updates in the wrong place, would otherwise
 * go unnoticed.
 */
import { createHash } from "node:crypto";
import { existsSync, globSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { load } from "js-yaml";

const UPDATE_REPO = "RackulaLives/rackula-desktop";

const [releaseDir] = process.argv.slice(2);
if (!releaseDir) {
  console.error("Usage: node scripts/check-release.mjs <release folder>");
  process.exit(1);
}

const problems = [];
const readYaml = (file) => load(readFileSync(file, "utf8")) ?? {};

/** GitHub renames uploads with spaces, and a slash cannot be in a name. */
function checkName(name) {
  if (/[\s/\\]/.test(name)) {
    problems.push(`${name}: name contains a space or slash`);
  }
}

function checkManifest(manifestName) {
  const manifest = readYaml(path.join(releaseDir, manifestName));
  const files = manifest.files ?? [];
  if (files.length === 0) problems.push(`${manifestName}: lists no files`);

  for (const { url, size, sha512 } of files) {
    checkName(url);
    const file = path.join(releaseDir, url);
    if (!existsSync(file)) {
      problems.push(`${url}: missing, but listed in ${manifestName}`);
      continue;
    }
    const content = readFileSync(file);
    if (content.length !== size) {
      problems.push(
        `${url}: size is ${content.length}, but ${manifestName} says ${size}`,
      );
    }
    if (createHash("sha512").update(content).digest("base64") !== sha512) {
      problems.push(`${url}: sha512 does not match ${manifestName}`);
    }
    console.log(`Checked ${url} (${manifestName})`);
  }

  // electron-builder repeats the main file at the top level.
  if (
    manifest.path !== undefined &&
    !files.some(
      ({ url, sha512 }) => url === manifest.path && sha512 === manifest.sha512,
    )
  ) {
    problems.push(
      `${manifest.path}: "path" in ${manifestName}, but missing from its "files" or listed with another sha512`,
    );
  }
}

function checkUpdateConfig(resourcesDir) {
  const name = path.join(resourcesDir, "app-update.yml");
  const file = path.join(releaseDir, name);
  if (!existsSync(file)) {
    problems.push(`${name}: missing, so the app cannot find updates`);
    return;
  }
  const { provider, owner, repo } = readYaml(file);
  if (provider !== "github" || `${owner}/${repo}` !== UPDATE_REPO) {
    problems.push(
      `${name}: points to ${provider} ${owner}/${repo}, not github ${UPDATE_REPO}`,
    );
  }
  console.log(`Checked ${name}`);
}

const topLevelFiles = readdirSync(releaseDir, { withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => entry.name);
topLevelFiles.forEach(checkName);

const manifests = topLevelFiles.filter((name) => /^latest.*\.yml$/.test(name));
if (manifests.length === 0) problems.push("latest*.yml: no manifest found");
manifests.forEach(checkManifest);

const resourcesDirs = globSync(
  ["*-unpacked/resources", "mac*/*.app/Contents/Resources"],
  { cwd: releaseDir },
);
if (resourcesDirs.length === 0) {
  problems.push("app-update.yml: no packaged app found");
}
resourcesDirs.forEach(checkUpdateConfig);

for (const problem of new Set(problems)) console.error(problem);
if (problems.length > 0) process.exit(1);
