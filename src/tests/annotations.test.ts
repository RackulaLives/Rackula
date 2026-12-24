import { describe, it, expect } from "vitest";
import type { DeviceType } from "$lib/types";
import { annotationLabel, buildAnnotations } from "$lib/utils/annotations";
import {
  createTestRack,
  createTestDevice,
  createTestDeviceType,
  createTestContainerType,
  createTestContainerChild,
  createTestSlot,
} from "./factories";

function bySlug(types: DeviceType[]): Map<string, DeviceType> {
  return new Map(types.map((dt) => [dt.slug, dt]));
}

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
  const deviceTypes = bySlug([carrierType, switchType]);

  function rackWithCarriedSwitch() {
    const carrier = createTestDevice({
      id: "carrier",
      device_type: "carrier-1u",
      position: 7,
      face: "both",
      custom_fields: { ip: "10.0.0.7" },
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
    const annotations = buildAnnotations(carried, deviceTypes, "name");
    const [expected] = buildAnnotations(direct, deviceTypes, "name");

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
    const rear = buildAnnotations(carried, deviceTypes, "name", "rear");

    expect(rear.map((a) => a.value)).toEqual(["GWS POE Switch"]);
  });

  it("leaves a front-only child out of the rear column", () => {
    const frontOnlyType = createTestDeviceType({
      slug: "front-only",
      model: "Front Only",
      u_height: 1,
      is_full_depth: false,
    });
    const rack = createTestRack({
      height: 10,
      devices: [
        createTestDevice({
          id: "carrier",
          device_type: "carrier-1u",
          position: 7,
          face: "both",
        }),
        createTestContainerChild({
          id: "front-child",
          device_type: "front-only",
          container_id: "carrier",
          slot_id: "slot-1",
          face: "front",
        }),
      ],
    });
    const types = bySlug([carrierType, frontOnlyType]);

    const rear = buildAnnotations(rack, types, "name", "rear");
    const front = buildAnnotations(rack, types, "name", "front");

    expect(rear.map((a) => a.value)).toEqual(["Carrier (1U, custom)"]);
    expect(front.map((a) => a.value)).toEqual(["Front Only"]);
  });

  it("shows the first child in slot grid order plus a count", () => {
    const gridCarrier = createTestContainerType({
      slug: "grid-carrier",
      model: "Grid Carrier",
      u_height: 2,
      slots: [
        createTestSlot({ id: "top-left", position: { row: 1, col: 0 } }),
        createTestSlot({ id: "bottom-right", position: { row: 0, col: 1 } }),
        createTestSlot({ id: "bottom-left", position: { row: 0, col: 0 } }),
      ],
    });
    const carrier = createTestDevice({
      id: "carrier",
      device_type: "grid-carrier",
      position: 3,
    });
    const children = [
      ["nas-01", "bottom-left"],
      ["nas-02", "bottom-right"],
      ["nas-03", "top-left"],
    ].map(([name, slot]) =>
      createTestContainerChild({
        id: name,
        device_type: "gws-poe-switch",
        container_id: "carrier",
        slot_id: slot,
        name,
      }),
    );
    const types = bySlug([gridCarrier, switchType]);

    for (const devices of [
      [carrier, ...children],
      [...children].reverse().concat(carrier),
    ]) {
      const rack = createTestRack({ height: 10, devices });
      expect(buildAnnotations(rack, types, "name")).toEqual([
        expect.objectContaining({ value: "nas-01", extraCount: 2 }),
      ]);
    }
  });

  it("falls back to the carrier's own value when no child has one", () => {
    const { carried } = rackWithCarriedSwitch();
    const annotations = buildAnnotations(carried, deviceTypes, "ip");

    expect(annotations).toEqual([
      expect.objectContaining({ value: "10.0.0.7", isEmpty: false }),
    ]);
  });

  it("keeps the +N suffix when a long first name is truncated", () => {
    const label = annotationLabel(
      { value: "very-long-storage-server-name", extraCount: 2 },
      15,
    );

    expect(label.endsWith(" +2")).toBe(true);
    expect(label.length).toBeLessThanOrEqual(15);
    expect(
      annotationLabel({
        value: "very-long-storage-server-name",
        extraCount: 2,
      }),
    ).toBe("very-long-storage-server-name +2");
  });
});
