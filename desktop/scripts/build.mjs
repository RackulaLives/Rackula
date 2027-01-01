/**
 * Build the desktop app: bundle the main process and the API into
 * dist/main.mjs, and copy the web build into app/spa. Run `npm run build` at
 * the repo root first.
 */
import { existsSync } from "node:fs";
import { cp, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const fromDesktop = (path) =>
  fileURLToPath(new URL(`../${path}`, import.meta.url));

const webBuild = fromDesktop("../dist");
const spaDir = fromDesktop("app/spa");

if (!existsSync(fromDesktop("../dist/index.html"))) {
  console.error("No web build found. Run `npm run build` at the repo root.");
  process.exit(1);
}

await rm(fromDesktop("dist"), { recursive: true, force: true });
await build({
  entryPoints: [fromDesktop("src/main.ts")],
  outfile: fromDesktop("dist/main.mjs"),
  platform: "node",
  format: "esm",
  bundle: true,
  external: ["electron"],
  // Same stubs as api/wrangler.jsonc, minus the filesystem driver.
  alias: {
    "@node-rs/argon2": fromDesktop("../api/src/worker/argon2-stub.ts"),
    pino: fromDesktop("../api/src/worker/pino-stub.ts"),
    "@hono/bun": fromDesktop("../api/src/worker/hono-bun-stub.ts"),
  },
  // electron-updater's CommonJS dependencies call require() at launch.
  banner: {
    js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);',
  },
  logLevel: "info",
});

await rm(spaDir, { recursive: true, force: true });
await cp(webBuild, spaDir, { recursive: true });
await writeFile(
  fromDesktop("app/spa/config.js"),
  'window.__RACKULA_CONFIG__ = { storage: "server", shareBaseUrl: "https://count.racku.la/" };\n',
);
