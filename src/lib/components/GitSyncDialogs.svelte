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
    parsePath,
    parseRepo,
    parseToken,
    saveGitSettings,
    saveGitToken,
  } from "$lib/git-sync/settings";

  const settingsOpen = $derived(dialogStore.isOpen("gitSettings"));

  let repo = $state("");
  let path = $state("");
  let token = $state("");
  let hasToken = $state(false);
  let repoError = $state("");
  let pathError = $state("");
  let tokenError = $state("");
  let saveError = $state("");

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
    repo = settings?.repo ?? "";
    path = settings?.path ?? "rackula.yaml";
    // The stored token is never put back into the page.
    token = "";
    hasToken = loadGitToken() !== null;
    repoError = pathError = tokenError = saveError = "";
  });

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    const validRepo = parseRepo(repo);
    const validPath = parsePath(path);
    const validToken = parseToken(token);
    const keepToken = hasToken && token.trim() === "";

    repoError = validRepo ? "" : "Enter the repository as owner/name";
    pathError = validPath ? "" : "Enter a file path ending in .yaml or .yml";
    tokenError = validToken || keepToken ? "" : "Enter an access token";
    if (!validRepo || !validPath || tokenError) return;

    const stored =
      saveGitSettings({ repo: validRepo, path: validPath }) &&
      (validToken === null || saveGitToken(validToken));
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
  }

  function handleForgetToken() {
    forgetGitToken();
    hasToken = false;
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
    <p class="hint">Keep this layout as a YAML file in a GitHub repository.</p>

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
        Use a
        <a
          href="https://github.com/settings/personal-access-tokens/new"
          target="_blank"
          rel="noopener noreferrer">fine-grained token</a
        >
        limited to this repository, with read and write access to Contents. Rackula
        keeps it only until you close this tab.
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

  .form-group input {
    padding: var(--space-2) var(--space-3);
    background: var(--colour-input-bg, var(--colour-bg));
    border: 1px solid var(--colour-border);
    border-radius: var(--radius-md);
    color: var(--colour-text);
    font-size: var(--font-size-base);
    font-family: inherit;
  }

  .form-group input:focus {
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
    .actions :global(.btn) {
      min-height: var(--touch-target-min);
    }
  }
</style>
