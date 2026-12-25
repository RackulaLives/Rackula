/**
 * Selection Store
 * Manages selection state for racks and devices using Svelte 5 runes
 *
 * v0.5.1: Switched to UUID-based device tracking for stability
 * - Devices are now tracked by unique ID instead of array index
 * - Selection remains valid after device additions/deletions
 */

import type { DeviceFace, PlacedDevice } from "$lib/types";
import { selectionDebug } from "$lib/utils/debug";

// Selection types
type SelectionType = "rack" | "group" | "device" | null;

// The face a device can be selected in is always a concrete rendered view; a
// full-depth device's "both" is never a clickable copy, so it is excluded here.
type SelectedDeviceFace = Exclude<DeviceFace, "both">;

// Module-level state (using $state rune)
let selectedType = $state<SelectionType>(null);
let selectedRackId = $state<string | null>(null);
let selectedGroupId = $state<string | null>(null);
// Every selected device, in selection order (#3735). A multi-selection holds
// rack-level devices of one rack and one face; selectedDeviceId is the most
// recently added one, so view-relative UI keeps a single anchor.
let selectedDeviceIds = $state<string[]>([]);
const selectedDeviceId = $derived(selectedDeviceIds.at(-1) ?? null);
// The view a device was selected in (front or rear). A full-depth device
// renders in both views under one UUID, so callers that position UI against the
// selected element (the floating verb bar, #2646) need to know which copy was
// clicked. Null when unknown (e.g. keyboard or palette selection).
let selectedDeviceFace = $state<SelectedDeviceFace | null>(null);

// Derived values (using $derived rune)
const hasSelection = $derived(selectedType !== null);
const isRackSelected = $derived(selectedType === "rack");
const isGroupSelected = $derived(selectedType === "group");
// A single selected device. Single-device verbs and the per-device editor key
// off this, so they switch off on their own while 2+ devices are selected.
const isDeviceSelected = $derived(
  selectedType === "device" && selectedDeviceIds.length === 1,
);
const isMultiDeviceSelected = $derived(
  selectedType === "device" && selectedDeviceIds.length > 1,
);

/**
 * Reset the store to initial state (primarily for testing)
 */
export function resetSelectionStore(): void {
  selectedType = null;
  selectedRackId = null;
  selectedGroupId = null;
  selectedDeviceIds = [];
  selectedDeviceFace = null;
}

/**
 * Get access to the selection store
 * @returns Store object with state and actions
 */
export function getSelectionStore() {
  return {
    // State getters
    get selectedType() {
      return selectedType;
    },
    get selectedRackId() {
      return selectedRackId;
    },
    get selectedGroupId() {
      return selectedGroupId;
    },
    get selectedDeviceId() {
      return selectedDeviceId;
    },
    get selectedDeviceIds() {
      return selectedDeviceIds;
    },
    get selectedDeviceFace() {
      return selectedDeviceFace;
    },

    // Derived getters
    get hasSelection() {
      return hasSelection;
    },
    get isRackSelected() {
      return isRackSelected;
    },
    get isGroupSelected() {
      return isGroupSelected;
    },
    get isDeviceSelected() {
      return isDeviceSelected;
    },
    get isMultiDeviceSelected() {
      return isMultiDeviceSelected;
    },

    // Actions
    selectRack,
    selectGroup,
    selectDevice,
    toggleDevice,
    clearSelection,

    // Helpers
    getSelectedDeviceIndex,
  };
}

/**
 * Select a rack
 * @param rackId - ID of the rack to select
 */
function selectRack(rackId: string): void {
  selectionDebug.state(
    "selectRack: %s (prev: %s/%s)",
    rackId,
    selectedType,
    selectedRackId,
  );
  selectedType = "rack";
  selectedRackId = rackId;
  selectedGroupId = null;
  selectedDeviceIds = [];
  selectedDeviceFace = null;
}

/**
 * Select a rack group (bayed rack)
 * @param groupId - ID of the group to select
 * @param activeRackId - ID of the active rack within the group (for panel operations)
 */
function selectGroup(groupId: string, activeRackId?: string): void {
  selectionDebug.state(
    "selectGroup: %s (activeRack: %s, prev: %s/%s)",
    groupId,
    activeRackId,
    selectedType,
    selectedGroupId,
  );
  selectedType = "group";
  selectedRackId = activeRackId ?? null;
  selectedGroupId = groupId;
  selectedDeviceIds = [];
  selectedDeviceFace = null;
}

/**
 * Select a device within a rack
 * @param rackId - ID of the rack containing the device
 * @param deviceId - Unique ID of the placed device (UUID)
 * @param face - View the device was clicked in (front or rear); used to anchor
 *   view-relative UI to the correct copy of a full-depth device (#2646).
 *   Omit when the view is unknown (keyboard, palette, programmatic selection).
 */
function selectDevice(
  rackId: string,
  deviceId: string,
  face?: SelectedDeviceFace,
): void {
  selectionDebug.state(
    "selectDevice: %s in rack %s face %s (prev: %s/%s)",
    deviceId,
    rackId,
    face,
    selectedType,
    selectedDeviceId,
  );
  selectedType = "device";
  selectedRackId = rackId;
  selectedGroupId = null;
  selectedDeviceIds = [deviceId];
  selectedDeviceFace = face ?? null;
}

/**
 * Add a device to the device selection, or remove it if already selected
 * (Ctrl/Cmd+click, #3735). A device in another rack, or clicked in another
 * view than the selection's, starts a new single selection instead. When the
 * selection's view is unknown the clicked view is adopted: callers check that
 * the devices already selected are visible in it first.
 */
function toggleDevice(
  rackId: string,
  deviceId: string,
  face?: SelectedDeviceFace,
): void {
  const sameScope =
    selectedType === "device" &&
    selectedRackId === rackId &&
    (selectedDeviceFace === null ||
      face === undefined ||
      selectedDeviceFace === face);
  if (!sameScope) {
    selectDevice(rackId, deviceId, face);
    return;
  }
  selectionDebug.state("toggleDevice: %s in rack %s", deviceId, rackId);
  if (selectedDeviceIds.includes(deviceId)) {
    const remaining = selectedDeviceIds.filter((id) => id !== deviceId);
    if (remaining.length === 0) {
      clearSelection();
      return;
    }
    selectedDeviceIds = remaining;
  } else {
    selectedDeviceIds = [...selectedDeviceIds, deviceId];
  }
  selectedDeviceFace = selectedDeviceFace ?? face ?? null;
}

/**
 * Clear the current selection
 */
function clearSelection(): void {
  selectionDebug.state(
    "clearSelection (prev: %s, rack: %s, group: %s, devices: %o)",
    selectedType,
    selectedRackId,
    selectedGroupId,
    selectedDeviceIds,
  );
  selectedType = null;
  selectedRackId = null;
  selectedGroupId = null;
  selectedDeviceIds = [];
  selectedDeviceFace = null;
}

/**
 * Get the index of the currently selected device in the devices array
 * @param devices - Array of placed devices to search
 * @returns The index of the selected device, or null if not found
 */
function getSelectedDeviceIndex(devices: PlacedDevice[]): number | null {
  if (!selectedDeviceId) return null;
  const index = devices.findIndex((d) => d.id === selectedDeviceId);
  return index >= 0 ? index : null;
}
