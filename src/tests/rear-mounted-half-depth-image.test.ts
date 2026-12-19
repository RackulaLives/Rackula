/**
 * Issue #3563: a half-depth device mounted on the rear face shows no image.
 *
 * A half-depth device placed with face: "rear" is seen front-first from the
 * back of the rack, so the rear view should show its front image. RackDevice
 * picks the image face from the rack view alone (rear view -> rear image), so
 * a device that only has a front image renders without one, and one with a
 * rear image shows its back.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/svelte";
import Rack from "$lib/components/Rack.svelte";
import { getImageStore, resetImageStore } from "$lib/stores/images.svelte";
import { getLayoutStore } from "$lib/stores/layout.svelte";
import { placementKey } from "$lib/utils/placement-key";
import {
  createTestRack,
  createTestDevice,
  createTestDeviceType,
  createTestContainerType,
  createTestContainerChild,
} from "./factories";

const FRONT_URL = "https://example.test/mini-pc-front.png";

function renderRack(face: "front" | "rear", faceFilter: "front" | "rear") {
  const deviceType = createTestDeviceType({
    slug: "mini-pc",
    model: "Mini PC",
    u_height: 1,
    is_full_depth: false,
  });
  getImageStore().setDeviceImage("mini-pc", "front", {
    url: FRONT_URL,
    filename: "mini-pc-front.png",
  });
  const rack = createTestRack({
    devices: [createTestDevice({ device_type: "mini-pc", position: 5, face })],
  });
  return render(Rack, {
    props: {
      rack,
      deviceLibrary: [deviceType],
      selected: false,
      faceFilter,
      displayMode: "image",
    },
  });
}

describe("Rear-mounted half-depth device image (#3563)", () => {
  beforeEach(() => resetImageStore());

  it("control: front-mounted, front view shows the front image", () => {
    renderRack("front", "front");
    expect(screen.getByTestId("device-image").getAttribute("href")).toBe(
      FRONT_URL,
    );
  });

  it("rear-mounted, rear view shows the front image", () => {
    renderRack("rear", "rear");
    expect(screen.getByTestId("device-image").getAttribute("href")).toBe(
      FRONT_URL,
    );
  });

  it("rear-mounted, rear view shows the front image even when a rear image exists", () => {
    getImageStore().setDeviceImage("mini-pc", "rear", {
      url: "https://example.test/mini-pc-rear.png",
      filename: "mini-pc-rear.png",
    });
    renderRack("rear", "rear");
    expect(screen.getByTestId("device-image").getAttribute("href")).toBe(
      FRONT_URL,
    );
  });

  it("full-depth device still shows its rear image in the rear view", () => {
    const deviceType = createTestDeviceType({
      slug: "server",
      model: "Server",
      u_height: 1,
    });
    getImageStore().setDeviceImage("server", "front", {
      url: FRONT_URL,
      filename: "server-front.png",
    });
    getImageStore().setDeviceImage("server", "rear", {
      url: "https://example.test/server-rear.png",
      filename: "server-rear.png",
    });
    const rack = createTestRack({
      devices: [
        createTestDevice({ device_type: "server", position: 5, face: "both" }),
      ],
    });
    render(Rack, {
      props: {
        rack,
        deviceLibrary: [deviceType],
        selected: false,
        faceFilter: "rear",
        displayMode: "image",
      },
    });
    expect(screen.getByTestId("device-image").getAttribute("href")).toBe(
      "https://example.test/server-rear.png",
    );
  });

  it("rear-mounted half-depth container shows its child's front image", () => {
    const containerType = createTestContainerType({
      slug: "shelf",
      u_height: 2,
      is_full_depth: false,
    });
    const childType = createTestDeviceType({
      slug: "mini-pc",
      model: "Mini PC",
      u_height: 1,
      is_full_depth: false,
    });
    getImageStore().setDeviceImage("mini-pc", "front", {
      url: FRONT_URL,
      filename: "mini-pc-front.png",
    });
    const rack = createTestRack({
      devices: [
        createTestDevice({
          id: "shelf-1",
          device_type: "shelf",
          position: 5,
          face: "rear",
        }),
        createTestContainerChild({
          device_type: "mini-pc",
          container_id: "shelf-1",
          slot_id: "slot-left",
          face: "rear",
        }),
      ],
    });
    render(Rack, {
      props: {
        rack,
        deviceLibrary: [containerType, childType],
        selected: false,
        faceFilter: "rear",
        displayMode: "image",
      },
    });
    expect(screen.getByTestId("child-device-image").getAttribute("href")).toBe(
      FRONT_URL,
    );
  });
  it("rear-mounted, rear view keeps a workaround placement rear image", () => {
    const PLACEMENT_REAR_URL = "https://example.test/my-photo-rear.png";
    const deviceType = createTestDeviceType({
      slug: "mini-pc",
      model: "Mini PC",
      u_height: 1,
      is_full_depth: false,
    });
    getImageStore().setDeviceImage("mini-pc", "front", {
      url: FRONT_URL,
      filename: "mini-pc-front.png",
    });
    const layoutId = getLayoutStore().layout.metadata?.id ?? "";
    expect(layoutId).not.toBe("");
    getImageStore().setDeviceImage(placementKey(layoutId, "pc-1"), "rear", {
      url: PLACEMENT_REAR_URL,
      filename: "my-photo-rear.png",
    });
    const rack = createTestRack({
      devices: [
        createTestDevice({
          id: "pc-1",
          device_type: "mini-pc",
          position: 5,
          face: "rear",
          rear_image: "my-photo-rear.png",
        }),
      ],
    });
    render(Rack, {
      props: {
        rack,
        deviceLibrary: [deviceType],
        selected: false,
        faceFilter: "rear",
        displayMode: "image",
      },
    });
    expect(screen.getByTestId("device-image").getAttribute("href")).toBe(
      PLACEMENT_REAR_URL,
    );
  });

  it("full-depth device mounted rear still shows its rear image", () => {
    const deviceType = createTestDeviceType({
      slug: "server",
      model: "Server",
      u_height: 1,
      is_full_depth: true,
    });
    getImageStore().setDeviceImage("server", "front", {
      url: FRONT_URL,
      filename: "server-front.png",
    });
    getImageStore().setDeviceImage("server", "rear", {
      url: "https://example.test/server-rear.png",
      filename: "server-rear.png",
    });
    const rack = createTestRack({
      devices: [
        createTestDevice({ device_type: "server", position: 5, face: "rear" }),
      ],
    });
    render(Rack, {
      props: {
        rack,
        deviceLibrary: [deviceType],
        selected: false,
        faceFilter: "rear",
        displayMode: "image",
      },
    });
    expect(screen.getByTestId("device-image").getAttribute("href")).toBe(
      "https://example.test/server-rear.png",
    );
  });
});
