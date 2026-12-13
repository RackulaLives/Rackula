<!--
  GitSyncDialogs Component
  The three dialogs behind git sync (#627): settings, save conflict, and the
  confirmation before loading replaces unsaved changes. The transport and the
  conflict policy live in $lib/git-sync.
-->
<script lang="ts">
  import Dialog from "./Dialog.svelte";
  import ConfirmReplaceDialog from "./ConfirmReplaceDialog.svelte";
  import Button from "./ui/Button.svelte";
  import { dialogStore } from "$lib/stores/dialogs.svelte";
  import { getToastStore } from "$lib/stores/toast.svelte";
  import { handleSaveAsArchive } from "$lib/storage";
  import {
    closeConflict,
    gitSyncState,
    loadFromGit,
    loadRemoteInstead,
    overwriteRemote,
    replaceFromGit,
    saveToGit,
  } from "$lib/git-sync/sync.svelte";
  import {
    forgetGitToken,
    loadGitSettings,
    loadGitToken,
    parseBaseUrl,
    parsePath,
    parseRepo,
    parseToken,
    saveGitSettings,
    saveGitToken,
    type GitPlatform,
  } from "$lib/git-sync/settings";
  import {
    apiUrlFor,
    isServerAllowed,
    PLATFORMS,
  } from "$lib/git-sync/platforms";

  const settingsOpen = $derived(dialogStore.isOpen("gitSettings"));

  let platform = $state<GitPlatform>("github");
  let baseUrl = $state("");
  let repo = $state("");
  let path = $state("");
  let token = $state("");
  // Replaced when the stored token changes, which is not reactive itself.
  let tokenVersion = $state.raw({});
  let baseUrlError = $state("");
  let repoError = $state("");
  let pathError = $state("");
  let tokenError = $state("");
  let saveError = $state("");

  const info = $derived(PLATFORMS[platform]);
  const validBaseUrl = $derived(parseBaseUrl(baseUrl));
  const sendsTokenInClear = $derived(
    validBaseUrl?.startsWith("http:") === true &&
      !["localhost", "127.0.0.1", "[::1]"].includes(
        new URL(validBaseUrl).hostname,
      ),
  );
  const hasToken = $derived.by(() => {
    void tokenVersion;
    return (
      validBaseUrl !== null &&
      loadGitToken({ platform, baseUrl: validBaseUrl }) !== null
    );
  });
  const submitLabel = $derived(
    gitSyncState.pendingAction === "save"
      ? "Save to Git"
      : gitSyncState.pendingAction === "load"
        ? "Load from Git"
        : "Save settings",
  );

  $effect(() => {
    if (!settingsOpen) return;
    const settings = loadGitSettings();
    // Nothing here may read form state, or editing the form would reset it.
    platform = settings?.platform ?? "github";
    baseUrl = settings?.baseUrl ?? PLATFORMS.github.defaultBaseUrl;
    repo = settings?.repo ?? "";
    path = settings?.path ?? "rackula.yaml";
    // The stored token is never put back into the page.
    token = "";
    tokenVersion = {};
    clearErrors();
  });

  function clearErrors() {
    baseUrlError = repoError = pathError = tokenError = saveError = "";
  }

  function handlePlatformChange(
    event: Event & { currentTarget: HTMLSelectElement },
  ) {
    platform = event.currentTarget.value as GitPlatform;
    baseUrl = PLATFORMS[platform].defaultBaseUrl;
    token = "";
    clearErrors();
  }

  function checkBaseUrl(): string {
    if (!validBaseUrl) return "Enter an address like https://git.example.com";
    if (
      window.location.protocol === "https:" &&
      validBaseUrl.startsWith("http:")
    ) {
      return "Enter an https address. Browsers block http from an https page.";
    }
    const server = { platform, baseUrl: validBaseUrl };
    return isServerAllowed(server)
      ? ""
      : `This Rackula instance may not connect to ${new URL(apiUrlFor(server)).origin}. If you host it yourself, add that address to RACKULA_GIT_HOSTS.`;
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    baseUrlError = checkBaseUrl();
    const validRepo = parseRepo(repo, platform, validBaseUrl ?? "");
    const validPath = parsePath(path);
    const validToken = parseToken(token);
    const keepToken = hasToken && token.trim() === "";

    repoError = validRepo
      ? ""
      : platform === "gitlab"
        ? "Enter the project as group/name"
        : "Enter the repository as owner/name";
    pathError = validPath ? "" : "Enter a file path ending in .yaml or .yml";
    tokenError = validToken || keepToken ? "" : "Enter an access token";
    if (!validBaseUrl || baseUrlError) return;
    if (!validRepo || !validPath || tokenError) return;

    const server = { platform, baseUrl: validBaseUrl };
    const stored =
      saveGitSettings({ ...server, repo: validRepo, path: validPath }) &&
      (validToken === null || saveGitToken(server, validToken));
    if (!stored) {
      saveError =
        "This browser is blocking storage, so settings cannot be kept.";
      return;
    }

    const action = gitSyncState.pendingAction;
    token = "";
    dialogStore.close();
    if (action === "save") void saveToGit();
    if (action === "load") void loadFromGit();
    if (action === null) {
      getToastStore().showToast(
        "Git settings saved. The layout itself was not saved.",
        "success",
        10000,
        { label: "Save to Git", onClick: () => void saveToGit() },
      );
    }
  }

  function handleForgetToken() {
    forgetGitToken();
    tokenVersion = {};
    token = "";
  }

  async function handleSaveFileFirst() {
    dialogStore.close();
    if (await handleSaveAsArchive()) await replaceFromGit();
  }
</script>

<Dialog
  open={settingsOpen}
  title="Git settings"
  size="S"
  type="form"
  onclose={() => dialogStore.close()}
>
  <form class="git-form" onsubmit={handleSubmit} novalidate>
    <p class="hint">Keep this layout as a YAML file in a Git repository.</p>

    <div class="form-group">
      <label for="git-platform">Platform</label>
      <select
        id="git-platform"
        value={platform}
        onchange={handlePlatformChange}
      >
        {#each Object.entries(PLATFORMS) as [id, { label }] (id)}
          <option value={id}>{label}</option>
        {/each}
      </select>
    </div>

    {#if platform !== "github"}
      <div class="form-group">
        <label for="git-base-url">
          {platform === "custom" ? "API address" : "Server address"}
        </label>
        <input
          id="git-base-url"
          type="url"
          bind:value={baseUrl}
          placeholder={platform === "custom"
            ? "https://git.example.com/api/v3"
            : "https://git.example.com"}
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          aria-invalid={baseUrlError !== ""}
          aria-describedby={[
            baseUrlError && "git-base-url-error",
            sendsTokenInClear && "git-base-url-hint",
          ]
            .filter(Boolean)
            .join(" ") || undefined}
        />
        {#if baseUrlError}
          <span class="error" id="git-base-url-error">{baseUrlError}</span>
        {/if}
        {#if sendsTokenInClear}
          <span class="hint" id="git-base-url-hint">
            This connection is not encrypted. Anyone on the network can read the
            access token. Use https if the server supports it.
          </span>
        {/if}
      </div>
    {/if}

    <div class="form-group">
      <label for="git-repo">Repository</label>
      <input
        id="git-repo"
        type="text"
        bind:value={repo}
        placeholder="owner/name"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        aria-invalid={repoError !== ""}
        aria-describedby={repoError ? "git-repo-error" : undefined}
      />
      {#if repoError}
        <span class="error" id="git-repo-error">{repoError}</span>
      {/if}
    </div>

    <div class="form-group">
      <label for="git-path">File path</label>
      <input
        id="git-path"
        type="text"
        bind:value={path}
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        aria-invalid={pathError !== ""}
        aria-describedby={pathError ? "git-path-error" : undefined}
      />
      {#if pathError}
        <span class="error" id="git-path-error">{pathError}</span>
      {/if}
    </div>

    <div class="form-group">
      <label for="git-token">Access token</label>
      <input
        id="git-token"
        type="password"
        bind:value={token}
        placeholder={hasToken ? "Token set for this tab" : ""}
        autocomplete="off"
        aria-invalid={tokenError !== ""}
        aria-describedby={tokenError
          ? "git-token-error git-token-hint"
          : "git-token-hint"}
      />
      {#if tokenError}
        <span class="error" id="git-token-error">{tokenError}</span>
      {/if}
      <span class="hint" id="git-token-hint">
        {info.tokenHint} Rackula keeps it only until you close this tab.
        {#if info.tokenPage && validBaseUrl}
          <a
            href={validBaseUrl + info.tokenPage}
            target="_blank"
            rel="noopener noreferrer">Create a token</a
          >
        {/if}
      </span>
    </div>

    {#if saveError}
      <p class="error" role="alert">{saveError}</p>
    {/if}

    <div class="actions">
      {#if hasToken}
        <Button onclick={handleForgetToken}>Forget token</Button>
      {/if}
      <Button variant="primary" type="submit">{submitLabel}</Button>
    </div>
  </form>
</Dialog>

<Dialog
  open={dialogStore.isOpen("gitConflict")}
  title="The file in Git has changed"
  size="S"
  type="confirm"
  onclose={closeConflict}
>
  <div class="git-form">
    <p class="message">
      The repository has a version that this layout is not based on. Load it, or
      overwrite it with your layout. Overwriting first downloads a copy of the
      repository version.
    </p>
    <div class="actions">
      <Button data-dialog-safe-action onclick={closeConflict}>Cancel</Button>
      <Button variant="primary" onclick={() => void loadRemoteInstead()}>
        Load Git version
      </Button>
      <Button variant="destructive" onclick={() => void overwriteRemote()}>
        Overwrite
      </Button>
    </div>
  </div>
</Dialog>

<ConfirmReplaceDialog
  open={dialogStore.isOpen("gitReplace")}
  title="Replace this layout?"
  message="This layout has changes that are not saved to a file or to Git. Loading from Git replaces them."
  saveFirstLabel="Save file first"
  onSaveFirst={handleSaveFileFirst}
  onReplace={() => void replaceFromGit()}
  onCancel={() => dialogStore.close()}
/>

<style>
  .git-form {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  .form-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-1-5);
  }

  .form-group label {
    font-weight: var(--font-weight-medium);
    color: var(--colour-text);
    font-size: var(--font-size-base);
  }

  .form-group input,
  .form-group select {
    padding: var(--space-2) var(--space-3);
    background: var(--colour-input-bg, var(--colour-bg));
    border: 1px solid var(--colour-border);
    border-radius: var(--radius-md);
    color: var(--colour-text);
    font-size: var(--font-size-base);
    font-family: inherit;
  }

  .form-group input:focus,
  .form-group select:focus {
    outline: none;
    border-color: var(--colour-selection);
    box-shadow: var(--glow-pink-sm);
  }

  .form-group input[aria-invalid="true"] {
    border-color: var(--colour-error);
  }

  .hint {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--colour-text-muted);
  }

  .hint a {
    color: var(--colour-text);
  }

  .error {
    margin: 0;
    font-size: var(--font-size-sm);
    color: var(--colour-error);
  }

  .message {
    margin: 0;
    color: var(--colour-text-muted);
    line-height: 1.5;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    justify-content: flex-end;
  }

  @media (max-width: 1024px) {
    .form-group input,
    .form-group select,
    .actions :global(.btn) {
      min-height: var(--touch-target-min);
    }
  }
</style>
