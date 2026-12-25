/**
 * Share URL Encoding/Decoding
 * Converts Layout <-> MinimalLayout <-> compressed base64url string
 *
 * Position handling:
 * - Internal state uses internal units (1/6U): position 9 = U1.5
 * - Share links use human U-values for readability: position 1.5 = U1.5
 * - Conversion happens on encode (internal→U) and decode (U→internal)
 *
 * Schema versions:
 * - v1: Single rack (`r` field) — legacy, decode-only
 * - v2: Multi-rack (`rs` field) with optional rack groups (`rg`)
 *
 * Encoding formats:
 * - New (default): lz-string compressToEncodedURIComponent
 * - Legacy (decode-only): pako gzip + base64url
 */

import * as pako from "pako";
import LZString from "lz-string";
import type {
  Layout,
  DeviceType,
  PlacedDevice,
  RackGroup,
  RackWidth,
} from "$lib/types";
import {
  MinimalLayoutSchema,
  MinimalLayoutV2Schema,
  CATEGORY_TO_ABBREV,
  ABBREV_TO_CATEGORY,
  SHARE_FORMAT_VERSION,
  type MinimalLayout,
  type MinimalLayoutV2,
  type MinimalDeviceType,
  type MinimalDevice,
  type MinimalRackV2,
  type MinimalRackGroup,
} from "$lib/schemas/share";
import { generateId } from "./device";
import { createDefaultRack } from "./serialization";
import { toHumanUnits, toInternalUnits } from "./position";
import { clampContainerChildPositions } from "./collision";
import { organizeRackRow } from "./rack-row";
import { importDebug } from "$lib/utils/debug";
import {
  describeValidationIssues,
  unreadableImportMessage,
  INVALID_LAYOUT_FORMAT_MESSAGE,
  type ImportValidationIssue,
} from "./import-errors";

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Normalize rack width to valid share format values (10 or 19)
 * Maps non-standard widths (21, 23) to 19; the exact width travels in `wx`
 */
function normalizeRackWidth(width: number): 10 | 19 {
  return width === 10 ? 10 : 19;
}

/**
 * The rack width a share link decodes to.
 *
 * `wx` carries the exact width when it is 21 or 23, and the encoder always
 * writes the 19 inch fallback in `w` alongside it. A link that pairs `wx` with
 * any other `w` was not written by this app, so `wx` is ignored and the
 * fallback wins. An older reader knows nothing of `wx` and uses `w`, so both
 * readers then agree on one width rather than rendering different racks.
 */
function decodeRackWidth(w: number, wx: 21 | 23 | undefined): RackWidth {
  return wx !== undefined && w === 19 ? wx : normalizeRackWidth(w);
}

/**
 * Convert a rack's devices to minimal format.
 *
 * Container children (carrier-first) are encoded with `ci` (the parent
 * carrier's index in this same array), `si` (the parent slot id), and a raw
 * 0-indexed slot position (not a human-U rail value). Synthesized carriers
 * carry `a: 1`. The array order is preserved so `ci` indices stay valid on
 * decode.
 */
function convertDevices(devices: PlacedDevice[]): MinimalDevice[] {
  // Map each device id to its index so a child can reference its parent
  // carrier positionally (ids are regenerated on decode).
  const indexById = new Map<string, number>();
  devices.forEach((d, index) => indexById.set(d.id, index));

  return devices.map((d) => {
    // Encode as a child only when the parent carrier actually resolves in this
    // same array AND a slot is set. An orphaned child (dangling container_id,
    // or parent in another rack) falls back to a rack-level encoding so its
    // human-U position is preserved instead of leaking a raw 0-index. A falsy
    // container_id (undefined or "") means rack-level (#2699, #2759, #3076).
    const parentIndex = d.container_id
      ? indexById.get(d.container_id)
      : undefined;
    const isChild = parentIndex !== undefined && d.slot_id !== undefined;
    return {
      t: d.device_type,
      // Children use their raw 0-indexed slot position; rack-level devices use
      // human-U for readability.
      p: isChild ? d.position : toHumanUnits(d.position),
      f: d.face,
      ...(d.name ? { n: d.name } : {}),
      ...(isChild ? { ci: parentIndex } : {}),
      ...(isChild ? { si: d.slot_id } : {}),
      ...(d.auto_created ? { a: 1 as const } : {}),
      ...(d.rotation ? { r: d.rotation } : {}),
    };
  });
}

/**
 * Convert minimal device types back to full DeviceType[]. Container types carry
 * their slot grid / slot_width / subdevice_role so their children resolve to
 * real slots after a round trip.
 */
function convertDeviceTypes(dt: MinimalDeviceType[]): DeviceType[] {
  return dt.map((item) => ({
    slug: item.s,
    u_height: item.h,
    ...(item.mf ? { manufacturer: item.mf } : {}),
    ...(item.m ? { model: item.m } : {}),
    colour: item.c,
    category: ABBREV_TO_CATEGORY[item.x] ?? "other",
    ...(item.sl
      ? {
          slots: item.sl.map((s) => ({
            id: s.id,
            position: { row: s.r, col: s.cl },
            ...(s.wf !== undefined ? { width_fraction: s.wf } : {}),
            ...(s.hu !== undefined ? { height_units: s.hu } : {}),
          })),
        }
      : {}),
    ...(item.sg ? { slot_gaps: item.sg } : {}),
    ...(item.ac ? { auto_created: true } : {}),
    ...(item.sw !== undefined ? { slot_width: item.sw } : {}),
    ...(item.wm !== undefined ? { width_mm: item.wm } : {}),
    ...(item.hm !== undefined ? { height_mm: item.hm } : {}),
    ...(item.sr ? { subdevice_role: item.sr } : {}),
  }));
}

/**
 * Convert minimal devices back to full PlacedDevice[].
 *
 * Container children (`ci` set) get a fresh container_id resolved from the
 * parent carrier's index, their slot_id from `si`, and a raw 0-indexed
 * position. A `ci` pointing outside the array, or at a non-carrier, is dropped
 * to a bare rack-level placement rather than trusted (untrusted share input).
 */
function convertMinimalDevices(devices: MinimalDevice[]): PlacedDevice[] {
  // Pre-generate an id per index so children can resolve their parent before
  // the parent itself is converted (order-independent).
  const idByIndex = devices.map(() => generateId());

  return devices.map((d, index) => {
    const base: PlacedDevice = {
      id: idByIndex[index]!,
      device_type: d.t,
      position: 0,
      face: d.f,
    };
    if (d.n) base.name = d.n;
    if (d.a) base.auto_created = true;
    if (d.r) base.rotation = d.r;

    // Trust a parent reference only when it points at a real, in-range
    // container device that is not itself a child. This preserves any container
    // (user-placed shelf/chassis as well as synthesized carriers) while
    // rejecting untrusted input that attaches a child to another child.
    const parent =
      d.ci !== undefined && d.ci >= 0 && d.ci < devices.length && d.ci !== index
        ? devices[d.ci]
        : undefined;
    const hasValidParent =
      parent !== undefined && d.si !== undefined && parent.ci === undefined;

    if (hasValidParent) {
      // Child: raw 0-indexed slot position, container/slot references.
      base.position = d.p;
      base.container_id = idByIndex[d.ci!]!;
      base.slot_id = d.si;
    } else {
      // Rack-level: human-U -> internal units.
      base.position = toInternalUnits(d.p);
    }
    return base;
  });
}

// =============================================================================
// Layout Conversion Functions
// =============================================================================

/**
 * Convert Layout to MinimalLayoutV2 (multi-rack)
 * Always encodes as v2 format, even for single-rack layouts.
 * Only includes device types that are actually placed in racks.
 */
export function toMinimalLayout(layout: Layout): MinimalLayoutV2 {
  if (layout.racks.length === 0) {
    throw new Error("Layout must have at least one rack");
  }

  // Racks are written in canvas order and decode assigns position from array
  // index, so the recipient sees the sender's order without a new field.
  const orderedRacks = organizeRackRow(
    layout.racks,
    layout.rack_groups ?? [],
  ).flatMap((item) => (item.kind === "rack" ? [item.rack] : item.racks));

  // Build rack ID map: real UUID -> short sequential ID
  const rackIdMap = new Map<string, string>();
  orderedRacks.forEach((rack, index) => {
    rackIdMap.set(rack.id, String(index));
  });

  // Collect used device type slugs from ALL racks (deduplicated)
  const usedSlugs = new Set<string>();
  for (const rack of layout.racks) {
    for (const device of rack.devices) {
      usedSlugs.add(device.device_type);
    }
  }

  // Validate all used slugs exist in device_types
  const availableSlugs = new Set(layout.device_types.map((t) => t.slug));
  const missingSlugs = [...usedSlugs].filter((s) => !availableSlugs.has(s));
  if (missingSlugs.length > 0) {
    throw new Error(
      `Cannot share layout: missing device types: ${missingSlugs.join(", ")}`,
    );
  }

  // Filter and convert device types (only used ones, deduplicated by slug)
  const dt: MinimalDeviceType[] = layout.device_types
    .filter((deviceType) => usedSlugs.has(deviceType.slug))
    .map((deviceType) => ({
      s: deviceType.slug,
      h: deviceType.u_height,
      ...(deviceType.manufacturer ? { mf: deviceType.manufacturer } : {}),
      ...(deviceType.model ? { m: deviceType.model } : {}),
      c: deviceType.colour,
      x: CATEGORY_TO_ABBREV[deviceType.category] ?? "o",
      // Container types carry their slot grid so children round-trip to real
      // slots (a child references slot_id, which must exist on the parent type).
      ...(deviceType.slots && deviceType.slots.length > 0
        ? {
            sl: deviceType.slots.map((s) => ({
              id: s.id,
              r: s.position.row,
              cl: s.position.col,
              ...(s.width_fraction !== undefined
                ? { wf: s.width_fraction }
                : {}),
              ...(s.height_units !== undefined ? { hu: s.height_units } : {}),
            })),
          }
        : {}),
      // A generated split travels with its cells; an all-zero list is the
      // shipped look, so it is left out rather than padding every link.
      ...(deviceType.slot_gaps && deviceType.slot_gaps.some((mm) => mm > 0)
        ? { sg: deviceType.slot_gaps }
        : {}),
      ...(deviceType.auto_created ? { ac: true } : {}),
      ...(deviceType.slot_width !== undefined
        ? { sw: deviceType.slot_width }
        : {}),
      ...(deviceType.width_mm !== undefined ? { wm: deviceType.width_mm } : {}),
      ...(deviceType.height_mm !== undefined
        ? { hm: deviceType.height_mm }
        : {}),
      ...(deviceType.subdevice_role ? { sr: deviceType.subdevice_role } : {}),
    }));

  // Convert all racks to MinimalRackV2
  const rs: MinimalRackV2[] = orderedRacks.map((rack) => ({
    i: rackIdMap.get(rack.id)!,
    n: rack.name,
    h: rack.height,
    w: normalizeRackWidth(rack.width),
    ...(rack.width === 21 || rack.width === 23 ? { wx: rack.width } : {}),
    d: convertDevices(rack.devices),
  }));

  // Convert rack groups (if present)
  const rg: MinimalRackGroup[] | undefined =
    layout.rack_groups && layout.rack_groups.length > 0
      ? layout.rack_groups.map((group, groupIndex) => {
          const missingIds = group.rack_ids.filter((id) => !rackIdMap.has(id));
          if (missingIds.length > 0) {
            console.warn(
              `Share encode: rack group ${group.name ?? `#${groupIndex}`} references unknown rack IDs: ${missingIds.join(", ")}`,
            );
          }
          return {
            rs: group.rack_ids
              .map((id) => rackIdMap.get(id))
              .filter((id): id is string => id !== undefined),
            ...(group.name ? { n: group.name } : {}),
            ...(group.layout_preset ? { p: group.layout_preset } : {}),
          };
        })
      : undefined;

  return {
    v: layout.version,
    fv: SHARE_FORMAT_VERSION,
    n: layout.name,
    rs,
    ...(rg ? { rg } : {}),
    dt,
  };
}

/**
 * Convert v1 MinimalLayout (single rack) back to full Layout
 */
function fromMinimalLayoutV1(minimal: MinimalLayout): Layout {
  const device_types = convertDeviceTypes(minimal.dt);
  const { devices } = clampContainerChildPositions(
    convertMinimalDevices(minimal.r.d),
    device_types,
  );

  const rack = createDefaultRack(
    minimal.r.n,
    minimal.r.h,
    decodeRackWidth(minimal.r.w, minimal.r.wx),
    "4-post-cabinet",
    false,
    1,
    true,
    generateId(),
  );
  rack.devices = devices;

  return {
    version: minimal.v,
    name: minimal.n,
    racks: [rack],
    device_types,
    settings: {
      display_mode: "label",
      show_labels_on_images: false,
    },
  };
}

/**
 * Convert v2 MinimalLayoutV2 (multi-rack) back to full Layout
 */
function fromMinimalLayoutV2(minimal: MinimalLayoutV2): Layout {
  const device_types = convertDeviceTypes(minimal.dt);

  // Build reverse map: shortId -> generated UUID
  const shortIdToUuid = new Map<string, string>();

  const racks = minimal.rs.map((minRack, index) => {
    const rackId = generateId();
    shortIdToUuid.set(minRack.i, rackId);

    const rack = createDefaultRack(
      minRack.n,
      minRack.h,
      decodeRackWidth(minRack.w, minRack.wx),
      "4-post-cabinet",
      false,
      1,
      true,
      rackId,
    );
    rack.devices = clampContainerChildPositions(
      convertMinimalDevices(minRack.d),
      device_types,
    ).devices;
    // Array order is rack order (#3378); older links decode in their array order.
    rack.position = index;
    return rack;
  });

  // Convert rack groups (translate short IDs back to UUIDs)
  const rack_groups: RackGroup[] | undefined =
    minimal.rg && minimal.rg.length > 0
      ? minimal.rg.map((group, groupIndex) => {
          const unknownIds = group.rs.filter(
            (shortId) => !shortIdToUuid.has(shortId),
          );
          if (unknownIds.length > 0) {
            console.warn(
              `Share decode: rack group ${group.n ?? `#${groupIndex}`} references unknown short IDs: ${unknownIds.join(", ")}`,
            );
          }
          return {
            id: generateId(),
            rack_ids: group.rs
              .map((shortId) => shortIdToUuid.get(shortId))
              .filter((id): id is string => id !== undefined),
            ...(group.n ? { name: group.n } : {}),
            ...(group.p ? { layout_preset: group.p } : {}),
          };
        })
      : undefined;

  return {
    version: minimal.v,
    name: minimal.n,
    racks,
    ...(rack_groups ? { rack_groups } : {}),
    device_types,
    settings: {
      display_mode: "label",
      show_labels_on_images: false,
    },
  };
}

/**
 * Share-link validation issues carry Zod paths built from the minimal
 * format's abbreviated transport keys (`rs`, `dt`, `f`, ... - see the
 * key-mapping comment at the top of this file), not the user-facing field
 * names {@link describeValidationIssues}'s field-humanizer expects. Passing
 * a nested issue straight through would surface wire-format internals like
 * "R n must be text" instead of plain language (#2989 follow-up). A
 * root-level type mismatch (empty path - the whole decoded payload isn't an
 * object) has no transport key to leak, so it still gets the shared
 * helper's specific message; any issue nested under a transport key falls
 * back to the generic invalid-layout copy instead.
 */
function describeShareValidationIssues(
  issues: ImportValidationIssue[],
): string {
  if (issues.length === 1 && issues[0]!.path.length > 0) {
    return INVALID_LAYOUT_FORMAT_MESSAGE;
  }
  return describeValidationIssues(issues);
}

// =============================================================================
// Encoding/Decoding Functions
// =============================================================================

/**
 * Base64url encode (URL-safe base64)
 */
export function base64UrlEncode(data: Uint8Array): string {
  let binary = "";
  const chunkSize = 8192;
  for (let i = 0; i < data.length; i += chunkSize) {
    binary += String.fromCharCode(...data.subarray(i, i + chunkSize));
  }
  const base64 = btoa(binary);
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Base64url decode
 */
function base64UrlDecode(str: string): Uint8Array {
  const base64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/**
 * Encode Layout to URL-safe compressed string
 * Always encodes as v2 format.
 * Returns null if encoding fails (e.g., missing device types), or if the
 * layout has no racks yet.
 */
export function encodeLayout(layout: Layout): string | null {
  // Zero racks is an expected "nothing to share yet" state (for example the
  // Share dialog computing its preview before any rack exists), not an
  // encoding error: skip toMinimalLayout's throw and the console.warn below,
  // which would otherwise fire on every such call (R6d/#2988).
  if (layout.racks.length === 0) {
    return null;
  }
  try {
    const minimal = toMinimalLayout(layout);
    const json = JSON.stringify(minimal);
    return LZString.compressToEncodedURIComponent(json);
  } catch (error) {
    console.warn("Share link encode failed:", error);
    return null;
  }
}

export interface DecodeResult {
  layout: Layout | null;
  error?: string;
}

/**
 * Maximum length of an encoded `?l=` value accepted by decodeLayout, in
 * characters. Checked before any base64 decode or decompression so a crafted
 * link cannot spend CPU/memory inflating before being rejected.
 *
 * Kept small on purpose: lz-string (the primary format) has no streaming decode,
 * so it fully materializes its output before we can measure it. Capping the
 * input is the only way to bound that transient, and lz-string's ratio against
 * crafted repetitive input climbs past 2000:1. 64 KB stays well above the
 * largest realistic layout (an extreme 100-rack/4200-device layout encodes to
 * ~35 KB; normal links are a few KB) while keeping the worst-case lz-string
 * transient far below the unbounded status quo.
 */
export const MAX_ENCODED_LENGTH = 64 * 1024;

/**
 * Maximum number of decompressed bytes accepted by decodeLayout. Bounds the
 * decompression-bomb surface: inflation aborts once output exceeds this. Chosen
 * comfortably above any real layout (which serialize to well under 1 MB).
 */
export const MAX_DECOMPRESSED_BYTES = 8 * 1024 * 1024;

/**
 * Inflate a pako/gzip payload to a string, aborting if output exceeds
 * MAX_DECOMPRESSED_BYTES. Uses an incremental Inflate instance so a high-ratio
 * payload cannot buffer its entire output before the cap is enforced.
 * Throws on malformed input or when the size ceiling is exceeded.
 */
function inflateBounded(compressed: Uint8Array): string {
  const inflator = new pako.Inflate();
  // pako 3.x emits Uint8Array chunks. Count decompressed bytes directly (the
  // chunk's byte length) so the ceiling is enforced in the same unit as
  // MAX_DECOMPRESSED_BYTES; a character count would under-measure multi-byte
  // UTF-8. Decode with a single streaming TextDecoder so a multi-byte sequence
  // split across a chunk boundary is reassembled correctly.
  const decoder = new TextDecoder();
  let result = "";
  let byteLength = 0;

  inflator.onData = (chunk: Uint8Array) => {
    byteLength += chunk.length;
    if (byteLength > MAX_DECOMPRESSED_BYTES) {
      // Throw from the chunk callback to abort pako's inflate loop early, so a
      // high-ratio payload cannot finish inflating its full output.
      throw new Error("Decompressed share link exceeds size limit");
    }
    result += decoder.decode(chunk, { stream: true });
  };

  inflator.push(compressed, true);

  if (inflator.err) {
    throw new Error(inflator.msg || "Failed to inflate share link");
  }
  // Flush any bytes the streaming decoder buffered from a trailing partial
  // sequence. Those bytes were already counted above, so no further check.
  result += decoder.decode();
  return result;
}

/**
 * Decode URL-safe compressed string to Layout
 * Supports both v1 (single rack) and v2 (multi-rack) formats.
 * Detects version by field presence: `r` = v1, `rs` = v2.
 * Returns DecodeResult with layout and optional error context.
 */
export function decodeLayout(encoded: string): DecodeResult {
  try {
    // Reject over-length input before any base64 decode or decompression so a
    // crafted link cannot spend CPU/memory inflating before being rejected.
    if (encoded.length > MAX_ENCODED_LENGTH) {
      return { layout: null, error: "Share link is too large" };
    }

    // Try lz-string first (new format); returns null for legacy pako-encoded URLs
    let json = LZString.decompressFromEncodedURIComponent(encoded);

    if (json) {
      // Guard the lz-string output too: it is also attacker-controlled.
      if (json.length > MAX_DECOMPRESSED_BYTES) {
        return { layout: null, error: "Share link is too large" };
      }
    } else {
      // Fall back to pako for URLs encoded before the lz-string migration.
      // inflateBounded aborts if output exceeds the decompressed ceiling.
      const compressed = base64UrlDecode(encoded);
      json = inflateBounded(compressed);
    }
    const parsed = JSON.parse(json);

    // Detect v1 vs v2 by field presence. Guard against JSON primitives
    // (null, a string, a number, a boolean): `"rs" in parsed` throws for
    // those, but they decoded successfully and are simply the wrong shape,
    // so route them to the v1 schema's invalid-layout message instead of
    // misreporting them as an unreadable/undecodable payload.
    if (parsed !== null && typeof parsed === "object" && "rs" in parsed) {
      const result = MinimalLayoutV2Schema.safeParse(parsed);
      if (!result.success) {
        importDebug.validation(
          "Share link v2 validation failed: %O",
          result.error,
        );
        return {
          layout: null,
          error: describeShareValidationIssues(result.error.issues),
        };
      }
      return { layout: fromMinimalLayoutV2(result.data) };
    }

    // v1 fallback
    const result = MinimalLayoutSchema.safeParse(parsed);
    if (!result.success) {
      importDebug.validation(
        "Share link v1 validation failed: %O",
        result.error,
      );
      return {
        layout: null,
        error: describeShareValidationIssues(result.error.issues),
      };
    }
    return { layout: fromMinimalLayoutV1(result.data) };
  } catch (error) {
    importDebug.validation("Share link decode failed: %O", error);
    return { layout: null, error: unreadableImportMessage("share-link") };
  }
}

// =============================================================================
// URL Helper Functions
// =============================================================================

/**
 * Generate full share URL for a layout
 * Returns null if encoding fails
 */
export function generateShareUrl(layout: Layout): string | null {
  const encoded = encodeLayout(layout);
  if (!encoded) return null;

  const baseUrl =
    typeof window !== "undefined"
      ? window.__RACKULA_CONFIG__?.shareBaseUrl ||
        window.location.origin + window.location.pathname
      : "https://app.racku.la/";
  return `${baseUrl}?l=${encoded}`;
}

/**
 * Longest share URL offered as a link, in characters. A longer URL may not
 * open at all: nginx rejects a request line over its default 8 KB header
 * buffer, and Cloudflare caps URLs at 16 KB (#3378).
 */
export const MAX_SHARE_URL_LENGTH = 8000;

export interface ShareOmissions {
  /** Ports on placed devices, which a link does not carry */
  ports: number;
  /** Connections, which a link does not carry */
  connections: number;
}

/** What this layout loses in a share link, for the Share dialog (#3378). */
export function summarizeShareOmissions(layout: Layout): ShareOmissions {
  const portsBySlug = new Map(
    layout.device_types.map((t) => [t.slug, t.interfaces?.length ?? 0]),
  );
  let ports = 0;
  for (const rack of layout.racks) {
    for (const device of rack.devices) {
      ports += portsBySlug.get(device.device_type) ?? 0;
    }
  }
  return { ports, connections: layout.connections?.length ?? 0 };
}

/**
 * Get share parameter from current URL
 * Returns null if not present
 */
export function getShareParam(): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  return params.get("l");
}

/**
 * Clear share parameter from URL without reload
 * Uses history.replaceState to update URL cleanly
 */
export function clearShareParam(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.delete("l");
  window.history.replaceState({}, "", url.toString());
}
