/**
 * Pure verb bar positioning math (#2075, #2388)
 *
 * Computes where to render a floating verb bar relative to a selected object.
 * No DOM access, no globals - all inputs are plain numeric rects so the
 * function is deterministic and unit-testable in isolation.
 *
 * Rules:
 * 1. LOW ZOOM: hidden when scale < VERB_BAR_LOW_ZOOM_THRESHOLD.
 * 2. HORIZONTAL: centred over the target, clamped within viewport margins.
 * 3. VERTICAL: placed above the target by default. Flips to below when the
 *    computed above-top would be less than VERB_BAR_FLIP_THRESHOLD pixels
 *    from the viewport top, so the bar does not occlude the device label
 *    or sit off-screen when the device is near the rack header. The flipped
 *    position is clamped to the viewport so a tall target (e.g. a rack) cannot
 *    push the bar off-screen.
 * 4. RESERVED AREAS: when the bar would intersect a reserved rect (a fixed
 *    canvas control such as the zoom cluster or help button), it moves to the
 *    nearest candidate position that clears every reserved rect, preferring
 *    positions that also clear the target. When nothing clears, the bar keeps
 *    the candidate with the least reserved overlap (#3608).
 */

/** Viewport-space bounding rectangle using plain numbers (no DOM dependency). */
export interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
  bottom: number;
  right: number;
}

/** A width/height pair in pixels. */
export interface Size {
  width: number;
  height: number;
}

export interface VerbBarPositionInput {
  /** Viewport-space rect of the selected object the bar points at (device row, or rack name). */
  target: Rect;
  /** Measured size of the bar. */
  bar: Size;
  /** Viewport dimensions, for horizontal clamping. */
  viewport: Size;
  /** Current canvas zoom scale (1 = 100%). */
  scale: number;
  /** Viewport-space rects the bar must not cover (fixed canvas controls). */
  reserved?: Rect[];
  /**
   * Viewport-space horizontal extent of the visible canvas. Side panels cover
   * the rest of the window, so the bar stays within this span when given.
   */
  canvas?: { left: number; right: number };
}

export type VerbBarPlacement = "above" | "below";

export interface VerbBarPosition {
  visible: boolean;
  left: number;
  top: number;
  placement: VerbBarPlacement;
}

/** Gap in px between the bar and the target edge. */
export const VERB_BAR_MARGIN = 8;

/** Bar is hidden when zoom is below this scale to keep the UI uncluttered. */
export const VERB_BAR_LOW_ZOOM_THRESHOLD = 0.5;

/**
 * Minimum viewport-top distance (px) for the above position.
 * When the computed above-top is less than this, the bar flips below the
 * target to avoid occluding the device label or sitting off-screen.
 */
export const VERB_BAR_FLIP_THRESHOLD = 80;

/**
 * Compute viewport coordinates for a floating verb bar.
 *
 * Returns visible:false when zoomed out below the threshold. Otherwise
 * returns the clamped horizontal position and a vertical position that is
 * above the target by default, flipping to below when the device is near
 * the top of the viewport.
 */
export function computeVerbBarPosition(
  input: VerbBarPositionInput,
): VerbBarPosition {
  const { target, bar, viewport, scale, reserved = [], canvas } = input;

  if (scale < VERB_BAR_LOW_ZOOM_THRESHOLD) {
    return { visible: false, left: 0, top: 0, placement: "above" };
  }

  const spanLeft = canvas?.left ?? 0;
  const spanRight = canvas?.right ?? viewport.width;
  // Shrink the side margins when the bar fits the span but both margins do not.
  const inset = Math.max(
    0,
    Math.min(VERB_BAR_MARGIN, (spanRight - spanLeft - bar.width) / 2),
  );
  const minLeft = spanLeft + inset;
  const maxLeft = Math.max(minLeft, spanRight - bar.width - inset);
  const maxTop = viewport.height - bar.height - VERB_BAR_MARGIN;
  const clampLeft = (left: number) =>
    Math.max(minLeft, Math.min(left, maxLeft));
  // Clamp to the viewport. A tall target (e.g. a rack container) can have its
  // bottom far below the fold, which would otherwise push the bar off-screen
  // and out of reach.
  const clampTop = (top: number) =>
    Math.max(VERB_BAR_MARGIN, Math.min(top, maxTop));

  // Horizontal: centre over the target, clamped within viewport margins.
  const left = clampLeft(target.left + target.width / 2 - bar.width / 2);

  // Vertical: prefer above, but flip below when there is insufficient room.
  const aboveTop = target.top - VERB_BAR_MARGIN - bar.height;
  const belowTop = clampTop(target.bottom + VERB_BAR_MARGIN);
  const flip = aboveTop < VERB_BAR_FLIP_THRESHOLD;
  const preferred = { left, top: flip ? belowTop : clampTop(aboveTop) };

  const overlap = (pos: { left: number; top: number }, r: Rect) => {
    const w =
      Math.min(pos.left + bar.width, r.right) - Math.max(pos.left, r.left);
    const h =
      Math.min(pos.top + bar.height, r.bottom) - Math.max(pos.top, r.top);
    return w > 0 && h > 0 ? w * h : 0;
  };
  const reservedOverlap = (pos: { left: number; top: number }) =>
    reserved.reduce((sum, r) => sum + overlap(pos, r), 0);

  if (reservedOverlap(preferred) === 0) {
    return { visible: true, ...preferred, placement: flip ? "below" : "above" };
  }

  // Candidate edges: the target's above and below slots, and the slots flush
  // against each side of every reserved rect.
  const tops = [preferred.top, flip ? clampTop(aboveTop) : belowTop];
  const lefts = [left];
  for (const r of reserved) {
    tops.push(
      clampTop(r.top - VERB_BAR_MARGIN - bar.height),
      clampTop(r.bottom + VERB_BAR_MARGIN),
    );
    lefts.push(
      clampLeft(r.right + VERB_BAR_MARGIN),
      clampLeft(r.left - VERB_BAR_MARGIN - bar.width),
    );
  }
  const candidates = tops.flatMap((top) =>
    lefts.map((l) => ({ left: l, top })),
  );
  const distance = (pos: { left: number; top: number }) =>
    Math.abs(pos.left - preferred.left) + Math.abs(pos.top - preferred.top);
  const nearest = (list: { left: number; top: number }[]) =>
    list.reduce<{ left: number; top: number } | null>(
      (best, pos) => (!best || distance(pos) < distance(best) ? pos : best),
      null,
    );

  const clear = candidates.filter((pos) => reservedOverlap(pos) === 0);
  // Only insist on clearing the target when the preferred slot did: a rack
  // target can be taller than the viewport, leaving no slot beside it.
  const clearOfTarget =
    overlap(preferred, target) === 0
      ? clear.filter((pos) => overlap(pos, target) === 0)
      : [];
  const chosen =
    nearest(clearOfTarget) ??
    nearest(clear) ??
    candidates.reduce((best, pos) =>
      reservedOverlap(pos) < reservedOverlap(best) ? pos : best,
    );

  return {
    visible: true,
    ...chosen,
    placement: chosen.top < target.top ? "above" : "below",
  };
}
