import { describe, it, expect, beforeEach } from "vitest";
import { getLayoutStore, resetLayoutStore } from "$lib/stores/layout.svelte";
import {
  getSelectionStore,
  resetSelectionStore,
} from "$lib/stores/selection.svelte";
import { resetToastStore } from "$lib/stores/toast.svelte";
import { dialogStore } from "$lib/stores/dialogs.svelte";
import { handleDelete } from "$lib/utils/dialog-actions";
import {
  moveSelectedDeviceUp,
  moveSelectedDeviceDown,
  toggleDeviceSelection,
} from "$lib/actions/selection-actions";
import {
  createTestContainerType,
  createTestDevice,
  createTestDeviceType,
} from "./factories";
import { toHumanUnits } from "$lib/utils/position";
import { canMoveDevicesBy } from "$lib/utils/device-movement";
import type { DeviceFace } from "$lib/types";

function resetAll() {
  resetLayoutStore();
  resetSelectionStore();
  resetToastStore();
  dialogStore.close();
}

/**
 * A 20U rack with half-depth 1U devices placed at the given U positions on
 * the given face. Returns the device ids in placement order.
 */
function setupRack(
  placements: { u: number; face?: DeviceFace; fullDepth?: boolean }[],
) {
  const layout = getLayoutStore();
  const rack = layout.addRack("Rack A", 20);
  if (!rack) throw new Error("addRack returned null");
  layout.addDeviceTypeRaw(
    createTestDeviceType({
      slug: "half-1u",
      u_height: 1,
      is_full_depth: false,
    }),
  );
  layout.addDeviceTypeRaw(
    createTestDeviceType({ slug: "full-1u", u_height: 1, is_full_depth: true }),
  );
  const ids: string[] = [];
  for (const p of placements) {
    const slug = p.fullDepth ? "full-1u" : "half-1u";
    if (!layout.placeDevice(rack.id, slug, p.u, p.face ?? "front")) {
      throw new Error(`placeDevice failed at U${p.u}`);
    }
    const devices = layout.getRackById(rack.id)!.devices;
    ids.push(devices[devices.length - 1]!.id);
  }
  // Start each test with an empty undo stack so undo assertions only see the
  // action under test.
  layout.clearHistory();
  return { layout, rackId: rack.id, ids };
}

function positionOf(rackId: string, deviceId: string): number | undefined {
  const device = getLayoutStore()
    .getRackById(rackId)
    ?.devices.find((d) => d.id === deviceId);
  return device ? toHumanUnits(device.position) : undefined;
}

describe("multi-select: selection store", () => {
  beforeEach(resetAll);

  it("toggle adds an unselected device and removes a selected one", () => {
    const sel = getSelectionStore();
    sel.selectDevice("r1", "a", "front");
    sel.toggleDevice("r1", "b", "front");
    expect(sel.selectedDeviceIds).toEqual(["a", "b"]);
    expect(sel.isMultiDeviceSelected).toBe(true);
    expect(sel.isDeviceSelected).toBe(false);

    sel.toggleDevice("r1", "a", "front");
    expect(sel.selectedDeviceIds).toEqual(["b"]);
    expect(sel.isDeviceSelected).toBe(true);
    expect(sel.selectedDeviceId).toBe("b");
  });

  it("toggling the last selected device off clears the selection", () => {
    const sel = getSelectionStore();
    sel.selectDevice("r1", "a", "front");
    sel.toggleDevice("r1", "a", "front");
    expect(sel.hasSelection).toBe(false);
  });

  it("plain select replaces a multi-selection with one device", () => {
    const sel = getSelectionStore();
    sel.selectDevice("r1", "a", "front");
    sel.toggleDevice("r1", "b", "front");
    sel.selectDevice("r1", "c", "front");
    expect(sel.selectedDeviceIds).toEqual(["c"]);
    expect(sel.isDeviceSelected).toBe(true);
  });

  it("toggle in another rack or face starts a new single selection", () => {
    const sel = getSelectionStore();
    sel.selectDevice("r1", "a", "front");
    sel.toggleDevice("r2", "b", "front");
    expect(sel.selectedDeviceIds).toEqual(["b"]);
    expect(sel.selectedRackId).toBe("r2");

    sel.toggleDevice("r2", "c", "rear");
    expect(sel.selectedDeviceIds).toEqual(["c"]);
    expect(sel.selectedDeviceFace).toBe("rear");
  });

  it("clearSelection empties a multi-selection", () => {
    const sel = getSelectionStore();
    sel.selectDevice("r1", "a", "front");
    sel.toggleDevice("r1", "b", "front");
    sel.clearSelection();
    expect(sel.selectedDeviceIds).toEqual([]);
    expect(sel.hasSelection).toBe(false);
  });
});

describe("multi-select: toggleDeviceSelection", () => {
  beforeEach(resetAll);

  it("a container child does not join an existing selection", () => {
    const { layout, rackId, ids } = setupRack([{ u: 1 }]);
    layout.addDeviceTypeRaw(
      createTestContainerType({ slug: "blade-chassis", u_height: 4 }),
    );
    layout.addDeviceTypeRaw(
      createTestDeviceType({
        slug: "blade-server",
        u_height: 1,
        slot_width: 1,
      }),
    );
    layout.placeDevice(rackId, "blade-chassis", 5, "front");
    const rack = layout.getRackById(rackId)!;
    const carrier = rack.devices[rack.devices.length - 1]!;
    layout.placeInContainer(rackId, "blade-server", carrier.id, "slot-left", 0);
    const child = layout
      .getRackById(rackId)!
      .devices.find((d) => d.container_id === carrier.id);
    expect(child).toBeDefined();

    const sel = getSelectionStore();
    sel.selectDevice(rackId, ids[0]!, "front");
    toggleDeviceSelection(rackId, child!.id, "front");
    expect(sel.selectedDeviceIds).not.toContain(ids[0]);
    expect(sel.isMultiDeviceSelected).toBe(false);
  });

  it("a rear-only device selected without a face does not join a front click", () => {
    const { rackId, ids } = setupRack([
      { u: 1, face: "rear" },
      { u: 3, face: "front" },
    ]);
    const sel = getSelectionStore();
    sel.selectDevice(rackId, ids[0]!);
    toggleDeviceSelection(rackId, ids[1]!, "front");
    expect(sel.selectedDeviceIds).toEqual([ids[1]]);
  });

  it("a selected device flipped to the rear does not join a front click", () => {
    const { layout, rackId, ids } = setupRack([{ u: 1 }, { u: 3 }]);
    const sel = getSelectionStore();
    sel.selectDevice(rackId, ids[0]!, "front");
    layout.updateDeviceFace(rackId, 0, "rear");
    toggleDeviceSelection(rackId, ids[1]!, "front");
    expect(sel.selectedDeviceIds).toEqual([ids[1]]);
  });

  it("a full-depth device selected without a face joins a front click", () => {
    const { rackId, ids } = setupRack([
      { u: 1, fullDepth: true },
      { u: 3, face: "front" },
    ]);
    const sel = getSelectionStore();
    sel.selectDevice(rackId, ids[0]!);
    toggleDeviceSelection(rackId, ids[1]!, "front");
    expect(sel.selectedDeviceIds).toEqual([ids[0], ids[1]]);
  });
});

describe("multi-select: group move", () => {
  beforeEach(resetAll);

  it("moves every device by the same offset, keeping gaps", () => {
    const { layout, rackId, ids } = setupRack([{ u: 2 }, { u: 5 }]);
    expect(layout.moveDevicesBy(rackId, ids, 2)).toBe(true);
    expect(positionOf(rackId, ids[0]!)).toBe(4);
    expect(positionOf(rackId, ids[1]!)).toBe(7);
  });

  it("devices in the set do not collide with each other", () => {
    const { layout, rackId, ids } = setupRack([{ u: 2 }, { u: 3 }, { u: 4 }]);
    expect(layout.moveDevicesBy(rackId, ids, 1)).toBe(true);
    expect(ids.map((id) => positionOf(rackId, id))).toEqual([3, 4, 5]);
    expect(layout.moveDevicesBy(rackId, ids, -2)).toBe(true);
    expect(ids.map((id) => positionOf(rackId, id))).toEqual([1, 2, 3]);
  });

  it("moves none when any device would collide with one outside the set", () => {
    const { layout, rackId, ids } = setupRack([{ u: 2 }, { u: 5 }, { u: 7 }]);
    expect(layout.moveDevicesBy(rackId, [ids[0]!, ids[1]!], 2)).toBe(false);
    expect(positionOf(rackId, ids[0]!)).toBe(2);
    expect(positionOf(rackId, ids[1]!)).toBe(5);
  });

  it("a device outside the set on the other face does not block", () => {
    const { layout, rackId, ids } = setupRack([
      { u: 2 },
      { u: 5 },
      { u: 7, face: "rear" },
    ]);
    expect(layout.moveDevicesBy(rackId, [ids[0]!, ids[1]!], 2)).toBe(true);
    expect(positionOf(rackId, ids[1]!)).toBe(7);
  });

  it("moves none when any device would leave the rack", () => {
    const { layout, rackId, ids } = setupRack([{ u: 1 }, { u: 10 }]);
    expect(layout.moveDevicesBy(rackId, ids, -1)).toBe(false);
    expect(layout.moveDevicesBy(rackId, ids, 11)).toBe(false);
    expect(positionOf(rackId, ids[0]!)).toBe(1);
    expect(positionOf(rackId, ids[1]!)).toBe(10);
  });

  it("one undo reverts the whole move and redo reapplies it", () => {
    const { layout, rackId, ids } = setupRack([{ u: 2 }, { u: 5 }]);
    layout.moveDevicesBy(rackId, ids, 2);
    layout.undo();
    expect(positionOf(rackId, ids[0]!)).toBe(2);
    expect(positionOf(rackId, ids[1]!)).toBe(5);
    expect(layout.canUndo).toBe(false);
    layout.redo();
    expect(positionOf(rackId, ids[0]!)).toBe(4);
    expect(positionOf(rackId, ids[1]!)).toBe(7);
  });

  it("rolls back when a step is refused by overlaps already in the data", () => {
    const { layout, rackId, ids } = setupRack([{ u: 4 }]);
    layout.addDeviceTypeRaw(
      createTestDeviceType({
        slug: "half-3u",
        u_height: 3,
        is_full_depth: false,
      }),
    );
    // An imported layout can hold overlapping rail placements: U2-U4 overlaps
    // the 1U device at U4.
    layout.setActiveRack(rackId);
    layout.placeDeviceRaw(
      createTestDevice({ id: "big", device_type: "half-3u", position: 2 }),
    );
    layout.clearHistory();

    layout.markClean();
    const changesBefore = layout.changesSinceExport;

    expect(
      canMoveDevicesBy(
        layout.getRackById(rackId)!,
        layout.device_types,
        [ids[0]!, "big"],
        1,
      ),
    ).toBe(false);
    expect(layout.moveDevicesBy(rackId, [ids[0]!, "big"], 1)).toBe(false);
    expect(positionOf(rackId, ids[0]!)).toBe(4);
    expect(positionOf(rackId, "big")).toBe(2);
    expect(layout.canUndo).toBe(false);
    expect(layout.isDirty).toBe(false);
    expect(layout.changesSinceExport).toBe(changesBefore);
  });

  it("moves a group member that sits above the rack back inside", () => {
    const { layout, rackId, ids } = setupRack([{ u: 5 }]);
    // Imported data can hold a device past the rack top (20U rack, U21).
    layout.setActiveRack(rackId);
    layout.placeDeviceRaw(
      createTestDevice({ id: "high", device_type: "half-1u", position: 21 }),
    );
    expect(layout.moveDevicesBy(rackId, [ids[0]!, "high"], -1)).toBe(true);
    expect(positionOf(rackId, "high")).toBe(20);
    expect(positionOf(rackId, ids[0]!)).toBe(4);
  });

  it("rolls back and keeps the edit state when a later step is refused", () => {
    const { layout, rackId, ids } = setupRack([{ u: 8 }]);
    // A half-width device needs a carrier, so the store refuses to move it on
    // bare rails even though it fits: preflight passes, the second step fails.
    layout.addDeviceTypeRaw(
      createTestDeviceType({
        slug: "half-width-1u",
        u_height: 1,
        slot_width: 1,
        is_full_depth: false,
      }),
    );
    layout.setActiveRack(rackId);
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

    expect(layout.moveDevicesBy(rackId, [ids[0]!, "narrow"], 1)).toBe(false);
    expect(positionOf(rackId, ids[0]!)).toBe(8);
    expect(positionOf(rackId, "narrow")).toBe(2);
    expect(layout.canUndo).toBe(false);
    expect(layout.isDirty).toBe(false);
    expect(layout.changesSinceExport).toBe(changesBefore);
  });

  it("undo after switching racks still restores the moved rack", () => {
    const { layout, rackId, ids } = setupRack([{ u: 2 }, { u: 5 }]);
    const other = layout.addRack("Rack B", 20)!;
    layout.moveDevicesBy(rackId, ids, 2);
    layout.setActiveRack(other.id);
    layout.undo();
    expect(positionOf(rackId, ids[0]!)).toBe(2);
    expect(positionOf(rackId, ids[1]!)).toBe(5);
  });

  it("arrow keys move the whole selection by 1U", () => {
    const { rackId, ids } = setupRack([{ u: 2 }, { u: 5 }]);
    const sel = getSelectionStore();
    sel.selectDevice(rackId, ids[0]!, "front");
    sel.toggleDevice(rackId, ids[1]!, "front");

    moveSelectedDeviceUp();
    expect(positionOf(rackId, ids[0]!)).toBe(3);
    expect(positionOf(rackId, ids[1]!)).toBe(6);

    moveSelectedDeviceDown();
    moveSelectedDeviceDown();
    expect(positionOf(rackId, ids[0]!)).toBe(1);
    expect(positionOf(rackId, ids[1]!)).toBe(4);

    // Blocked at the bottom of the rack: nothing moves.
    moveSelectedDeviceDown();
    expect(positionOf(rackId, ids[0]!)).toBe(1);
    expect(positionOf(rackId, ids[1]!)).toBe(4);
  });
});

describe("multi-select: group delete", () => {
  beforeEach(resetAll);

  it("Delete removes every selected device and clears the selection", () => {
    const { layout, rackId, ids } = setupRack([{ u: 2 }, { u: 5 }, { u: 8 }]);
    const sel = getSelectionStore();
    sel.selectDevice(rackId, ids[0]!, "front");
    sel.toggleDevice(rackId, ids[2]!, "front");

    handleDelete();

    const remaining = layout.getRackById(rackId)!.devices.map((d) => d.id);
    expect(remaining).toEqual([ids[1]]);
    expect(sel.hasSelection).toBe(false);
  });

  it("the undo label counts only devices actually removed", () => {
    const { layout, rackId, ids } = setupRack([{ u: 2 }, { u: 5 }, { u: 8 }]);
    expect(
      layout.removeDevicesFromRack(rackId, [ids[0]!, ids[0]!, "gone", ids[2]!]),
    ).toBe(2);
    expect(layout.undoDescription).toBe("Undo: Remove 2 devices");
  });

  it("counts a selected carrier's children as removed", () => {
    const { layout, rackId, ids } = setupRack([{ u: 1 }]);
    layout.addDeviceTypeRaw(
      createTestContainerType({ slug: "blade-chassis", u_height: 4 }),
    );
    layout.addDeviceTypeRaw(
      createTestDeviceType({
        slug: "blade-server",
        u_height: 1,
        slot_width: 1,
      }),
    );
    layout.placeDevice(rackId, "blade-chassis", 5, "front");
    const devices = layout.getRackById(rackId)!.devices;
    const carrier = devices[devices.length - 1]!;
    layout.placeInContainer(rackId, "blade-server", carrier.id, "slot-left", 0);

    expect(layout.removeDevicesFromRack(rackId, [ids[0]!, carrier.id])).toBe(3);
    expect(layout.getRackById(rackId)!.devices.length).toBe(0);
  });

  it("counts an explicitly requested carrier child once", () => {
    const { layout, rackId, ids } = setupRack([{ u: 1 }]);
    layout.addDeviceTypeRaw(
      createTestContainerType({ slug: "blade-chassis", u_height: 4 }),
    );
    layout.addDeviceTypeRaw(
      createTestDeviceType({
        slug: "blade-server",
        u_height: 1,
        slot_width: 1,
      }),
    );
    layout.placeDevice(rackId, "blade-chassis", 5, "front");
    const devices = layout.getRackById(rackId)!.devices;
    const carrier = devices[devices.length - 1]!;
    layout.placeInContainer(rackId, "blade-server", carrier.id, "slot-left", 0);
    const child = layout
      .getRackById(rackId)!
      .devices.find((d) => d.container_id === carrier.id)!;

    expect(
      layout.removeDevicesFromRack(rackId, [ids[0]!, carrier.id, child.id]),
    ).toBe(3);
    expect(layout.undoDescription).toBe("Undo: Remove 3 devices");
  });

  it("removing nothing records no undo step", () => {
    const { layout, rackId } = setupRack([{ u: 2 }]);
    expect(layout.removeDevicesFromRack(rackId, ["gone"])).toBe(0);
    expect(layout.canUndo).toBe(false);
  });

  it("one undo restores every deleted device and redo removes them again", () => {
    const { layout, rackId, ids } = setupRack([{ u: 2 }, { u: 5 }, { u: 8 }]);
    expect(layout.removeDevicesFromRack(rackId, [ids[0]!, ids[2]!])).toBe(2);

    layout.undo();
    const restored = layout.getRackById(rackId)!.devices.map((d) => d.id);
    expect(restored).toEqual(expect.arrayContaining(ids));
    expect(layout.canUndo).toBe(false);

    layout.redo();
    const afterRedo = layout.getRackById(rackId)!.devices.map((d) => d.id);
    expect(afterRedo).toEqual([ids[1]]);
  });
});
