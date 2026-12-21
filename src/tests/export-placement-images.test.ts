/**
 * Export placement images (#1902)
 *
 * Placement images (custom front/rear photos keyed by `placement-{id}`) render
 * in the editor (RackDevice.svelte) but were dropped from exports because the
 * export renderer only looked images up by device-type slug. These tests pin the
 * placement-first, per-face lookup that mirrors the editor.
 */

import { describe, it, expect } from "vitest";
import { generateExportSVG } from "$lib/utils/export";
import type { ExportOptions } from "$lib/types";
import type { ImageStoreMap } from "$lib/types/images";
import {
  createTestRack,
  createTestDeviceType,
  createTestDevice,
  createTestContainerType,
  createTestContainerChild,
} from "./factories";

const baseOptions: ExportOptions = {
  format: "png",
  scope: "all",
  includeNames: true,
  includeLegend: false,
  background: "solid",
  displayMode: "image",
};

// Collects rendered image hrefs, keeping only data URLs. The test fixtures use
// data: URLs exclusively, so this isolates the placement/slug images under test
// from any bundled (static-path) images.
function imageHrefs(svg: SVGElement): string[] {
  return Array.from(svg.getElementsByTagName("image"))
    .map((el) => el.getAttribute("href") ?? "")
    .filter((href) => href.startsWith("data:"));
}

describe("export placement images (#1902)", () => {
  it("renders a placement image in the export, not just the device-type image", () => {
    const deviceType = createTestDeviceType({
      slug: "test-device",
      u_height: 2,
      is_full_depth: true,
    });
    const placed = createTestDevice({
      id: "dev-1",
      device_type: "test-device",
      position: 10,
      face: "both",
    });
    const rack = createTestRack({ devices: [placed] });

    const images: ImageStoreMap = new Map();
    images.set("placement-dev-1", {
      front: {
        dataUrl: "data:image/png;base64,PLACEMENTFRONT",
        filename: "placement-front.png",
      },
    });
    images.set("test-device", {
      front: {
        dataUrl: "data:image/png;base64,SLUGFRONT",
        filename: "slug-front.png",
      },
      rear: {
        dataUrl: "data:image/png;base64,SLUGREAR",
        filename: "slug-rear.png",
      },
    });

    const svg = generateExportSVG(
      [rack],
      [deviceType],
      {
        ...baseOptions,
        exportView: "front",
      },
      images,
    );

    expect(imageHrefs(svg)).toContain("data:image/png;base64,PLACEMENTFRONT");
  });

  it("falls back per face: front-only placement still shows the device-type rear image in a rear export", () => {
    const deviceType = createTestDeviceType({
      slug: "test-device",
      u_height: 2,
      is_full_depth: true,
    });
    const placed = createTestDevice({
      id: "dev-1",
      device_type: "test-device",
      position: 10,
      face: "both",
    });
    const rack = createTestRack({ devices: [placed] });

    const images: ImageStoreMap = new Map();
    images.set("placement-dev-1", {
      front: {
        dataUrl: "data:image/png;base64,PLACEMENTFRONT",
        filename: "placement-front.png",
      },
    });
    images.set("test-device", {
      rear: {
        dataUrl: "data:image/png;base64,SLUGREAR",
        filename: "slug-rear.png",
      },
    });

    const svg = generateExportSVG(
      [rack],
      [deviceType],
      {
        ...baseOptions,
        exportView: "rear",
      },
      images,
    );

    const hrefs = imageHrefs(svg);
    expect(hrefs).toContain("data:image/png;base64,SLUGREAR");
    expect(hrefs).not.toContain("data:image/png;base64,PLACEMENTFRONT");
  });
});

describe("device label over an export image (#3542)", () => {
  it("draws the label fill above its outline, so the outline cannot cover it", () => {
    const deviceType = createTestDeviceType({
      slug: "dark-device",
      u_height: 2,
      is_full_depth: true,
    });
    const placed = createTestDevice({
      id: "dev-1",
      device_type: "dark-device",
      position: 10,
      face: "both",
      name: "Dark Server",
    });
    const rack = createTestRack({ devices: [placed] });
    const images: ImageStoreMap = new Map();
    images.set("dark-device", {
      front: {
        dataUrl: "data:image/png;base64,DARKFRONT",
        filename: "dark-front.png",
      },
    });

    const svg = generateExportSVG(
      [rack],
      [deviceType],
      { ...baseOptions, exportView: "front" },
      images,
    );

    const labels = Array.from(svg.getElementsByTagName("text")).filter(
      (el) => el.textContent === "Dark Server",
    );
    const topLabel = labels.at(-1);
    expect(topLabel?.getAttribute("stroke")).toBeNull();
    expect(labels.slice(0, -1).some((el) => el.hasAttribute("stroke"))).toBe(
      true,
    );
  });
});

describe("rear-mounted half-depth export images (#3563)", () => {
  const SLUG_FRONT = "data:image/png;base64,SLUGFRONT";
  const PLACEMENT_REAR = "data:image/png;base64,PLACEMENTREAR";

  function exportHalfDepthRear(
    images: ImageStoreMap,
    exportView: "rear" | "both",
  ): string[] {
    const deviceType = createTestDeviceType({
      slug: "mini-pc",
      u_height: 1,
      is_full_depth: false,
    });
    const placed = createTestDevice({
      id: "dev-1",
      device_type: "mini-pc",
      position: 5,
      face: "rear",
    });
    const rack = createTestRack({ devices: [placed] });
    return imageHrefs(
      generateExportSVG(
        [rack],
        [deviceType],
        { ...baseOptions, exportView },
        images,
      ),
    );
  }

  it("rear view exports the front image of a rear-mounted half-depth device", () => {
    const images: ImageStoreMap = new Map();
    images.set("mini-pc", {
      front: { dataUrl: SLUG_FRONT, filename: "front.png" },
    });
    expect(exportHalfDepthRear(images, "rear")).toContain(SLUG_FRONT);
  });

  it("keeps a workaround placement rear image", () => {
    const images: ImageStoreMap = new Map();
    images.set("placement-dev-1", {
      rear: { dataUrl: PLACEMENT_REAR, filename: "rear.png" },
    });
    images.set("mini-pc", {
      front: { dataUrl: SLUG_FRONT, filename: "front.png" },
    });
    const hrefs = exportHalfDepthRear(images, "rear");
    expect(hrefs).toContain(PLACEMENT_REAR);
    expect(hrefs).not.toContain(SLUG_FRONT);
  });

  it("both view uses the flipped face for the rear half", () => {
    const images: ImageStoreMap = new Map();
    images.set("mini-pc", {
      front: { dataUrl: SLUG_FRONT, filename: "front.png" },
    });
    expect(exportHalfDepthRear(images, "both")).toContain(SLUG_FRONT);
  });
  it("a child in a rear-mounted half-depth container uses the container's face", () => {
    // The canvas takes a child's image face from its container, so the child's
    // own stored face and depth must not change which image is exported.
    const containerType = createTestContainerType({
      slug: "shelf",
      u_height: 2,
      is_full_depth: false,
    });
    const childType = createTestDeviceType({ slug: "nuc", u_height: 1 });
    const rack = createTestRack({
      devices: [
        createTestDevice({
          id: "shelf-1",
          device_type: "shelf",
          position: 5,
          face: "rear",
        }),
        createTestContainerChild({
          device_type: "nuc",
          container_id: "shelf-1",
          slot_id: "slot-left",
        }),
      ],
    });
    const images: ImageStoreMap = new Map();
    images.set("nuc", {
      front: { dataUrl: SLUG_FRONT, filename: "front.png" },
    });
    const hrefs = imageHrefs(
      generateExportSVG(
        [rack],
        [containerType, childType],
        { ...baseOptions, exportView: "rear" },
        images,
      ),
    );
    expect(hrefs).toContain(SLUG_FRONT);
  });
  it("a child in a full-depth container stored as rear keeps its front image in the front view", () => {
    // The child inherits the container's stored face ("rear") and is half
    // depth, but a full-depth container is not flipped, so neither is its child.
    const CHILD_REAR = "data:image/png;base64,CHILDREAR";
    const containerType = createTestContainerType({
      slug: "chassis",
      u_height: 2,
      is_full_depth: true,
    });
    const childType = createTestDeviceType({
      slug: "blade",
      u_height: 1,
      is_full_depth: false,
    });
    const rack = createTestRack({
      devices: [
        createTestDevice({
          id: "chassis-1",
          device_type: "chassis",
          position: 5,
          face: "rear",
        }),
        createTestContainerChild({
          device_type: "blade",
          container_id: "chassis-1",
          slot_id: "slot-left",
          face: "rear",
        }),
      ],
    });
    const images: ImageStoreMap = new Map();
    images.set("blade", {
      front: { dataUrl: SLUG_FRONT, filename: "front.png" },
      rear: { dataUrl: CHILD_REAR, filename: "rear.png" },
    });
    const hrefs = imageHrefs(
      generateExportSVG(
        [rack],
        [containerType, childType],
        { ...baseOptions, exportView: "front" },
        images,
      ),
    );
    expect(hrefs).toContain(SLUG_FRONT);
    expect(hrefs).not.toContain(CHILD_REAR);
  });
});
