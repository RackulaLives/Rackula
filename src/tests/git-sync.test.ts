/**
 * Git sync (#627): saving to and loading from GitHub, exercised through the
 * same commands and dialogs the user drives, against an in-memory GitHub.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/svelte";
import GitSyncDialogs from "$lib/components/GitSyncDialogs.svelte";
import { dialogStore } from "$lib/stores/dialogs.svelte";
import { getLayoutStore, resetLayoutStore } from "$lib/stores/layout.svelte";
import { getToastStore, resetToastStore } from "$lib/stores/toast.svelte";
import { loadFromGit, saveToGit } from "$lib/git-sync/sync.svelte";
import {
  parsePath,
  parseRepo,
  saveGitSettings,
  saveGitToken,
} from "$lib/git-sync/settings";
import { downloadBlob } from "$lib/utils/export";
import { createTestLayout, createTestRack } from "./factories";

vi.mock("$lib/utils/export", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/utils/export")>()),
  downloadBlob: vi.fn(),
}));

const TOKEN = "github_pat_test";
const LAYOUT_ID = "550e8400-e29b-41d4-a716-446655440000";

const toBase64 = (text: string) => Buffer.from(text, "utf8").toString("base64");
const json = (status: number, body: unknown, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });

/** GitHub's contents API for one file, including its sha checks on write. */
function createFakeGitHub() {
  let version = 0;
  const github = {
    file: null as { content: string; sha: string } | null,
    /** Serve content through the blobs API, as GitHub does over 1 MB. */
    large: false,
    /** Answer every request with this instead. */
    failure: null as (() => Response | Promise<Response>) | null,
    /** Runs just before a write is applied, to simulate a race. */
    beforeWrite: null as (() => void) | null,
    /** Someone else commits to the file. */
    commit(content: string) {
      github.file = { content, sha: `sha-${++version}` };
    },
    async fetch(url: string, init: RequestInit) {
      if (github.failure) return github.failure();
      if (new Headers(init.headers).get("Authorization") !== `Bearer ${TOKEN}`)
        return json(401, { message: "Bad credentials" });

      if (init.method === "PUT") {
        github.beforeWrite?.();
        github.beforeWrite = null;
        const body = JSON.parse(String(init.body));
        if (github.file && body.sha !== github.file.sha)
          return json(409, { message: "sha does not match" });
        github.commit(Buffer.from(body.content, "base64").toString("utf8"));
        return json(200, { content: { sha: github.file!.sha } });
      }
      if (!github.file) return json(404, { message: "Not Found" });
      const { content, sha } = github.file;
      if (url.endsWith(`/git/blobs/${sha}`))
        return json(200, { content: toBase64(content) });
      return json(200, {
        type: "file",
        sha,
        encoding: github.large ? "none" : "base64",
        content: github.large ? "" : toBase64(content),
      });
    },
  };
  return github;
}

describe("git sync", () => {
  let github: ReturnType<typeof createFakeGitHub>;
  const layoutStore = getLayoutStore();

  const toastMessages = () => getToastStore().toasts.map((t) => t.message);

  function openLayout(name: string, id = LAYOUT_ID) {
    layoutStore.loadLayout(
      createTestLayout({
        name,
        racks: [createTestRack({ name })],
        metadata: { id, name, schema_version: "1.0" },
      }),
    );
  }

  function editLayout(name: string) {
    layoutStore.updateRack(layoutStore.racks[0]!.id, { name });
    layoutStore.markDirty();
  }

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetLayoutStore();
    resetToastStore();
    dialogStore.close();
    vi.mocked(downloadBlob).mockClear();
    github = createFakeGitHub();
    vi.stubGlobal("fetch", vi.fn(github.fetch));
    saveGitSettings({ repo: "me/homelab", path: "racks/main.yaml" });
    saveGitToken(TOKEN);
    openLayout("Basement");
  });

  afterEach(() => {
    dialogStore.close();
    vi.unstubAllGlobals();
  });

  it("round-trips a layout, including non-ASCII names", async () => {
    openLayout("Kühlraum 機架");
    await saveToGit();
    openLayout("Other", "550e8400-e29b-41d4-a716-446655440001");

    await loadFromGit();

    expect(layoutStore.layout.name).toBe("Kühlraum 機架");
    expect(layoutStore.layout.metadata?.id).toBe(LAYOUT_ID);
  });

  it("loads a file too large for GitHub to inline", async () => {
    await saveToGit();
    github.large = true;
    openLayout("Other");

    await loadFromGit();

    expect(layoutStore.layout.name).toBe("Basement");
  });

  it("counts a save as a backup and saves again without asking", async () => {
    editLayout("First edit");
    await saveToGit();
    expect(layoutStore.changesSinceExport).toBe(0);

    editLayout("Second edit");
    await saveToGit();

    expect(github.file?.content).toContain("Second edit");
    expect(dialogStore.isOpen("gitConflict")).toBe(false);
  });

  it("does not overwrite a file this layout was never synced with", async () => {
    github.commit("someone else's file");

    await saveToGit();

    expect(dialogStore.isOpen("gitConflict")).toBe(true);
    expect(github.file?.content).toBe("someone else's file");
  });

  it("detects a remote change made between the read and the write", async () => {
    await saveToGit();
    editLayout("Mine");
    github.beforeWrite = () => github.commit("theirs");

    await saveToGit();

    expect(dialogStore.isOpen("gitConflict")).toBe(true);
    expect(github.file?.content).toBe("theirs");
  });

  it("overwrites on request and keeps a copy of the remote version", async () => {
    render(GitSyncDialogs);
    await saveToGit();
    editLayout("Mine");
    github.commit("theirs");
    await saveToGit();

    await fireEvent.click(
      await screen.findByRole("button", { name: "Overwrite" }),
    );

    await waitFor(() => expect(github.file?.content).toContain("Mine"));
    const [backup] = vi.mocked(downloadBlob).mock.calls[0]!;
    expect(await backup.text()).toBe("theirs");
  });

  it("asks again when the remote changes after the conflict was shown", async () => {
    render(GitSyncDialogs);
    github.commit("theirs");
    await saveToGit();
    const overwrite = await screen.findByRole("button", { name: "Overwrite" });
    github.commit("theirs, newer");

    await fireEvent.click(overwrite);

    await waitFor(() => expect(dialogStore.isOpen("gitConflict")).toBe(true));
    expect(github.file?.content).toBe("theirs, newer");
  });

  it("confirms before loading over unsaved changes", async () => {
    render(GitSyncDialogs);
    await saveToGit();
    editLayout("Unsaved work");

    await loadFromGit();
    expect(layoutStore.racks[0]?.name).toBe("Unsaved work");

    await fireEvent.click(
      await screen.findByRole("button", { name: "Replace" }),
    );
    await waitFor(() => expect(layoutStore.racks[0]?.name).toBe("Basement"));
  });

  it("keeps the open layout when the remote file is not a layout", async () => {
    github.commit("just: some yaml");

    await loadFromGit();

    expect(layoutStore.layout.name).toBe("Basement");
    expect(getToastStore().toasts.some((t) => t.type === "error")).toBe(true);
  });

  it.each([
    ["a bad token", () => json(401, {}), /rejected the access token/],
    ["missing rights", () => json(403, {}), /not allowed/],
    [
      "rate limiting",
      () => json(403, {}, { "x-ratelimit-remaining": "0" }),
      /limiting requests/,
    ],
    [
      "a network failure",
      () => Promise.reject(new TypeError("Failed to fetch")),
      /Could not reach GitHub/,
    ],
    ["a missing file on load", () => json(404, {}), /was not found/],
  ])("explains %s", async (_name, failure, message) => {
    github.failure = failure;

    await loadFromGit();

    expect(toastMessages()).toContainEqual(expect.stringMatching(message));
  });

  it("asks for settings first, then finishes the save", async () => {
    localStorage.clear();
    sessionStorage.clear();
    render(GitSyncDialogs);
    await saveToGit();

    await fireEvent.input(await screen.findByLabelText("Repository"), {
      target: { value: "https://github.com/me/homelab" },
    });
    await fireEvent.input(screen.getByLabelText("Access token"), {
      target: { value: TOKEN },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Save to Git" }));

    await waitFor(() => expect(github.file?.content).toContain("Basement"));
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN);
  });

  it("stops using a forgotten token", async () => {
    render(GitSyncDialogs);
    dialogStore.open("gitSettings");
    await fireEvent.click(
      await screen.findByRole("button", { name: "Forget token" }),
    );
    dialogStore.close();

    await saveToGit();

    expect(dialogStore.isOpen("gitSettings")).toBe(true);
    expect(github.file).toBeNull();
  });
});

describe("git settings input", () => {
  it.each([
    ["me/homelab", "me/homelab"],
    [" https://github.com/me/home.lab.git ", "me/home.lab"],
    ["homelab", null],
    ["me/..", null],
    ["https://evil.example/me/homelab", null],
    ["me/homelab?ref=x", null],
  ])("reads repository %s as %s", (input, expected) => {
    expect(parseRepo(input)).toBe(expected);
  });

  it.each([
    ["/racks/main.yaml", "racks/main.yaml"],
    ["main.yml", "main.yml"],
    ["../other/main.yaml", null],
    ["racks//main.yaml", null],
    ["README.md", null],
  ])("reads file path %s as %s", (input, expected) => {
    expect(parsePath(input)).toBe(expected);
  });
});
