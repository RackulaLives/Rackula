import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { DESKTOP_CSP } from "./csp";

const HTML = "text/html; charset=utf-8";

const CONTENT_TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": HTML,
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".yaml": "application/yaml",
};

function respond(
  status: number,
  contentType: string,
  body: BodyInit,
): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": contentType,
      "Content-Security-Policy": DESKTOP_CSP,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    },
  });
}

const notFound = () => respond(404, "text/plain; charset=utf-8", "Not found");

/** Map a URL path to a path inside `root`, or null if it must not be served. */
function resolveInside(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  // A backslash is a separator on Windows only. Refuse it on every platform.
  if (decoded.includes("\\") || decoded.includes("\0")) return null;

  // The "." prefix keeps "/x", "//host/share" and "/C:/x" relative to root.
  const path = resolve(root, `.${decoded}`);
  return path === root || path.startsWith(root + sep) ? path : null;
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** Serve `rackula://app`: `/api` from the in-process API, the rest from `spaDir`. */
export function createSchemeHandler(opts: {
  apiFetch: (req: Request) => Promise<Response>;
  spaDir: string;
}): (req: Request) => Promise<Response> {
  const root = resolve(opts.spaDir);

  return async (req) => {
    const { host, pathname } = new URL(req.url);
    if (host !== "app") return notFound();
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return opts.apiFetch(req);
    }
    if (pathname === "/__desktop/blank") return respond(200, HTML, "");

    const path = resolveInside(root, pathname);
    if (path === null) return notFound();

    const extension = extname(path).toLowerCase();
    if (await isFile(path)) {
      const type = CONTENT_TYPES[extension] ?? "application/octet-stream";
      return respond(200, type, await readFile(path));
    }
    if (extension !== "") return notFound();
    return respond(200, HTML, await readFile(join(root, "index.html")));
  };
}
