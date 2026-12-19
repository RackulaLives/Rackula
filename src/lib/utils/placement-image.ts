/**
 * Picks the image to draw for a placement in a rack view. Shared by the canvas
 * (RackDevice.svelte) and the export (export/svg.ts) so the two agree.
 */
import type { DeviceFace } from "$lib/types";

export type ImageFace = "front" | "rear";

type FaceUrls = Partial<Record<ImageFace, string>>;

export interface ImageCandidates {
  /** Loaded placement image URLs, per face */
  placement: FaceUrls;
  /** Faces whose placement image the layout references, loaded or not */
  placementRefs?: Partial<Record<ImageFace, boolean>>;
  /** Device-type image URLs, per face */
  deviceType: FaceUrls;
}

export type ResolvedImage =
  | { kind: "image"; url: string; face: ImageFace }
  | { kind: "loading"; face: ImageFace }
  | { kind: "none"; face: ImageFace };

/**
 * Faces to try, in order, for a placement seen from `view`. A half-depth
 * device mounted on the rear faces the back of the rack, so the rear view
 * shows its front (#3563). It falls back to the face in view, which keeps an
 * image uploaded as a Rear Image before that change visible.
 */
export function imageFaceOrder(
  view: ImageFace,
  mountedFace: DeviceFace | undefined,
  isFullDepth: boolean | undefined,
): ImageFace[] {
  if (isFullDepth === false && mountedFace === "rear") {
    return [view === "rear" ? "front" : "rear", view];
  }
  return [view];
}

/**
 * Placement images win over device-type images at every face. A placement
 * image the layout references but that is not loaded yet resolves to
 * "loading", so its load state is not masked by another image.
 */
export function resolvePlacementImage(
  faces: ImageFace[],
  candidates: ImageCandidates,
): ResolvedImage {
  for (const face of faces) {
    const url = candidates.placement[face];
    if (url) return { kind: "image", url, face };
    if (candidates.placementRefs?.[face]) return { kind: "loading", face };
  }
  for (const face of faces) {
    const url = candidates.deviceType[face];
    if (url) return { kind: "image", url, face };
  }
  return { kind: "none", face: faces[0] ?? "front" };
}
