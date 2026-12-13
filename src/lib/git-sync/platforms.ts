/**
 * The supported git platforms (#627): where their API lives, how they take an
 * access token, and what the settings dialog says about them.
 */
import { createContentsProvider } from "./contents-api";
import { createGitLabProvider } from "./gitlab";
import { createApiClient } from "./http";
import type { GitProvider } from "./provider";
import type { GitPlatform, GitServer, GitSyncSettings } from "./settings";

export interface PlatformInfo {
  label: string;
  /** Prefilled server address; empty when there is no sensible default. */
  defaultBaseUrl: string;
  /** Where a token is created, relative to the server address. */
  tokenPage?: string;
  tokenHint: string;
}

export const PLATFORMS: Record<GitPlatform, PlatformInfo> = {
  github: {
    label: "GitHub",
    defaultBaseUrl: "https://github.com",
    tokenPage: "/settings/personal-access-tokens/new",
    tokenHint:
      "Use a fine-grained token limited to this repository, with read and write access to Contents.",
  },
  forgejo: {
    label: "Forgejo or Gitea",
    defaultBaseUrl: "https://codeberg.org",
    tokenPage: "/user/settings/applications",
    tokenHint:
      "Use a token with read and write access to repositories and nothing else.",
  },
  gitlab: {
    label: "GitLab",
    defaultBaseUrl: "https://gitlab.com",
    tokenPage: "/-/user_settings/personal_access_tokens",
    tokenHint:
      "Use a token with the api scope. A project access token with the Developer role or higher limits it to one project.",
  },
  custom: {
    label: "Custom (GitHub-compatible API)",
    defaultBaseUrl: "",
    tokenHint:
      "Use a token limited to this repository, with read and write access to its contents.",
  },
};

export function apiUrlFor({ platform, baseUrl }: GitServer): string {
  switch (platform) {
    case "github":
      return "https://api.github.com";
    case "forgejo":
      return `${baseUrl}/api/v1`;
    case "gitlab":
      return `${baseUrl}/api/v4`;
    case "custom":
      return baseUrl;
  }
}

function originOf(source: string): string | null {
  try {
    // The same normalisation as the server address: case and default port.
    return new URL(source).origin;
  } catch {
    return null; // A keyword such as 'self'
  }
}

/**
 * Whether the page's Content-Security-Policy lets the browser call this server.
 * The meta tag in index.html carries the same connect-src as the HTTP header,
 * including the hosts a self-hosted instance adds through RACKULA_GIT_HOSTS.
 */
export function isServerAllowed(server: GitServer): boolean {
  const policy = document
    .querySelector('meta[http-equiv="Content-Security-Policy"]')
    ?.getAttribute("content");
  const sources = policy?.match(/connect-src ([^;]*)/)?.[1]?.split(/\s+/);
  if (!sources) return true;
  const { origin } = new URL(apiUrlFor(server));
  return (
    origin === window.location.origin ||
    sources.some((source) => originOf(source) === origin)
  );
}

export function createGitProvider(
  settings: GitSyncSettings,
  token: string,
): GitProvider {
  const { platform, repo, path } = settings;
  const apiUrl = apiUrlFor(settings);
  const host = platform === "github" ? "GitHub" : new URL(apiUrl).host;

  switch (platform) {
    case "gitlab":
      return createGitLabProvider({
        client: createApiClient(host, { "PRIVATE-TOKEN": token }),
        apiUrl,
        repo,
        path,
      });
    case "forgejo":
      return createContentsProvider({
        client: createApiClient(host, { Authorization: `token ${token}` }),
        apiUrl,
        repo,
        path,
        createMethod: "POST",
      });
    case "github":
    case "custom":
      return createContentsProvider({
        client: createApiClient(host, {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
        }),
        apiUrl,
        repo,
        path,
        createMethod: "PUT",
      });
  }
}
