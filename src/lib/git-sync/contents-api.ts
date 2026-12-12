/**
 * GitProvider for the repository contents API that GitHub defined and Forgejo
 * and Gitea follow (#627).
 */
import { decodeBase64, encodeBase64, type ApiClient } from "./http";
import { GitSyncError, type GitProvider } from "./provider";

interface ContentsApiOptions {
  client: ApiClient;
  /** Root of the REST API, without a trailing slash. */
  apiUrl: string;
  repo: string;
  path: string;
  /** GitHub creates a file with PUT, Forgejo and Gitea with POST. */
  createMethod: "POST" | "PUT";
}

export function createContentsProvider({
  client,
  apiUrl,
  repo,
  path,
  createMethod,
}: ContentsApiOptions): GitProvider {
  const repoUrl = `${apiUrl}/repos/${repo}`;
  const fileUrl = `${repoUrl}/contents/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;

  return {
    async readFile() {
      const file = await client.find<{
        type?: string;
        sha: string;
        encoding?: string | null;
        content?: string | null;
      }>(fileUrl);
      // Forgejo and Gitea list an empty directory for a repository that has no
      // commits yet, where GitHub answers 404.
      if (!file || (Array.isArray(file) && file.length === 0)) return null;
      if (file.type !== "file") {
        throw new GitSyncError(
          "unexpected",
          "The file path points to something that is not a file.",
        );
      }
      if (file.encoding === "base64" && typeof file.content === "string") {
        return { sha: file.sha, content: decodeBase64(file.content) };
      }

      // Large files arrive without content (over 1 MB on GitHub). The blob is
      // addressed by the sha just read, so it cannot be a different version.
      const blob = await client.find<{ content?: string | null }>(
        `${repoUrl}/git/blobs/${file.sha}`,
      );
      if (typeof blob?.content !== "string") {
        throw new GitSyncError(
          "unexpected",
          "The server did not return the file. It may be larger than the server allows.",
        );
      }
      return { sha: file.sha, content: decodeBase64(blob.content) };
    },

    async writeFile({ content, message, sha }) {
      const result = await client.send<{ content: { sha: string } }>(
        sha === undefined ? createMethod : "PUT",
        fileUrl,
        { message, content: encodeBase64(content), sha },
      );
      return result.content.sha;
    },
  };
}
