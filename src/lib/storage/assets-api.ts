/**
 * Client transport for the server-mode asset API (#2513).
 *
 * Wraps the endpoints under `/assets`:
 *   PUT/GET/DELETE /assets/:layoutId/:deviceId/:face
 *   GET            /assets/:layoutId            (listing, for the save reconcile)
 *
 * The `:deviceId` path segment is either the placed-device instance UUID (the
 * `deviceId` portion of a placement key) or, for a custom device-type image, the
 * device-type slug; never the full colon-namespaced placement key.
 * `deviceKeyForWire` and `deviceTypeKeyForWire` enforce this: each asserts the
 * segment has no colon and no path characters, so a malformed key can never
 * widen the server's path-traversal surface. The server `DeviceSlugSchema`
 * (`api/src/storage/assets.ts`) is the backstop; both shapes pass it unchanged.
 *
 * Server-mode only. No save/load wiring lives here; the Save (#2530) and Load
 * (#2531) layers build on these helpers.
 */
import { z } from "zod";
import { API_BASE_URL, PersistenceError } from "./api";
import { isApiAvailable } from "./availability.svelte";
import {
  SUPPORTED_IMAGE_FORMATS,
  MAX_IMAGE_SIZE_BYTES,
} from "$lib/types/constants";
import {
  deviceIdFromPlacementKey,
  isPlacementKey,
} from "$lib/utils/placement-key";
import { persistenceDebug } from "$lib/utils/debug";
import type { ImageData } from "$lib/types/images";

const log = persistenceDebug.api;

/** Default timeout for asset requests (10 seconds), matching the layout API. */
const ASSET_TIMEOUT_MS = 10_000;

/**
 * Header naming the layout revision (the YAML updatedAt) an asset write belongs
 * to. The server rejects the write with 409 when the layout has moved on, so a
 * stale save cannot replace or delete a newer save's faces (#3730).
 */
const REVISION_HEADER = "X-Rackula-Updated-At";

/** Request headers for an asset write, with the revision guard when known. */
function writeHeaders(
  revision: string | null | undefined,
  extra: Record<string, string> = {},
): Record<string, string> {
  return revision ? { ...extra, [REVISION_HEADER]: revision } : extra;
}

/**
 * Image-store entries whose exact bytes are known to be on the server: loaded
 * from disk, or written by a save. Keyed by entry identity, since a replaced
 * face gets a new entry. The save only stops embedding a face in the YAML once
 * its current entry is here, so a replacement is never stripped before its new
 * bytes are written (#3730).
 */
const imagesOnDisk = new WeakSet<ImageData>();

/** Record that an image-store entry's bytes are stored on the server. */
export function markImageOnDisk(image: ImageData): void {
  imagesOnDisk.add(image);
}

/** True when an image-store entry's bytes are known to be on the server. */
export function isImageOnDisk(image: ImageData): boolean {
  return imagesOnDisk.has(image);
}

/** A persisted asset is stored per physical face; "both" is not an on-disk face. */
export type AssetFace = "front" | "rear";

/**
 * A bare lowercase UUID: 32 hex digits in 8-4-4-4-12 groups. This is what
 * `generateId()` (`src/lib/utils/device.ts`) emits and what the server
 * `DeviceSlugSchema` accepts unchanged. The pattern forbids colons, dots,
 * slashes, and backslashes by construction, so it doubles as the wire-safety
 * gate for the `:deviceId` path segment.
 */
const BARE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Resolve the wire-safe `:deviceId` path segment from a placement image key.
 *
 * Extracts the device id via {@link deviceIdFromPlacementKey} (handling both
 * the namespaced `placement-{layoutId}:{deviceId}` and legacy
 * `placement-{deviceId}` shapes), then asserts the result is a bare lowercase
 * UUID. Throws a {@link PersistenceError} otherwise, so a colon-bearing or
 * path-character-bearing segment can never reach the server.
 */
export function deviceKeyForWire(placementKey: string): string {
  if (!isPlacementKey(placementKey)) {
    throw new PersistenceError(
      `Unsafe asset device key: expected a "placement-" key, got "${placementKey}"`,
    );
  }
  const deviceId = deviceIdFromPlacementKey(placementKey);
  if (!BARE_UUID.test(deviceId)) {
    throw new PersistenceError(
      `Unsafe asset device key: expected a bare lowercase UUID, got "${deviceId}"`,
    );
  }
  return deviceId;
}

/**
 * The server `DeviceSlugSchema` pattern (`api/src/storage/asset-validation.ts`):
 * lowercase alphanumerics with inner hyphens/underscores, so it forbids colons,
 * dots, slashes, and backslashes by construction.
 */
const SERVER_DEVICE_SLUG = /^[a-z0-9][a-z0-9_-]*[a-z0-9]$|^[a-z0-9]$/;
const SERVER_DEVICE_SLUG_MAX = 200;

/** True when the server would accept `segment` as an asset folder name. */
function isServerDeviceSlug(segment: string): boolean {
  return (
    segment.length <= SERVER_DEVICE_SLUG_MAX && SERVER_DEVICE_SLUG.test(segment)
  );
}

/** True for an asset folder that holds a placed device's faces. */
export function isPlacedDeviceAssetSlug(deviceSlug: string): boolean {
  return BARE_UUID.test(deviceSlug);
}

/**
 * Resolve the wire-safe `:deviceId` path segment for a custom device-type image,
 * which the image store keys by the bare device-type slug.
 *
 * Device-type faces share the layout's assets folder with placed-device faces,
 * so the slug must pass the server slug validator and must not be UUID-shaped:
 * a UUID-shaped slug would be indistinguishable from a placed device's folder.
 * Throws a {@link PersistenceError} otherwise; callers keep such an image
 * embedded rather than failing the save.
 */
export function deviceTypeKeyForWire(slug: string): string {
  if (!isServerDeviceSlug(slug) || isPlacedDeviceAssetSlug(slug)) {
    throw new PersistenceError(
      `Unsafe asset device-type key: "${slug}" is not a wire-safe slug`,
    );
  }
  return slug;
}

/**
 * Listing entry from `GET /assets/:layoutId` (route added in the Save issue).
 * `deviceSlug` is a placed-device UUID or a custom device-type slug, constrained
 * to the server slug pattern, so malformed server data (a colon, a path char) is
 * rejected before it reaches the save reconcile.
 */
const AssetListItemSchema = z.object({
  deviceSlug: z.string().refine(isServerDeviceSlug),
  face: z.enum(["front", "rear"]),
  ext: z.string().min(1),
  size: z.number().int().nonnegative(),
});

const AssetListResponseSchema = z.object({
  assets: z.array(AssetListItemSchema),
});

/**
 * One on-disk asset face, as returned by `listAssets`. `deviceSlug` is the
 * placed-device instance UUID or a custom device-type slug; `face` is the physical face;
 * `ext` is the stored file extension; `size` is the byte length on disk. The
 * save reconcile set-diffs these against the layout's current custom faces.
 */
export type AssetListItem = z.infer<typeof AssetListItemSchema>;

/**
 * Build the asset endpoint URL for one placed-device image face.
 *
 * Every path segment is percent-encoded; the `:deviceId` segment must already
 * be a bare lowercase UUID (use {@link deviceKeyForWire} to derive it from a
 * placement key). Exported so the load layer can address a face directly (for
 * example as an `<img>` src) without re-fetching it as a Blob.
 */
export function assetUrl(
  layoutId: string,
  deviceId: string,
  face: AssetFace,
): string {
  return `${API_BASE_URL}/assets/${encodeURIComponent(
    layoutId,
  )}/${encodeURIComponent(deviceId)}/${encodeURIComponent(face)}`;
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const text = await response.text();
    try {
      const data: unknown = JSON.parse(text);
      if (data && typeof data === "object" && "error" in data) {
        return String((data as { error: unknown }).error);
      }
    } catch {
      // fall through to raw text
    }
    return text || response.statusText || "Unknown error";
  } catch {
    return response.statusText || "Unknown error";
  }
}

/**
 * Upload one image face for a placed device.
 *
 * Pre-checks the content type against the raster allowlist (rejecting SVG and
 * anything else) and the 5MB size limit client-side, so a doomed PUT is never
 * issued. The server is the backstop: it re-validates the type, the 5MB body
 * limit (413), and the per-layout asset quota (507). Those server statuses
 * surface as typed {@link PersistenceError}s, as does a 409 when `revision` is
 * no longer the layout's current revision.
 */
export async function putAsset(
  layoutId: string,
  deviceId: string,
  face: AssetFace,
  blob: Blob,
  contentType: string,
  revision?: string | null,
): Promise<void> {
  if (!isApiAvailable()) {
    throw new PersistenceError("API not available");
  }

  if (!SUPPORTED_IMAGE_FORMATS.includes(contentType)) {
    const allowed = SUPPORTED_IMAGE_FORMATS.map((f) =>
      f.replace("image/", "").toUpperCase(),
    ).join(", ");
    throw new PersistenceError(
      `Unsupported image type: ${contentType}. Must be ${allowed}.`,
    );
  }

  if (blob.size > MAX_IMAGE_SIZE_BYTES) {
    throw new PersistenceError(
      `Image too large: ${blob.size} bytes (max ${MAX_IMAGE_SIZE_BYTES})`,
      413,
    );
  }

  const url = assetUrl(layoutId, deviceId, face);
  log("putAsset: PUT %s (%s)", url, contentType);

  const response = await fetch(url, {
    method: "PUT",
    headers: writeHeaders(revision, { "Content-Type": contentType }),
    body: blob,
    signal: AbortSignal.timeout(ASSET_TIMEOUT_MS),
  });

  if (!response.ok) {
    const message = await errorMessage(response);
    log("putAsset: error status=%d message=%s", response.status, message);
    throw new PersistenceError(message, response.status);
  }
}

/**
 * Fetch one image face for a placed device as a Blob. The load layer
 * eager-fetches every custom face with this and stores the bytes so render and
 * export reuse the existing blob path.
 */
export async function getAssetBlob(
  layoutId: string,
  deviceId: string,
  face: AssetFace,
): Promise<Blob> {
  if (!isApiAvailable()) {
    throw new PersistenceError("API not available");
  }

  const url = assetUrl(layoutId, deviceId, face);
  log("getAssetBlob: GET %s", url);

  const response = await fetch(url, {
    signal: AbortSignal.timeout(ASSET_TIMEOUT_MS),
  });

  if (!response.ok) {
    const message = await errorMessage(response);
    log("getAssetBlob: error status=%d message=%s", response.status, message);
    throw new PersistenceError(message, response.status);
  }

  return response.blob();
}

/**
 * Delete one image face for a placed device (used by the save reconcile).
 *
 * Idempotent: a 404 means the face is already absent, which is the desired end
 * state for a reconcile, so it resolves as a successful no-op rather than
 * failing the save. A concurrent delete or a stale listing must not abort the
 * reconcile loop. A stale `revision` rejects with a 409 {@link PersistenceError}.
 */
export async function deleteAsset(
  layoutId: string,
  deviceId: string,
  face: AssetFace,
  revision?: string | null,
): Promise<void> {
  if (!isApiAvailable()) {
    throw new PersistenceError("API not available");
  }

  const url = assetUrl(layoutId, deviceId, face);
  log("deleteAsset: DELETE %s", url);

  const response = await fetch(url, {
    method: "DELETE",
    headers: writeHeaders(revision),
    signal: AbortSignal.timeout(ASSET_TIMEOUT_MS),
  });

  if (response.status === 404) {
    log("deleteAsset: 404 (already absent), treating as no-op");
    return;
  }

  if (!response.ok) {
    const message = await errorMessage(response);
    log("deleteAsset: error status=%d message=%s", response.status, message);
    throw new PersistenceError(message, response.status);
  }
}

/**
 * List the faces present on disk for a layout, for the save-time set-diff
 * reconcile. Targets `GET /assets/:layoutId` (the listing route is added in the
 * Save issue, #2530; this helper is its client).
 */
export async function listAssets(layoutId: string): Promise<AssetListItem[]> {
  if (!isApiAvailable()) {
    throw new PersistenceError("API not available");
  }

  const url = `${API_BASE_URL}/assets/${encodeURIComponent(layoutId)}`;
  log("listAssets: GET %s", url);

  const response = await fetch(url, {
    signal: AbortSignal.timeout(ASSET_TIMEOUT_MS),
  });

  if (!response.ok) {
    const message = await errorMessage(response);
    log("listAssets: error status=%d message=%s", response.status, message);
    throw new PersistenceError(message, response.status);
  }

  try {
    const raw: unknown = await response.json();
    return AssetListResponseSchema.parse(raw).assets;
  } catch (error) {
    log("listAssets: validation failed %O", error);
    throw new PersistenceError("Invalid asset listing from API server");
  }
}
