/**
 * Shared placement image resolver (#3563 follow-up): the canvas and the export
 * pick the same image, and a rear-mounted half-depth placement falls back to
 * its other face so a workaround Rear Image stays visible.
 */
import { describe, it, expect } from "vitest";
import {
  imageFaceOrder,
  resolvePlacementImage,
  type ImageFace,
} from "$lib/utils/placement-image";

describe("imageFaceOrder", () => {
  it("flips a rear-mounted half-depth device", () => {
    expect(imageFaceOrder("rear", "rear", false)).toEqual(["front", "rear"]);
    expect(imageFaceOrder("front", "rear", false)).toEqual(["rear", "front"]);
  });

  it("does not flip full-depth, undefined depth, front or both", () => {
    expect(imageFaceOrder("rear", "rear", true)).toEqual(["rear"]);
    expect(imageFaceOrder("rear", "rear", undefined)).toEqual(["rear"]);
    expect(imageFaceOrder("rear", "front", false)).toEqual(["rear"]);
    expect(imageFaceOrder("rear", "both", false)).toEqual(["rear"]);
  });
});

describe("resolvePlacementImage", () => {
  const flipped: ImageFace[] = ["front", "rear"];

  it("prefers the placement image for the first face", () => {
    expect(
      resolvePlacementImage(flipped, {
        placement: { front: "pf", rear: "pr" },
        deviceType: { front: "tf" },
      }),
    ).toEqual({ kind: "image", url: "pf", face: "front" });
  });

  it("keeps a workaround placement rear image over a device-type front image", () => {
    expect(
      resolvePlacementImage(flipped, {
        placement: { rear: "pr" },
        deviceType: { front: "tf" },
      }),
    ).toEqual({ kind: "image", url: "pr", face: "rear" });
  });

  it("shows loading when the first face's ref is set but not loaded", () => {
    expect(
      resolvePlacementImage(flipped, {
        placement: { rear: "pr" },
        placementRefs: { front: true, rear: true },
        deviceType: {},
      }),
    ).toEqual({ kind: "loading", face: "front" });
  });

  it("falls back to device-type images in face order", () => {
    expect(
      resolvePlacementImage(flipped, {
        placement: {},
        deviceType: { rear: "tr" },
      }),
    ).toEqual({ kind: "image", url: "tr", face: "rear" });
  });

  it("only tries the given faces", () => {
    expect(
      resolvePlacementImage(["rear"], {
        placement: { front: "pf" },
        deviceType: { front: "tf" },
      }),
    ).toEqual({ kind: "none", face: "rear" });
  });
});
