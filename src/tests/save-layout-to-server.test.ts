import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveLayoutToServer } from "$lib/storage/api";
import { markImageOnDisk } from "$lib/storage/assets-api";
import { setApiAvailable } from "$lib/storage/availability.svelte";
import {
  markPreCarrierMigrationPending,
  clearPreCarrierMigrationPending,
} from "$lib/storage/pre-carrier-migration-pending";
import {
  createTestDevice,
  createTestDeviceType,
  createTestLayout,
  createTestRack,
} from "./factories";
import type { ImageStoreMap, DeviceImageData } from "$lib/types/images";

// A 16-byte PNG body (full 8-byte signature plus tail) base64-encoded into a
// data URL, so detectImageMime sniffs it as image/png on both client and server.
const PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52,
]);
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}
const PNG_DATA_URL = `data:image/png;base64,${bytesToBase64(PNG_BYTES)}`;

// A distinct JPEG body (FF D8 FF signature) so its base64 differs from the PNG,
// letting a mixed-routing test prove WHICH image's base64 survives in the YAML.
const JPEG_BYTES = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x02,
  0x03, 0x04, 0x05,
]);
const JPEG_DATA_URL = `data:image/jpeg;base64,${bytesToBase64(JPEG_BYTES)}`;

/** A user image face carrying both a blob and the verbatim data URL. */
function userFace(): DeviceImageData {
  return {
    front: {
      blob: new Blob([PNG_BYTES], { type: "image/png" }),
      dataUrl: PNG_DATA_URL,
      filename: "front.png",
    },
  };
}

/** A distinct JPEG user image face, for tests that need two different payloads. */
function jpegFace(): DeviceImageData {
  return {
    front: {
      blob: new Blob([JPEG_BYTES], { type: "image/jpeg" }),
      dataUrl: JPEG_DATA_URL,
      filename: "front.jpg",
    },
  };
}

/** A migrate-on-save face: embedded data URL only, no blob. */
function embeddedOnlyFace(): DeviceImageData {
  return {
    front: {
      dataUrl: PNG_DATA_URL,
      filename: "front.png",
    },
  };
}

/** Mark a face's bytes as already stored on disk (loaded or written earlier). */
function confirmed(images: DeviceImageData): DeviceImageData {
  if (images.front) markImageOnDisk(images.front);
  if (images.rear) markImageOnDisk(images.rear);
  return images;
}

/** Build a user-image store map keyed by namespaced placement keys. */
function imageMap(entries: Array<[string, DeviceImageData]>): ImageStoreMap {
  return new Map(entries);
}

interface FetchCall {
  url: string;
  method: string;
  body: BodyInit | null | undefined;
  /** The X-Rackula-Updated-At header the request carried, if any. */
  revision: string | null;
}

/** The updatedAt the mocked YAML PUT returns for the saved revision. */
const SAVED_REVISION = "2026-06-20T00:00:00.000Z";

/**
 * Route-aware fetch mock for the server save path. Records every call and lets
 * a test fail specific asset PUTs. The YAML PUT and the asset listing succeed
 * unless overridden.
 */
function makeRoutedFetch(opts?: {
  listing?: Array<{
    deviceSlug: string;
    face: string;
    ext: string;
    size: number;
  }>;
  failAssetPut?: boolean;
  /** Fail the asset listing this many times (default: never). */
  failListings?: number;
  /**
   * Make the YAML PUT's 2xx body unreadable. `revisionHeader` sets the
   * X-Rackula-Updated-At response header on that reply.
   */
  unreadableYamlResponse?: { revisionHeader?: string };
  /**
   * Override the status of an asset PUT/DELETE. `yamlSaved` is true once the
   * YAML PUT has been answered, so a test can fail a write in one phase only.
   */
  assetStatus?: (
    method: string,
    url: string,
    revision: string | null,
    yamlSaved: boolean,
  ) => number | undefined;
}) {
  let yamlSaved = false;
  let listingsFailed = 0;
  const calls: FetchCall[] = [];
  const fetchMock = vi.fn(
    async (url: string | URL, init?: RequestInit): Promise<Response> => {
      const u = typeof url === "string" ? url : url.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const revision = headers["X-Rackula-Updated-At"] ?? null;
      calls.push({ url: u, method, body: init?.body ?? null, revision });

      // GET /assets/:layoutId  (listing — no further path segments)
      if (method === "GET" && /\/assets\/[^/]+$/.test(u)) {
        if ((opts?.failListings ?? 0) > listingsFailed) {
          listingsFailed++;
          return new Response(JSON.stringify({ error: "down" }), {
            status: 500,
          });
        }
        return new Response(JSON.stringify({ assets: opts?.listing ?? [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      // PUT/DELETE /assets/:layoutId/:deviceId/:face
      if (/\/assets\/[^/]+\/[^/]+\/[^/]+$/.test(u)) {
        const status = opts?.assetStatus?.(method, u, revision, yamlSaved);
        if (status !== undefined && status !== 200) {
          return new Response(JSON.stringify({ error: "refused" }), {
            status,
          });
        }
        if (method === "PUT" && opts?.failAssetPut) {
          return new Response(JSON.stringify({ error: "boom" }), {
            status: 500,
          });
        }
        return new Response(JSON.stringify({ message: "ok" }), { status: 200 });
      }
      // PUT /layouts/:uuid  (YAML save)
      if (method === "PUT") yamlSaved = true;
      if (opts?.unreadableYamlResponse) {
        const header = opts.unreadableYamlResponse.revisionHeader;
        return new Response("not json", {
          status: 200,
          headers: header ? { "X-Rackula-Updated-At": header } : {},
        });
      }
      return new Response(
        JSON.stringify({
          id: SERVER_UUID,
          updatedAt: SAVED_REVISION,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  );
  return { fetchMock, calls };
}

const SERVER_UUID = "33333333-3333-4333-8333-333333333333";

/**
 * In server-storage mode, a layout whose carrier-first migration was marked
 * pending (by adapt-legacy-layout) carries the X-Rackula-Pre-Carrier-Migration
 * header on its next save. The mark is cleared only after a save succeeds, so a
 * failed save retries with the header and the durable backup is never skipped.
 * The header coexists with X-Rackula-Updated-At.
 */
describe("saveLayoutToServer pre-carrier migration header", () => {
  const originalConfig = window.__RACKULA_CONFIG__;
  const UUID = "11111111-1111-4111-8111-111111111111";
  const OTHER_UUID = "22222222-2222-4222-8222-222222222222";

  function stubBrowserGlobals(): void {
    vi.stubGlobal("AbortSignal", {
      timeout: () => new AbortController().signal,
    });
  }

  function okSaveResponse(id: string): Response {
    return new Response(
      JSON.stringify({ id, updatedAt: "2026-06-14T10:00:00.000Z" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }

  /**
   * In server mode a save also lists assets (the reconcile). These tests pass an
   * empty image map, so the listing must answer with an empty set; everything
   * else delegates to the provided save-response factory.
   */
  function withListing(saveResponse: () => Response) {
    return vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = typeof url === "string" ? url : url.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "GET" && /\/assets\/[^/]+$/.test(u)) {
        return new Response(JSON.stringify({ assets: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return saveResponse();
    });
  }

  /** All YAML-PUT requests (the layout save), in call order. */
  function yamlPutCalls(
    fetchMock: ReturnType<typeof vi.fn>,
  ): Array<{ headers: HeadersInit }> {
    return fetchMock.mock.calls
      .filter(([url, init]) => {
        const u = typeof url === "string" ? url : String(url);
        const method = (init?.method ?? "GET").toUpperCase();
        return method === "PUT" && /\/layouts\/[^/]+$/.test(u);
      })
      .map(([, init]) => init as { headers: HeadersInit });
  }

  beforeEach(() => {
    window.__RACKULA_CONFIG__ = { storage: "server" };
    setApiAvailable(true);
    stubBrowserGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setApiAvailable(false);
    window.__RACKULA_CONFIG__ = originalConfig;
    clearPreCarrierMigrationPending(UUID);
    clearPreCarrierMigrationPending(OTHER_UUID);
  });

  it("attaches the header when the uuid is pending", async () => {
    const fetchMock = withListing(() => okSaveResponse(UUID));
    vi.stubGlobal("fetch", fetchMock);

    markPreCarrierMigrationPending(UUID);
    await saveLayoutToServer(
      createTestLayout({ metadata: { id: UUID } }),
      new Map(),
      null,
    );

    const headers = new Headers(yamlPutCalls(fetchMock)[0].headers);
    expect(headers.get("X-Rackula-Pre-Carrier-Migration")).toBe("1");
  });

  it("does not re-attach the header on a subsequent save of the same uuid", async () => {
    // Fresh Response per call: a Response body can only be read once.
    const fetchMock = withListing(() => okSaveResponse(UUID));
    vi.stubGlobal("fetch", fetchMock);

    markPreCarrierMigrationPending(UUID);
    await saveLayoutToServer(
      createTestLayout({ metadata: { id: UUID } }),
      new Map(),
      null,
    );
    await saveLayoutToServer(
      createTestLayout({ metadata: { id: UUID } }),
      new Map(),
      null,
    );

    const secondHeaders = new Headers(yamlPutCalls(fetchMock)[1].headers);
    expect(secondHeaders.has("X-Rackula-Pre-Carrier-Migration")).toBe(false);
  });

  it("never attaches the header for a non-pending uuid", async () => {
    const fetchMock = withListing(() => okSaveResponse(OTHER_UUID));
    vi.stubGlobal("fetch", fetchMock);

    await saveLayoutToServer(
      createTestLayout({ metadata: { id: OTHER_UUID } }),
      new Map(),
      null,
    );

    const headers = new Headers(yamlPutCalls(fetchMock)[0].headers);
    expect(headers.has("X-Rackula-Pre-Carrier-Migration")).toBe(false);
  });

  it("attaches the header alongside X-Rackula-Updated-At", async () => {
    const fetchMock = withListing(() => okSaveResponse(UUID));
    vi.stubGlobal("fetch", fetchMock);

    markPreCarrierMigrationPending(UUID);
    await saveLayoutToServer(
      createTestLayout({ metadata: { id: UUID } }),
      new Map(),
      "2026-06-14T09:00:00.000Z",
    );

    const headers = new Headers(yamlPutCalls(fetchMock)[0].headers);
    expect(headers.get("X-Rackula-Pre-Carrier-Migration")).toBe("1");
    expect(headers.get("X-Rackula-Updated-At")).toBe(
      "2026-06-14T09:00:00.000Z",
    );
  });

  it("retries with the header after a failed save so the backup is not skipped", async () => {
    // First save fails at the YAML PUT (non-2xx), the retry succeeds. The
    // listing GET (reconcile) is answered with an empty set on the retry.
    let yamlPuts = 0;
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = typeof url === "string" ? url : url.toString();
      const method = (init?.method ?? "GET").toUpperCase();
      if (method === "GET" && /\/assets\/[^/]+$/.test(u)) {
        return new Response(JSON.stringify({ assets: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      yamlPuts += 1;
      return yamlPuts === 1
        ? new Response("nope", { status: 503 })
        : okSaveResponse(UUID);
    });
    vi.stubGlobal("fetch", fetchMock);

    markPreCarrierMigrationPending(UUID);

    await expect(
      saveLayoutToServer(
        createTestLayout({ metadata: { id: UUID } }),
        new Map(),
        null,
      ),
    ).rejects.toThrow();

    // The failed save must not have consumed the mark.
    await saveLayoutToServer(
      createTestLayout({ metadata: { id: UUID } }),
      new Map(),
      null,
    );

    const retryHeaders = new Headers(yamlPutCalls(fetchMock)[1].headers);
    expect(retryHeaders.get("X-Rackula-Pre-Carrier-Migration")).toBe("1");
  });
});

/**
 * Server-mode save writes user images to disk via the asset API (#2530, #2513,
 * #1426). The layout YAML no longer carries the embedded base64 images block, so
 * an image-heavy layout stays under the 1MB layout PUT cap, and the save reaches
 * a clean state only after the YAML PUT and every asset PUT/DELETE resolve.
 */
describe("saveLayoutToServer asset reconcile (server mode)", () => {
  const originalConfig = window.__RACKULA_CONFIG__;
  const PLACEMENT_KEY = `placement-${SERVER_UUID}:aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee`;
  const DEVICE_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

  beforeEach(() => {
    window.__RACKULA_CONFIG__ = { storage: "server" };
    setApiAvailable(true);
    vi.stubGlobal("AbortSignal", {
      timeout: () => new AbortController().signal,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setApiAvailable(false);
    window.__RACKULA_CONFIG__ = originalConfig;
  });

  function yamlBodyOf(calls: FetchCall[]): string {
    const yamlPut = calls.find(
      (c) => c.method === "PUT" && /\/layouts\/[^/]+$/.test(c.url),
    );
    return typeof yamlPut?.body === "string" ? yamlPut.body : "";
  }

  it("PUTs each user image to the asset API per (deviceId, face)", async () => {
    const { fetchMock, calls } = makeRoutedFetch();
    vi.stubGlobal("fetch", fetchMock);

    await saveLayoutToServer(
      createTestLayout({ metadata: { id: SERVER_UUID } }),
      imageMap([[PLACEMENT_KEY, userFace()]]),
      null,
    );

    const assetPut = calls.find(
      (c) => c.method === "PUT" && c.url.includes(`/assets/${SERVER_UUID}/`),
    );
    expect(assetPut).toBeDefined();
    expect(assetPut?.url).toContain(
      `/assets/${SERVER_UUID}/${DEVICE_ID}/front`,
    );
  });

  it("omits a face already on disk from the YAML body", async () => {
    const { fetchMock, calls } = makeRoutedFetch({
      listing: [{ deviceSlug: DEVICE_ID, face: "front", ext: "png", size: 16 }],
    });
    vi.stubGlobal("fetch", fetchMock);

    await saveLayoutToServer(
      createTestLayout({ metadata: { id: SERVER_UUID } }),
      imageMap([[PLACEMENT_KEY, confirmed(userFace())]]),
      null,
    );

    const body = yamlBodyOf(calls);
    expect(body).not.toContain("data:image/png;base64");
  });

  it("a failed asset PUT rejects the save so the layout stays dirty for retry", async () => {
    const { fetchMock } = makeRoutedFetch({ failAssetPut: true });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      saveLayoutToServer(
        createTestLayout({ metadata: { id: SERVER_UUID } }),
        imageMap([[PLACEMENT_KEY, userFace()]]),
        null,
      ),
    ).rejects.toThrow();
  });

  it("deletes an on-disk face that is not in the desired set (orphan reconcile)", async () => {
    // Disk has a rear face for the device; the layout no longer has any rear
    // image, so the reconcile must DELETE it.
    const { fetchMock, calls } = makeRoutedFetch({
      listing: [
        { deviceSlug: DEVICE_ID, face: "front", ext: "png", size: 16 },
        { deviceSlug: DEVICE_ID, face: "rear", ext: "png", size: 16 },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    await saveLayoutToServer(
      createTestLayout({ metadata: { id: SERVER_UUID } }),
      imageMap([[PLACEMENT_KEY, userFace()]]),
      null,
    );

    // The rear orphan is deleted and never re-PUT.
    const rearDelete = calls.find(
      (c) =>
        c.method === "DELETE" &&
        c.url.endsWith(`/assets/${SERVER_UUID}/${DEVICE_ID}/rear`),
    );
    expect(rearDelete).toBeDefined();
    const rearPut = calls.find(
      (c) =>
        c.method === "PUT" &&
        c.url.endsWith(`/assets/${SERVER_UUID}/${DEVICE_ID}/rear`),
    );
    expect(rearPut).toBeUndefined();
    // The desired front face is replaced in place by a PUT, never deleted.
    const frontDelete = calls.find(
      (c) =>
        c.method === "DELETE" &&
        c.url.endsWith(`/assets/${SERVER_UUID}/${DEVICE_ID}/front`),
    );
    expect(frontDelete).toBeUndefined();
    const frontPut = calls.find(
      (c) =>
        c.method === "PUT" &&
        c.url.endsWith(`/assets/${SERVER_UUID}/${DEVICE_ID}/front`),
    );
    expect(frontPut).toBeDefined();
  });

  // #3404: a face the layout still references but that is not in memory (its
  // eager fetch failed, or the working copy was restored without images) is
  // not an orphan. Deleting it would silently destroy the only copy.
  it("keeps an on-disk face the layout still references but has not loaded", async () => {
    const { fetchMock, calls } = makeRoutedFetch({
      listing: [
        { deviceSlug: DEVICE_ID, face: "front", ext: "png", size: 16 },
        { deviceSlug: DEVICE_ID, face: "rear", ext: "png", size: 16 },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    const layout = createTestLayout({
      metadata: { id: SERVER_UUID },
      racks: [
        createTestRack({
          devices: [
            createTestDevice({
              id: DEVICE_ID,
              front_image: "front.png",
              rear_image: "rear.png",
            }),
          ],
        }),
      ],
    });

    await saveLayoutToServer(layout, imageMap([]), null);

    const assetWrites = calls.filter(
      (c) =>
        (c.method === "DELETE" || c.method === "PUT") &&
        c.url.includes(`/assets/${SERVER_UUID}/`),
    );
    expect(assetWrites).toEqual([]);
  });

  it("deletes an on-disk face whose reference the layout cleared", async () => {
    const { fetchMock, calls } = makeRoutedFetch({
      listing: [
        { deviceSlug: DEVICE_ID, face: "front", ext: "png", size: 16 },
        { deviceSlug: DEVICE_ID, face: "rear", ext: "png", size: 16 },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    const layout = createTestLayout({
      metadata: { id: SERVER_UUID },
      racks: [
        createTestRack({
          devices: [createTestDevice({ id: DEVICE_ID, front_image: "f.png" })],
        }),
      ],
    });

    await saveLayoutToServer(layout, imageMap([]), null);

    const deleted = calls
      .filter((c) => c.method === "DELETE")
      .map((c) => c.url.split("/").pop());
    expect(deleted).toEqual(["rear"]);
  });

  it("migrate-on-save: writes an embedded-only image to disk and drops the embed", async () => {
    const { fetchMock, calls } = makeRoutedFetch({
      listing: [{ deviceSlug: DEVICE_ID, face: "front", ext: "png", size: 16 }],
    });
    vi.stubGlobal("fetch", fetchMock);

    // The first save keeps the embed (its bytes are not known to be on disk
    // yet) and writes the face; the next save drops the embed.
    const images = imageMap([[PLACEMENT_KEY, embeddedOnlyFace()]]);
    const layout = createTestLayout({ metadata: { id: SERVER_UUID } });
    await saveLayoutToServer(layout, images, null);
    expect(yamlBodyOf(calls)).toContain("data:image/png;base64");
    calls.length = 0;
    await saveLayoutToServer(layout, images, null);

    const assetPut = calls.find(
      (c) =>
        c.method === "PUT" &&
        c.url.endsWith(`/assets/${SERVER_UUID}/${DEVICE_ID}/front`),
    );
    expect(assetPut).toBeDefined();
    expect(yamlBodyOf(calls)).not.toContain("data:image/png;base64");
  });

  it("writes a custom device-type image to disk under its slug and drops the embed", async () => {
    // Custom device-type images are keyed by the bare device-type slug (e.g.
    // "server-1u"). They are the images a user attaches when creating a custom
    // device, so they must reach disk too or the YAML outgrows the 1MB cap.
    const { fetchMock, calls } = makeRoutedFetch({
      listing: [
        { deviceSlug: "server-1u", face: "front", ext: "png", size: 16 },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    await saveLayoutToServer(
      createTestLayout({
        metadata: { id: SERVER_UUID },
        device_types: [createTestDeviceType("server-1u")],
      }),
      imageMap([["server-1u", confirmed(userFace())]]),
      null,
    );

    const assetPut = calls.find(
      (c) =>
        c.method === "PUT" &&
        c.url.endsWith(`/assets/${SERVER_UUID}/server-1u/front`),
    );
    expect(assetPut).toBeDefined();
    expect(yamlBodyOf(calls)).not.toContain("data:image/png;base64");
  });

  it("routes placement-keyed and device-type images to disk in one save", async () => {
    const { fetchMock, calls } = makeRoutedFetch({
      listing: [
        { deviceSlug: DEVICE_ID, face: "front", ext: "png", size: 16 },
        { deviceSlug: "server-1u", face: "front", ext: "png", size: 16 },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    await saveLayoutToServer(
      createTestLayout({
        metadata: { id: SERVER_UUID },
        device_types: [createTestDeviceType("server-1u")],
      }),
      imageMap([
        [PLACEMENT_KEY, confirmed(userFace())],
        ["server-1u", confirmed(jpegFace())],
      ]),
      null,
    );

    const putUrls = calls
      .filter((c) => c.method === "PUT" && c.url.includes("/assets/"))
      .map((c) => c.url);
    expect(putUrls).toContainEqual(
      expect.stringMatching(`/assets/${SERVER_UUID}/${DEVICE_ID}/front$`),
    );
    expect(putUrls).toContainEqual(
      expect.stringMatching(`/assets/${SERVER_UUID}/server-1u/front$`),
    );
    const body = yamlBodyOf(calls);
    expect(body).not.toContain(PNG_DATA_URL);
    expect(body).not.toContain(JPEG_DATA_URL);
  });

  it.each([
    ["is not a device type in this layout", "server-1u", []],
    [
      "is UUID-shaped, so it would collide with a placed device's folder",
      DEVICE_ID,
      [DEVICE_ID],
    ],
  ])(
    "keeps a slug-keyed image embedded and never aborts the save when the slug %s",
    async (_why, slug, typeSlugs) => {
      const { fetchMock, calls } = makeRoutedFetch();
      vi.stubGlobal("fetch", fetchMock);

      await saveLayoutToServer(
        createTestLayout({
          metadata: { id: SERVER_UUID },
          device_types: typeSlugs.map((s) => createTestDeviceType(s)),
        }),
        imageMap([[slug, userFace()]]),
        null,
      );

      const assetPut = calls.find(
        (c) => c.method === "PUT" && c.url.includes(`/assets/${SERVER_UUID}/`),
      );
      expect(assetPut).toBeUndefined();
      expect(yamlBodyOf(calls)).toContain("data:image/png;base64");
    },
  );

  // A custom type named "Placement Router" gets the slug "placement-router".
  // It is a device type, not a placement key, so it must not take the
  // placement path (which would throw and fail the whole save).
  it("writes a device-type image whose slug starts with placement- to disk under its slug", async () => {
    const { fetchMock, calls } = makeRoutedFetch({
      listing: [
        { deviceSlug: "placement-router", face: "front", ext: "png", size: 16 },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    await saveLayoutToServer(
      createTestLayout({
        metadata: { id: SERVER_UUID },
        device_types: [createTestDeviceType("placement-router")],
      }),
      imageMap([["placement-router", confirmed(userFace())]]),
      null,
    );

    const assetPut = calls.find(
      (c) =>
        c.method === "PUT" &&
        c.url.endsWith(`/assets/${SERVER_UUID}/placement-router/front`),
    );
    expect(assetPut).toBeDefined();
    expect(yamlBodyOf(calls)).not.toContain("data:image/png;base64");
  });

  it("rejects the save for a malformed placement key that is not a device type", async () => {
    const { fetchMock } = makeRoutedFetch();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      saveLayoutToServer(
        createTestLayout({ metadata: { id: SERVER_UUID } }),
        imageMap([[`placement-${SERVER_UUID}:../escape`, userFace()]]),
        null,
      ),
    ).rejects.toThrow();
  });

  // A UUID-shaped type slug stays embedded, so it has no disk folder. It must
  // not mark the matching placed-device folder as referenced.
  it("deletes an orphaned placed-device face even when a type slug has the same UUID", async () => {
    const { fetchMock, calls } = makeRoutedFetch({
      listing: [{ deviceSlug: DEVICE_ID, face: "front", ext: "png", size: 16 }],
    });
    vi.stubGlobal("fetch", fetchMock);

    await saveLayoutToServer(
      createTestLayout({
        metadata: { id: SERVER_UUID },
        device_types: [createTestDeviceType(DEVICE_ID)],
      }),
      imageMap([]),
      null,
    );

    const deleted = calls
      .filter((c) => c.method === "DELETE")
      .map((c) => c.url);
    expect(deleted).toEqual([
      expect.stringMatching(`/assets/${SERVER_UUID}/${DEVICE_ID}/front$`),
    ]);
  });

  // #3404 for device types: an on-disk device-type face whose type is still in
  // the layout but whose image is not in memory (its eager fetch failed) is not
  // an orphan. Deleting it would destroy the only copy.
  it("keeps an on-disk device-type face whose type is still in the layout but not loaded", async () => {
    const { fetchMock, calls } = makeRoutedFetch({
      listing: [
        { deviceSlug: "server-1u", face: "front", ext: "png", size: 16 },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    await saveLayoutToServer(
      createTestLayout({
        metadata: { id: SERVER_UUID },
        device_types: [createTestDeviceType("server-1u")],
      }),
      imageMap([]),
      null,
    );

    const assetWrites = calls.filter(
      (c) =>
        (c.method === "DELETE" || c.method === "PUT") &&
        c.url.includes(`/assets/${SERVER_UUID}/`),
    );
    expect(assetWrites).toEqual([]);
  });

  it("deletes an on-disk device-type face once its type has left the layout", async () => {
    const { fetchMock, calls } = makeRoutedFetch({
      listing: [
        { deviceSlug: "server-1u", face: "front", ext: "png", size: 16 },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    await saveLayoutToServer(
      createTestLayout({ metadata: { id: SERVER_UUID } }),
      imageMap([]),
      null,
    );

    const deleted = calls
      .filter((c) => c.method === "DELETE")
      .map((c) => c.url);
    expect(deleted).toEqual([
      expect.stringMatching(`/assets/${SERVER_UUID}/server-1u/front$`),
    ]);
  });

  describe("durability (#3730)", () => {
    const BASE_REVISION = "2026-06-19T00:00:00.000Z";
    const FRONT_URL = `/assets/${SERVER_UUID}/${DEVICE_ID}/front`;
    const ON_DISK = [
      { deviceSlug: DEVICE_ID, face: "front", ext: "png", size: 9 },
    ];
    const isYamlPut = (c: FetchCall) =>
      c.method === "PUT" && /\/layouts\/[^/]+$/.test(c.url);
    const isFrontPut = (c: FetchCall) =>
      c.method === "PUT" && c.url.endsWith(FRONT_URL);

    function save(
      fetchOpts: Parameters<typeof makeRoutedFetch>[0],
      images: ImageStoreMap = imageMap([[PLACEMENT_KEY, userFace()]]),
    ) {
      const { fetchMock, calls } = makeRoutedFetch(fetchOpts);
      vi.stubGlobal("fetch", fetchMock);
      const done = saveLayoutToServer(
        createTestLayout({ metadata: { id: SERVER_UUID } }),
        images,
        BASE_REVISION,
      );
      return { done, calls };
    }

    it("uploads faces only after the YAML PUT, under the revision it returned", async () => {
      const { done, calls } = save({ listing: ON_DISK });
      await done;

      const yamlIndex = calls.findIndex(isYamlPut);
      const frontPuts = calls.filter(isFrontPut);
      // eslint-disable-next-line no-restricted-syntax -- each face is uploaded exactly once per save
      expect(frontPuts).toHaveLength(1);
      expect(calls.findIndex(isFrontPut)).toBeGreaterThan(yamlIndex);
      expect(frontPuts[0]?.revision).toBe(SAVED_REVISION);
    });

    it("keeps a face embedded in the YAML until the listing shows it on disk", async () => {
      const { done, calls } = save({});
      await done;

      const yamlPut = calls.find(isYamlPut);
      expect(String(yamlPut?.body)).toContain(PNG_DATA_URL);
    });

    it("a failed upload after the YAML rejects the save and the YAML still embeds the face", async () => {
      const { done, calls } = save({
        assetStatus: (method) => (method === "PUT" ? 500 : undefined),
      });

      await expect(done).rejects.toThrow();
      expect(String(calls.find(isYamlPut)?.body)).toContain(PNG_DATA_URL);
    });

    it("never deletes a face it is replacing, even when the replacement fails", async () => {
      const { done, calls } = save({
        listing: ON_DISK,
        assetStatus: (method) => (method === "PUT" ? 500 : undefined),
      });

      await expect(done).rejects.toThrow();
      expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    });

    it("at the asset limit, frees removed faces before uploading", async () => {
      const ORPHAN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
      const { done, calls } = save({
        listing: [
          ...ON_DISK,
          { deviceSlug: ORPHAN, face: "front", ext: "png", size: 9 },
        ],
      });
      await done;

      const orphanDelete = calls.findIndex(
        (c) => c.method === "DELETE" && c.url.includes(`/${ORPHAN}/front`),
      );
      expect(orphanDelete).toBeGreaterThan(calls.findIndex(isYamlPut));
      expect(calls[orphanDelete]?.revision).toBe(SAVED_REVISION);
      expect(calls.findIndex(isFrontPut)).toBeGreaterThan(orphanDelete);
    });

    it("rejects the save when a newer save lands before its asset writes", async () => {
      const { done } = save({
        assetStatus: (method) => (method === "PUT" ? 409 : undefined),
      });

      await expect(done).rejects.toMatchObject({ statusCode: 409 });
    });

    it("still writes faces when the save response body is unreadable, using the header revision", async () => {
      const { done, calls } = save({
        listing: ON_DISK,
        unreadableYamlResponse: { revisionHeader: SAVED_REVISION },
      });

      await expect(done).rejects.toThrow(/invalid response/i);
      expect(calls.find(isFrontPut)?.revision).toBe(SAVED_REVISION);
    });

    it("makes no asset writes when no revision is available", async () => {
      const { done, calls } = save({
        listing: ON_DISK,
        unreadableYamlResponse: {},
      });

      await expect(done).rejects.toThrow(/invalid response/i);
      const assetWrites = calls.filter(
        (c) => c.method !== "GET" && c.url.includes("/assets/"),
      );
      expect(assetWrites).toEqual([]);
      // The face is not confirmed on disk, so the committed YAML keeps it.
      expect(String(calls.find(isYamlPut)?.body)).toContain(PNG_DATA_URL);
    });

    // Regression: save A commits its YAML but cannot read its revision; save B
    // then commits a newer YAML and its faces. A must not write afterwards,
    // since an unguarded write would replace B's faces.
    it("cannot overwrite a newer save's faces when its own revision is unknown", async () => {
      const NEWER = "2026-06-21T00:00:00.000Z";
      const { done, calls } = save({
        listing: ON_DISK,
        unreadableYamlResponse: {},
        // Only the newer revision, or an unguarded write, would get through.
        assetStatus: (_method, _url, revision) =>
          revision === NEWER || revision === null ? 200 : 409,
      });

      await expect(done).rejects.toThrow();
      expect(calls.some(isFrontPut)).toBe(false);
    });

    it("keeps a replaced face embedded until its new bytes are written", async () => {
      const replacement = imageMap([[PLACEMENT_KEY, jpegFace()]]);
      const { fetchMock, calls } = makeRoutedFetch({
        listing: ON_DISK,
        assetStatus: (method) => (method === "PUT" ? 500 : undefined),
      });
      vi.stubGlobal("fetch", fetchMock);
      const layout = createTestLayout({ metadata: { id: SERVER_UUID } });

      // The old face's path is on disk, but these bytes are not.
      await expect(
        saveLayoutToServer(layout, replacement, BASE_REVISION),
      ).rejects.toThrow();
      expect(String(calls.find(isYamlPut)?.body)).toContain(JPEG_DATA_URL);
    });

    it("stops embedding a face once a save has written its bytes", async () => {
      const images = imageMap([[PLACEMENT_KEY, jpegFace()]]);
      const { fetchMock, calls } = makeRoutedFetch({ listing: ON_DISK });
      vi.stubGlobal("fetch", fetchMock);
      const layout = createTestLayout({ metadata: { id: SERVER_UUID } });

      await saveLayoutToServer(layout, images, BASE_REVISION);
      calls.length = 0;
      await saveLayoutToServer(layout, images, SAVED_REVISION);

      expect(String(calls.find(isYamlPut)?.body)).not.toContain(JPEG_DATA_URL);
    });

    it("leaves pending faces out of the YAML when embedding them would exceed the size cap", async () => {
      const big = new Uint8Array(900 * 1024);
      big.set(PNG_BYTES);
      const bigDataUrl = `data:image/png;base64,${bytesToBase64(big)}`;
      const { done, calls } = save(
        {},
        imageMap([
          [
            PLACEMENT_KEY,
            { front: { dataUrl: bigDataUrl, filename: "big.png" } },
          ],
        ]),
      );
      await done;

      expect(String(calls.find(isYamlPut)?.body)).not.toContain(
        "data:image/png;base64",
      );
      expect(calls.some(isFrontPut)).toBe(true);
    });

    // The cap leaves a new face out of the YAML, and the response then carries
    // no revision, so no post-YAML write happens. The face must already be on
    // disk from the guarded upload before the YAML PUT.
    it("uploads a cap-omitted new face before the YAML when no revision comes back", async () => {
      const big = new Uint8Array(900 * 1024);
      big.set(PNG_BYTES);
      const bigDataUrl = `data:image/png;base64,${bytesToBase64(big)}`;
      const { done, calls } = save(
        { unreadableYamlResponse: {} },
        imageMap([
          [
            PLACEMENT_KEY,
            { front: { dataUrl: bigDataUrl, filename: "big.png" } },
          ],
        ]),
      );

      await expect(done).rejects.toThrow(/invalid response/i);
      const frontPuts = calls.filter(isFrontPut);
      // eslint-disable-next-line no-restricted-syntax -- the face is written once, before the YAML
      expect(frontPuts).toHaveLength(1);
      expect(calls.indexOf(frontPuts[0]!)).toBeLessThan(
        calls.findIndex(isYamlPut),
      );
      expect(frontPuts[0]?.revision).toBe(BASE_REVISION);
    });

    // Two saves can write different bytes to the same new path before their
    // YAML PUTs, so the committed save writes its face again under its revision.
    it("re-uploads an early-uploaded face after the YAML under the committed revision", async () => {
      const big = new Uint8Array(900 * 1024);
      big.set(PNG_BYTES);
      const bigDataUrl = `data:image/png;base64,${bytesToBase64(big)}`;
      const { done, calls } = save(
        {},
        imageMap([
          [
            PLACEMENT_KEY,
            { front: { dataUrl: bigDataUrl, filename: "big.png" } },
          ],
        ]),
      );
      await done;

      const yamlIndex = calls.findIndex(isYamlPut);
      const frontPuts = calls.filter(isFrontPut);
      expect(calls.indexOf(frontPuts[0]!)).toBeLessThan(yamlIndex);
      expect(frontPuts.at(-1)?.revision).toBe(SAVED_REVISION);
      expect(calls.indexOf(frontPuts.at(-1)!)).toBeGreaterThan(yamlIndex);
    });

    it("still saves the layout when the asset listing fails, keeping faces embedded", async () => {
      const ORPHAN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
      const { done, calls } = save(
        {
          listing: [{ deviceSlug: ORPHAN, face: "front", ext: "png", size: 9 }],
          failListings: 2,
        },
        imageMap([[PLACEMENT_KEY, confirmed(userFace())]]),
      );

      await expect(done).rejects.toThrow();
      // The YAML still commits, embedding the face no listing confirmed.
      expect(String(calls.find(isYamlPut)?.body)).toContain(PNG_DATA_URL);
      // The face is written; nothing is deleted without a listing.
      expect(calls.find(isFrontPut)?.revision).toBe(SAVED_REVISION);
      expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    });

    it("retries a failed listing after the YAML for the orphan deletes", async () => {
      const ORPHAN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
      const { done, calls } = save({
        listing: [{ deviceSlug: ORPHAN, face: "front", ext: "png", size: 9 }],
        failListings: 1,
      });
      await done;

      expect(
        calls.some((c) => c.method === "DELETE" && c.url.includes(ORPHAN)),
      ).toBe(true);
    });

    function bigFace(): ImageStoreMap {
      const big = new Uint8Array(900 * 1024);
      big.set(PNG_BYTES);
      const dataUrl = `data:image/png;base64,${bytesToBase64(big)}`;
      return imageMap([[PLACEMENT_KEY, { front: { dataUrl, filename: "b" } }]]);
    }

    it("fails before the YAML PUT when the early upload of a new over-cap face fails", async () => {
      const { done, calls } = save(
        {
          assetStatus: (method, _url, _rev, yamlSaved) =>
            method === "PUT" && !yamlSaved ? 500 : undefined,
        },
        bigFace(),
      );

      await expect(done).rejects.toThrow();
      expect(calls.some(isYamlPut)).toBe(false);
    });

    it("skips early uploads when the listing failed, since an existing path looks new", async () => {
      const { done, calls } = save(
        { listing: ON_DISK, failListings: 1 },
        bigFace(),
      );
      await done;

      const yamlIndex = calls.findIndex(isYamlPut);
      const frontPuts = calls.filter(isFrontPut);
      expect(frontPuts.length).toBeGreaterThan(0);
      for (const put of frontPuts) {
        expect(calls.indexOf(put)).toBeGreaterThan(yamlIndex);
        expect(put.revision).toBe(SAVED_REVISION);
      }
    });

    it("does not upload a face early when it fits in the YAML", async () => {
      const { done, calls } = save({});
      await done;

      expect(calls.findIndex(isFrontPut)).toBeGreaterThan(
        calls.findIndex(isYamlPut),
      );
    });
  });

  // #3730: a type deleted and re-created under the same slug must not inherit
  // the old type's on-disk faces.
  it("deletes on-disk faces of a removed type even when a type with that slug is back", async () => {
    const { fetchMock, calls } = makeRoutedFetch({
      listing: [
        { deviceSlug: "server-1u", face: "front", ext: "png", size: 16 },
        { deviceSlug: "server-1u", face: "rear", ext: "png", size: 16 },
      ],
    });
    vi.stubGlobal("fetch", fetchMock);

    await saveLayoutToServer(
      createTestLayout({
        metadata: { id: SERVER_UUID },
        device_types: [createTestDeviceType("server-1u")],
      }),
      imageMap([]),
      null,
      new Set(["server-1u/front", "server-1u/rear"]),
    );

    const deleted = calls
      .filter((c) => c.method === "DELETE")
      .map((c) => c.url.split("/").slice(-2).join("/"));
    expect(deleted.sort()).toEqual(["server-1u/front", "server-1u/rear"]);
  });
});
