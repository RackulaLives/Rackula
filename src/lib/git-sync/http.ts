/**
 * What every git host needs from HTTP (#627): base64 file contents, one fetch
 * policy, and failures turned into messages the user can act on.
 */
import { GitSyncError } from "./provider";

const REQUEST_TIMEOUT_MS = 30_000;

export function encodeBase64(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function decodeBase64(base64: string): string {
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

async function toError(
  response: Response,
  host: string,
): Promise<GitSyncError> {
  const { status } = response;
  if (status === 401) {
    return new GitSyncError(
      "auth",
      `${host} rejected the access token. Check that it is correct and has not expired.`,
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
      `${host} is limiting requests right now. Wait a few minutes and try again.`,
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
      `${host} could not find the repository. Check its name, and that the access token can reach it.`,
    );
  }
  // GitLab reports a write conflict as 400, the others as 409 or 422.
  if (status === 400 || status === 409 || status === 422) {
    const detail = await readApiMessage(response);
    return new GitSyncError(
      "rejected",
      detail
        ? `${host} refused the request: ${detail}`
        : `${host} refused the request.`,
    );
  }
  return new GitSyncError(
    "unexpected",
    `${host} answered with an error (${status}). Try again later.`,
  );
}

export interface ApiClient {
  /** Fetch JSON, or null on 404. */
  find<T>(url: string): Promise<T | null>;
  /** Send JSON and return the JSON answer. */
  send<T>(method: "POST" | "PUT", url: string, body: unknown): Promise<T>;
}

/** `host` is how messages name the server; `headers` carry the access token. */
export function createApiClient(
  host: string,
  headers: Record<string, string>,
): ApiClient {
  async function request(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(url, {
        ...init,
        // Hosts mark responses cacheable. A cached version marker would hide a
        // remote change, so the browser cache is bypassed.
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new GitSyncError(
        "network",
        host === "GitHub"
          ? "Could not reach GitHub. Check your connection and try again."
          : `Could not reach ${host}. Check the server address, and that the server allows requests from this site (CORS).`,
        { cause: error },
      );
    }
  }

  return {
    async find<T>(url: string) {
      const response = await request(url, { headers });
      if (response.status === 404) return null;
      if (!response.ok) throw await toError(response, host);
      return (await response.json()) as T;
    },
    async send<T>(method: "POST" | "PUT", url: string, body: unknown) {
      const response = await request(url, {
        method,
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw await toError(response, host);
      return (await response.json()) as T;
    },
  };
}
