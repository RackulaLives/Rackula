import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const workerStub = (file: string) =>
  fileURLToPath(new URL(`../api/src/worker/${file}`, import.meta.url));

export default defineConfig({
  resolve: {
    // Same stubs as api/wrangler.jsonc, minus the filesystem driver.
    // Importing the real @hono/bun on Node throws "Bun is not defined".
    alias: {
      "@node-rs/argon2": workerStub("argon2-stub.ts"),
      pino: workerStub("pino-stub.ts"),
      "@hono/bun": workerStub("hono-bun-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // The API logs every request; show logs only for failing tests.
    silent: "passed-only",
  },
});
