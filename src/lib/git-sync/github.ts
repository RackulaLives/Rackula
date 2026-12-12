/**
 * GitHub implementation of GitProvider, using the REST Contents API directly
 * (#627). Every target that serves the app must allow GITHUB_API_ORIGIN in its
 * Content-Security-Policy connect-src; see deploy/security-headers.conf.
 */
import type { GitSyncSettings } from "./settings";
import {
  GitSyncError,
  type GitProvider,
  type RemoteFile,
  type WriteFileRequest,
} from "./provider";

const GITHUB_API_ORIGIN = "https://api.github.com";
const REQUEST_TIMEOUT_MS = 30_000;

function encodeBase64(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function decodeBase64(base64: string): string {
  // GitHub wraps the payload in newlines.
  const binary = atob(base64.replace(/\s/g, ""));
  return new TextDecoder().decode(
    Uint8Array.from(binary, (char) => char.charCodeAt(0)),
  );
}

/** The API's own explanation, kept short enough for a toast. */
async function readApiMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown };
    return typeof body.message === "string" ? body.message.slice(0, 200) : "";
  } catch {
    return "";
  }
}

async function toError(response: Response): Promise<GitSyncError> {
  const { status } = response;
  if (status === 401) {
    return new GitSyncError(
      "auth",
      "GitHub rejected the access token. Check that it is correct and has not expired.",
    );
  }
  if (
    status === 429 ||
    (status === 403 &&
      (response.headers.get("x-ratelimit-remaining") === "0" ||
        response.headers.has("retry-after")))
  ) {
    return new GitSyncError(
      "rate-limit",
      "GitHub is limiting requests right now. Wait a few minutes and try again.",
    );
  }
  if (status === 403) {
    return new GitSyncError(
      "permission",
      "The access token is not allowed to do this. It needs read and write access to the repository contents.",
    );
  }
  if (status === 404) {
    return new GitSyncError(
      "not-found",
      "GitHub could not find the repository. Check its name, and that the access token can reach it.",
    );
  }
  const detail = await readApiMessage(response);
  if (status === 409 || status === 422) {
    return new GitSyncError(
      "rejected",
      detail
        ? `GitHub refused the save: ${detail}`
        : "GitHub refused the save.",
    );
  }
  return new GitSyncError(
    "unexpected",
    `GitHub answered with an error (${status}). Try again later.`,
  );
}

export function createGitHubProvider(
  settings: GitSyncSettings,
  token: string,
): GitProvider {
  const repoUrl = `${GITHUB_API_ORIGIN}/repos/${settings.repo}`;
  const fileUrl = `${repoUrl}/contents/${settings.path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;

  async function request(url: string, init: RequestInit = {}) {
    try {
      return await fetch(url, {
        ...init,
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
        },
        // GitHub marks responses cacheable for a minute. A cached sha would
        // hide a remote change, so the browser cache is bypassed.
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new GitSyncError(
        "network",
        "Could not reach GitHub. Check your connection and try again.",
        { cause: error },
      );
    }
  }

  return {
    async readFile(): Promise<RemoteFile | null> {
      const response = await request(fileUrl);
      if (response.status === 404) return null;
      if (!response.ok) throw await toError(response);

      const file = (await response.json()) as {
        type?: string;
        sha: string;
        encoding?: string;
        content?: string;
      };
      if (file.type !== "file") {
        throw new GitSyncError(
          "unexpected",
          "The file path points to something that is not a file.",
        );
      }
      if (file.encoding === "base64" && file.content !== undefined) {
        return { sha: file.sha, content: decodeBase64(file.content) };
      }

      // Files over 1 MB arrive without content. The blob is addressed by the
      // sha just read, so it cannot be a different version.
      const blobResponse = await request(`${repoUrl}/git/blobs/${file.sha}`);
      if (!blobResponse.ok) throw await toError(blobResponse);
      const blob = (await blobResponse.json()) as { content: string };
      return { sha: file.sha, content: decodeBase64(blob.content) };
    },

    async writeFile({ content, message, sha }: WriteFileRequest) {
      const response = await request(fileUrl, {
        method: "PUT",
        body: JSON.stringify({ message, content: encodeBase64(content), sha }),
      });
      if (!response.ok) throw await toError(response);
      const result = (await response.json()) as { content: { sha: string } };
      return result.content.sha;
    },
  };
}
