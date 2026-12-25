/**
 * Recorded Device Actions for Layout Store
 *
 * Extracted from layout/command-adapters.ts — placed-device operations
 * with undo/redo support. Each function creates a Command wrapping raw
 * mutators, then executes it through the history system. Operations set
 * activeRackId before executing to ensure Raw functions target the
 * correct rack.
 */

import type {
  DeviceFace,
  DeviceRotation,
  DeviceType,
  PlacedDevice,
  Rack,
} from "$lib/types";
import { UNITS_PER_U, DEFAULT_DEVICE_FACE } from "$lib/types/constants";
import { toInternalUnits, toHumanUnits } from "$lib/utils/position";
import {
  canPlaceDevice,
  canPlaceInContainer,
  reshapeCarrier,
} from "$lib/utils/collision";
import {
  canRotate,
  getRotation,
  orientDeviceType,
  requiresCarrier,
} from "$lib/utils/device-width";
import {
  buildCustomCarrierType,
  carrierUHeight,
  cellsOf,
  isGeneratedCarrier,
  isOrphanedAfterRetype,
} from "$lib/utils/custom-carrier";
import { gapsFor } from "$lib/utils/slot-layout";
import { effectiveFace } from "$lib/utils/effective-face";
import { findDeviceType as findDeviceTypeInArray } from "$lib/stores/layout-helpers";
import { findDeviceType } from "$lib/utils/device-lookup";
import {
  findAutoCarriersEmptiedBy,
  findConnectionsForDevices,
  retypeCarrierCommands,
} from "./recorded-device-type-actions";
import { getToastStore } from "$lib/stores/toast.svelte";
import { debug } from "$lib/utils/debug";
import { generateId } from "$lib/utils/device";
import { instantiatePorts } from "$lib/utils/port-utils";
import {
  createAddDeviceTypeCommand,
  createDeleteDeviceTypeCommand,
  createReslotDeviceCommand,
  createPlaceDeviceCommand,
  createMoveDeviceCommand,
  createRemoveDeviceCommand,
  createRemoveDeviceWithChildrenCommand,
  createUpdateDeviceFaceCommand,
  createUpdateDeviceNameCommand,
  createUpdateDevicePlacementImageCommand,
  createUpdateDeviceColourCommand,
  createUpdateDeviceRotationCommand,
  createDetachContainerCommand,
  createUpdateDeviceNotesCommand,
  createUpdateDeviceIpCommand,
  createRemoveConnectionCommand,
  createBatchCommand,
  createInRackCommand,
  type Command,
} from "../commands";
import type { LayoutStateAccess } from "./types";
import { getCommandStoreAdapter } from "./command-adapters";
import { getRackById } from "./rack-actions";

/**
 * Check if a device type needs auto-importing from starter/brand packs.
 * Returns the device type if it needs importing, undefined otherwise.
 */
function getAutoImportDeviceType(
  ctx: LayoutStateAccess,
  deviceTypeSlug: string,
  resolvedType: DeviceType | undefined,
): DeviceType | undefined {
  if (
    resolvedType &&
    !ctx.getLayout().device_types.find((dt) => dt.slug === deviceTypeSlug)
  ) {
    return resolvedType;
  }
  return undefined;
}

/**
 * Place a device with undo/redo support
 * Auto-imports brand pack devices if not already in device library
 * Face defaults based on device depth: full-depth -> 'both', half-depth -> 'front'
 * @param ctx - Layout state access
 * @param rackId - Target rack ID
 * @param deviceTypeSlug - Device type slug
 * @param positionU - U position (human-readable, e.g., 1, 5, 10)
 * @param face - Optional face assignment
 * @returns true if placed successfully
 */
export function placeDeviceRecorded(
  ctx: LayoutStateAccess,
  rackId: string,
  deviceTypeSlug: string,
  positionU: number,
  face?: DeviceFace,
): boolean {
  // Convert human U position to internal units
  const positionInternal = toInternalUnits(positionU);

  // Validate rack exists
  const targetRack = getRackById(ctx, rackId);
  if (!targetRack) {
    debug.devicePlace({
      slug: deviceTypeSlug,
      position: positionU,
      passedFace: face,
      effectiveFace: "N/A",
      deviceName: "unknown",
      isFullDepth: false,
      result: "not_found",
    });
    return false;
  }

  // Set active rack so Raw functions target the correct rack
  ctx.setActiveRackId(rackId);

  const layout = ctx.getLayout();

  // Find device type across all sources (layout -> starter -> brand)
  const deviceType = findDeviceType(deviceTypeSlug, layout.device_types);

  // If not found, device type doesn't exist
  if (!deviceType) {
    debug.devicePlace({
      slug: deviceTypeSlug,
      position: positionU,
      passedFace: face,
      effectiveFace: "N/A",
      deviceName: "unknown",
      isFullDepth: false,
      result: "not_found",
    });
    return false;
  }

  // Carrier-first rule (#2158/C4): sub-U, non-integer-height, or half-width gear
  // cannot register directly to the rails - it must mount inside a carrier
  // (route via placeDeviceSmart). Blank filler panels are exempt. Reject the
  // invalid rail placement here so the block-live UX (D5) refuses it the moment
  // it is attempted.
  if (requiresCarrier(deviceType)) {
    debug.devicePlace({
      slug: deviceTypeSlug,
      position: positionU,
      passedFace: face,
      effectiveFace: "N/A",
      deviceName: deviceType.model ?? deviceType.slug,
      isFullDepth: deviceType.is_full_depth !== false,
      result: "collision",
    });
    return false;
  }

  // Determine face based on device depth
  // Full-depth devices ALWAYS use 'both' (they physically occupy front and rear)
  // Half-depth devices use the specified face, or default to 'front'
  const isFullDepth = deviceType.is_full_depth !== false;
  const effectiveFace: DeviceFace = isFullDepth
    ? "both"
    : (face ?? DEFAULT_DEVICE_FACE);
  const deviceName = deviceType.model ?? deviceType.slug;

  if (
    !canPlaceDevice(
      targetRack,
      layout.device_types,
      deviceType.u_height,
      positionInternal,
      undefined,
      effectiveFace,
    )
  ) {
    debug.devicePlace({
      slug: deviceTypeSlug,
      position: positionU,
      passedFace: face,
      effectiveFace,
      deviceName,
      isFullDepth,
      result: "collision",
    });
    return false;
  }

  const device: PlacedDevice = {
    id: generateId(),
    device_type: deviceTypeSlug,
    position: positionInternal,
    face: effectiveFace,
    ports: instantiatePorts(deviceType),
  };

  const history = ctx.getHistory();
  const adapter = getCommandStoreAdapter(ctx);

  const autoImport = getAutoImportDeviceType(ctx, deviceTypeSlug, deviceType);
  const placeCommand = createPlaceDeviceCommand(device, adapter, deviceName);

  if (autoImport) {
    const importCommand = createAddDeviceTypeCommand(autoImport, adapter);
    const batch = createBatchCommand(`Place ${deviceName}`, [
      importCommand,
      placeCommand,
    ]);
    history.execute(batch);
  } else {
    history.execute(placeCommand);
  }
  ctx.markDirty();

  debug.devicePlace({
    slug: deviceTypeSlug,
    position: positionU,
    passedFace: face,
    effectiveFace,
    deviceName,
    isFullDepth,
    result: "success",
  });

  return true;
}

/**
 * Move a device with undo/redo support
 * @param ctx - Layout state access
 * @param rackId - Rack ID
 * @param deviceIndex - Device index
 * @param newPositionU - New position in U (human-readable)
 * @returns true if moved successfully
 */
export function moveDeviceRecorded(
  ctx: LayoutStateAccess,
  rackId: string,
  deviceIndex: number,
  newPositionU: number,
  newFace?: DeviceFace,
): boolean {
  // Convert to internal units
  const newPositionInternal = toInternalUnits(newPositionU);

  const targetRack = getRackById(ctx, rackId);
  if (!targetRack) {
    debug.deviceMove({
      index: deviceIndex,
      deviceName: "unknown",
      face: "unknown",
      fromPosition: -1,
      toPosition: newPositionU,
      result: "not_found",
    });
    return false;
  }

  // Set active rack so Raw functions target the correct rack
  ctx.setActiveRackId(rackId);

  if (deviceIndex < 0 || deviceIndex >= targetRack.devices.length) {
    debug.deviceMove({
      index: deviceIndex,
      deviceName: "unknown",
      face: "unknown",
      fromPosition: -1,
      toPosition: newPositionU,
      result: "not_found",
    });
    return false;
  }

  const layout = ctx.getLayout();
  const device = targetRack.devices[deviceIndex]!;
  const deviceType = findDeviceTypeInArray(
    layout.device_types,
    device.device_type,
  );
  if (!deviceType) {
    debug.deviceMove({
      index: deviceIndex,
      deviceName: device.device_type,
      face: device.face ?? "front",
      fromPosition: toHumanUnits(device.position),
      toPosition: newPositionU,
      result: "not_found",
    });
    return false;
  }

  const deviceName = deviceType.model ?? deviceType.slug;
  const oldPositionInternal = device.position;
  const oldPositionU = toHumanUnits(oldPositionInternal);

  // Carrier-first rule (#2158/C4): a move always lands on a rack-level rail
  // position and detaches any container linkage. A carrier-requiring device
  // (sub-U / non-integer-height / half-width, non-blank) therefore cannot be
  // moved onto bare rails - that would create an invalid rail mount and leave
  // the layout unsaveable. Reject so schema and store stay in parity.
  if (requiresCarrier(deviceType)) {
    debug.deviceMove({
      index: deviceIndex,
      deviceName,
      face: device.face ?? "front",
      fromPosition: oldPositionU,
      toPosition: newPositionU,
      result: "collision",
    });
    return false;
  }

  // Use canPlaceDevice for bounds and collision checking (face and depth aware).
  // Derive the effective face so full-depth devices (is_full_depth unset or
  // true) report "both" even when the stored face is "front" or "rear". When
  // newFace is provided (half-depth face-change drag), use that as the base;
  // effectiveFace still overrides to "both" for a full-depth device type.
  const resolvedFace = effectiveFace(
    { face: newFace ?? device.face ?? "front" },
    deviceType,
  );
  if (
    !canPlaceDevice(
      targetRack,
      layout.device_types,
      deviceType.u_height,
      newPositionInternal,
      deviceIndex,
      resolvedFace,
    )
  ) {
    // Determine if it's out of bounds or collision
    const isOutOfBounds =
      newPositionInternal < UNITS_PER_U ||
      newPositionInternal + toInternalUnits(deviceType.u_height) - 1 >
        targetRack.height * UNITS_PER_U;
    debug.deviceMove({
      index: deviceIndex,
      deviceName,
      face: device.face ?? "front",
      fromPosition: oldPositionU,
      toPosition: newPositionU,
      result: isOutOfBounds ? "out_of_bounds" : "collision",
    });
    return false;
  }

  const history = ctx.getHistory();
  const adapter = getCommandStoreAdapter(ctx);

  const moveCommand = createMoveDeviceCommand(
    deviceIndex,
    oldPositionInternal,
    newPositionInternal,
    adapter,
    deviceName,
  );

  const normalizedNewFace = newFace === undefined ? undefined : resolvedFace;
  const hasFaceChange =
    normalizedNewFace !== undefined &&
    normalizedNewFace !== (device.face ?? "front");
  // A move always targets a rack-level position, so a contained device dragged
  // out of its container must shed its container linkage (otherwise it stays
  // excluded from rack-level collision while claiming membership in a container
  // it no longer sits in). Undo restores the linkage. A falsy container_id
  // (undefined or "") means the device was never really linked to a container
  // (#2699, #2759), so no detach command is needed (#3076).
  const hasContainerLinkage = Boolean(device.container_id);

  if (hasFaceChange || hasContainerLinkage) {
    const commands: Command[] = [moveCommand];
    if (hasFaceChange) {
      commands.push(
        createUpdateDeviceFaceCommand(
          deviceIndex,
          device.face ?? "front",
          normalizedNewFace!,
          adapter,
          deviceName,
        ),
      );
    }
    if (hasContainerLinkage) {
      commands.push(
        createDetachContainerCommand(
          deviceIndex,
          device.container_id,
          device.slot_id,
          adapter,
          deviceName,
        ),
      );
    }
    const batchCommand = createBatchCommand(`Move ${deviceName}`, commands);
    // Pinned to this rack so undo/redo after selecting another rack still
    // move the device here.
    history.execute(createInRackCommand(rackId, batchCommand, adapter));
  } else {
    history.execute(createInRackCommand(rackId, moveCommand, adapter));
  }
  ctx.markDirty();

  debug.deviceMove({
    index: deviceIndex,
    deviceName,
    face: device.face ?? "front",
    fromPosition: oldPositionU,
    toPosition: newPositionU,
    result: "success",
  });

  return true;
}

/**
 * The auto-created carrier that `device` is the last child of, if any. See
 * findAutoCarriersEmptiedBy for the rule (#2295).
 *
 * @param rack - The rack the device is leaving
 * @param device - The device that is leaving its carrier
 * @returns The carrier to remove, or undefined when none should be removed
 */
export function findEmptiedAutoCarrier(
  rack: Rack,
  device: PlacedDevice,
): PlacedDevice | undefined {
  if (!device.container_id) return undefined;
  return findAutoCarriersEmptiedBy(rack, (d) => d.id === device.id)[0];
}

/**
 * The split a generated carrier keeps once the child in `slotId` leaves.
 *
 * The cell goes, and the gap to its left goes with it so the cells to its
 * right do not slide left by an amount nobody chose. The first cell has no
 * left gap, so it takes the one on its right instead.
 *
 * @param carrierType - The generated carrier's type
 * @param slotId - The cell being vacated
 * @returns The shrunk type, or null when there is nothing to shrink: that was
 *   the only cell, or the carrier never had one with that id
 */
function shrinkCustomCarrier(
  carrierType: DeviceType,
  slotId: string,
): DeviceType | null {
  const slots = carrierType.slots ?? [];
  const index = slots.findIndex((s) => s.id === slotId);
  if (index === -1 || slots.length <= 1) return null;

  const cells = cellsOf(carrierType).filter((_, i) => i !== index);
  const gaps = [...gapsFor(carrierType)];
  gaps.splice(index > 0 ? index - 1 : 0, 1);

  // Its own height, not the height it had: losing the tallest child would
  // otherwise leave a carrier standing several U taller than anything in it.
  return buildCustomCarrierType(carrierUHeight(cells), cells, gaps);
}

/**
 * Commands that shrink the generated carrier a child is leaving: retype it to
 * the smaller split, renumber the survivors onto the new cell ids, and drop
 * the old type when nothing references it any more.
 *
 * Returns an empty list for anything that is not a child of a generated
 * carrier. When the carrier leaves with its last child, the collection of its
 * now-unused type is the only command.
 *
 * @param ctx - Layout state access
 * @param rack - The rack holding the carrier
 * @param removed - The child leaving its cell, removed or moved elsewhere
 * @param adapter - Command store adapter
 * @param keptTypes - Type slugs the rest of this batch puts to use, so a split
 *   the carrier leaves is not collected while the same batch places a carrier
 *   on it. A move to another U synthesises a carrier of the very same split.
 */
export function shrinkCommandsForRemovedChild(
  ctx: LayoutStateAccess,
  rack: Rack,
  removed: PlacedDevice,
  adapter: ReturnType<typeof getCommandStoreAdapter>,
  keptTypes: string[] = [],
): Command[] {
  if (!removed.container_id || !removed.slot_id) return [];

  const layout = ctx.getLayout();
  const carrier = rack.devices.find((d) => d.id === removed.container_id);
  const carrierType = carrier
    ? findDeviceTypeInArray(layout.device_types, carrier.device_type)
    : undefined;
  if (!carrier || !carrierType || !isGeneratedCarrier(carrierType)) return [];

  const commands: Command[] = [];

  // The carrier leaves with its last child (the emptied-auto-carrier path
  // removes it), so there is no split left to shrink: its generated type is
  // simply referenced by nothing afterwards. Composed after that removal, so
  // the type is genuinely unused by the time this runs.
  if (findEmptiedAutoCarrier(rack, removed)?.id === carrier.id) {
    if (
      !keptTypes.includes(carrierType.slug) &&
      isOrphanedAfterRetype(layout.racks, carrierType.slug, carrier.id)
    ) {
      commands.push(
        createDeleteDeviceTypeCommand(
          carrierType,
          [],
          adapter,
          layout.metadata?.id ?? "",
        ),
      );
    }
    return commands;
  }

  const shrunk = shrinkCustomCarrier(carrierType, removed.slot_id);
  // Its only cell: the carrier stays behind, empty, and keeps the split it has.
  if (!shrunk) return commands;

  commands.push(
    ...retypeCarrierCommands(
      layout,
      carrier,
      carrierType,
      shrunk,
      adapter,
      keptTypes,
    ),
  );

  // Cells are numbered left to right, so removing one renumbers its
  // right-hand neighbours. Move the survivors in the same step.
  const slots = carrierType.slots ?? [];
  const removedIndex = slots.findIndex((s) => s.id === removed.slot_id);
  slots
    .filter((_, i) => i !== removedIndex)
    .forEach((slot, newIndex) => {
      const child = rack.devices.find(
        (d) => d.container_id === carrier.id && d.slot_id === slot.id,
      );
      const newSlotId = `col-${newIndex + 1}`;
      if (child && child.slot_id !== newSlotId) {
        commands.push(
          createReslotDeviceCommand(child.id, slot.id, newSlotId, adapter),
        );
      }
    });

  return commands;
}

/**
 * Remove a device with undo/redo support
 * @param ctx - Layout state access
 * @param rackId - Rack ID
 * @param deviceIndex - Device index
 * @param snapshotDevice - Snapshot function (for converting reactive proxies to plain objects)
 * @returns The removed device's display name (model, falling back to slug),
 * followed by "and N devices" when a carrier's children were removed with it,
 * or undefined if the rack/index was invalid and nothing was removed. Callers
 * use this to name the removal in an undo toast without re-resolving the
 * device type themselves (#2993, #2295).
 */
export function removeDeviceRecorded(
  ctx: LayoutStateAccess,
  rackId: string,
  deviceIndex: number,
  snapshotDevice: (device: PlacedDevice) => PlacedDevice,
): string | undefined {
  const targetRack = getRackById(ctx, rackId);
  if (!targetRack) return undefined;
  if (deviceIndex < 0 || deviceIndex >= targetRack.devices.length)
    return undefined;

  // Set active rack so Raw functions target the correct rack
  ctx.setActiveRackId(rackId);

  // Get a snapshot to convert from reactive proxy to plain object
  // structuredClone in the command factory requires a plain object
  const device = snapshotDevice(targetRack.devices[deviceIndex]!);
  const layout = ctx.getLayout();
  const deviceType = findDeviceTypeInArray(
    layout.device_types,
    device.device_type,
  );
  const deviceName = deviceType?.model ?? deviceType?.slug ?? "device";

  const history = ctx.getHistory();
  const adapter = getCommandStoreAdapter(ctx);

  // A carrier's children reference it via container_id. Deleting the carrier
  // without them leaves a dangling container_id that fails LayoutSchema on
  // the next load (#2911), so gather and remove them in the same command.
  // Mirrors the child-gathering in device-actions.ts's cross-rack move.
  const children = targetRack.devices
    .filter((d) => d.container_id === device.id)
    .map((child) => snapshotDevice(child));

  // Removing the last child of an auto-created carrier removes the carrier
  // too, in the same undo step (#2295).
  const emptiedCarrier = findEmptiedAutoCarrier(targetRack, device);
  const carrierSnapshot = emptiedCarrier
    ? snapshotDevice(emptiedCarrier)
    : undefined;

  // Connections reference placed devices' ports by id. Deleting a device (or
  // a carrier and its children) without cleaning up its connections leaves
  // dangling port references, saved as-is on the next autosave (#639).
  // Gather them here and fold their removal into the same undo step as the
  // device removal below, so undo restores the device and its connections
  // together.
  const connectedConnections = findConnectionsForDevices(ctx, [
    { rackId, device },
    ...children.map((child) => ({ rackId, device: child })),
    ...(carrierSnapshot ? [{ rackId, device: carrierSnapshot }] : []),
  ]);

  const removeCommand =
    children.length > 0
      ? createRemoveDeviceWithChildrenCommand(
          device,
          children,
          adapter,
          deviceName,
          layout.metadata?.id ?? "",
        )
      : createRemoveDeviceCommand(
          device,
          adapter,
          deviceName,
          layout.metadata?.id ?? "",
        );

  // Connections don't need the id-remap handling cables need: they key off
  // PlacedPort.id, and port ids never change across a remove/restore cycle
  // (unlike device ids, which placeDeviceRaw can remap on collision), so a
  // plain REMOVE_CONNECTION per connection is enough. Compose them ahead of
  // the device removal so execute() clears connections before the device
  // disappears, and undo (which runs in reverse) restores the device before
  // the connections that reference its ports.
  const connectionCommands: Command[] = connectedConnections.map((connection) =>
    createRemoveConnectionCommand(
      connection,
      adapter,
      `Remove connection ${connection.label ?? connection.id}`,
    ),
  );

  // The carrier is removed after its child, so undo restores the carrier
  // before the child that references it.
  const carrierCommands: Command[] = carrierSnapshot
    ? [
        createRemoveDeviceCommand(
          carrierSnapshot,
          adapter,
          "carrier",
          layout.metadata?.id ?? "",
        ),
      ]
    : [];

  // A child leaving a custom split takes its cell, and the cell takes the gap
  // to its left. Composed after the removal so undo restores the device into
  // the split it came from.
  const shrinkCommands = shrinkCommandsForRemovedChild(
    ctx,
    targetRack,
    device,
    adapter,
  );

  const command =
    connectionCommands.length > 0 ||
    carrierCommands.length > 0 ||
    shrinkCommands.length > 0
      ? createBatchCommand(`Remove ${deviceName}`, [
          ...connectionCommands,
          removeCommand,
          ...carrierCommands,
          ...shrinkCommands,
        ])
      : removeCommand;

  // Pinned to this rack so undo/redo after selecting another rack restore or
  // remove the device (and any carrier it emptied) here, together.
  history.execute(createInRackCommand(rackId, command, adapter));
  ctx.markDirty();

  if (connectedConnections.length > 0) {
    debug.deviceRemove({
      deviceName,
      connectionsRemoved: connectedConnections.length,
      connectionIds: connectedConnections.map((c) => c.id),
    });
  }

  // Removal has no confirm step (#2993), so the undo toast is the only place
  // the user learns a carrier's children went with it (#2295).
  if (children.length === 0) return deviceName;
  const childNoun = children.length === 1 ? "device" : "devices";
  return `${deviceName} and ${children.length} ${childNoun}`;
}

/**
 * Update device face with undo/redo support
 * @param ctx - Layout state access
 * @param rackId - Rack ID
 * @param deviceIndex - Device index
 * @param face - New face value
 */
export function updateDeviceFaceRecorded(
  ctx: LayoutStateAccess,
  rackId: string,
  deviceIndex: number,
  face: DeviceFace,
): void {
  const targetRack = getRackById(ctx, rackId);
  if (!targetRack) return;
  if (deviceIndex < 0 || deviceIndex >= targetRack.devices.length) return;

  // Set active rack so Raw functions target the correct rack
  ctx.setActiveRackId(rackId);

  const device = targetRack.devices[deviceIndex]!;
  const oldFace = device.face ?? "front";
  const layout = ctx.getLayout();
  const deviceType = findDeviceTypeInArray(
    layout.device_types,
    device.device_type,
  );
  const deviceName = deviceType?.model ?? deviceType?.slug ?? "device";

  // Full-depth devices are always mounted on both faces. Never store a single
  // face for them, so data on disk matches how they render (they derive to
  // "both" regardless, but this keeps saved layouts clean).
  const targetFace: DeviceFace =
    deviceType && deviceType.is_full_depth !== false ? "both" : face;

  // No-op edit: skip executing a command so the redo stack is preserved and no
  // empty undo entry is recorded.
  if (oldFace === targetFace) return;

  const history = ctx.getHistory();
  const adapter = getCommandStoreAdapter(ctx);

  const command = createUpdateDeviceFaceCommand(
    deviceIndex,
    oldFace,
    targetFace,
    adapter,
    deviceName,
  );
  history.execute(command);
  ctx.markDirty();
}

/**
 * Turn a device onto its side, or back flat, with undo/redo support.
 *
 * Turning 90 degrees swaps a measured device's width and height. In a
 * generated carrier the carrier is reshaped around it in the same undo step:
 * its cell is recut and the carrier grows or shrinks to the whole U holding
 * its tallest child. In any other carrier the turned device must fit its cell.
 * A turn that does not fit is refused, and the refusal is announced.
 *
 * @param ctx - Layout state access
 * @param rackId - Rack ID
 * @param deviceIndex - Device index
 * @returns true when the device turned
 */
export function rotateDeviceRecorded(
  ctx: LayoutStateAccess,
  rackId: string,
  deviceIndex: number,
): boolean {
  const rack = getRackById(ctx, rackId);
  const device = rack?.devices[deviceIndex];
  if (!rack || !device) return false;

  const layout = ctx.getLayout();
  const deviceType = findDeviceTypeInArray(
    layout.device_types,
    device.device_type,
  );
  if (!deviceType || !canRotate(deviceType)) return false;

  // A measured device always sits in a carrier: that is what it turns inside.
  const container = rack.devices.find((d) => d.id === device.container_id);
  const containerType =
    container &&
    findDeviceTypeInArray(layout.device_types, container.device_type);
  if (!container || !containerType || !device.slot_id) return false;

  const adapter = getCommandStoreAdapter(ctx);
  const deviceName = deviceType.model ?? deviceType.slug;
  const rotation: DeviceRotation =
    getRotation(deviceType, device.rotation) === 90 ? 0 : 90;
  const footprint = orientDeviceType(deviceType, rotation);
  const carrierCommands: Command[] = [];
  let fits: boolean;

  if (isGeneratedCarrier(containerType)) {
    const reshaped = reshapeCarrier(
      rack,
      container,
      containerType,
      layout.device_types,
      (child) => {
        if (child.id === device.id) return footprint;
        const type = findDeviceTypeInArray(
          layout.device_types,
          child.device_type,
        );
        return type && orientDeviceType(type, child.rotation);
      },
    );
    fits = reshaped !== null;
    if (reshaped && reshaped.slug !== containerType.slug) {
      carrierCommands.push(
        ...retypeCarrierCommands(
          layout,
          container,
          containerType,
          reshaped,
          adapter,
        ),
      );
    }
  } else {
    fits = canPlaceInContainer(
      rack,
      layout.device_types,
      container,
      containerType,
      footprint,
      device.slot_id,
      device.position,
      device.id,
    );
  }

  if (!fits) {
    getToastStore().showToast(
      rotation === 90
        ? `No room to stand ${deviceName} on its side here`
        : `No room to lay ${deviceName} flat here`,
      "warning",
    );
    return false;
  }

  ctx.setActiveRackId(rackId);
  const rotate = createUpdateDeviceRotationCommand(
    deviceIndex,
    device.rotation,
    rotation === 0 ? undefined : rotation,
    adapter,
    deviceName,
  );
  const command =
    carrierCommands.length > 0
      ? createBatchCommand(`Rotate ${deviceName}`, [rotate, ...carrierCommands])
      : rotate;
  // Pinned to this rack: the rotation resolves its device by index in whichever
  // rack is active, while the carrier retype is global. Undone from another
  // rack, an unpinned batch would put the carrier back and leave the device
  // turned inside it.
  ctx.getHistory().execute(createInRackCommand(rackId, command, adapter));
  ctx.markDirty();
  return true;
}

/**
 * Update device custom name with undo/redo support
 * @param ctx - Layout state access
 * @param rackId - Rack ID
 * @param deviceIndex - Device index
 * @param name - New name
 */
export function updateDeviceNameRecorded(
  ctx: LayoutStateAccess,
  rackId: string,
  deviceIndex: number,
  name: string | undefined,
): void {
  const targetRack = getRackById(ctx, rackId);
  if (!targetRack) return;
  if (deviceIndex < 0 || deviceIndex >= targetRack.devices.length) return;

  // Set active rack so Raw functions target the correct rack
  ctx.setActiveRackId(rackId);

  const device = targetRack.devices[deviceIndex]!;
  const oldName = device.name;
  const layout = ctx.getLayout();
  const deviceType = findDeviceTypeInArray(
    layout.device_types,
    device.device_type,
  );
  const deviceTypeName = deviceType?.model ?? deviceType?.slug ?? "device";

  // Normalize empty string to undefined
  const normalizedName = name?.trim() || undefined;

  const history = ctx.getHistory();
  const adapter = getCommandStoreAdapter(ctx);

  const command = createUpdateDeviceNameCommand(
    deviceIndex,
    oldName,
    normalizedName,
    adapter,
    deviceTypeName,
  );
  history.execute(command);
  ctx.markDirty();
}

/**
 * Update device placement image with undo/redo support
 * @param ctx - Layout state access
 * @param rackId - Rack ID
 * @param deviceIndex - Device index
 * @param face - Which face to update ('front' or 'rear')
 * @param filename - New image filename (undefined to clear)
 */
export function updateDevicePlacementImageRecorded(
  ctx: LayoutStateAccess,
  rackId: string,
  deviceIndex: number,
  face: "front" | "rear",
  filename: string | undefined,
): void {
  const targetRack = getRackById(ctx, rackId);
  if (!targetRack) return;
  if (deviceIndex < 0 || deviceIndex >= targetRack.devices.length) return;

  // Set active rack so Raw functions target the correct rack
  ctx.setActiveRackId(rackId);

  const device = targetRack.devices[deviceIndex]!;
  const oldFilename = face === "front" ? device.front_image : device.rear_image;
  const layout = ctx.getLayout();
  const deviceType = findDeviceTypeInArray(
    layout.device_types,
    device.device_type,
  );
  const deviceName = deviceType?.model ?? deviceType?.slug ?? "device";

  const history = ctx.getHistory();
  const adapter = getCommandStoreAdapter(ctx);

  const command = createUpdateDevicePlacementImageCommand(
    deviceIndex,
    face,
    oldFilename,
    filename,
    adapter,
    deviceName,
  );
  history.execute(command);
  ctx.markDirty();
}

/**
 * Update device colour with undo/redo support
 * @param ctx - Layout state access
 * @param rackId - Rack ID
 * @param deviceIndex - Device index
 * @param colour - New colour (undefined to clear and use device type colour)
 */
export function updateDeviceColourRecorded(
  ctx: LayoutStateAccess,
  rackId: string,
  deviceIndex: number,
  colour: string | undefined,
): void {
  const targetRack = getRackById(ctx, rackId);
  if (!targetRack) return;
  if (deviceIndex < 0 || deviceIndex >= targetRack.devices.length) return;

  // Set active rack so Raw functions target the correct rack
  ctx.setActiveRackId(rackId);

  const device = targetRack.devices[deviceIndex]!;
  const oldColour = device.colour_override;

  // No-op edit: skip executing a command so the redo stack is preserved and no
  // empty undo entry is recorded.
  if (oldColour === colour) return;

  const layout = ctx.getLayout();
  const deviceType = findDeviceTypeInArray(
    layout.device_types,
    device.device_type,
  );
  const deviceName = deviceType?.model ?? deviceType?.slug ?? "device";

  const history = ctx.getHistory();
  const adapter = getCommandStoreAdapter(ctx);

  const command = createUpdateDeviceColourCommand(
    deviceIndex,
    oldColour,
    colour,
    adapter,
    deviceName,
  );
  history.execute(command);
  ctx.markDirty();
}

/**
 * Update device notes with undo/redo support
 * @param ctx - Layout state access
 * @param rackId - Rack ID
 * @param deviceIndex - Device index
 * @param notes - New notes (undefined to clear)
 */
export function updateDeviceNotesRecorded(
  ctx: LayoutStateAccess,
  rackId: string,
  deviceIndex: number,
  notes: string | undefined,
): void {
  const targetRack = getRackById(ctx, rackId);
  if (!targetRack) return;
  if (deviceIndex < 0 || deviceIndex >= targetRack.devices.length) return;

  // Set active rack so Raw functions target the correct rack
  ctx.setActiveRackId(rackId);

  const device = targetRack.devices[deviceIndex]!;
  const oldNotes = device.notes;
  const layout = ctx.getLayout();
  const deviceType = findDeviceTypeInArray(
    layout.device_types,
    device.device_type,
  );
  const deviceName = deviceType?.model ?? deviceType?.slug ?? "device";

  // Normalize empty string to undefined
  const normalizedNotes = notes?.trim() || undefined;

  const history = ctx.getHistory();
  const adapter = getCommandStoreAdapter(ctx);

  const command = createUpdateDeviceNotesCommand(
    deviceIndex,
    oldNotes,
    normalizedNotes,
    adapter,
    deviceName,
  );
  history.execute(command);
  ctx.markDirty();
}

/**
 * Update device IP address/hostname with undo/redo support
 * @param ctx - Layout state access
 * @param rackId - Rack ID
 * @param deviceIndex - Device index
 * @param ip - New IP address/hostname (undefined to clear)
 */
export function updateDeviceIpRecorded(
  ctx: LayoutStateAccess,
  rackId: string,
  deviceIndex: number,
  ip: string | undefined,
): void {
  const targetRack = getRackById(ctx, rackId);
  if (!targetRack) return;
  if (deviceIndex < 0 || deviceIndex >= targetRack.devices.length) return;

  // Set active rack so Raw functions target the correct rack
  ctx.setActiveRackId(rackId);

  const device = targetRack.devices[deviceIndex]!;
  const oldIp =
    typeof device.custom_fields?.ip === "string"
      ? device.custom_fields.ip
      : undefined;
  const layout = ctx.getLayout();
  const deviceType = findDeviceTypeInArray(
    layout.device_types,
    device.device_type,
  );
  const deviceName = deviceType?.model ?? deviceType?.slug ?? "device";

  // Normalize empty string to undefined
  const normalizedIp = ip?.trim() || undefined;

  const history = ctx.getHistory();
  const adapter = getCommandStoreAdapter(ctx);

  const command = createUpdateDeviceIpCommand(
    deviceIndex,
    oldIp,
    normalizedIp,
    adapter,
    deviceName,
  );
  history.execute(command);
  ctx.markDirty();
}
