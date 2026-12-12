/**
 * Git sync settings and the per-layout sync base (#627).
 *
 * The repository and path persist in localStorage. The access token is kept in
 * sessionStorage only, so it is gone once the tab closes and never sits in
 * long-lived storage.
 */
import {
  safeGetItem,
  safeRemoveItem,
  safeSetItem,
} from "$lib/utils/safe-storage";

const SETTINGS_KEY = "Rackula:git-sync:settings";
const BASES_KEY = "Rackula:git-sync:bases";
const TOKEN_KEY = "Rackula:git-sync:token";

export interface GitSyncSettings {
  /** "owner/name" */
  repo: string;
  /** Path of the layout file inside the repository. */
  path: string;
}

/** The remote version a layout was last saved to or loaded from. */
interface SyncBase extends GitSyncSettings {
  sha: string;
}

/** Accept "owner/name" or a pasted GitHub URL; null when it is neither. */
export function parseRepo(input: string): string | null {
  const repo = input
    .trim()
    .replace(/^https:\/\/github\.com\//i, "")
    .replace(/\/$/, "")
    .replace(/\.git$/i, "");
  const parts = repo.split("/");
  const valid =
    parts.length === 2 &&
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

function readJson(key: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(safeGetItem(key) ?? "{}");
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function loadGitSettings(): GitSyncSettings | null {
  const { repo, path } = readJson(SETTINGS_KEY);
  if (typeof repo !== "string" || typeof path !== "string") return null;
  const validRepo = parseRepo(repo);
  const validPath = parsePath(path);
  return validRepo && validPath ? { repo: validRepo, path: validPath } : null;
}

export function saveGitSettings(settings: GitSyncSettings): boolean {
  return safeSetItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadGitToken(): string | null {
  return safeGetItem(TOKEN_KEY, "session");
}

export function saveGitToken(token: string): boolean {
  return safeSetItem(TOKEN_KEY, token, "session");
}

export function forgetGitToken(): void {
  safeRemoveItem(TOKEN_KEY, "session");
}

/** The sha this layout was last synced with at this repository and path. */
export function loadSyncBase(
  layoutId: string,
  settings: GitSyncSettings,
): string | null {
  const bases = readJson(BASES_KEY);
  if (!Object.hasOwn(bases, layoutId)) return null;
  const base = bases[layoutId] as Partial<SyncBase> | null;
  return base?.repo === settings.repo &&
    base.path === settings.path &&
    typeof base.sha === "string"
    ? base.sha
    : null;
}

export function saveSyncBase(
  layoutId: string,
  settings: GitSyncSettings,
  sha: string,
): void {
  const base: SyncBase = { repo: settings.repo, path: settings.path, sha };
  safeSetItem(
    BASES_KEY,
    JSON.stringify({ ...readJson(BASES_KEY), [layoutId]: base }),
  );
}
