import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createDesktopApi } from "./api";

// An API whose data folder disappears while it is writing.
vi.mock("../../api/src/app", () => ({
  createApp: async () => ({
    fetch: async (req: Request) => {
      await req.text();
      await rm(process.env.DATA_DIR!, { recursive: true });
      return new Response(null, { status: 201 });
    },
  }),
}));

it("does not report a save as successful if the folder disappeared during it", async () => {
  const originalDataDir = process.env.DATA_DIR;
  const folder = await mkdtemp(join(tmpdir(), "rackula-desktop-test-"));
  try {
    const api = await createDesktopApi(folder);
    const response = await api.fetch(
      new Request("rackula://app/api/layouts/a", {
        method: "PUT",
        body: "name: Test",
      }),
    );
    expect(response.status).toBe(503);
  } finally {
    if (originalDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = originalDataDir;
    await rm(folder, { recursive: true, force: true });
  }
});
