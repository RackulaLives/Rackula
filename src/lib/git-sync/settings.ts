/**
 * Git sync settings and the per-layout sync base (#627).
 *
 * The server, repository and path persist in localStorage. The access token is
 * kept in sessionStorage only, so it is gone once the tab closes and never sits
 * in long-lived storage. It is stored with the server it was entered for and
 * never handed out for another one.
 */
import { getTabId } from "$lib/storage";
import {
  safeGetItem,
  safeRemoveItem,
  safeSetItem,
} from "$lib/utils/safe-storage";

const SETTINGS_KEY = "Rackula:git-sync:settings";
const BASES_KEY = "Rackula:git-sync:bases";
const TOKEN_KEY = "Rackula:git-sync:token";

const PLATFORM_IDS = ["github", "forgejo", "gitlab", "custom"] as const;
export type GitPlatform = (typeof PLATFORM_IDS)[number];

export interface GitServer {
  platform: GitPlatform;
  /** Address of the web interface, or the API root for "custom". */
  baseUrl: string;
}

export interface GitSyncSettings extends GitServer {
  /** "owner/name"; GitLab also allows nested groups. */
  repo: string;
  /** Path of the layout file inside the repository. */
  path: string;
}

/** The remote version a layout was last saved to or loaded from. */
interface SyncBase extends GitSyncSettings {
  sha: string;
  tabId: string;
  savedAt: number;
}

function isPlatform(value: unknown): value is GitPlatform {
  return PLATFORM_IDS.some((id) => id === value);
}

/** Normalise a server address; null when it is not a plain http(s) URL. */
export function parseBaseUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  const valid =
    (url.protocol === "https:" || url.protocol === "http:") &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash;
  return valid ? (url.origin + url.pathname).replace(/\/+$/, "") : null;
}

/** Accept "owner/name" or a URL pasted from the server; null otherwise. */
export function parseRepo(
  input: string,
  platform: GitPlatform,
  baseUrl: string,
): string | null {
  let repo = input.trim();
  if (repo.toLowerCase().startsWith(`${baseUrl.toLowerCase()}/`)) {
    repo = repo.slice(baseUrl.length + 1);
  }
  repo = repo.replace(/\/$/, "").replace(/\.git$/i, "");
  const parts = repo.split("/");
  const valid =
    (platform === "gitlab" ? parts.length >= 2 : parts.length === 2) &&
    parts.every((part) => /^[\w.-]+$/.test(part) && !/^\.+$/.test(part));
  return valid ? repo : null;
}

/** Normalise a repository file path; null when it is not a YAML file path. */
export function parsePath(input: string): string | null {
  const path = input.trim().replace(/^\//, "");
  const valid =
    /\.ya?ml$/i.test(path) &&
    path.split("/").every((part) => part !== "" && !/^\.{1,2}$/.test(part));
  return valid ? path : null;
}

/** An access token is printable ASCII; anything else cannot be sent. */
export function parseToken(input: string): string | null {
  const token = input.trim();
  return /^[\x21-\x7e]+$/.test(token) ? token : null;
}

function readJson(
  key: string,
  area: "local" | "session" = "local",
): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(safeGetItem(key, area) ?? "{}");
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function loadGitSettings(): GitSyncSettings | null {
  const { platform, baseUrl, repo, path } = readJson(SETTINGS_KEY);
  if (
    !isPlatform(platform) ||
    typeof baseUrl !== "string" ||
    typeof repo !== "string" ||
    typeof path !== "string"
  ) {
    return null;
  }
  const validBaseUrl = parseBaseUrl(baseUrl);
  if (!validBaseUrl) return null;
  const validRepo = parseRepo(repo, platform, validBaseUrl);
  const validPath = parsePath(path);
  return validRepo && validPath
    ? { platform, baseUrl: validBaseUrl, repo: validRepo, path: validPath }
    : null;
}

export function saveGitSettings(settings: GitSyncSettings): boolean {
  return safeSetItem(SETTINGS_KEY, JSON.stringify(settings));
}

/** The token for this server, or null when none was entered for it. */
export function loadGitToken(server: GitServer): string | null {
  const stored = readJson(TOKEN_KEY, "session");
  return stored.platform === server.platform &&
    stored.baseUrl === server.baseUrl &&
    typeof stored.token === "string"
    ? stored.token
    : null;
}

export function saveGitToken(
  { platform, baseUrl }: GitServer,
  token: string,
): boolean {
  return safeSetItem(
    TOKEN_KEY,
    JSON.stringify({ platform, baseUrl, token }),
    "session",
  );
}

export function forgetGitToken(): void {
  safeRemoveItem(TOKEN_KEY, "session");
}

/**
 * The sha this layout was last synced with at this repository and path.
 *
 * Browser tabs share this storage but not their open layouts. A version another
 * tab synced after this page loaded is not what this tab's layout is based on,
 * so it does not count.
 */
export function loadSyncBase(
  layoutId: string,
  settings: GitSyncSettings,
): string | null {
  const bases = readJson(BASES_KEY);
  if (!Object.hasOwn(bases, layoutId)) return null;
  const base = bases[layoutId] as Partial<SyncBase> | null;
  return base?.platform === settings.platform &&
    base.baseUrl === settings.baseUrl &&
    base.repo === settings.repo &&
    base.path === settings.path &&
    typeof base.sha === "string" &&
    (base.tabId === getTabId() ||
      (typeof base.savedAt === "number" &&
        base.savedAt < performance.timeOrigin))
    ? base.sha
    : null;
}

export function saveSyncBase(
  layoutId: string,
  settings: GitSyncSettings,
  sha: string,
): void {
  const base: SyncBase = {
    ...settings,
    sha,
    tabId: getTabId(),
    savedAt: Date.now(),
  };
  safeSetItem(
    BASES_KEY,
    JSON.stringify({ ...readJson(BASES_KEY), [layoutId]: base }),
  );
}
