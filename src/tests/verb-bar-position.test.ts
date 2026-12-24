/**
 * Tests for the floating verb bar positioning math (#2075, #2388)
 *
 * Covers the pure computeVerbBarPosition function: above/below placement flip,
 * low-zoom hide, and horizontal clamping. All inputs are plain numeric rects
 * with no DOM dependency.
 */
import { describe, it, expect } from "vitest";
import {
  computeVerbBarPosition,
  VERB_BAR_LOW_ZOOM_THRESHOLD,
  VERB_BAR_MARGIN,
  VERB_BAR_FLIP_THRESHOLD,
  type Rect,
  type Size,
  type VerbBarPositionInput,
} from "$lib/utils/verb-bar-position";

function makeRect(
  top: number,
  left: number,
  width: number,
  height: number,
): Rect {
  return {
    top,
    left,
    width,
    height,
    bottom: top + height,
    right: left + width,
  };
}

function input(overrides: Partial<VerbBarPositionInput>): VerbBarPositionInput {
  return {
    target: makeRect(300, 200, 120, 24),
    bar: { width: 180, height: 36 },
    viewport: { width: 1280, height: 800 },
    scale: 1,
    ...overrides,
  };
}

describe("computeVerbBarPosition - above placement", () => {
  it("places above and is visible when there is ample room", () => {
    const result = computeVerbBarPosition(input({}));
    expect(result.visible).toBe(true);
    expect(result.placement).toBe("above");
  });

  it("centres the bar horizontally over the target", () => {
    const target = makeRect(300, 200, 120, 24);
    const bar: Size = { width: 180, height: 36 };
    const result = computeVerbBarPosition(input({ target, bar }));
    const expectedLeft = target.left + target.width / 2 - bar.width / 2;
    expect(result.left).toBe(expectedLeft);
  });

  it("sets top to aboveTop when placing above", () => {
    const target = makeRect(300, 200, 120, 24);
    const bar: Size = { width: 180, height: 36 };
    const result = computeVerbBarPosition(input({ target, bar }));
    const expectedTop = target.top - VERB_BAR_MARGIN - bar.height;
    expect(result.top).toBe(expectedTop);
  });
});

describe("computeVerbBarPosition - placement flip", () => {
  it("places above when there is ample room above the target", () => {
    // target.top = 300, bar height = 36, margin = 8 -> need 44px above.
    // aboveTop = 300 - 8 - 36 = 256, well above VERB_BAR_FLIP_THRESHOLD.
    const target = makeRect(300, 200, 120, 24);
    const bar: Size = { width: 180, height: 36 };
    const result = computeVerbBarPosition(input({ target, bar }));
    expect(result.placement).toBe("above");
  });

  it("flips below when target is near the top and there is insufficient room above", () => {
    // Place the target so aboveTop would be < VERB_BAR_FLIP_THRESHOLD.
    // If VERB_BAR_FLIP_THRESHOLD = 80, target.top must be < 80 + bar.height + margin.
    // bar.height=36, margin=8 -> target.top < 124. Use target.top=20.
    const target = makeRect(20, 200, 120, 24);
    const bar: Size = { width: 180, height: 36 };
    const result = computeVerbBarPosition(input({ target, bar }));
    expect(result.placement).toBe("below");
    expect(result.visible).toBe(true);
  });

  it("sets top to just below target bottom when flipping below", () => {
    const target = makeRect(20, 200, 120, 24);
    const bar: Size = { width: 180, height: 36 };
    const result = computeVerbBarPosition(input({ target, bar }));
    const expectedTop = target.bottom + VERB_BAR_MARGIN;
    expect(result.top).toBe(expectedTop);
  });

  it("sets top to just above target top when placing above", () => {
    const target = makeRect(300, 200, 120, 24);
    const bar: Size = { width: 180, height: 36 };
    const result = computeVerbBarPosition(input({ target, bar }));
    const expectedTop = target.top - VERB_BAR_MARGIN - bar.height;
    expect(result.top).toBe(expectedTop);
  });

  it("places above exactly at the flip threshold boundary", () => {
    // target.top exactly at the minimum to remain above: flip when aboveTop < VERB_BAR_FLIP_THRESHOLD.
    // aboveTop = target.top - margin - bar.height = target.top - 44.
    // To be exactly at threshold: target.top - 44 = VERB_BAR_FLIP_THRESHOLD -> target.top = threshold + 44.
    const bar: Size = { width: 180, height: 36 };
    const targetTop = VERB_BAR_FLIP_THRESHOLD + VERB_BAR_MARGIN + bar.height;
    const target = makeRect(targetTop, 200, 120, 24);
    const result = computeVerbBarPosition(input({ target, bar }));
    expect(result.placement).toBe("above");
  });
});

describe("computeVerbBarPosition - low zoom hide", () => {
  it("is hidden when scale is just below the threshold", () => {
    const result = computeVerbBarPosition(
      input({ scale: VERB_BAR_LOW_ZOOM_THRESHOLD - 0.01 }),
    );
    expect(result.visible).toBe(false);
  });

  it("is visible at exactly the threshold", () => {
    const result = computeVerbBarPosition(
      input({ scale: VERB_BAR_LOW_ZOOM_THRESHOLD }),
    );
    expect(result.visible).toBe(true);
  });

  it("is visible above the threshold", () => {
    const result = computeVerbBarPosition(
      input({ scale: VERB_BAR_LOW_ZOOM_THRESHOLD + 0.1 }),
    );
    expect(result.visible).toBe(true);
  });

  it("returns zero coordinates when hidden", () => {
    const result = computeVerbBarPosition(
      input({ scale: VERB_BAR_LOW_ZOOM_THRESHOLD - 0.01 }),
    );
    expect(result.left).toBe(0);
    expect(result.top).toBe(0);
    expect(result.placement).toBe("above");
  });
});

describe("computeVerbBarPosition - horizontal clamping", () => {
  it("clamps left when target is near the right edge", () => {
    // target right-aligned: left=1200, width=120 -> centre at 1260
    // bar width=180: unclamped left = 1260 - 90 = 1170
    // max left = 1280 - 180 - 8 = 1092
    const target = makeRect(300, 1200, 120, 24);
    const bar: Size = { width: 180, height: 36 };
    const viewport: Size = { width: 1280, height: 800 };
    const result = computeVerbBarPosition(input({ target, bar, viewport }));
    expect(result.left).toBeLessThanOrEqual(
      viewport.width - bar.width - VERB_BAR_MARGIN,
    );
  });

  it("clamps left when target is near the left edge", () => {
    // target at left=0, width=120 -> centre at 60
    // bar width=180: unclamped left = 60 - 90 = -30
    // min left = VERB_BAR_MARGIN = 8
    const target = makeRect(300, 0, 120, 24);
    const bar: Size = { width: 180, height: 36 };
    const viewport: Size = { width: 1280, height: 800 };
    const result = computeVerbBarPosition(input({ target, bar, viewport }));
    expect(result.left).toBeGreaterThanOrEqual(VERB_BAR_MARGIN);
  });

  it("does not clamp when target is centred in the viewport", () => {
    // target centred: left=550, width=180 -> centre at 640
    // bar width=180: unclamped left = 640 - 90 = 550 (well inside viewport)
    const target = makeRect(300, 550, 180, 24);
    const bar: Size = { width: 180, height: 36 };
    const viewport: Size = { width: 1280, height: 800 };
    const result = computeVerbBarPosition(input({ target, bar, viewport }));
    const expectedLeft = target.left + target.width / 2 - bar.width / 2;
    expect(result.left).toBe(expectedLeft);
  });
});

describe("computeVerbBarPosition - flip-below viewport clamping", () => {
  it("clamps the flipped position so a tall target keeps the bar on-screen", () => {
    // A rack container is tall: its top is near the viewport top (forcing a
    // flip below) but its bottom is far below the fold. Without clamping, the
    // bar would render at target.bottom, off-screen and unreachable.
    const bar: Size = { width: 180, height: 36 };
    const viewport: Size = { width: 1280, height: 800 };
    const target = makeRect(10, 200, 480, 2000); // bottom = 2010, below the fold
    const result = computeVerbBarPosition(input({ target, bar, viewport }));
    expect(result.placement).toBe("below");
    expect(result.visible).toBe(true);
    const maxTop = viewport.height - bar.height - VERB_BAR_MARGIN;
    expect(result.top).toBeLessThanOrEqual(maxTop);
    expect(result.top + bar.height).toBeLessThanOrEqual(viewport.height);
  });

  it("leaves a short target's flipped position unclamped", () => {
    // A device row near the top flips below; its bottom is on-screen, so the
    // position stays at target.bottom + margin, not pinned to the fold.
    const bar: Size = { width: 180, height: 36 };
    const viewport: Size = { width: 1280, height: 800 };
    const target = makeRect(20, 200, 120, 24); // bottom = 44, on-screen
    const result = computeVerbBarPosition(input({ target, bar, viewport }));
    expect(result.top).toBe(target.bottom + VERB_BAR_MARGIN);
  });
});

describe("computeVerbBarPosition - above-target viewport clamping", () => {
  it("keeps the bar on-screen when the target is below the fold", () => {
    const bar: Size = { width: 180, height: 36 };
    const viewport: Size = { width: 1280, height: 800 };
    const target = makeRect(1200, 200, 120, 24);
    const result = computeVerbBarPosition(input({ target, bar, viewport }));
    expect(result.placement).toBe("above");
    expect(result.top + bar.height).toBeLessThanOrEqual(viewport.height);
  });
});

describe("computeVerbBarPosition - canvas bounds", () => {
  it("keeps the bar inside the visible canvas when side panels cover the window", () => {
    const bar: Size = { width: 180, height: 36 };
    const canvas = { left: 320, right: 960 };
    const target = makeRect(300, 900, 120, 24);
    const result = computeVerbBarPosition(input({ target, bar, canvas }));
    expect(result.left).toBeGreaterThanOrEqual(canvas.left);
    expect(result.left + bar.width).toBeLessThanOrEqual(canvas.right);
  });

  it("narrows the margins so a bar that just fits stays inside the canvas", () => {
    const bar: Size = { width: 383, height: 36 };
    const canvas = { left: 320, right: 705 };
    const target = makeRect(300, 400, 120, 24);
    const result = computeVerbBarPosition(input({ target, bar, canvas }));
    expect(result.left).toBeGreaterThanOrEqual(canvas.left);
    expect(result.left + bar.width).toBeLessThanOrEqual(canvas.right);
  });
});

describe("computeVerbBarPosition - reserved areas (#3608)", () => {
  const viewport: Size = { width: 1280, height: 800 };
  const bar: Size = { width: 180, height: 36 };
  // Lower-left zoom cluster and lower-right help button.
  const zoomCluster = makeRect(736, 12, 260, 54);
  const helpButton = makeRect(736, 1214, 54, 54);

  function intersects(a: Rect, b: Rect): boolean {
    return (
      a.left < b.right &&
      a.left + a.width > b.left &&
      a.top < b.bottom &&
      a.top + a.height > b.top
    );
  }

  function barRect(result: { left: number; top: number }): Rect {
    return makeRect(result.top, result.left, bar.width, bar.height);
  }

  it("keeps the unreserved position when nothing is in the way", () => {
    const base = input({ bar, viewport });
    const plain = computeVerbBarPosition(base);
    const reserved = computeVerbBarPosition({
      ...base,
      reserved: [zoomCluster, helpButton],
    });
    expect(reserved).toEqual(plain);
  });

  it("moves a tall rack's flipped bar off the zoom cluster at rest", () => {
    // A fitted rack whose top is near the viewport top and bottom below the
    // fold: the bar flips below and clamps to the bottom edge, over the zoom
    // cluster, unless the cluster is reserved.
    const target = makeRect(40, 20, 300, 900);
    const result = computeVerbBarPosition(
      input({ target, bar, viewport, reserved: [zoomCluster, helpButton] }),
    );
    expect(result.visible).toBe(true);
    expect(intersects(barRect(result), zoomCluster)).toBe(false);
    expect(intersects(barRect(result), helpButton)).toBe(false);
  });

  it("leaves a corner control reachable when the target is panned into that corner", () => {
    // Target panned into the lower-right corner, level with the help button,
    // so the default above placement would sit on the button.
    const target = makeRect(750, 1180, 80, 24);
    const result = computeVerbBarPosition(
      input({ target, bar, viewport, reserved: [zoomCluster, helpButton] }),
    );
    expect(intersects(barRect(result), helpButton)).toBe(false);
    expect(result.left).toBeGreaterThanOrEqual(VERB_BAR_MARGIN);
    expect(result.left + bar.width).toBeLessThanOrEqual(
      viewport.width - VERB_BAR_MARGIN,
    );
  });

  it("avoids covering the target when it moves off a reserved area", () => {
    // A device level with the zoom cluster: the default above placement would
    // overlap the cluster, and the bar must not land on the device instead.
    const target = makeRect(760, 60, 120, 24);
    const result = computeVerbBarPosition(
      input({ target, bar, viewport, reserved: [zoomCluster] }),
    );
    expect(intersects(barRect(result), zoomCluster)).toBe(false);
    expect(intersects(barRect(result), target)).toBe(false);
  });

  it("stays within the viewport when every candidate is blocked", () => {
    const everything = makeRect(0, 0, viewport.width, viewport.height);
    const result = computeVerbBarPosition(
      input({ bar, viewport, reserved: [everything] }),
    );
    expect(result.visible).toBe(true);
    expect(result.top).toBeGreaterThanOrEqual(VERB_BAR_MARGIN);
    expect(result.top + bar.height).toBeLessThanOrEqual(
      viewport.height - VERB_BAR_MARGIN,
    );
  });
});
