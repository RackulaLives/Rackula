/**
 * Platform-neutral git transport contract (#627). A provider reads and writes
 * one file through a hosting platform's REST API. It knows nothing about
 * layouts, dialogs, or conflict policy, so another platform only needs a new
 * implementation of GitProvider.
 */

/** One file as it currently exists in the repository. */
export interface RemoteFile {
  content: string;
  /** The platform's version marker for the file, required to update it. */
  sha: string;
}

export interface WriteFileRequest {
  content: string;
  message: string;
  /** The version being replaced. Omit to create a file that does not exist. */
  sha?: string;
}

export interface GitProvider {
  /** Read the file, or null when the platform reports that it is not there. */
  readFile(): Promise<RemoteFile | null>;
  /**
   * Create or update the file and return its new sha, or "" when the platform
   * cannot tell which version it became.
   */
  writeFile(request: WriteFileRequest): Promise<string>;
}

/**
 * Why a request failed. "rejected" is a write the platform refused, which can
 * mean the file changed since it was read, so the caller checks for a conflict
 * before reporting it.
 */
export type GitSyncErrorKind =
  | "auth"
  | "permission"
  | "rate-limit"
  | "not-found"
  | "network"
  | "rejected"
  | "unexpected";

/** A failed request. The message is plain language, ready to show the user. */
export class GitSyncError extends Error {
  readonly kind: GitSyncErrorKind;

  constructor(kind: GitSyncErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "GitSyncError";
    this.kind = kind;
  }
}
