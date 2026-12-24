/**
 * Persistence API Client
 * Communicates with the API sidecar for layout CRUD
 * Uses UUID-based routing for stable URLs across renames
 */
import { isApiAvailable, getStorageMode } from "./availability.svelte";
import { eagerFetchServerImages } from "./server-load-images";
import {
  hasPreCarrierMigrationPending,
  clearPreCarrierMigrationPending,
} from "./pre-carrier-migration-pending";
import {
  putAsset,
  deleteAsset,
  listAssets,
  deviceKeyForWire,
  deviceTypeKeyForWire,
  type AssetFace,
  type AssetListItem,
  isImageOnDisk,
  markImageOnDisk,
} from "./assets-api";
import { isPlacementKey, placementKey } from "$lib/utils/placement-key";
import type { Layout } from "$lib/types";
import type {
  ImageStoreMap,
  ImageData,
  SupportedImageFormat,
} from "$lib/types/images";
import {
  serializeLayoutToYaml,
  parseLayoutYamlWithImages,
  parseYaml,
} from "$lib/utils/yaml";
import {
  encodeUserImagesToYaml,
  decodeDataUrl,
  detectImageMime,
} from "$lib/utils/image-encoding";
import { persistenceDebug } from "$lib/utils/debug";
import { z } from "zod";

const log = persistenceDebug.api;

/**
 * API base URL for persistence endpoints
 * Defaults to /api (proxied by nginx in Docker)
 * Normalized: empty or unset falls back to /api, trailing slashes stripped,
 * relative values get a leading slash so health and CRUD resolve identically
 */
function normalizeApiBaseUrl(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
  if (trimmed === "") return "/api";
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("/")) return trimmed;
  return `/${trimmed}`;
}

/**
 * Normalized API base URL with no trailing slash. Either an absolute
 * `http(s)://` origin (from `VITE_API_URL`) or a relative path (default
 * `/api`). Callers append their route to it directly.
 */
export const API_BASE_URL: string = normalizeApiBaseUrl(
  import.meta.env.VITE_API_URL,
);

/**
 * Human-readable label for the server instance, used in offline/recovery toasts.
 * Prefers the API host when the base URL is absolute, falls back to the page
 * host, then to a generic phrase when neither is available.
 */
export function getServerInstanceLabel(): string {
  try {
    if (/^https?:\/\//i.test(API_BASE_URL)) {
      return new URL(API_BASE_URL).host;
    }
  } catch {
    // fall through to page host
  }
  if (typeof window !== "undefined" && window.location?.host) {
    return window.location.host;
  }
  return "the server";
}

/** Default timeout for API requests (10 seconds) */
const API_TIMEOUT_MS = 10_000;

/** Max bytes accepted for a layout GET, matching the server's 1MB PUT cap. */
const MAX_LAYOUT_RESPONSE_BYTES = 1024 * 1024;

/** Health check timeout, shorter so availability probes fail fast (3 seconds) */
const HEALTH_CHECK_TIMEOUT_MS = 3_000;

/**
 * Zod schema for SavedLayoutItem
 */
const SavedLayoutItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  version: z.string(),
  updatedAt: z.string().datetime(),
  rackCount: z.number().int().nonnegative(),
  deviceCount: z.number().int().nonnegative(),
  valid: z.boolean(),
});

/**
 * Layout list response schema
 */
const LayoutListResponseSchema = z.object({
  layouts: z.array(SavedLayoutItemSchema),
});

/**
 * Snapshot list entry from the API. The filename carries a UTC
 * YYYYMMDD-HHMMSS suffix; timestamp is the file mtime (ISO 8601).
 */
const SnapshotItemSchema = z.object({
  filename: z.string().min(1),
  timestamp: z.string().datetime(),
  size: z.number().int().nonnegative(),
});

const SnapshotListResponseSchema = z.object({
  snapshots: z.array(SnapshotItemSchema),
});

export interface SnapshotItem {
  filename: string;
  timestamp: string;
  size: number;
}

/**
 * Save (PUT) response schema. The server echoes the stored updatedAt.
 */
const SaveLayoutResponseSchema = z.object({
  id: z.string().uuid(),
  updatedAt: z.string().datetime(),
});

export interface SaveLayoutResult {
  id: string;
  updatedAt: string;
}

interface PersistenceHealthPayload {
  ok: true;
  status: "ok";
  service: "rackula-persistence-api";
  version: number;
}

function isPersistenceHealthPayload(
  value: unknown,
): value is PersistenceHealthPayload {
  if (!value || typeof value !== "object") {
    return false;
  }

  const payload = value as Record<string, unknown>;
  return (
    payload.ok === true &&
    payload.status === "ok" &&
    payload.service === "rackula-persistence-api" &&
    typeof payload.version === "number" &&
    Number.isFinite(payload.version)
  );
}

/**
 * Safely parse JSON from response, falling back to text or default message
 */
async function safeParseErrorJson(
  response: Response,
): Promise<{ error: string }> {
  try {
    const text = await response.text();
    try {
      const data: unknown = JSON.parse(text);
      if (data && typeof data === "object" && "error" in data) {
        return data as { error: string };
      }
    } catch {
      // fall through to raw text
    }
    return { error: text || response.statusText || "Unknown error" };
  } catch {
    return { error: response.statusText || "Unknown error" };
  }
}

/**
 * Layout list item from API
 * The id field is a UUID - stable identity that doesn't change on renames
 */
export interface SavedLayoutItem {
  /** UUID - stable identity across renames/moves */
  id: string;
  name: string;
  version: string;
  updatedAt: string;
  rackCount: number;
  deviceCount: number;
  valid: boolean; // false if YAML is corrupted
}

/**
 * Custom error for API failures
 */
export class PersistenceError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = "PersistenceError";
  }
}

/**
 * Check if API is reachable
 * Note: This is called during initialization before API availability is known,
 * so it does not check isApiAvailable() first.
 */
export async function checkApiHealth(): Promise<boolean> {
  // API_BASE_URL is normalized (leading slash or absolute, no trailing
  // slash), so health and CRUD endpoints share identical path rules
  const healthUrl = `${API_BASE_URL}/health`;
  log("checkApiHealth: checking %s", healthUrl);

  try {
    const response = await fetch(healthUrl, {
      method: "GET",
      signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
    });
    if (!response.ok) {
      log(
        "checkApiHealth: response status=%d ok=%s",
        response.status,
        response.ok,
      );
      return false;
    }

    // Guard against frontend SPA fallback responses and other false positives.
    // Only structured JSON health payloads from the persistence API are accepted.
    const contentType =
      response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("application/json")) {
      log(
        "checkApiHealth: rejecting non-JSON health response content-type=%s",
        contentType || "(missing)",
      );
      return false;
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      log("checkApiHealth: failed to parse JSON payload %O", error);
      return false;
    }

    if (!isPersistenceHealthPayload(payload)) {
      log("checkApiHealth: unexpected health payload shape %O", payload);
      return false;
    }

    return true;
  } catch (error) {
    log("checkApiHealth: error %O", error);
    return false;
  }
}

/**
 * List all saved layouts
 */
export async function listSavedLayouts(): Promise<SavedLayoutItem[]> {
  if (!isApiAvailable()) {
    log("listSavedLayouts: API not available");
    return [];
  }

  const url = `${API_BASE_URL}/layouts`;
  log("listSavedLayouts: fetching %s", url);

  const response = await fetch(url, {
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });

  if (!response.ok) {
    const error = await safeParseErrorJson(response);
    log(
      "listSavedLayouts: error status=%d message=%s",
      response.status,
      error.error,
    );
    throw new PersistenceError(
      error.error ?? "Failed to list layouts",
      response.status,
    );
  }

  try {
    const rawData: unknown = await response.json();
    const data = LayoutListResponseSchema.parse(rawData);
    log("listSavedLayouts: found %d layouts", data.layouts.length);
    return data.layouts;
  } catch (error) {
    log("listSavedLayouts: validation failed %O", error);
    throw new PersistenceError("Invalid response from API server");
  }
}

/**
 * Load a layout by UUID, decoding any embedded user images (#617).
 * @param uuid - The layout's UUID (stable identity)
 */
export async function loadSavedLayout(uuid: string): Promise<{
  layout: Layout;
  images: ImageStoreMap;
  failedImagesCount: number;
  failedKeys: string[];
  /** Images the result lacks after any embedded fallback (#3730). */
  missingImagesCount: number;
  /** The asset listing failed, so device-type faces could not be checked. */
  listingFailed: boolean;
  updatedAt: string | null;
}> {
  log("loadSavedLayout: uuid=%s", uuid);

  if (!isApiAvailable()) {
    log("loadSavedLayout: API not available");
    throw new PersistenceError("API not available");
  }

  const url = `${API_BASE_URL}/layouts/${encodeURIComponent(uuid)}`;
  log("loadSavedLayout: fetching %s", url);

  const response = await fetch(url, {
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });

  if (!response.ok) {
    if (response.status === 404) {
      log("loadSavedLayout: not found uuid=%s", uuid);
      throw new PersistenceError("Layout not found", 404);
    }
    const error = await safeParseErrorJson(response);
    log(
      "loadSavedLayout: error status=%d message=%s",
      response.status,
      error.error,
    );
    throw new PersistenceError(
      error.error ?? "Failed to load layout",
      response.status,
    );
  }

  const declared = Number(response.headers.get("Content-Length"));
  if (Number.isFinite(declared) && declared > MAX_LAYOUT_RESPONSE_BYTES) {
    throw new PersistenceError("Layout data too large");
  }

  const yamlContent = await response.text();
  if (
    new TextEncoder().encode(yamlContent).length > MAX_LAYOUT_RESPONSE_BYTES
  ) {
    throw new PersistenceError("Layout data too large");
  }

  const updatedAt = response.headers.get("X-Rackula-Updated-At");
  log(
    "loadSavedLayout: loaded uuid=%s size=%d bytes",
    uuid,
    yamlContent.length,
  );
  let parsed: Awaited<ReturnType<typeof parseLayoutYamlWithImages>>;
  try {
    parsed = await parseLayoutYamlWithImages(yamlContent);
  } catch (error) {
    log("loadSavedLayout: failed to parse uuid=%s %O", uuid, error);
    throw new PersistenceError("Layout data is corrupted - could not parse");
  }

  const { layout } = parsed;

  // Server mode only: eager-fetch each placed device's custom faces from disk
  // as blobs, so render and export reuse the existing blob path. A migrated
  // layout carries face references but no embedded images and loads entirely
  // from disk. A face the YAML still embeds keeps its embedded bytes and is not
  // fetched: under the #3730 save path an embed alongside a disk copy means the
  // face is pending (a replacement not yet confirmed on disk), and a legacy
  // embed's disk copy was written from those same bytes. The next save writes
  // the face to disk and then stops embedding it (#2531, #3730).
  // Browser/file/snapshot loads never reach here and keep the embedded decode.
  if (getStorageMode() === "server") {
    const layoutId = layout.metadata?.id ?? uuid;
    const {
      images,
      failedImagesCount,
      failedKeys,
      missingFaces,
      listingFailed,
    } = await eagerFetchServerImages(layout, layoutId, parsed.images, {
      preferBase: true,
    });
    // Missing faces come from the merged result, per face: fetch misses with
    // no embedded copy, plus embeds that failed to decode and did not load
    // from disk either. A valid sibling face never hides a missing one.
    const missing = new Set(missingFaces);
    for (const faceKey of await undecodedFaces(
      yamlContent,
      parsed.images,
      parsed.failedKeys,
    )) {
      const [key, face] = splitFaceKey(faceKey);
      if (!images.get(key)?.[face]) missing.add(faceKey);
    }
    return {
      layout,
      images,
      failedImagesCount: parsed.failedImagesCount + failedImagesCount,
      failedKeys: [...parsed.failedKeys, ...failedKeys],
      missingImagesCount: missing.size,
      listingFailed,
      updatedAt,
    };
  }

  return {
    layout,
    images: parsed.images,
    failedImagesCount: parsed.failedImagesCount,
    failedKeys: parsed.failedKeys,
    missingImagesCount: parsed.failedImagesCount,
    listingFailed: false,
    updatedAt,
  };
}

/**
 * `${key}/${face}` of embedded faces that failed to decode. The decoder only
 * reports keys, so the YAML's raw `images` block is read again to tell which
 * face of a key failed. Only runs when something failed to decode.
 */
async function undecodedFaces(
  yamlContent: string,
  decoded: ImageStoreMap,
  failedKeys: string[],
): Promise<string[]> {
  if (failedKeys.length === 0) return [];
  let raw: unknown;
  try {
    raw = (await parseYaml<{ images?: unknown }>(yamlContent))?.images;
  } catch {
    return [];
  }
  if (!raw || typeof raw !== "object") return [];
  const faces: string[] = [];
  for (const key of new Set(failedKeys)) {
    if (!Object.hasOwn(raw, key)) continue;
    const record: unknown = (raw as Record<string, unknown>)[key];
    if (!record || typeof record !== "object") continue;
    for (const face of DISK_FACES) {
      if (Object.hasOwn(record, face) && !decoded.get(key)?.[face]) {
        faces.push(`${key}/${face}`);
      }
    }
  }
  return faces;
}

/** Split a `${key}/${face}` string; keys never contain "/". */
function splitFaceKey(faceKey: string): [string, AssetFace] {
  const slash = faceKey.lastIndexOf("/");
  return [faceKey.slice(0, slash), faceKey.slice(slash + 1) as AssetFace];
}

/** The two physical faces written to disk; "both" is never an on-disk face. */
const DISK_FACES: readonly AssetFace[] = ["front", "rear"];

/** A user image face resolved to verbatim bytes plus its server content type. */
interface DiskFace {
  deviceId: string;
  face: AssetFace;
  blob: Blob;
  contentType: SupportedImageFormat;
}

/** A disk face plus the image-store entry it came from, for re-embedding. */
interface PendingDiskFace extends DiskFace {
  key: string;
  image: ImageData;
}

/**
 * Resolve one user image face to the verbatim bytes that will land on disk.
 *
 * Prefers decoding the verbatim `dataUrl` (fresh uploads and #2531-rehydrated
 * migrate images both carry one) so the body PUT and the bytes sniffed for the
 * content type are the same bytes; falls back to the in-memory `blob` only when
 * no dataUrl is present. The bytes are sniffed by magic byte with the same
 * client detector the YAML path uses: a face whose bytes do not sniff to an
 * allowed raster format is NOT written to disk and is left to the caller to
 * retain in the embedded block, so a malformed migrate payload is never lost.
 * The server (#2528) re-sniffs every write as the authority.
 *
 * Returns null when no usable bytes resolve or the sniff fails; the caller then
 * keeps the face embedded rather than dropping it.
 */
function resolveDiskFace(
  deviceId: string,
  face: AssetFace,
  image: ImageData,
): DiskFace | null {
  // Decode the verbatim data URL when present so the sniffed bytes and the PUT
  // body are identical. The blob is a fallback for a blob-only image.
  const bytes = image.dataUrl ? decodeDataUrl(image.dataUrl) : null;
  if (!bytes && !image.blob) return null;

  // Content type comes from the actual bytes (never a declared MIME). With only
  // a blob and no decodable data URL, trust the blob's type if it is an allowed
  // raster format. A sniff that does not match an allowed format rejects the
  // face so it stays embedded.
  let contentType: SupportedImageFormat;
  let blob: Blob;
  if (bytes) {
    const sniffed = detectImageMime(bytes);
    if (!sniffed) return null;
    contentType = sniffed as SupportedImageFormat;
    blob = new Blob([bytes], { type: contentType });
  } else if (
    image.blob &&
    (image.blob.type === "image/png" ||
      image.blob.type === "image/jpeg" ||
      image.blob.type === "image/webp")
  ) {
    contentType = image.blob.type;
    blob = image.blob;
  } else {
    return null;
  }

  return { deviceId, face, blob, contentType };
}

/**
 * Every `${deviceId}/${face}` the layout's placed devices reference, plus both
 * faces of every device type in the layout that is stored on disk. A
 * device-type face carries no reference of its own, so it stays on disk for as
 * long as the type is in the layout, unless the type was removed this session
 * (`removedTypeFaces`): a type deleted and re-created under the same slug must
 * not inherit the old type's faces (#3730). A type whose slug is not wire-safe
 * stays embedded and has no folder, so it must not mark a placed device's
 * folder as referenced.
 */
function referencedDiskFaces(
  layout: Layout,
  removedTypeFaces: ReadonlySet<string>,
): Set<string> {
  const referenced = new Set<string>();
  for (const device of layout.racks.flatMap((rack) => rack.devices)) {
    if (device.front_image) referenced.add(`${device.id}/front`);
    if (device.rear_image) referenced.add(`${device.id}/rear`);
  }
  for (const deviceType of layout.device_types) {
    const deviceId = diskTypeIdFor(deviceType.slug);
    if (deviceId === null) continue;
    for (const face of DISK_FACES) {
      const key = `${deviceId}/${face}`;
      if (!removedTypeFaces.has(key)) referenced.add(key);
    }
  }
  return referenced;
}

/** The wire-safe `:deviceId` segment for a device-type slug, or null. */
function diskTypeIdFor(slug: string): string | null {
  try {
    return deviceTypeKeyForWire(slug);
  } catch {
    return null;
  }
}

/**
 * The wire-safe `:deviceId` segment for a user image key, or null when the image
 * must stay embedded. A device-type slug resolves only when the type is in this
 * layout and the slug is wire-safe. It is checked first, so a type slug that
 * starts with "placement-" (a type named "Placement Router") is not mistaken
 * for a placement key. A placement key resolves to its bare device UUID, and a
 * malformed one throws (path-traversal guard) and fails the save.
 */
function diskDeviceIdFor(
  key: string,
  layoutTypeSlugs: Set<string>,
): string | null {
  if (layoutTypeSlugs.has(key)) return diskTypeIdFor(key);
  if (isPlacementKey(key)) return deviceKeyForWire(key);
  return null;
}

/**
 * Finish a server-mode save's asset reconcile after the YAML PUT.
 *
 * Set-diff: the desired set is the layout's current user faces; the on-disk set
 * is the listing taken before the YAML PUT. Faces on disk but not desired are
 * deleted (removed faces/devices and crash-leaked orphans), unless the layout
 * still references them: the in-memory image set can lag the layout (a face
 * whose eager fetch failed, or a working copy restored without images), and
 * deleting a referenced face would destroy the only copy (#3404). Removed faces
 * are freed before the uploads, so an at-limit layout can swap one face for
 * another without tripping the 507.
 *
 * Every desired face is then PUT in place: the server writes atomically and
 * does not count a replacement against the asset limit, so an existing face is
 * never deleted to make room for its replacement and survives a failed upload
 * (#3730). Every write carries the revision this save's YAML PUT returned, so
 * if a newer save lands first the server refuses it (409) and the save rejects
 * rather than replacing or deleting the newer save's faces. A face written
 * successfully is recorded as on disk, so the next save can stop embedding it.
 * Any failure throws so the caller's save
 * never reaches a clean state and the layout stays dirty for the next autosave
 * retry (#1426).
 */
async function reconcileAfterYaml(
  layoutId: string,
  diskFaces: PendingDiskFace[],
  onDisk: AssetListItem[],
  referencedFaces: Set<string>,
  revision: string,
): Promise<void> {
  const desired = new Set(diskFaces.map((f) => `${f.deviceId}/${f.face}`));
  for (const entry of onDisk) {
    const key = `${entry.deviceSlug}/${entry.face}`;
    if (!desired.has(key) && !referencedFaces.has(key)) {
      await deleteAsset(layoutId, entry.deviceSlug, entry.face, revision);
    }
  }
  for (const f of diskFaces) {
    await putAsset(
      layoutId,
      f.deviceId,
      f.face,
      f.blob,
      f.contentType,
      revision,
    );
    markImageOnDisk(f.image);
  }
}

/**
 * Serialize the YAML for a server-mode save. A disk face the asset listing does
 * not show yet stays embedded, so the stored YAML only stops carrying a face
 * once it is on disk (#3730); the next save strips it. When embedding those
 * faces would push the YAML past the layout size cap, they are left out (the
 * pre-#3730 behaviour) so an image-heavy layout can still save (#2530).
 */
async function serializeServerYaml(
  layout: Layout,
  retainedImages: ImageStoreMap,
  unconfirmed: PendingDiskFace[],
): Promise<{ yaml: string; omitted: PendingDiskFace[] }> {
  const embedded: ImageStoreMap = new Map(retainedImages);
  for (const f of unconfirmed) {
    embedded.set(f.key, { ...embedded.get(f.key), [f.face]: f.image });
  }
  const withPending = await serializeLayoutToYaml(
    layout,
    encodeUserImagesToYaml(embedded).serialized,
  );
  if (
    unconfirmed.length === 0 ||
    new TextEncoder().encode(withPending).length <= MAX_LAYOUT_RESPONSE_BYTES
  ) {
    return { yaml: withPending, omitted: [] };
  }
  log("saveLayoutToServer: pending faces exceed the size cap, not embedding");
  return {
    yaml: await serializeLayoutToYaml(
      layout,
      encodeUserImagesToYaml(retainedImages).serialized,
    ),
    omitted: unconfirmed,
  };
}

/**
 * Statuses on which an early upload is skipped rather than failing the save:
 * the layout does not exist yet (404, the YAML PUT creates it), the base is
 * stale (409, the YAML PUT still wins), or the layout is at its asset limit
 * until orphans are freed after the YAML PUT (507).
 */
const EARLY_UPLOAD_SKIP_STATUSES: ReadonlySet<number> = new Set([
  404, 409, 507,
]);

/**
 * Upload size-cap-omitted faces at paths not yet on disk before the YAML PUT,
 * guarded by the save's base revision, so the committed YAML, which cannot
 * embed them, never leaves them without a copy. A new path is not referenced
 * by the last committed YAML, so this never changes what it shows. Any other
 * failure throws before the YAML PUT and the layout stays dirty (#3730).
 *
 * Skipped entirely with no base revision (the write would be unguarded) or no
 * listing (an existing path could not be told apart from a new one). The
 * post-YAML writes re-upload every face under the committed revision either
 * way, since another save may have written different bytes to the same path.
 */
async function uploadNewOmittedFaces(
  layoutId: string,
  omitted: PendingDiskFace[],
  stored: ReadonlySet<string> | null,
  baseRevision: string | null,
): Promise<void> {
  if (!baseRevision || stored === null) return;
  for (const f of omitted) {
    if (stored.has(`${f.deviceId}/${f.face}`)) continue;
    try {
      await putAsset(
        layoutId,
        f.deviceId,
        f.face,
        f.blob,
        f.contentType,
        baseRevision,
      );
    } catch (error) {
      const status =
        error instanceof PersistenceError ? error.statusCode : undefined;
      if (status === undefined || !EARLY_UPLOAD_SKIP_STATUSES.has(status)) {
        throw error;
      }
      log("saveLayoutToServer: early upload of %s skipped (%d)", f.key, status);
    }
  }
}

/**
 * Save a layout (create or update)
 * Uses the UUID from layout metadata for routing
 * @param layout - The layout to save (must have metadata.id for existing layouts)
 * @param removedTypeFaces - `${slug}/${face}` of device-type faces removed this
 *   session (the type was deleted), deleted from disk even if a type with the
 *   same slug is back in the layout
 * @returns The saved layout UUID
 */
export async function saveLayoutToServer(
  layout: Layout,
  userImages: ImageStoreMap,
  lastKnownUpdatedAt: string | null = null,
  removedTypeFaces: ReadonlySet<string> = new Set(),
): Promise<SaveLayoutResult> {
  log("saveLayoutToServer: name=%s", layout.name);

  if (!isApiAvailable()) {
    log("saveLayoutToServer: API not available");
    throw new PersistenceError("API not available");
  }

  // Extract UUID from layout metadata if present
  // Type assertion to access metadata.id which may exist on Layout
  const layoutWithMetadata = layout as Layout & {
    metadata?: { id?: string };
  };
  const uuid =
    layoutWithMetadata.metadata &&
    typeof layoutWithMetadata.metadata === "object" &&
    typeof layoutWithMetadata.metadata.id === "string"
      ? layoutWithMetadata.metadata.id
      : undefined;

  if (!uuid) {
    log("saveLayoutToServer: no UUID in layout metadata, cannot save");
    throw new PersistenceError(
      "Layout must have a metadata.id UUID to save to server",
    );
  }

  // Server mode writes user images to disk via the asset API and saves the YAML
  // without the embedded base64 block, so an image-heavy layout stays under the
  // 1MB layout PUT cap (#2530, #2513, #1426). Each user face is resolved to its
  // verbatim bytes; a face whose bytes fail the magic-byte sniff is NOT written
  // to disk and stays embedded so a malformed migrate payload is never lost.
  // Browser-mode callers (none today) keep the full embed.
  const isServerMode = getStorageMode() === "server";
  const diskFaces: PendingDiskFace[] = [];
  const retainedImages: ImageStoreMap = new Map();

  if (isServerMode) {
    const layoutTypeSlugs = new Set(layout.device_types.map((dt) => dt.slug));
    for (const [key, deviceImages] of userImages) {
      // Placement-keyed instance images and custom device-type images (keyed by
      // the bare device-type slug, e.g. "server-1u") both go to disk. A slug
      // that is not a type in this layout, or is not wire-safe, stays embedded
      // in the YAML.
      const deviceId = diskDeviceIdFor(key, layoutTypeSlugs);
      if (deviceId === null) {
        retainedImages.set(key, deviceImages);
        continue;
      }
      for (const face of DISK_FACES) {
        const image = deviceImages[face];
        if (!image) continue;
        const resolved = resolveDiskFace(deviceId, face, image);
        if (resolved) {
          diskFaces.push({ ...resolved, key, image });
        } else {
          // Sniff failed: retain the embedded payload rather than drop it.
          const existing = retainedImages.get(key) ?? {};
          retainedImages.set(key, { ...existing, [face]: image });
        }
      }
    }
  }

  // Embed user images so server-mode saves do not silently drop them (#617).
  // In server mode the retained (sniff-failed) faces are embedded, plus any
  // disk face not confirmed on disk yet; the rest are on disk. In
  // browser mode every user image is embedded.
  // A failed listing must not block a layout save: no face counts as
  // confirmed, so every disk face stays embedded (subject to the size cap),
  // and no orphan is deleted from it. The listing is retried after the YAML.
  let onDisk: AssetListItem[] | null = null;
  let yamlContent: string;
  if (isServerMode) {
    try {
      onDisk = await listAssets(uuid);
    } catch (error) {
      log("saveLayoutToServer: asset listing failed before save %O", error);
    }
    // A face is confirmed only when its path is on disk AND these exact bytes
    // are known to be there (loaded from disk, or written by an earlier save).
    // A face replaced this session is not, so it stays embedded until its new
    // bytes are written (#3730).
    const stored = new Set(
      (onDisk ?? []).map((e) => `${e.deviceSlug}/${e.face}`),
    );
    const unconfirmed = diskFaces.filter(
      (f) => !stored.has(`${f.deviceId}/${f.face}`) || !isImageOnDisk(f.image),
    );
    const serialized = await serializeServerYaml(
      layout,
      retainedImages,
      unconfirmed,
    );
    yamlContent = serialized.yaml;
    await uploadNewOmittedFaces(
      uuid,
      serialized.omitted,
      onDisk === null ? null : stored,
      lastKnownUpdatedAt,
    );
  } else {
    yamlContent = await serializeLayoutToYaml(
      layout,
      encodeUserImagesToYaml(userImages).serialized,
    );
  }
  log(
    "saveLayoutToServer: uuid=%s yamlSize=%d bytes diskFaces=%d",
    uuid,
    yamlContent.length,
    diskFaces.length,
  );

  const url = `${API_BASE_URL}/layouts/${encodeURIComponent(uuid)}`;
  log("saveLayoutToServer: PUT %s", url);

  const headers: Record<string, string> = { "Content-Type": "text/yaml" };
  if (lastKnownUpdatedAt) {
    headers["X-Rackula-Updated-At"] = lastKnownUpdatedAt;
  }
  // Signal the one-time carrier-first migration to the server so it durably
  // backs up the prior YAML before this overwrite (#2517). Peek here, but only
  // clear the mark after a successful save: if this request fails, the retry
  // must still carry the header so the server backup is never skipped.
  const needsPreCarrierBackup = hasPreCarrierMigrationPending(uuid);
  if (needsPreCarrierBackup) {
    headers["X-Rackula-Pre-Carrier-Migration"] = "1";
  }

  const response = await fetch(url, {
    method: "PUT",
    headers,
    body: yamlContent,
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });

  if (!response.ok) {
    const error = await safeParseErrorJson(response);
    log(
      "saveLayoutToServer: error status=%d message=%s",
      response.status,
      error.error,
    );
    throw new PersistenceError(
      error.error ?? "Failed to save layout",
      response.status,
    );
  }

  // The save landed (2xx), so the server has taken the durable backup; clear
  // the mark so later saves of this layout do not re-send the header.
  if (needsPreCarrierBackup) {
    clearPreCarrierMigrationPending(uuid);
  }

  // The YAML is committed, so reconcile assets even if the response body is
  // unreadable, taking the revision from the header.
  let result: SaveLayoutResult | null = null;
  try {
    const raw: unknown = await response.json();
    result = SaveLayoutResponseSchema.parse(raw);
    log(
      "saveLayoutToServer: saved uuid=%s updatedAt=%s",
      result.id,
      result.updatedAt,
    );
  } catch (error) {
    log("saveLayoutToServer: invalid save response %O", error);
  }

  // Delete orphaned faces and write every face to disk under the revision this
  // save wrote. This runs before the function returns its success, so any
  // failed write throws and the caller never reaches a clean save state: the
  // layout stays dirty and the next autosave retries.
  //
  // With no revision at all, asset writes are skipped rather than made
  // unguarded, which could clobber a newer save's faces. The save fails and
  // stays dirty; faces not yet on disk are still embedded in the committed
  // YAML, and the next save writes them under a fresh revision.
  const revision =
    result?.updatedAt ?? response.headers.get("X-Rackula-Updated-At");
  if (isServerMode && revision) {
    // Retry a failed listing for the orphan deletes. If it fails again, faces
    // are still written, then the save reports the listing failure and stays
    // dirty so the next save cleans up.
    let listingError: unknown = null;
    if (onDisk === null) {
      try {
        onDisk = await listAssets(uuid);
      } catch (error) {
        listingError = error;
      }
    }
    await reconcileAfterYaml(
      uuid,
      diskFaces,
      onDisk ?? [],
      referencedDiskFaces(layout, removedTypeFaces),
      revision,
    );
    if (listingError) throw listingError;
  }

  if (!result) {
    throw new PersistenceError("Invalid response from API server");
  }
  return result;
}

/**
 * Upload a losing local copy to the server snapshot store before discarding it.
 * Returns true only when the snapshot was stored. Any failure (404 unknown
 * layout, network error, non-2xx) returns false so the caller keeps the copy.
 */
export async function uploadSnapshot(
  uuid: string,
  yamlContent: string,
): Promise<boolean> {
  if (!isApiAvailable()) return false;
  const url = `${API_BASE_URL}/layouts/${encodeURIComponent(uuid)}/snapshots`;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/yaml" },
      body: yamlContent,
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    if (!response.ok) {
      log("uploadSnapshot: failed uuid=%s status=%d", uuid, response.status);
      return false;
    }
    return true;
  } catch (error) {
    log("uploadSnapshot: error uuid=%s %O", uuid, error);
    return false;
  }
}

/**
 * List pre-overwrite snapshots for a layout, newest first.
 * @param uuid - The layout's UUID (stable identity)
 */
export async function listSnapshots(uuid: string): Promise<SnapshotItem[]> {
  if (!isApiAvailable()) {
    log("listSnapshots: API not available");
    return [];
  }

  const url = `${API_BASE_URL}/layouts/${encodeURIComponent(uuid)}/snapshots`;
  log("listSnapshots: fetching %s", url);

  const response = await fetch(url, {
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });

  if (!response.ok) {
    if (response.status === 404) {
      throw new PersistenceError("Layout not found", 404);
    }
    const error = await safeParseErrorJson(response);
    throw new PersistenceError(
      error.error ?? "Failed to list snapshots",
      response.status,
    );
  }

  try {
    const rawData: unknown = await response.json();
    const data = SnapshotListResponseSchema.parse(rawData);
    log("listSnapshots: found %d snapshots", data.snapshots.length);
    return data.snapshots;
  } catch (error) {
    log("listSnapshots: validation failed %O", error);
    throw new PersistenceError("Invalid response from API server");
  }
}

/**
 * Load a snapshot by layout UUID and filename, routing the YAML through the
 * same parse/validate/adapt pipeline as a normal layout load (#2042). A
 * pre-schema-bump snapshot therefore hits the migration or reject path rather
 * than bypassing it. In server mode the snapshot's custom faces are fetched from
 * the current asset store, as {@link loadSavedLayout} does.
 * @param uuid - The layout's UUID (stable identity)
 * @param filename - The snapshot filename from {@link listSnapshots}
 */
export async function loadSnapshot(
  uuid: string,
  filename: string,
): Promise<{
  layout: Layout;
  images: ImageStoreMap;
  failedImagesCount: number;
  failedKeys: string[];
}> {
  log("loadSnapshot: uuid=%s filename=%s", uuid, filename);

  if (!isApiAvailable()) {
    throw new PersistenceError("API not available");
  }

  const url = `${API_BASE_URL}/layouts/${encodeURIComponent(
    uuid,
  )}/snapshots/${encodeURIComponent(filename)}`;
  log("loadSnapshot: fetching %s", url);

  const response = await fetch(url, {
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });

  if (!response.ok) {
    if (response.status === 404) {
      throw new PersistenceError("Snapshot not found", 404);
    }
    const error = await safeParseErrorJson(response);
    throw new PersistenceError(
      error.error ?? "Failed to load snapshot",
      response.status,
    );
  }

  const declared = Number(response.headers.get("Content-Length"));
  if (Number.isFinite(declared) && declared > MAX_LAYOUT_RESPONSE_BYTES) {
    throw new PersistenceError("Snapshot data too large");
  }

  const yamlContent = await response.text();
  if (
    new TextEncoder().encode(yamlContent).length > MAX_LAYOUT_RESPONSE_BYTES
  ) {
    throw new PersistenceError("Snapshot data too large");
  }

  let parsed: Awaited<ReturnType<typeof parseLayoutYamlWithImages>>;
  try {
    parsed = await parseLayoutYamlWithImages(yamlContent);
  } catch (error) {
    log("loadSnapshot: failed to parse uuid=%s %O", uuid, error);
    throw new PersistenceError("Snapshot data is corrupted - could not parse");
  }

  // Server mode: a snapshot taken after migration references faces on disk
  // instead of embedding them, so faces the snapshot does not embed are
  // hydrated from the current asset store of the layout in the URL. A face the
  // snapshot embeds keeps its own bytes. Faces no longer on disk are reported
  // as failures, which the restore surfaces as warnings (#3730).
  if (getStorageMode() === "server") {
    const metadataId = parsed.layout.metadata?.id;
    if (metadataId && metadataId.toLowerCase() !== uuid.toLowerCase()) {
      // The snapshot names another layout: never read this layout's assets
      // for it. Report its referenced faces that are not embedded.
      log("loadSnapshot: metadata.id %s differs from %s", metadataId, uuid);
      return {
        ...parsed,
        failedImagesCount:
          parsed.failedImagesCount +
          countUnembeddedFaces(parsed.layout, metadataId, parsed.images),
      };
    }
    const { images, failedImagesCount, failedKeys } =
      await eagerFetchServerImages(parsed.layout, uuid, parsed.images, {
        preferBase: true,
      });
    return {
      layout: parsed.layout,
      images,
      failedImagesCount: parsed.failedImagesCount + failedImagesCount,
      failedKeys: [...parsed.failedKeys, ...failedKeys],
    };
  }

  return parsed;
}

/** Placed-device faces the layout references that `images` does not hold. */
function countUnembeddedFaces(
  layout: Layout,
  layoutId: string,
  images: ImageStoreMap,
): number {
  let count = 0;
  for (const device of layout.racks.flatMap((rack) => rack.devices)) {
    const held = images.get(placementKey(layoutId, device.id));
    if (device.front_image && !held?.front) count++;
    if (device.rear_image && !held?.rear) count++;
  }
  return count;
}

/**
 * Delete a saved layout by UUID
 * @param uuid - The layout's UUID (stable identity)
 */
export async function deleteSavedLayout(uuid: string): Promise<void> {
  log("deleteSavedLayout: uuid=%s", uuid);

  if (!isApiAvailable()) {
    log("deleteSavedLayout: API not available");
    throw new PersistenceError("API not available");
  }

  const url = `${API_BASE_URL}/layouts/${encodeURIComponent(uuid)}`;
  log("deleteSavedLayout: DELETE %s", url);

  const response = await fetch(url, {
    method: "DELETE",
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });

  if (!response.ok) {
    if (response.status === 404) {
      log("deleteSavedLayout: not found uuid=%s", uuid);
      throw new PersistenceError("Layout not found", 404);
    }
    const error = await safeParseErrorJson(response);
    log(
      "deleteSavedLayout: error status=%d message=%s",
      response.status,
      error.error,
    );
    throw new PersistenceError(
      error.error ?? "Failed to delete layout",
      response.status,
    );
  }

  log("deleteSavedLayout: deleted uuid=%s", uuid);
}
