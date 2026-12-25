import { describe, it, expect, beforeEach, vi } from "vitest";
import { getLayoutStore, resetLayoutStore } from "$lib/stores/layout.svelte";
import { createTestDevice, createTestDeviceType } from "./factories";
import { toHumanUnits } from "$lib/utils/position";

// Preflight is exact in production, so a refused step after it passes can
// only come from a defect. Force preflight to pass to exercise the rollback.
vi.mock("$lib/utils/device-movement", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/utils/device-movement")>()),
  canMoveDevicesBy: () => true,
}));

function positionOf(rackId: string, deviceId: string): number | undefined {
  const device = getLayoutStore()
    .getRackById(rackId)
    ?.devices.find((d) => d.id === deviceId);
  return device ? toHumanUnits(device.position) : undefined;
}

describe("multi-select: group move rollback", () => {
  beforeEach(() => resetLayoutStore());

  it("rolls back and keeps the edit state when a later step is refused", () => {
    const layout = getLayoutStore();
    const rack = layout.addRack("Rack A", 20)!;
    layout.addDeviceTypeRaw(
      createTestDeviceType({
        slug: "half-1u",
        u_height: 1,
        is_full_depth: false,
      }),
    );
    // A half-width device needs a carrier, so the store refuses to move it on
    // bare rails: the first step (the higher device) moves, the second fails.
    layout.addDeviceTypeRaw(
      createTestDeviceType({
        slug: "half-width-1u",
        u_height: 1,
        slot_width: 1,
        is_full_depth: false,
      }),
    );
    layout.setActiveRack(rack.id);
    layout.placeDeviceRaw(
      createTestDevice({ id: "wide", device_type: "half-1u", position: 8 }),
    );
    layout.placeDeviceRaw(
      createTestDevice({
        id: "narrow",
        device_type: "half-width-1u",
        position: 2,
      }),
    );
    layout.clearHistory();
    layout.markClean();
    const changesBefore = layout.changesSinceExport;

    expect(layout.moveDevicesBy(rack.id, ["wide", "narrow"], 1)).toBe(false);
    expect(positionOf(rack.id, "wide")).toBe(8);
    expect(positionOf(rack.id, "narrow")).toBe(2);
    expect(layout.canUndo).toBe(false);
    expect(layout.isDirty).toBe(false);
    expect(layout.changesSinceExport).toBe(changesBefore);
  });
});
