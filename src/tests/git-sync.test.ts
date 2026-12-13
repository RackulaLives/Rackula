/**
 * Git sync (#627): saving to and loading from a git host, exercised through the
 * same commands and dialogs the user drives, against in-memory servers.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/svelte";
import GitSyncDialogs from "$lib/components/GitSyncDialogs.svelte";
import { dialogStore } from "$lib/stores/dialogs.svelte";
import { getLayoutStore, resetLayoutStore } from "$lib/stores/layout.svelte";
import { getToastStore, resetToastStore } from "$lib/stores/toast.svelte";
import { getUIStore, resetUIStore } from "$lib/stores/ui.svelte";
import {
  getWorkspaceStore,
  resetWorkspaceStore,
} from "$lib/stores/workspace.svelte";
import { loadFromFile } from "$lib/storage";
import {
  loadFromGit,
  openGitSettings,
  saveToGit,
} from "$lib/git-sync/sync.svelte";
import {
  parseBaseUrl,
  parsePath,
  parseRepo,
  saveGitSettings,
  saveGitToken,
  type GitSyncSettings,
} from "$lib/git-sync/settings";
import { isServerAllowed } from "$lib/git-sync/platforms";
import { downloadBlob } from "$lib/utils/export";
import { createTestLayout, createTestRack } from "./factories";

vi.mock("$lib/utils/export", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/utils/export")>()),
  downloadBlob: vi.fn(),
}));

const TOKEN = "github_pat_test";
const LAYOUT_ID = "550e8400-e29b-41d4-a716-446655440000";
const GITHUB: GitSyncSettings = {
  platform: "github",
  baseUrl: "https://github.com",
  repo: "me/homelab",
  path: "racks/main.yaml",
};

const toBase64 = (text: string) => Buffer.from(text, "utf8").toString("base64");
const json = (status: number, body: unknown, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });

interface RemoteState {
  file: { content: string; sha: string } | null;
  commit(content: string): void;
  beforeWrite: (() => void) | null;
}

function createRemoteState(): RemoteState {
  let version = 0;
  const state: RemoteState = {
    file: null,
    commit(content) {
      state.file = { content, sha: `sha-${++version}` };
    },
    beforeWrite: null,
  };
  return state;
}

/** Forgejo and Gitea: POST creates, PUT updates, under /api/v1. */
function createFakeForgejo() {
  const state = createRemoteState();
  const url =
    "https://git.homelab.example/api/v1/repos/me/homelab/contents/racks/main.yaml";
  return Object.assign(state, {
    async fetch(requested: string, init: RequestInit) {
      const headers = new Headers(init.headers);
      if (headers.get("Authorization") !== `token ${TOKEN}`)
        return json(401, { message: "invalid token" });
      if (requested !== url) return json(404, { message: "Not Found" });
      if (init.method === "POST" || init.method === "PUT") {
        if (headers.get("Content-Type") !== "application/json")
          return json(422, { message: "Empty Content-Type" });
        state.beforeWrite?.();
        state.beforeWrite = null;
        const body = JSON.parse(String(init.body));
        if (init.method === "POST" && state.file)
          return json(422, { message: "repository file already exists" });
        if (init.method === "PUT" && body.sha !== state.file?.sha)
          return json(422, { message: "sha does not match" });
        state.commit(Buffer.from(body.content, "base64").toString("utf8"));
        return json(200, { content: { sha: state.file!.sha } });
      }
      // A repository without any commit answers with an empty directory listing.
      if (!state.file) return json(200, []);
      return json(200, {
        type: "file",
        sha: state.file.sha,
        encoding: "base64",
        content: toBase64(state.file.content),
      });
    },
  });
}

/** GitLab: its own repository files API, versioned by commit id. */
function createFakeGitLab() {
  const state = createRemoteState();
  const project = "https://git.homelab.example/api/v4/projects/me%2Fhomelab";
  const file = `${project}/repository/files/racks%2Fmain.yaml`;
  return Object.assign(state, {
    async fetch(requested: string, init: RequestInit) {
      if (new Headers(init.headers).get("PRIVATE-TOKEN") !== TOKEN)
        return json(401, { message: "401 Unauthorized" });
      if (requested === project) return json(200, { default_branch: "trunk" });
      if (requested.split("?")[0] !== file)
        return json(404, { message: "404 Project Not Found" });
      if (init.method === "POST" || init.method === "PUT") {
        state.beforeWrite?.();
        state.beforeWrite = null;
        const body = JSON.parse(String(init.body));
        if (body.branch !== "trunk")
          return json(400, { message: "You can only create or edit files" });
        if (init.method === "POST" && state.file)
          return json(400, {
            message: "A file with this name already exists",
          });
        if (init.method === "PUT" && body.last_commit_id !== state.file?.sha)
          return json(400, { message: "The file has changed" });
        state.commit(Buffer.from(body.content, "base64").toString("utf8"));
        return json(200, { file_path: "racks/main.yaml", branch: "trunk" });
      }
      if (!state.file) return json(404, { message: "404 File Not Found" });
      return json(200, {
        encoding: "base64",
        content: toBase64(state.file.content),
        last_commit_id: state.file.sha,
      });
    },
  });
}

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
    /** Runs while a read is on its way. */
    duringRead: null as (() => void | Promise<unknown>) | null,
    /** Someone else commits to the file. */
    commit(content: string) {
      github.file = { content, sha: `sha-${++version}` };
    },
    async fetch(url: string, init: RequestInit) {
      if (github.failure) return github.failure();
      if (new Headers(init.headers).get("Authorization") !== `Bearer ${TOKEN}`)
        return json(401, { message: "Bad credentials" });
      const repo =
        /^https:\/\/(api\.github\.com|ghe\.example\/api\/v3)\/repos\/me\/homelab\//;
      const resource = url.replace(repo, "");
      const isBlob = resource === `git/blobs/${github.file?.sha}`;
      if (resource !== "contents/racks/main.yaml" && !isBlob)
        return json(404, { message: "Not Found" });

      if (init.method === "PUT") {
        github.beforeWrite?.();
        github.beforeWrite = null;
        const body = JSON.parse(String(init.body));
        if (github.file && body.sha !== github.file.sha)
          return json(409, { message: "sha does not match" });
        github.commit(Buffer.from(body.content, "base64").toString("utf8"));
        return json(200, { content: { sha: github.file!.sha } });
      }
      const duringRead = github.duringRead;
      github.duringRead = null;
      await duringRead?.();
      if (!github.file) return json(404, { message: "Not Found" });
      const { content, sha } = github.file;
      if (isBlob) return json(200, { content: toBase64(content) });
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
    resetWorkspaceStore();
    resetLayoutStore();
    resetToastStore();
    resetUIStore();
    dialogStore.close();
    vi.mocked(downloadBlob).mockClear();
    github = createFakeGitHub();
    vi.stubGlobal("fetch", vi.fn(github.fetch));
    saveGitSettings(GITHUB);
    saveGitToken(GITHUB, TOKEN);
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

  it("confirms before loading over an undone change", async () => {
    layoutStore.updateRackRecorded(layoutStore.racks[0]!.id, { name: "Two" });
    await saveToGit();
    layoutStore.undo();

    await loadFromGit();

    expect(dialogStore.isOpen("gitReplace")).toBe(true);
    expect(layoutStore.racks[0]?.name).toBe("Basement");
  });

  it("does not count an undo made during the save as saved", async () => {
    layoutStore.updateRackRecorded(layoutStore.racks[0]!.id, { name: "Two" });
    github.beforeWrite = () => layoutStore.undo();

    await saveToGit();

    expect(github.file?.content).toContain("Two");
    expect(layoutStore.changesSinceExport).toBeGreaterThan(0);
  });

  it("does not count another open copy of the layout as saved", async () => {
    editLayout("Saved copy");
    const { layout, revision } = layoutStore;
    github.beforeWrite = () => {
      getWorkspaceStore().openTab({ ...layout, name: "Other copy" });
      while (layoutStore.revision < revision) layoutStore.markDirty();
    };

    await saveToGit();

    expect(layoutStore.layout.name).toBe("Other copy");
    expect(layoutStore.changesSinceExport).toBeGreaterThan(0);
  });

  it("keeps an edit made while the file is loading", async () => {
    await saveToGit();
    github.duringRead = () => editLayout("Edited meanwhile");

    await loadFromGit();

    expect(layoutStore.racks[0]?.name).toBe("Edited meanwhile");
    expect(toastMessages()).toContainEqual(
      expect.stringMatching(/changed while loading/),
    );
  });

  it("gives way to a file opened while Git is still loading", async () => {
    await saveToGit();
    const local = github.file!.content.replaceAll("Basement", "Local file");
    github.duringRead = () => loadFromFile(new File([local], "local.yaml"));

    await loadFromGit();

    expect(layoutStore.layout.name).toBe("Local file");
  });

  it("asks before overwriting what another tab saved", async () => {
    await saveToGit();
    editLayout("Mine");
    github.commit("from the other tab");
    // The other tab records its save in the storage both tabs share.
    const key = "Rackula:git-sync:bases";
    const bases = JSON.parse(localStorage.getItem(key)!);
    Object.assign(bases[LAYOUT_ID], {
      sha: github.file!.sha,
      tabId: "other-tab",
      savedAt: Date.now(),
    });
    localStorage.setItem(key, JSON.stringify(bases));

    await saveToGit();

    expect(dialogStore.isOpen("gitConflict")).toBe(true);
    expect(github.file?.content).toBe("from the other tab");
  });

  it("remembers the synced version after a reload", async () => {
    await saveToGit();
    const key = "Rackula:git-sync:bases";
    const bases = JSON.parse(localStorage.getItem(key)!);
    Object.assign(bases[LAYOUT_ID], {
      tabId: "this-tab-before-the-reload",
      savedAt: performance.timeOrigin - 1000,
    });
    localStorage.setItem(key, JSON.stringify(bases));
    editLayout("Mine");

    await saveToGit();

    expect(github.file?.content).toContain("Mine");
  });

  it("does not replace a read-only layout from the conflict dialog", async () => {
    render(GitSyncDialogs);
    await saveToGit();
    github.commit(github.file!.content.replaceAll("Basement", "Theirs"));
    layoutStore.setLayoutName("Mine");
    layoutStore.markExported();
    await saveToGit();
    getUIStore().setReadOnly(true);

    await fireEvent.click(
      await screen.findByRole("button", { name: "Load Git version" }),
    );

    await waitFor(() =>
      expect(toastMessages()).toContainEqual(
        expect.stringMatching(/read-only/),
      ),
    );
    expect(layoutStore.layout.name).toBe("Mine");
  });

  it("says so when a git operation is still running", async () => {
    const first = saveToGit();
    await saveToGit();
    expect(toastMessages()).toContainEqual(
      expect.stringMatching(/still running/),
    );
    await first;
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
    await fireEvent.input(screen.getByLabelText("File path"), {
      target: { value: GITHUB.path },
    });
    await fireEvent.input(screen.getByLabelText("Access token"), {
      target: { value: TOKEN },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Save to Git" }));

    await waitFor(() => expect(github.file?.content).toContain("Basement"));
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN);
  });

  it("says that saving the settings did not save the layout", async () => {
    render(GitSyncDialogs);
    openGitSettings();

    await fireEvent.click(
      await screen.findByRole("button", { name: "Save settings" }),
    );
    expect(github.file).toBeNull();
    const toast = getToastStore().toasts.at(-1);
    expect(toast?.message).toMatch(/layout itself was not saved/);

    toast?.action?.onClick();
    await waitFor(() => expect(github.file?.content).toContain("Basement"));
  });

  it("stops using a forgotten token", async () => {
    render(GitSyncDialogs);
    openGitSettings();
    await fireEvent.click(
      await screen.findByRole("button", { name: "Forget token" }),
    );
    dialogStore.close();

    await saveToGit();

    expect(dialogStore.isOpen("gitSettings")).toBe(true);
    expect(github.file).toBeNull();
  });

  describe.each([
    ["forgejo" as const, createFakeForgejo],
    ["gitlab" as const, createFakeGitLab],
  ])("on a self-hosted %s server", (platform, createServer) => {
    const settings: GitSyncSettings = {
      ...GITHUB,
      platform,
      baseUrl: "https://git.homelab.example",
    };
    let server: ReturnType<typeof createServer>;

    beforeEach(() => {
      server = createServer();
      vi.stubGlobal("fetch", vi.fn(server.fetch));
      saveGitSettings(settings);
      saveGitToken(settings, TOKEN);
    });

    it("creates the file, updates it, and loads it back", async () => {
      openLayout("Kühlraum 機架");
      await saveToGit();
      editLayout("Second edit");
      await saveToGit();
      expect(dialogStore.isOpen("gitConflict")).toBe(false);
      openLayout("Other", "550e8400-e29b-41d4-a716-446655440001");

      await loadFromGit();

      expect(layoutStore.layout.name).toBe("Kühlraum 機架");
      expect(layoutStore.racks[0]?.name).toBe("Second edit");
    });

    it.each([
      ["created", false],
      ["changed", true],
    ])(
      "does not overwrite a file %s during the save",
      async (_name, existed) => {
        if (existed) await saveToGit();
        editLayout("Mine");
        server.beforeWrite = () => server.commit("theirs");

        await saveToGit();

        expect(dialogStore.isOpen("gitConflict")).toBe(true);
        expect(server.file?.content).toBe("theirs");
      },
    );

    it("names the server when it rejects the token", async () => {
      saveGitToken(settings, "wrong");

      await saveToGit();

      expect(toastMessages()).toContainEqual(
        expect.stringMatching(
          /git\.homelab\.example rejected the access token/,
        ),
      );
    });
  });

  it("notices a GitLab commit that lands right after a save", async () => {
    const settings: GitSyncSettings = {
      ...GITHUB,
      platform: "gitlab",
      baseUrl: "https://git.homelab.example",
    };
    const server = createFakeGitLab();
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const response = await server.fetch(url, init);
      if (init.method === "POST") server.commit("theirs");
      return response;
    });
    saveGitSettings(settings);
    saveGitToken(settings, TOKEN);
    await saveToGit();
    editLayout("Mine");

    await saveToGit();

    expect(dialogStore.isOpen("gitConflict")).toBe(true);
    expect(server.file?.content).toBe("theirs");
  });

  it("treats a custom address as a GitHub-compatible API", async () => {
    const settings: GitSyncSettings = {
      ...GITHUB,
      platform: "custom",
      baseUrl: "https://ghe.example/api/v3",
    };
    saveGitSettings(settings);
    saveGitToken(settings, TOKEN);

    await saveToGit();

    expect(github.file?.content).toContain("Basement");
    expect(vi.mocked(fetch).mock.calls[0]![0]).toBe(
      "https://ghe.example/api/v3/repos/me/homelab/contents/racks/main.yaml",
    );
  });

  it("never sends a token to a server it was not entered for", async () => {
    render(GitSyncDialogs);
    openGitSettings();
    await fireEvent.change(await screen.findByLabelText("Platform"), {
      target: { value: "gitlab" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Save settings" }),
    );
    expect(screen.getByText("Enter an access token")).toBeInTheDocument();

    // Another tab can change the shared settings while this one has a token.
    saveGitSettings({
      ...GITHUB,
      platform: "gitlab",
      baseUrl: "https://gitlab.com",
    });
    dialogStore.close();
    await saveToGit();

    expect(fetch).not.toHaveBeenCalled();
    expect(dialogStore.isOpen("gitSettings")).toBe(true);
  });

  it("warns before a token is sent over http", async () => {
    render(GitSyncDialogs);
    openGitSettings();
    await fireEvent.change(await screen.findByLabelText("Platform"), {
      target: { value: "forgejo" },
    });
    const address = screen.getByLabelText("Server address");
    expect(screen.queryByText(/not encrypted/)).toBeNull();

    await fireEvent.input(address, { target: { value: "not an address" } });
    await fireEvent.click(
      screen.getByRole("button", { name: "Save settings" }),
    );
    await fireEvent.input(address, { target: { value: "http://git.lan" } });
    expect(address).toHaveAccessibleDescription(
      /Enter an address.*not encrypted/,
    );

    await fireEvent.input(address, {
      target: { value: "http://localhost:3000" },
    });
    expect(screen.queryByText(/not encrypted/)).toBeNull();
  });

  it.each(["https://Git.Homelab.example:443", "https://git.homelab.example/"])(
    "accepts a server the policy lists as %s",
    (source) => {
      const policy = document.createElement("meta");
      policy.httpEquiv = "Content-Security-Policy";
      policy.content = `connect-src 'self' ${source};`;
      document.head.append(policy);
      try {
        const platform = "forgejo";
        expect(
          isServerAllowed({ platform, baseUrl: "https://git.homelab.example" }),
        ).toBe(true);
        expect(
          isServerAllowed({ platform, baseUrl: "https://evil.example" }),
        ).toBe(false);
      } finally {
        policy.remove();
      }
    },
  );

  it("explains a server that the security policy does not allow", async () => {
    const policy = document.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content =
      "default-src 'self'; connect-src 'self' https://gitlab.com;";
    document.head.append(policy);
    try {
      render(GitSyncDialogs);
      openGitSettings();
      await fireEvent.change(await screen.findByLabelText("Platform"), {
        target: { value: "gitlab" },
      });
      const address = screen.getByLabelText("Server address");
      await fireEvent.input(screen.getByLabelText("Access token"), {
        target: { value: TOKEN },
      });

      await fireEvent.input(address, {
        target: { value: "https://git.homelab.example" },
      });
      await fireEvent.click(
        screen.getByRole("button", { name: "Save settings" }),
      );
      expect(screen.getByText(/RACKULA_GIT_HOSTS/)).toBeInTheDocument();

      await fireEvent.input(address, {
        target: { value: "https://gitlab.com" },
      });
      await fireEvent.click(
        screen.getByRole("button", { name: "Save settings" }),
      );
      expect(dialogStore.isOpen("gitSettings")).toBe(false);
    } finally {
      policy.remove();
    }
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
    expect(parseRepo(input, "github", "https://github.com")).toBe(expected);
  });

  it("accepts nested groups on GitLab only", () => {
    const pasted = "https://git.example/lab/racks/home";
    expect(parseRepo(pasted, "gitlab", "https://git.example")).toBe(
      "lab/racks/home",
    );
    expect(parseRepo(pasted, "forgejo", "https://git.example")).toBeNull();
  });

  it.each([
    ["https://git.example/", "https://git.example"],
    ["http://git.lan:3000/forgejo/", "http://git.lan:3000/forgejo"],
    ["git.example", null],
    ["ftp://git.example", null],
    ["https://user:secret@git.example", null],
    ["https://git.example/?a=b", null],
  ])("reads server address %s as %s", (input, expected) => {
    expect(parseBaseUrl(input)).toBe(expected);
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
