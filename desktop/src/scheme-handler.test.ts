import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DESKTOP_CSP } from "./csp";
import { createSchemeHandler } from "./scheme-handler";

const INDEX_HTML = "<!doctype html><title>Rackula</title>";
const APP_JS = "export const app = 1;";
const SECRET = "top secret";

let root: string;
let spaDir: string;
let apiRequests: Request[];
let handler: (req: Request) => Promise<Response>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "rackula-scheme-test-"));
  spaDir = join(root, "web");
  await mkdir(join(spaDir, "assets"), { recursive: true });
  await writeFile(join(spaDir, "index.html"), INDEX_HTML);
  await writeFile(join(spaDir, "assets", "app.js"), APP_JS);
  await writeFile(join(root, "secret"), SECRET);

  apiRequests = [];
  handler = createSchemeHandler({
    apiFetch: async (req) => {
      apiRequests.push(req);
      return new Response("from api", { status: 201 });
    },
    spaDir,
  });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const get = (path: string) => handler(new Request(`rackula://app${path}`));

describe("API requests", () => {
  it("routes /api requests to the API", async () => {
    const res = await get("/api/health?x=1");

    expect(apiRequests.map((req) => req.url)).toEqual([
      "rackula://app/api/health?x=1",
    ]);
    expect(res.status).toBe(201);
    expect(await res.text()).toBe("from api");
  });

  it("forwards PUT bodies to the API", async () => {
    await handler(
      new Request("rackula://app/api/layouts/a", {
        method: "PUT",
        body: "hello",
      }),
    );

    expect(apiRequests[0]?.method).toBe("PUT");
    expect(await apiRequests[0]?.text()).toBe("hello");
  });

  it("matches /api as a whole path segment", async () => {
    await get("/api");
    expect(apiRequests.map((req) => req.url)).toEqual(["rackula://app/api"]);

    const res = await get("/apix");
    expect(await res.text()).toBe(INDEX_HTML);
    expect(apiRequests.map((req) => req.url)).toEqual(["rackula://app/api"]);
  });
});

describe("web files", () => {
  it("serves SPA files with CSP", async () => {
    const res = await get("/assets/app.js");

    expect(res.status).toBe(200);
    expect(await res.text()).toBe(APP_JS);
    expect(res.headers.get("Content-Security-Policy")).toBe(DESKTOP_CSP);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
  });

  it.each([
    ["app.js", "text/javascript"],
    ["app.css", "text/css"],
    ["data.json", "application/json"],
    ["logo.svg", "image/svg+xml"],
    ["logo.png", "image/png"],
    ["device.webp", "image/webp"],
    ["font.woff2", "font/woff2"],
  ])("serves %s as %s", async (name, type) => {
    await writeFile(join(spaDir, "assets", name), "x");

    const res = await get(`/assets/${name}`);

    expect(res.headers.get("Content-Type")?.split(";")[0]).toBe(type);
  });

  it("decodes file names", async () => {
    await writeFile(join(spaDir, "assets", "my rack.txt"), "found");

    expect(await (await get("/assets/my%20rack.txt")).text()).toBe("found");
  });

  it.each(["/", "/some/route", "/assets"])(
    "falls back to index.html for app routes: %s",
    async (path) => {
      const res = await get(path);

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("text/html");
      expect(await res.text()).toBe(INDEX_HTML);
    },
  );

  it("404s a missing asset", async () => {
    const res = await get("/assets/missing.js");

    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Security-Policy")).toBe(DESKTOP_CSP);
  });

  it("serves an empty document at /__desktop/blank", async () => {
    const res = await get("/__desktop/blank");

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(res.headers.get("Content-Security-Policy")).toBe(DESKTOP_CSP);
    expect(await res.text()).toBe("");
  });
});

describe("security boundary", () => {
  it.each(["/..%2fsecret", "/..%5csecret"])(
    "refuses traversal: %s",
    async (path) => {
      const res = await get(path);

      expect(res.status).toBe(404);
      expect(await res.text()).not.toContain(SECRET);
    },
  );

  // URL parsing removes these dot segments, so the handler sees "/secret".
  it.each(["/../secret", "/%2e%2e/secret", "/assets/%2e%2e/%2e%2e/secret"])(
    "collapsed dot segments stay inside the web folder: %s",
    async (path) => {
      expect(await (await get(path)).text()).toBe(INDEX_HTML);
    },
  );

  it("refuses a sibling folder that shares the web folder's prefix", async () => {
    await mkdir(join(root, "web-private"));
    await writeFile(join(root, "web-private", "secret"), SECRET);

    const res = await get("/..%2fweb-private%2fsecret");

    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain(SECRET);
  });

  it("treats absolute-looking paths as relative to the web folder", async () => {
    const absolute = join(root, "secret").replaceAll("\\", "/");

    for (const path of [`/${absolute}`, "//host/share", "/C:/x"]) {
      expect(await (await get(path)).text()).toBe(INDEX_HTML);
    }
  });

  it("404s any path containing a backslash", async () => {
    expect((await get("/some%5croute")).status).toBe(404);
  });

  it("404s a path containing a NUL byte", async () => {
    expect((await get("/%00")).status).toBe(404);
  });

  it("404s malformed percent-encoding", async () => {
    expect((await get("/%zz")).status).toBe(404);
  });

  it.each([
    "rackula://other/",
    "rackula://other/assets/app.js",
    "rackula://other/api/health",
  ])("404s other hosts: %s", async (url) => {
    const res = await handler(new Request(url));

    expect(res.status).toBe(404);
    expect(apiRequests).toEqual([]);
  });
});

it("DESKTOP_CSP matches the web CSP", async () => {
  const conf = await readFile(
    new URL("../../deploy/security-headers.conf", import.meta.url),
    "utf8",
  );
  const webCsp = /^add_header Content-Security-Policy "([^"]*)"/m.exec(conf);

  expect(DESKTOP_CSP).toBe(webCsp?.[1]);
});
