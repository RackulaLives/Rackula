/**
 * Device Movement Utility
 * Shared logic for moving devices within a rack, used by both keyboard and mobile handlers.
 * Provides collision-aware movement with leapfrog behavior.
 */

import type { Rack, DeviceType, PlacedDevice } from "$lib/types";
import {
  canPlaceDevice,
  doFacesCollide,
  doRangesOverlap,
  findAdjacentSlotForChild,
  getDeviceURange,
  isContainerChild,
  type CellDirection,
} from "./collision";
import { UNITS_PER_U, heightToInternalUnits } from "./position";
import { effectiveFace } from "./effective-face";
import { orientDeviceType, requiresCarrier } from "./device-width";

/**
 * Result of attempting to find a valid position for device movement
 */
export interface MoveResult {
  /** Whether a valid position was found */
  success: boolean;
  /** The new position if successful, null otherwise */
  newPosition: number | null;
  /** Reason for the result */
  reason: "moved" | "at_boundary" | "no_valid_position";
}

/**
 * Direction for device movement
 * 1 = up (higher U number), -1 = down (lower U number)
 */
export type MoveDirection = 1 | -1;

/**
 * Find the next valid position for a device in the given direction.
 * Implements leapfrog behavior: if immediate position is blocked,
 * continues searching in the direction until a valid position is found.
 *
 * @param rack - The rack containing the device
 * @param deviceTypes - Device type definitions for collision checking
 * @param deviceIndex - Index of the device in rack.devices array
 * @param direction - 1 for up (higher U), -1 for down (lower U)
 * @returns MoveResult indicating success/failure and new position
 */
export function findNextValidPosition(
  rack: Rack,
  deviceTypes: DeviceType[],
  deviceIndex: number,
  direction: MoveDirection,
): MoveResult {
  const placedDevice = rack.devices[deviceIndex];
  if (!placedDevice) {
    return { success: false, newPosition: null, reason: "no_valid_position" };
  }

  // Container children use container-relative positions and are excluded from
  // rack-level collision. A rack-level move would compute a rack U and shed the
  // container linkage (see moveDeviceRecorded), ejecting the child from its
  // container. Vertical position nudging must not do that, so report no valid
  // position. Deliberate detachment happens via drag-out, not nudge controls.
  if (isContainerChild(placedDevice)) {
    return { success: false, newPosition: null, reason: "no_valid_position" };
  }

  const deviceType = deviceTypes.find(
    (d) => d.slug === placedDevice.device_type,
  );
  if (!deviceType) {
    return { success: false, newPosition: null, reason: "no_valid_position" };
  }

  // Device height in internal units (used for boundary checks).
  const deviceHeightInternal = heightToInternalUnits(deviceType.u_height);

  // Carrier-first: rail-mounted gear sits at whole-U boundaries only, so nudge
  // moves one full U at a time. Sub-U / half-width gear lives inside a carrier
  // (a container child), which is rejected above before reaching this point.
  const moveIncrementInternal = UNITS_PER_U;

  // Calculate initial target position (all positions are in internal units)
  let newPosition = placedDevice.position + direction * moveIncrementInternal;

  // Boundary values in internal units
  const maxValidTop = rack.height * UNITS_PER_U + (UNITS_PER_U - 1);

  // Check if we're already at the boundary before any movement
  if (direction === 1) {
    // Moving up: check if device is already at top
    // Max bottom position = maxValidTop - deviceHeightInternal + 1
    const maxBottomPosition = maxValidTop - deviceHeightInternal + 1;
    if (placedDevice.position >= maxBottomPosition) {
      return { success: false, newPosition: null, reason: "at_boundary" };
    }
  } else {
    // Moving down: check if device is already at bottom (U1 = UNITS_PER_U)
    if (placedDevice.position <= UNITS_PER_U) {
      return { success: false, newPosition: null, reason: "at_boundary" };
    }
  }

  // Keep looking for a valid position, leapfrogging over blocking devices
  // Min position = UNITS_PER_U (U1), max top = maxValidTop
  while (
    newPosition >= UNITS_PER_U &&
    newPosition + deviceHeightInternal - 1 <= maxValidTop
  ) {
    // Use canPlaceDevice for face-aware collision detection.
    // Derive the effective face so full-depth devices (is_full_depth unset or
    // true) report "both" even when the stored face value is "front" or "rear".
    const isValid = canPlaceDevice(
      rack,
      deviceTypes,
      deviceType.u_height,
      newPosition,
      deviceIndex,
      effectiveFace(placedDevice, deviceType),
    );

    if (isValid) {
      // Found a valid position
      return { success: true, newPosition, reason: "moved" };
    }

    // Position blocked, try next position in direction (using device height increment)
    newPosition += direction * moveIncrementInternal;
  }

  // No valid position found in that direction
  return { success: false, newPosition: null, reason: "no_valid_position" };
}

/**
 * Check if a device can move up (higher U position)
 * Useful for enabling/disabling move buttons in UI
 *
 * @param rack - The rack containing the device
 * @param deviceTypes - Device type definitions
 * @param deviceIndex - Index of the device in rack.devices array
 * @returns true if the device can move up
 */
export function canMoveUp(
  rack: Rack,
  deviceTypes: DeviceType[],
  deviceIndex: number,
): boolean {
  const result = findNextValidPosition(rack, deviceTypes, deviceIndex, 1);
  return result.success;
}

/**
 * Check if a device can move down (lower U position)
 * Useful for enabling/disabling move buttons in UI
 *
 * @param rack - The rack containing the device
 * @param deviceTypes - Device type definitions
 * @param deviceIndex - Index of the device in rack.devices array
 * @returns true if the device can move down
 */
export function canMoveDown(
  rack: Rack,
  deviceTypes: DeviceType[],
  deviceIndex: number,
): boolean {
  const result = findNextValidPosition(rack, deviceTypes, deviceIndex, -1);
  return result.success;
}

/**
 * Check if a carrier child can move one cell in a direction within its own
 * carrier, as the arrow keys do (moveDeviceToAdjacentSlot). Lets the edit panel
 * and mobile inspector disable a control that would not land (#3340).
 *
 * @param rack - The rack containing the child and its carrier
 * @param deviceTypes - Device type definitions
 * @param deviceIndex - Index of the child in rack.devices array
 * @param direction - Which way to move
 * @returns true if a free, fitting cell lies that way; false for a rack-level device
 */
export function canMoveChildCell(
  rack: Rack,
  deviceTypes: DeviceType[],
  deviceIndex: number,
  direction: CellDirection,
): boolean {
  const child = rack.devices[deviceIndex];
  if (!child?.container_id || !child.slot_id) return false;

  const childType = deviceTypes.find((d) => d.slug === child.device_type);
  const container = rack.devices.find((d) => d.id === child.container_id);
  const containerType = deviceTypes.find(
    (d) => d.slug === container?.device_type,
  );
  if (!childType || !containerType) return false;

  const siblings = rack.devices.filter(
    (d) => d.container_id === child.container_id && d.id !== child.id,
  );
  return (
    findAdjacentSlotForChild(
      containerType,
      orientDeviceType(childType, child.rotation),
      child.slot_id,
      siblings,
      direction,
      rack.width,
    ) !== null
  );
}

/**
 * Human-readable feedback for a blocked nudge, or null when the move succeeded.
 *
 * The mobile selection inspector disables its Move Up / Move Down controls when
 * a nudge is impossible, but a tap that still reaches a blocked move must give
 * the user a reason rather than silently doing nothing. This turns the shared
 * MoveResult into that message so the mobile handler reuses the same collision
 * logic the desktop edit panel uses, without reimplementing it.
 *
 * @param result - The outcome from findNextValidPosition
 * @param direction - 1 for up (higher U), -1 for down (lower U)
 * @returns A feedback message when the move was blocked, or null when it moved
 */
export function getMoveBlockedMessage(
  result: MoveResult,
  direction: MoveDirection,
): string | null {
  if (result.success) return null;

  const directionWord = direction === 1 ? "up" : "down";

  if (result.reason === "at_boundary") {
    const edge = direction === 1 ? "top" : "bottom";
    return `Already at the ${edge} of the rack`;
  }

  return `No free slot to move ${directionWord}`;
}

/**
 * Get the placed device and its type for a given index
 * Helper function to reduce boilerplate in callers
 *
 * @param rack - The rack containing the device
 * @param deviceTypes - Device type definitions
 * @param deviceIndex - Index of the device in rack.devices array
 * @returns Object with device and deviceType, or null if not found
 */
export function getDeviceWithType(
  rack: Rack,
  deviceTypes: DeviceType[],
  deviceIndex: number,
): { device: PlacedDevice; deviceType: DeviceType } | null {
  const device = rack.devices[deviceIndex];
  if (!device) return null;

  const deviceType = deviceTypes.find((d) => d.slug === device.device_type);
  if (!deviceType) return null;

  return { device, deviceType };
}

/**
 * Whether a set of rack-level devices can all move by the same whole-U offset
 * (group move, #3735). All-or-nothing: false when any device would leave the
 * rack or collide with a device outside the set. Devices in the set never
 * block each other, since they keep their relative positions. Container
 * children and unknown ids make the move invalid.
 *
 * @param deltaU - Offset in whole U; positive moves up
 */
export function canMoveDevicesBy(
  rack: Rack,
  deviceTypes: DeviceType[],
  deviceIds: readonly string[],
  deltaU: number,
): boolean {
  if (deviceIds.length === 0 || !Number.isInteger(deltaU)) return false;
  const moving = new Set(deviceIds);
  const members = rack.devices.filter((d) => moving.has(d.id));
  if (members.length !== moving.size) return false;

  // Check each member against the rack without the set, so set members never
  // collide with each other.
  const others: Rack = {
    ...rack,
    devices: rack.devices.filter((d) => !moving.has(d.id)),
  };
  const deltaInternal = deltaU * UNITS_PER_U;

  // Members that already overlap each other (possible in imported data) would
  // block each other as they move one at a time, so such a set never moves.
  // This keeps the drag preview in step with what the move will do.
  // Compared directly rather than through canPlaceDevice, which would also
  // reject a member that currently sits outside the rack.
  const footprint = (device: PlacedDevice) => {
    const deviceType = deviceTypes.find((d) => d.slug === device.device_type);
    return deviceType
      ? {
          range: getDeviceURange(device.position, deviceType.u_height),
          face: effectiveFace(device, deviceType),
        }
      : null;
  };
  const footprints = members.map(footprint);
  const membersOverlap = footprints.some((a, i) =>
    footprints.some(
      (b, j) =>
        j > i &&
        a !== null &&
        b !== null &&
        doRangesOverlap(a.range, b.range) &&
        doFacesCollide(a.face, b.face),
    ),
  );
  if (membersOverlap) return false;

  return members.every((device) => {
    if (isContainerChild(device)) return false;
    const deviceType = deviceTypes.find((d) => d.slug === device.device_type);
    if (!deviceType) return false;
    // The store refuses to move carrier-requiring gear on bare rails.
    if (requiresCarrier(deviceType)) return false;
    return canPlaceDevice(
      others,
      deviceTypes,
      deviceType.u_height,
      device.position + deltaInternal,
      undefined,
      effectiveFace(device, deviceType),
    );
  });
}
