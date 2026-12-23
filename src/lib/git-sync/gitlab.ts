/**
 * GitProvider for GitLab's repository files API (#627). The version marker is
 * the id of the last commit that touched the file, because that is what GitLab
 * checks on an update.
 */
import { decodeBase64, encodeBase64, type ApiClient } from "./http";
import {
  GitSyncError,
  type GitProvider,
  type WriteFileRequest,
} from "./provider";

interface GitLabOptions {
  client: ApiClient;
  /** Root of the REST API, without a trailing slash. */
  apiUrl: string;
  repo: string;
  path: string;
}

export function createGitLabProvider({
  client,
  apiUrl,
  repo,
  path,
}: GitLabOptions): GitProvider {
  const projectUrl = `${apiUrl}/projects/${encodeURIComponent(repo)}`;
  const fileUrl = `${projectUrl}/repository/files/${encodeURIComponent(path)}`;

  async function readFile() {
    const file = await client.find<{ content: string; last_commit_id: string }>(
      `${fileUrl}?ref=HEAD`,
    );
    return (
      file && { sha: file.last_commit_id, content: decodeBase64(file.content) }
    );
  }

  return {
    readFile,

    async writeFile({ content, message, sha }: WriteFileRequest) {
      const project = await client.find<{ default_branch: string | null }>(
        projectUrl,
      );
      if (!project) {
        throw new GitSyncError(
          "not-found",
          `${repo} was not found. Check its name, and that the access token can reach it.`,
        );
      }
      await client.send(sha === undefined ? "POST" : "PUT", fileUrl, {
        // An empty repository has no default branch yet.
        branch: project.default_branch ?? "main",
        commit_message: message,
        content: encodeBase64(content),
        encoding: "base64",
        last_commit_id: sha,
      });

      // GitLab does not return the new commit id, so read it back. When that
      // fails, or someone else has already committed again, the version is
      // unknown and the next save asks before overwriting.
      const saved = await readFile().catch(() => null);
      return saved?.content === content ? saved.sha : "";
    },
  };
}
