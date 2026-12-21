import { describe, it, expect } from "vitest";
import { buildAnnotations } from "$lib/utils/annotations";
import {
  createTestRack,
  createTestDevice,
  createTestDeviceType,
  createTestContainerType,
  createTestContainerChild,
  createTestSlot,
} from "./factories";

// #3731: a device with a measured width sits in a carrier. Its position is
// relative to the carrier, so the annotation must follow the carrier's rack row.
describe("buildAnnotations for carrier children", () => {
  const carrierType = createTestContainerType({
    slug: "carrier-1u",
    model: "Carrier (1U, custom)",
    u_height: 1,
    slots: [createTestSlot({ id: "slot-1", position: { row: 0, col: 0 } })],
  });
  const switchType = createTestDeviceType({
    slug: "gws-poe-switch",
    model: "GWS POE Switch",
    u_height: 1,
  });
  const deviceLibrary = [carrierType, switchType];

  function rackWithCarriedSwitch() {
    const carrier = createTestDevice({
      id: "carrier",
      device_type: "carrier-1u",
      position: 7,
      face: "both",
    });
    const child = createTestContainerChild({
      id: "switch",
      device_type: "gws-poe-switch",
      container_id: "carrier",
      slot_id: "slot-1",
      face: "both",
    });
    const reference = createTestDevice({
      id: "reference",
      device_type: "gws-poe-switch",
      position: 7,
    });
    return {
      carried: createTestRack({ height: 10, devices: [carrier, child] }),
      direct: createTestRack({ height: 10, devices: [reference] }),
    };
  }

  it("labels the carrier row with the carried device's name", () => {
    const { carried, direct } = rackWithCarriedSwitch();
    const annotations = buildAnnotations(carried, deviceLibrary, "name");
    const [expected] = buildAnnotations(direct, deviceLibrary, "name");

    expect(annotations).toEqual([
      expect.objectContaining({
        value: "GWS POE Switch",
        y: expected.y,
        isEmpty: false,
      }),
    ]);
  });

  it("keeps the carried device's label on the face filter of its carrier", () => {
    const { carried } = rackWithCarriedSwitch();
    const rear = buildAnnotations(carried, deviceLibrary, "name", "rear");

    expect(rear.map((a) => a.value)).toEqual(["GWS POE Switch"]);
  });

  it("joins the names of several devices sharing a carrier", () => {
    const halfCarrier = createTestContainerType({
      slug: "half-carrier",
      model: "Half Carrier",
      u_height: 1,
    });
    const rack = createTestRack({
      height: 10,
      devices: [
        createTestDevice({
          id: "carrier",
          device_type: "half-carrier",
          position: 3,
        }),
        createTestContainerChild({
          id: "left",
          device_type: "gws-poe-switch",
          container_id: "carrier",
          slot_id: "slot-left",
          name: "Left",
        }),
        createTestContainerChild({
          id: "right",
          device_type: "gws-poe-switch",
          container_id: "carrier",
          slot_id: "slot-right",
          name: "Right",
        }),
      ],
    });

    const annotations = buildAnnotations(
      rack,
      [halfCarrier, switchType],
      "name",
    );

    expect(annotations.map((a) => a.value)).toEqual(["Left, Right"]);
  });

  it("falls back to the carrier's own value when no child has one", () => {
    const { carried } = rackWithCarriedSwitch();
    const annotations = buildAnnotations(carried, deviceLibrary, "ip");

    expect(annotations.map((a) => a.isEmpty)).toEqual([true]);
  });
});
