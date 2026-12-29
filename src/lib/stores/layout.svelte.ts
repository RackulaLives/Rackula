/**
 * Layout Store
 * Central state management for the application using Svelte 5 runes
 *
 * This is the facade that owns the reactive $state and delegates to
 * extracted domain modules via the LayoutStateAccess bridge pattern.
 */

import type {
  FormFactor,
  Layout,
  Rack,
  RackGroup,
  LayoutPreset,
  DeviceType,
  PlacedDevice,
  DeviceFace,
  DeviceRotation,
  RackView,
  DisplayMode,
  Connection,
} from "$lib/types";
import { MAX_RACKS } from "$lib/types/constants";
import { canMoveDevicesBy } from "$lib/utils/device-movement";
import { toHumanUnits } from "$lib/utils/position";
import { createLayout } from "$lib/utils/serialization";
import { indexConnectionsByRack } from "$lib/utils/connection-path";
import type { CreateDeviceTypeInput } from "$lib/stores/layout-helpers";
import { debug } from "$lib/utils/debug";
import { createHistoryStore, type HistoryStore } from "./history.svelte";
import { getWorkspaceStore } from "./workspace.svelte";
import type { LayoutStateAccess } from "./layout/types";
import {
  type BackupState,
  HAS_STARTED_KEY,
  loadHasStarted,
  saveHasStarted,
} from "./layout/persistence";
import {
  createNewLayout as createNewLayoutImpl,
  loadLayout as loadLayoutImpl,
} from "./layout/layout-lifecycle";
import {
  getUsedDeviceTypeSlugs as getUsedDeviceTypeSlugsImpl,
  getUnusedCustomDeviceTypes as getUnusedCustomDeviceTypesImpl,
  isCustomDeviceType as isCustomDeviceTypeImpl,
  hasDeviceTypePlacements as hasDeviceTypePlacementsImpl,
} from "./layout/queries";
import {
  addRack as addRackImpl,
  addBayedRackGroup as addBayedRackGroupImpl,
  updateRack as updateRackImpl,
  deleteRack as deleteRackImpl,
  reorderRacks as reorderRacksImpl,
  moveRackInRow as moveRackInRowImpl,
  duplicateRack as duplicateRackImpl,
  getRackById as getRackByIdImpl,
  setActiveRack as setActiveRackImpl,
  getTargetRack as getTargetRackImpl,
  type RackSelectionSync,
} from "./layout/rack-actions";
import {
  createRackGroup as createRackGroupImpl,
  updateRackGroup as updateRackGroupImpl,
  deleteRackGroup as deleteRackGroupImpl,
  addRackToGroup as addRackToGroupImpl,
  removeRackFromGroup as removeRackFromGroupImpl,
  addBayToGroup as addBayToGroupImpl,
  removeBayFromGroup as removeBayFromGroupImpl,
  setBayCount as setBayCountImpl,
  getRackGroupById as getRackGroupByIdImpl,
  getRackGroupForRack as getRackGroupForRackImpl,
  reorderRacksInGroup as reorderRacksInGroupImpl,
  createRackGroupRaw as createRackGroupRawImpl,
  updateRackGroupRaw as updateRackGroupRawImpl,
  deleteRackGroupRaw as deleteRackGroupRawImpl,
  createBayedRack as createBayedRackImpl,
  resizeBayedGroupHeight as resizeBayedGroupHeightImpl,
  removeRackFromBay as removeRackFromBayImpl,
  deleteBayedGroup as deleteBayedGroupImpl,
} from "./layout/rack-groups";
import {
  addDeviceTypeRaw as addDeviceTypeRawImpl,
  removeDeviceTypeRaw as removeDeviceTypeRawImpl,
  updateDeviceTypeRaw as updateDeviceTypeRawImpl,
  placeDeviceRaw as placeDeviceRawImpl,
  removeDeviceAtIndexRaw as removeDeviceAtIndexRawImpl,
  moveDeviceRaw as moveDeviceRawImpl,
  updateDeviceFaceRaw as updateDeviceFaceRawImpl,
  updateDeviceNameRaw as updateDeviceNameRawImpl,
  updateDevicePlacementImageRaw as updateDevicePlacementImageRawImpl,
  updateDeviceColourRaw as updateDeviceColourRawImpl,
  getDeviceAtIndex as getDeviceAtIndexImpl,
  getPlacedDevicesForType as getPlacedDevicesForTypeImpl,
  updateRackRaw as updateRackRawImpl,
  replaceRackRaw as replaceRackRawImpl,
  clearRackDevicesRaw as clearRackDevicesRawImpl,
  restoreRackDevicesRaw as restoreRackDevicesRawImpl,
  addConnectionRaw as addConnectionRawImpl,
  updateConnectionRaw as updateConnectionRawImpl,
  removeConnectionRaw as removeConnectionRawImpl,
} from "./layout/mutators";
import {
  addDeviceTypeRecorded as addDeviceTypeRecordedImpl,
  updateDeviceTypeRecorded as updateDeviceTypeRecordedImpl,
  updateDeviceTypeSlotGaps as updateDeviceTypeSlotGapsImpl,
  deleteDeviceTypeRecorded as deleteDeviceTypeRecordedImpl,
  deleteMultipleDeviceTypesRecorded as deleteMultipleDeviceTypesRecordedImpl,
} from "./layout/recorded-device-type-actions";
import {
  placeDeviceRecorded as placeDeviceRecordedImpl,
  moveDeviceRecorded as moveDeviceRecordedImpl,
  removeDeviceRecorded as removeDeviceRecordedImpl,
  updateDeviceFaceRecorded as updateDeviceFaceRecordedImpl,
  rotateDeviceRecorded as rotateDeviceRecordedImpl,
  updateDeviceNameRecorded as updateDeviceNameRecordedImpl,
  updateDevicePlacementImageRecorded as updateDevicePlacementImageRecordedImpl,
  updateDeviceColourRecorded as updateDeviceColourRecordedImpl,
  updateDeviceNotesRecorded as updateDeviceNotesRecordedImpl,
  updateDeviceIpRecorded as updateDeviceIpRecordedImpl,
} from "./layout/recorded-device-actions";
import {
  updateRackRecorded as updateRackRecordedImpl,
  updateRacksBatchRecorded as updateRacksBatchRecordedImpl,
  clearRackRecorded as clearRackRecordedImpl,
} from "./layout/recorded-rack-actions";
import {
  addConnectionRecorded as addConnectionRecordedImpl,
  updateConnectionRecorded as updateConnectionRecordedImpl,
  removeConnectionRecorded as removeConnectionRecordedImpl,
  removeConnectionsForPortsRecorded as removeConnectionsForPortsRecordedImpl,
} from "./layout/recorded-connection-actions";
import {
  duplicateDevice as duplicateDeviceImpl,
  placeInContainer as placeInContainerImpl,
  extendCustomCarrier as extendCustomCarrierImpl,
  placeDeviceSmart as placeDeviceSmartImpl,
  moveDeviceToRack as moveDeviceToRackImpl,
  moveDeviceToSlot as moveDeviceToSlotImpl,
  moveDeviceIntoContainer as moveDeviceIntoContainerImpl,
  moveDeviceSmart as moveDeviceSmartImpl,
  moveDeviceToAdjacentSlot as moveDeviceToAdjacentSlotImpl,
} from "./layout/device-actions";
import type { CellDirection } from "$lib/utils/collision";

export { type BackupState, HAS_STARTED_KEY };

/**
 * Create a layout store instance with its own reactive state and undo/redo
 * history.
 *
 * The module keeps an active instance (see getLayoutStore) so existing call
 * sites keep working against one layout per app session. Independent instances
 * each own their state and history, which the multi-layout workspace (#2017)
 * will use to open layouts as tabs.
 */
export function createLayoutStore(
  history: HistoryStore = createHistoryStore(),
) {
  // Instance state (using $state rune)
  let layout = $state<Layout>(createLayout());
  let isDirty = $state(false);
  let changesSinceExport = $state(0);
  // Advances on every edit, undo, redo and load, so async work can tell
  // whether the layout is still the one it started with.
  let revision = 0;
  let hasEverExported = $state(false);
  let lastExportedAt = $state<string | null>(null);
  let hasStarted = $state(loadHasStarted());
  let activeRackId = $state<string | null>(null);

  // Derived values (using $derived rune)
  const racks = $derived(layout.racks);
  const device_types = $derived(layout.device_types);
  const rack_groups = $derived(layout.rack_groups ?? []);

  // Connections bucketed by rack id, built once per layout change and shared
  // by every rack face (#3373). The previous index is passed back in so a
  // rack whose connections did not change keeps its bucket's identity, and
  // that rack's ConnectionLayer does not recompute.
  let previousConnectionsByRack: Map<string, Connection[]> | undefined;
  const connectionsByRack = $derived.by(() => {
    previousConnectionsByRack = indexConnectionsByRack(
      layout.racks,
      layout.connections ?? [],
      previousConnectionsByRack,
    );
    return previousConnectionsByRack;
  });

  /**
   * State access bridge for extracted domain modules.
   * Provides read/write access to this instance's reactive state and history
   * without exposing the $state variables directly to the extracted modules.
   */
  const stateAccess: LayoutStateAccess = {
    getLayout: () => layout,
    setLayout: (l: Layout) => {
      layout = l;
    },
    getActiveRackId: () => activeRackId,
    setActiveRackId: (id: string | null) => {
      activeRackId = id;
    },
    markDirty,
    markStarted: () => {
      hasStarted = true;
      saveHasStarted(true);
    },
    resetBackupTracking: () => {
      revision += 1;
      isDirty = false;
      changesSinceExport = 0;
      hasEverExported = false;
      lastExportedAt = null;
    },
    getRackGroups: () => rack_groups,
    findRack: (id: string) => layout.racks.find((r) => r.id === id),
    findRackIndex: (id: string) => layout.racks.findIndex((r) => r.id === id),
    getHistory: () => history,
  };

  // Active rack: the rack currently being edited (falls back to first rack if not set)
  const activeRack = $derived.by(() => {
    if (activeRackId) {
      const found = layout.racks.find((r) => r.id === activeRackId);
      if (found) return found;
    }
    return layout.racks[0] ?? null;
  });

  // Legacy alias for backward compatibility
  const rack = $derived(activeRack);

  const hasRack = $derived(
    layout.racks.length > 0 && layout.racks[0]?.devices !== undefined,
  );

  // rackCount returns actual count when user has started
  const rackCount = $derived(hasStarted ? layout.racks.length : 0);
  const canAddRack = $derived(layout.racks.length < MAX_RACKS);
  // Total devices across all racks
  const totalDeviceCount = $derived(
    layout.racks.reduce((sum, r) => sum + r.devices.length, 0),
  );

  /**
   * Reset this instance to initial state: a fresh layout with an empty
   * undo/redo history. The history is this instance's own, so resetting the
   * layout discards the commands that referenced the old one.
   * @param clearStarted - If true, also clears the hasStarted flag (default: true)
   */
  function resetLayout(clearStarted: boolean = true): void {
    layout = createLayout();
    isDirty = false;
    changesSinceExport = 0;
    hasEverExported = false;
    lastExportedAt = null;
    activeRackId = null;
    history.clear();
    if (clearStarted) {
      hasStarted = false;
      saveHasStarted(false);
    }
  }

  // Public store surface: getters over reactive state + bound actions.
  return {
    // State getters
    get layout() {
      return layout;
    },
    get isDirty() {
      return isDirty;
    },
    get changesSinceExport() {
      return changesSinceExport;
    },
    get revision() {
      return revision;
    },
    get hasEverExported() {
      return hasEverExported;
    },
    get lastExportedAt() {
      return lastExportedAt;
    },
    get rack() {
      return rack;
    },
    get racks() {
      return racks;
    },
    get activeRack() {
      return activeRack;
    },
    get activeRackId() {
      return activeRackId;
    },
    get rack_groups() {
      return rack_groups;
    },
    get connectionsByRack() {
      return connectionsByRack;
    },
    get device_types() {
      return device_types;
    },
    get hasRack() {
      return hasRack;
    },
    get rackCount() {
      return rackCount;
    },
    get canAddRack() {
      return canAddRack;
    },
    get totalDeviceCount() {
      return totalDeviceCount;
    },
    get hasStarted() {
      return hasStarted;
    },

    // Layout actions
    createNewLayout,
    loadLayout,
    resetLayout,
    setLayoutName,

    // Rack actions
    addRack,
    addBayedRackGroup,
    updateRack,
    updateRackView,
    deleteRack,
    reorderRacks,
    moveRackInRow,
    duplicateRack,
    getRackById,
    setActiveRack,

    // Rack group actions
    createRackGroup,
    updateRackGroup,
    deleteRackGroup,
    addRackToGroup,
    removeRackFromGroup,
    addBayToGroup,
    removeBayFromGroup,
    setBayCount,
    getRackGroupById,
    getRackGroupForRack,
    reorderRacksInGroup,
    createBayedRack,
    removeRackFromBay,
    resizeBayedGroupHeight,
    deleteBayedGroup,

    // Rack group raw actions (for undo/redo)
    createRackGroupRaw,
    updateRackGroupRaw,
    deleteRackGroupRaw,

    // Device actions
    duplicateDevice,

    // Device type actions
    addDeviceType,
    updateDeviceType,
    deleteDeviceType,

    // Placement actions
    placeDevice,
    placeInContainer,
    extendCustomCarrier,
    updateDeviceTypeSlotGaps,
    placeDeviceSmart,
    moveDevice,
    moveDeviceToRack,
    moveDeviceToSlot,
    moveDeviceToAdjacentSlot,
    moveDeviceIntoContainer,
    moveDeviceSmart,
    removeDeviceFromRack,
    moveDevicesBy,
    removeDevicesFromRack,
    updateDeviceFace,
    rotateDevice,
    updateDeviceName,
    updateDevicePlacementImage,
    updateDeviceColour,
    updateDeviceNotes,
    updateDeviceIp,

    // Settings actions
    updateDisplayMode,
    updateShowLabelsOnImages,

    // Dirty tracking
    markDirty,
    markClean,
    markExported,
    restoreBackupState,
    resetBackupTracking: stateAccess.resetBackupTracking,

    // Start tracking (whether the user has begun a layout)
    markStarted,

    // Raw actions for undo/redo system (bypass dirty tracking)
    addDeviceTypeRaw,
    removeDeviceTypeRaw,
    updateDeviceTypeRaw,
    placeDeviceRaw,
    removeDeviceAtIndexRaw,
    moveDeviceRaw,
    updateDeviceFaceRaw,
    updateDeviceNameRaw,
    updateDevicePlacementImageRaw,
    updateDeviceColourRaw,
    getDeviceAtIndex,
    getPlacedDevicesForType,
    updateRackRaw,
    replaceRackRaw,
    clearRackDevicesRaw,
    restoreRackDevicesRaw,

    // Connection raw actions
    addConnectionRaw,
    updateConnectionRaw,
    removeConnectionRaw,

    // Connection recorded actions (use undo/redo)
    addConnectionRecorded,
    updateConnectionRecorded,
    removeConnectionRecorded,
    removeConnectionsForPortsRecorded,

    // Utility
    getUsedDeviceTypeSlugs,
    getUnusedCustomDeviceTypes,
    isCustomDeviceType,
    hasDeviceTypePlacements,

    // Recorded actions (use undo/redo)
    addDeviceTypeRecorded,
    updateDeviceTypeRecorded,
    deleteDeviceTypeRecorded,
    deleteMultipleDeviceTypesRecorded,
    placeDeviceRecorded,
    moveDeviceRecorded,
    removeDeviceRecorded,
    updateDeviceFaceRecorded,
    updateDeviceNameRecorded,
    updateDevicePlacementImageRecorded,
    updateDeviceColourRecorded,
    updateRackRecorded,
    clearRackRecorded,

    // Undo/Redo
    undo,
    redo,
    clearHistory,
    get canUndo() {
      return history.canUndo;
    },
    get canRedo() {
      return history.canRedo;
    },
    get undoDescription() {
      return history.undoDescription;
    },
    get redoDescription() {
      return history.redoDescription;
    },
  };

  // =============================================================================
  // Layout Actions — delegated to layout/layout-lifecycle.ts
  // =============================================================================

  function createNewLayout(name: string): void {
    createNewLayoutImpl(stateAccess, name);
  }

  function loadLayout(
    layoutData: Layout,
    reservedDeviceIds?: ReadonlySet<string>,
  ): void {
    loadLayoutImpl(stateAccess, layoutData, reservedDeviceIds);
  }

  // =============================================================================
  // Rack Actions — delegated to layout/rack-actions.ts
  // =============================================================================

  /**
   * @param selectionSync - Optional bridge to the UI selection store. Pass it
   * when the caller tracks a separate "selected" rack (distinct from
   * "active") that should follow the new rack and stay coherent with
   * activeRackId through undo/redo (#3033, mirroring duplicateRack's #3003
   * fix); without it, the caller must sync selection itself after the call
   * returns.
   */
  function addRack(
    name: string,
    height: number,
    width?: Rack["width"],
    form_factor?: FormFactor,
    desc_units?: boolean,
    starting_unit?: number,
    selectionSync?: RackSelectionSync,
  ) {
    return addRackImpl(
      stateAccess,
      name,
      height,
      width,
      form_factor,
      desc_units,
      starting_unit,
      selectionSync,
    );
  }

  function addBayedRackGroup(
    groupName: string,
    bayCount: 2 | 3,
    height: number,
    width: Rack["width"] = 19,
  ) {
    return addBayedRackGroupImpl(
      stateAccess,
      groupName,
      bayCount,
      height,
      width,
    );
  }

  function updateRack(id: string, updates: Partial<Rack>): void {
    updateRackImpl(
      stateAccess,
      id,
      updates,
      updateRackRecorded,
      updateRacksBatchRecorded,
    );
  }

  /**
   * Update a rack's view (front/rear)
   * @param id - Rack ID
   * @param view - New view
   */
  function updateRackView(id: string, view: RackView): void {
    updateRack(id, { view });
  }

  function deleteRack(id: string): void {
    deleteRackImpl(stateAccess, id);
  }

  function reorderRacks(fromIndex: number, toIndex: number): void {
    reorderRacksImpl(stateAccess, fromIndex, toIndex);
  }

  function moveRackInRow(rackId: string, direction: "left" | "right"): boolean {
    return moveRackInRowImpl(
      stateAccess,
      rackId,
      direction,
      updateRacksBatchRecorded,
    );
  }

  /**
   * Duplicate a rack with all its devices. Always participates in
   * undo/redo: a single history entry restores both the rack and the
   * active rack selection on undo.
   * @param id - Rack ID to duplicate
   * @param selectionSync - Optional bridge to the UI selection store. Pass
   * it when the caller tracks a separate "selected" rack (distinct from
   * "active") that should follow the copy and stay coherent with
   * activeRackId through undo/redo; without it, the caller must sync
   * selection itself after the call returns.
   * @returns The duplicated rack, or an error message if duplication failed
   */
  function duplicateRack(id: string, selectionSync?: RackSelectionSync) {
    return duplicateRackImpl(stateAccess, id, selectionSync);
  }

  // =============================================================================
  // Rack Group Actions — delegated to layout/rack-groups.ts
  // =============================================================================

  function createRackGroup(
    name: string,
    rackIds: string[],
    preset?: LayoutPreset,
  ) {
    return createRackGroupImpl(stateAccess, name, rackIds, preset);
  }

  function updateRackGroup(id: string, updates: Partial<RackGroup>) {
    return updateRackGroupImpl(stateAccess, id, updates);
  }

  function deleteRackGroup(id: string): void {
    deleteRackGroupImpl(stateAccess, id);
  }

  function addRackToGroup(groupId: string, rackId: string) {
    return addRackToGroupImpl(stateAccess, groupId, rackId);
  }

  function removeRackFromGroup(groupId: string, rackId: string): void {
    removeRackFromGroupImpl(stateAccess, groupId, rackId);
  }

  function addBayToGroup(groupId: string) {
    return addBayToGroupImpl(stateAccess, groupId);
  }

  function removeBayFromGroup(groupId: string) {
    return removeBayFromGroupImpl(stateAccess, groupId, deleteRack);
  }

  function setBayCount(groupId: string, targetCount: number) {
    return setBayCountImpl(stateAccess, groupId, targetCount, deleteRack);
  }

  function getRackGroupById(id: string): RackGroup | undefined {
    return getRackGroupByIdImpl(stateAccess, id);
  }

  function getRackGroupForRack(rackId: string): RackGroup | undefined {
    return getRackGroupForRackImpl(stateAccess, rackId);
  }

  function reorderRacksInGroup(groupId: string, newOrder: string[]) {
    return reorderRacksInGroupImpl(stateAccess, groupId, newOrder);
  }

  function createBayedRack(sourceRackId: string) {
    return createBayedRackImpl(stateAccess, sourceRackId);
  }

  function removeRackFromBay(rackId: string) {
    return removeRackFromBayImpl(stateAccess, rackId);
  }

  function deleteBayedGroup(groupId: string) {
    return deleteBayedGroupImpl(stateAccess, groupId);
  }

  function resizeBayedGroupHeight(groupId: string, newHeight: number) {
    return resizeBayedGroupHeightImpl(
      stateAccess,
      groupId,
      newHeight,
      updateRacksBatchRecorded,
    );
  }

  // Rack group raw actions (for undo/redo system)

  function createRackGroupRaw(group: RackGroup): void {
    createRackGroupRawImpl(stateAccess, group);
  }

  function updateRackGroupRaw(id: string, updates: Partial<RackGroup>): void {
    updateRackGroupRawImpl(stateAccess, id, updates);
  }

  function deleteRackGroupRaw(id: string): RackGroup | undefined {
    return deleteRackGroupRawImpl(stateAccess, id);
  }

  // =============================================================================
  // Device Actions — delegated to layout/device-actions.ts
  // =============================================================================

  /**
   * Duplicate a placed device within a rack
   * @param rackId - Rack ID containing the device
   * @param deviceIndex - Index of the device in rack's devices array
   * @returns The duplicated device or error message
   */
  function duplicateDevice(
    rackId: string,
    deviceIndex: number,
  ): { error?: string; device?: PlacedDevice } {
    // $state.snapshot() is a Svelte rune — must be called from this .svelte.ts file
    return duplicateDeviceImpl(stateAccess, rackId, deviceIndex, (device) =>
      $state.snapshot(device),
    );
  }

  function getRackById(id: string): Rack | undefined {
    return getRackByIdImpl(stateAccess, id);
  }

  function setActiveRack(id: string | null): void {
    setActiveRackImpl(stateAccess, id);
  }

  // =============================================================================
  // Device Type Actions
  // =============================================================================

  /**
   * Add a device type to the library
   * Uses undo/redo support via addDeviceTypeRecorded
   */
  function addDeviceType(data: CreateDeviceTypeInput): DeviceType {
    return addDeviceTypeRecorded(data);
  }

  /**
   * Update a device type in the library
   * Uses undo/redo support via updateDeviceTypeRecorded
   */
  function updateDeviceType(
    slug: string,
    updates: Partial<DeviceType>,
  ): boolean {
    return updateDeviceTypeRecorded(slug, updates);
  }

  /**
   * Delete a device type from the library
   * Also removes all placed devices referencing it
   * Uses undo/redo support via deleteDeviceTypeRecorded
   */
  function deleteDeviceType(slug: string): void {
    deleteDeviceTypeRecorded(slug);
  }

  // =============================================================================
  // Placement Actions
  // =============================================================================

  /**
   * Place a device from the library into a rack
   * Uses undo/redo support via placeDeviceRecorded
   */
  function placeDevice(
    rackId: string,
    deviceTypeSlug: string,
    position: number,
    face?: DeviceFace,
  ): boolean {
    return placeDeviceRecorded(rackId, deviceTypeSlug, position, face);
  }

  /**
   * Place a device inside a container slot
   * Uses undo/redo support via command pattern
   */
  function placeInContainer(
    rackId: string,
    deviceTypeSlug: string,
    containerId: string,
    slotId: string,
    position: number,
  ): boolean {
    return placeInContainerImpl(
      stateAccess,
      rackId,
      deviceTypeSlug,
      containerId,
      slotId,
      position,
    );
  }

  /**
   * Set the gaps between the cells of a placed generated carrier, in one undo
   * step. Refuses a set that would overflow the row.
   */
  function updateDeviceTypeSlotGaps(
    rackId: string,
    carrierId: string,
    gapsMm: number[],
  ): boolean {
    return updateDeviceTypeSlotGapsImpl(stateAccess, rackId, carrierId, gapsMm);
  }

  /**
   * Add a cell to a generated carrier and place a device in it, in one undo
   * step. Refuses when the row cannot take the width, naming what is left.
   */
  function extendCustomCarrier(
    rackId: string,
    carrierId: string,
    deviceTypeSlug: string,
  ): boolean {
    return extendCustomCarrierImpl(
      stateAccess,
      rackId,
      carrierId,
      deviceTypeSlug,
    );
  }

  /**
   * Place a device carrier-first. Sub-U / half-width gear is wrapped in a
   * synthesised carrier (or fills an existing one); whole-U full-width gear
   * mounts directly to the rails. A measured device can be placed turned 90
   * degrees.
   */
  function placeDeviceSmart(
    rackId: string,
    deviceTypeSlug: string,
    position: number,
    face?: DeviceFace,
    rotation?: DeviceRotation,
  ): boolean {
    return placeDeviceSmartImpl(
      stateAccess,
      rackId,
      deviceTypeSlug,
      position,
      face,
      rotation,
    );
  }

  /**
   * Move a device within a rack
   * Uses undo/redo support via moveDeviceRecorded
   */
  function moveDevice(
    rackId: string,
    deviceIndex: number,
    newPosition: number,
    face?: DeviceFace,
  ): boolean {
    return moveDeviceRecorded(rackId, deviceIndex, newPosition, face);
  }

  /**
   * Move a device from one rack to another
   * Supports both within-rack moves (delegates to moveDevice) and cross-rack moves.
   */
  function moveDeviceToRack(
    fromRackId: string,
    deviceIndex: number,
    toRackId: string,
    newPosition: number,
    face?: DeviceFace,
  ): boolean {
    // $state.snapshot() is a Svelte rune — must be called from this .svelte.ts file
    return moveDeviceToRackImpl(
      stateAccess,
      fromRackId,
      deviceIndex,
      toRackId,
      newPosition,
      face,
      (device) => $state.snapshot(device),
    );
  }

  /**
   * Move a contained child to the next free cell of its own carrier.
   * Cycles through cells without ejecting the child (#2322).
   */
  function moveDeviceToSlot(rackId: string, deviceIndex: number): boolean {
    return moveDeviceToSlotImpl(stateAccess, rackId, deviceIndex);
  }

  /**
   * Move a contained child to the nearest free cell in one direction within
   * its own carrier (arrow keys, #2295).
   */
  function moveDeviceToAdjacentSlot(
    rackId: string,
    deviceIndex: number,
    direction: CellDirection,
  ): boolean {
    return moveDeviceToAdjacentSlotImpl(
      stateAccess,
      rackId,
      deviceIndex,
      direction,
    );
  }

  /**
   * Move an existing device into a container cell, keeping its identity, in
   * one undo step (#2295).
   */
  function moveDeviceIntoContainer(
    fromRackId: string,
    deviceIndex: number,
    toRackId: string,
    containerId: string,
    slotId: string,
    position: number,
  ): boolean {
    // $state.snapshot() is a Svelte rune: it must be called from this .svelte.ts file
    return moveDeviceIntoContainerImpl(
      stateAccess,
      fromRackId,
      deviceIndex,
      toRackId,
      containerId,
      slotId,
      position,
      (device) => $state.snapshot(device),
    );
  }

  /**
   * Move an existing device carrier-first (the move counterpart of
   * placeDeviceSmart), keeping its identity, in one undo step (#2295).
   */
  function moveDeviceSmart(
    fromRackId: string,
    deviceIndex: number,
    toRackId: string,
    position: number,
    face?: DeviceFace,
  ): boolean {
    // $state.snapshot() is a Svelte rune: it must be called from this .svelte.ts file
    return moveDeviceSmartImpl(
      stateAccess,
      fromRackId,
      deviceIndex,
      toRackId,
      position,
      face,
      (device) => $state.snapshot(device),
    );
  }

  /**
   * Remove a device from a rack. Uses undo/redo support via
   * removeDeviceRecorded.
   * @returns The removed device's display name (plus "and N devices" for a
   * carrier's children), or undefined if nothing was removed. Every removal
   * affordance (#2993) uses this to name the removal in its undo toast, so all
   * five stay in sync with a single source of truth.
   */
  function removeDeviceFromRack(
    rackId: string,
    deviceIndex: number,
  ): string | undefined {
    return removeDeviceRecorded(rackId, deviceIndex);
  }

  /**
   * Move several rack-level devices in one rack by the same whole-U offset, as
   * one undo step (group move, #3735). All-or-nothing: nothing moves when any
   * device would leave the rack or hit a device outside the set.
   * @param deltaU - Offset in whole U; positive moves up
   * @returns true if the devices moved
   */
  function moveDevicesBy(
    rackId: string,
    deviceIds: readonly string[],
    deltaU: number,
  ): boolean {
    const rack = getRackById(rackId);
    if (!rack || deltaU === 0) return false;
    if (!canMoveDevicesBy(rack, layout.device_types, deviceIds, deltaU)) {
      return false;
    }
    // Move the device furthest along the direction of travel first, so each
    // device lands on space the set has already vacated.
    const ordered = rack.devices
      .filter((d) => deviceIds.includes(d.id))
      .sort((a, b) =>
        deltaU > 0 ? b.position - a.position : a.position - b.position,
      )
      .map((d) => ({
        id: d.id,
        newPositionU: toHumanUnits(d.position) + deltaU,
      }));
    // Preflight cannot see overlaps already in the data (an imported layout
    // can hold them), so a step may still be refused. Throwing rolls the
    // group back, keeping the move all or nothing.
    const aborted = new Error("group move refused");
    const dirtyBefore = isDirty;
    const changesBefore = changesSinceExport;
    try {
      history.group(`Move ${ordered.length} devices`, () => {
        for (const { id, newPositionU } of ordered) {
          const index = getRackById(rackId)?.devices.findIndex(
            (d) => d.id === id,
          );
          if (
            index === undefined ||
            index < 0 ||
            !moveDeviceRecorded(rackId, index, newPositionU)
          ) {
            throw aborted;
          }
        }
      });
    } catch (error) {
      if (error !== aborted) throw error;
      // The rolled-back steps marked the layout dirty; nothing changed, so
      // restore the edit bookkeeping too.
      isDirty = dirtyBefore;
      changesSinceExport = changesBefore;
      return false;
    }
    return true;
  }

  /**
   * Remove several devices from one rack as one undo step (group delete,
   * #3735). A selected carrier takes its children with it.
   * @returns How many placements were removed, carrier children included
   */
  function removeDevicesFromRack(
    rackId: string,
    deviceIds: readonly string[],
  ): number {
    // Only ids present in the rack, once each, so the undo label counts what
    // is actually removed.
    const rackDevices = getRackById(rackId)?.devices ?? [];
    const ids = deviceIds.filter(
      (id, i) =>
        deviceIds.indexOf(id) === i && rackDevices.some((d) => d.id === id),
    );
    // Requested ids plus the children of requested carriers, each once.
    const total = rackDevices.filter(
      (d) =>
        ids.includes(d.id) ||
        (d.container_id !== undefined && ids.includes(d.container_id)),
    ).length;
    const before = rackDevices.length;
    history.group(`Remove ${total} devices`, () => {
      for (const id of ids) {
        const index = getRackById(rackId)?.devices.findIndex(
          (d) => d.id === id,
        );
        if (index === undefined || index < 0) continue;
        removeDeviceRecorded(rackId, index);
      }
    });
    return before - (getRackById(rackId)?.devices.length ?? before);
  }

  /**
   * Update a device's face property
   */
  function updateDeviceFace(
    rackId: string,
    deviceIndex: number,
    face: DeviceFace,
  ): void {
    updateDeviceFaceRecorded(rackId, deviceIndex, face);
  }

  /**
   * Update a device's custom display name
   */
  function updateDeviceName(
    rackId: string,
    deviceIndex: number,
    name: string | undefined,
  ): void {
    updateDeviceNameRecorded(rackId, deviceIndex, name);
  }

  /**
   * Update a device's placement image filename
   */
  function updateDevicePlacementImage(
    rackId: string,
    deviceIndex: number,
    face: "front" | "rear",
    filename: string | undefined,
  ): void {
    updateDevicePlacementImageRecorded(rackId, deviceIndex, face, filename);
  }

  /**
   * Turn a device onto its side, or back flat
   * @returns true when the device turned
   */
  function rotateDevice(rackId: string, deviceIndex: number): boolean {
    return rotateDeviceRecordedImpl(stateAccess, rackId, deviceIndex);
  }

  /**
   * Update a device's colour override
   */
  function updateDeviceColour(
    rackId: string,
    deviceIndex: number,
    colour: string | undefined,
  ): void {
    updateDeviceColourRecorded(rackId, deviceIndex, colour);
  }

  /**
   * Update a device's notes
   */
  function updateDeviceNotes(
    rackId: string,
    deviceIndex: number,
    notes: string | undefined,
  ): void {
    updateDeviceNotesRecorded(rackId, deviceIndex, notes);
  }

  /**
   * Update a device's IP address/hostname
   */
  function updateDeviceIp(
    rackId: string,
    deviceIndex: number,
    ip: string | undefined,
  ): void {
    updateDeviceIpRecorded(rackId, deviceIndex, ip);
  }

  /**
   * Set the layout name explicitly
   * @param name - New layout name (whitespace-trimmed, empty strings ignored)
   */
  function setLayoutName(name: string): void {
    const trimmed = name.trim();
    if (trimmed && trimmed !== layout.name) {
      layout = {
        ...layout,
        name: trimmed,
        metadata: layout.metadata
          ? { ...layout.metadata, name: trimmed }
          : layout.metadata,
      };
      markDirty();
    }
  }

  // =============================================================================
  // Settings Actions
  // =============================================================================

  function markDirty(): void {
    isDirty = true;
    revision += 1;
    changesSinceExport += 1;
  }

  /**
   * Mark the layout as having unsaved changes after an undo or redo. These
   * revert or re-apply edits that were already counted, so they do not add to
   * the changes-since-export counter. Right after an export nothing is counted,
   * but the layout no longer matches the exported file, so that counts as one.
   */
  function markDirtyWithoutCounting(): void {
    isDirty = true;
    revision += 1;
    changesSinceExport = Math.max(changesSinceExport, 1);
  }

  function markClean(): void {
    isDirty = false;
  }

  /**
   * Record a successful file export: the working copy now matches a file
   * backup, so the changes-since-export counter resets.
   */
  function markExported(): void {
    changesSinceExport = 0;
    hasEverExported = true;
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- transient ISO timestamp, not a stored reactive Date
    lastExportedAt = new Date().toISOString();
  }

  /**
   * Restore backup state persisted in the session blob (used when a
   * localStorage session is restored on startup).
   */
  function restoreBackupState(state: BackupState): void {
    changesSinceExport = state.changesSinceExport;
    hasEverExported = state.hasEverExported;
    lastExportedAt = state.lastExportedAt ?? null;
  }

  function markStarted(): void {
    hasStarted = true;
    saveHasStarted(true);
  }

  /**
   * Update the display mode in layout settings
   */
  function updateDisplayMode(mode: DisplayMode): void {
    if (layout.settings.display_mode === mode) return;
    layout = {
      ...layout,
      settings: { ...layout.settings, display_mode: mode },
    };
    markDirty();
  }

  /**
   * Update the showLabelsOnImages setting
   */
  function updateShowLabelsOnImages(value: boolean): void {
    if (layout.settings.show_labels_on_images === value) return;
    layout = {
      ...layout,
      settings: { ...layout.settings, show_labels_on_images: value },
    };
    markDirty();
  }

  // =============================================================================
  // Raw Actions — delegated to layout/mutators.ts
  // These bypass dirty tracking and validation - used by the command pattern
  // =============================================================================

  function addDeviceTypeRaw(deviceType: DeviceType): void {
    addDeviceTypeRawImpl(stateAccess, deviceType);
  }

  function removeDeviceTypeRaw(slug: string): void {
    removeDeviceTypeRawImpl(stateAccess, slug);
  }

  function updateDeviceTypeRaw(
    slug: string,
    updates: Partial<DeviceType>,
  ): void {
    updateDeviceTypeRawImpl(stateAccess, slug, updates);
  }

  function placeDeviceRaw(device: PlacedDevice): number {
    return placeDeviceRawImpl(stateAccess, device);
  }

  function removeDeviceAtIndexRaw(index: number): PlacedDevice | undefined {
    return removeDeviceAtIndexRawImpl(stateAccess, index);
  }

  function moveDeviceRaw(index: number, newPosition: number): boolean {
    return moveDeviceRawImpl(stateAccess, index, newPosition);
  }

  function updateDeviceFaceRaw(index: number, face: DeviceFace): void {
    updateDeviceFaceRawImpl(stateAccess, index, face);
  }

  function updateDeviceNameRaw(index: number, name: string | undefined): void {
    updateDeviceNameRawImpl(stateAccess, index, name);
  }

  function updateDevicePlacementImageRaw(
    index: number,
    face: "front" | "rear",
    filename: string | undefined,
  ): void {
    // Resolve rack ID: use active rack, fall back to first rack
    const rackId = activeRackId ?? getTargetRackImpl(stateAccess)?.rack.id;
    if (!rackId) {
      debug.log("updateDevicePlacementImageRaw: No rack available");
      return;
    }
    updateDevicePlacementImageRawImpl(
      stateAccess,
      rackId,
      index,
      face,
      filename,
    );
  }

  function updateDeviceColourRaw(
    index: number,
    colour: string | undefined,
  ): void {
    // Resolve rack ID: use active rack, fall back to first rack
    const rackId = activeRackId ?? getTargetRackImpl(stateAccess)?.rack.id;
    if (!rackId) {
      debug.log("updateDeviceColourRaw: No rack available");
      return;
    }
    updateDeviceColourRawImpl(stateAccess, rackId, index, colour);
  }

  function getDeviceAtIndex(index: number): PlacedDevice | undefined {
    return getDeviceAtIndexImpl(stateAccess, index);
  }

  function getPlacedDevicesForType(slug: string): PlacedDevice[] {
    return getPlacedDevicesForTypeImpl(stateAccess, slug);
  }

  function updateRackRaw(
    updates: Partial<Omit<Rack, "devices" | "view">>,
    rackId?: string,
  ): void {
    updateRackRawImpl(stateAccess, updates, rackId);
  }

  function replaceRackRaw(newRack: Rack): void {
    replaceRackRawImpl(stateAccess, newRack);
  }

  function clearRackDevicesRaw(): PlacedDevice[] {
    return clearRackDevicesRawImpl(stateAccess);
  }

  function restoreRackDevicesRaw(devices: PlacedDevice[]): void {
    restoreRackDevicesRawImpl(stateAccess, devices);
  }

  // Connection raw actions

  function addConnectionRaw(connection: Connection): void {
    addConnectionRawImpl(stateAccess, connection);
  }

  function updateConnectionRaw(
    id: string,
    updates: Partial<Omit<Connection, "id">>,
  ): void {
    updateConnectionRawImpl(stateAccess, id, updates);
  }

  function removeConnectionRaw(id: string): void {
    removeConnectionRawImpl(stateAccess, id);
  }

  // Connection recorded actions (use undo/redo)

  function addConnectionRecorded(connection: Connection): void {
    addConnectionRecordedImpl(stateAccess, connection);
  }

  function updateConnectionRecorded(
    id: string,
    updates: Partial<Omit<Connection, "id">>,
  ): boolean {
    return updateConnectionRecordedImpl(stateAccess, id, updates);
  }

  function removeConnectionRecorded(id: string): Connection | undefined {
    return removeConnectionRecordedImpl(stateAccess, id);
  }

  function removeConnectionsForPortsRecorded(portIds: Set<string>): number {
    return removeConnectionsForPortsRecordedImpl(stateAccess, portIds);
  }

  // =============================================================================
  // Utility Functions — delegated to layout/queries.ts
  // =============================================================================

  function getUsedDeviceTypeSlugs(): Set<string> {
    return getUsedDeviceTypeSlugsImpl(stateAccess);
  }

  function getUnusedCustomDeviceTypes(): DeviceType[] {
    return getUnusedCustomDeviceTypesImpl(stateAccess);
  }

  function isCustomDeviceType(slug: string): boolean {
    return isCustomDeviceTypeImpl(slug);
  }

  function hasDeviceTypePlacements(slug: string): boolean {
    return hasDeviceTypePlacementsImpl(stateAccess, slug);
  }

  // =============================================================================
  // Recorded Actions — delegated to layout/recorded-device-type-actions.ts,
  // layout/recorded-device-actions.ts, and layout/recorded-rack-actions.ts
  // =============================================================================

  function addDeviceTypeRecorded(data: CreateDeviceTypeInput): DeviceType {
    return addDeviceTypeRecordedImpl(stateAccess, data);
  }

  function updateDeviceTypeRecorded(
    slug: string,
    updates: Partial<DeviceType>,
  ): boolean {
    return updateDeviceTypeRecordedImpl(stateAccess, slug, updates);
  }

  function deleteDeviceTypeRecorded(slug: string): void {
    deleteDeviceTypeRecordedImpl(stateAccess, slug);
  }

  function deleteMultipleDeviceTypesRecorded(slugs: string[]): number {
    return deleteMultipleDeviceTypesRecordedImpl(stateAccess, slugs);
  }

  function placeDeviceRecorded(
    rackId: string,
    deviceTypeSlug: string,
    positionU: number,
    face?: DeviceFace,
  ): boolean {
    return placeDeviceRecordedImpl(
      stateAccess,
      rackId,
      deviceTypeSlug,
      positionU,
      face,
    );
  }

  function moveDeviceRecorded(
    rackId: string,
    deviceIndex: number,
    newPositionU: number,
    newFace?: DeviceFace,
  ): boolean {
    return moveDeviceRecordedImpl(
      stateAccess,
      rackId,
      deviceIndex,
      newPositionU,
      newFace,
    );
  }

  function removeDeviceRecorded(
    rackId: string,
    deviceIndex: number,
  ): string | undefined {
    // $state.snapshot() is a Svelte rune — must be called from this .svelte.ts file
    return removeDeviceRecordedImpl(
      stateAccess,
      rackId,
      deviceIndex,
      (device) => $state.snapshot(device),
    );
  }

  function updateDeviceFaceRecorded(
    rackId: string,
    deviceIndex: number,
    face: DeviceFace,
  ): void {
    updateDeviceFaceRecordedImpl(stateAccess, rackId, deviceIndex, face);
  }

  function updateDeviceNameRecorded(
    rackId: string,
    deviceIndex: number,
    name: string | undefined,
  ): void {
    updateDeviceNameRecordedImpl(stateAccess, rackId, deviceIndex, name);
  }

  function updateDevicePlacementImageRecorded(
    rackId: string,
    deviceIndex: number,
    face: "front" | "rear",
    filename: string | undefined,
  ): void {
    updateDevicePlacementImageRecordedImpl(
      stateAccess,
      rackId,
      deviceIndex,
      face,
      filename,
    );
  }

  function updateDeviceColourRecorded(
    rackId: string,
    deviceIndex: number,
    colour: string | undefined,
  ): void {
    updateDeviceColourRecordedImpl(stateAccess, rackId, deviceIndex, colour);
  }

  function updateDeviceNotesRecorded(
    rackId: string,
    deviceIndex: number,
    notes: string | undefined,
  ): void {
    updateDeviceNotesRecordedImpl(stateAccess, rackId, deviceIndex, notes);
  }

  function updateDeviceIpRecorded(
    rackId: string,
    deviceIndex: number,
    ip: string | undefined,
  ): void {
    updateDeviceIpRecordedImpl(stateAccess, rackId, deviceIndex, ip);
  }

  function updateRackRecorded(
    rackId: string,
    updates: Partial<Omit<Rack, "devices" | "view">>,
  ): void {
    updateRackRecordedImpl(stateAccess, rackId, updates);
  }

  function updateRacksBatchRecorded(
    targets: {
      rackId: string;
      updates: Partial<Omit<Rack, "devices" | "view">>;
    }[],
    description: string,
  ): void {
    updateRacksBatchRecordedImpl(stateAccess, targets, description);
  }

  function clearRackRecorded(rackId?: string): void {
    clearRackRecordedImpl(stateAccess, rackId);
  }

  // =============================================================================
  // Undo/Redo Functions
  // =============================================================================

  /**
   * Undo the last action
   * @returns true if undo was performed
   */
  function undo(): boolean {
    const result = history.undo();
    if (result) {
      markDirtyWithoutCounting();
    }
    return result;
  }

  /**
   * Redo the last undone action
   * @returns true if redo was performed
   */
  function redo(): boolean {
    const result = history.redo();
    if (result) {
      markDirtyWithoutCounting();
    }
    return result;
  }

  /**
   * Clear all undo/redo history
   */
  function clearHistory(): void {
    history.clear();
  }

  // Close createLayoutStore.
}

/**
 * Type alias for the layout store instance returned by createLayoutStore.
 */
export type LayoutStore = ReturnType<typeof createLayoutStore>;

/**
 * Stable facade over the active tab's layout store.
 *
 * Every consumer reads `getLayoutStore()` once and then accesses reactive
 * getters/methods off it. The multi-layout workspace swaps which underlying
 * store is active when the user switches tabs, so this returns a Proxy that
 * forwards every access to the workspace's current active store. Reading a
 * reactive getter through the Proxy inside a reactive context tracks both the
 * active-tab change and the underlying property, so the whole app follows the
 * active tab without any call-site changes.
 *
 * The workspace owns the first tab and binds it to the app-session history
 * singleton (getHistoryStore()), so getLayoutStore() and getHistoryStore()
 * stay consistent with one layout open.
 */
const layoutStoreFacade = new Proxy({} as LayoutStore, {
  get(_target, prop) {
    // Read each property off the live active store. Getters resolve against it
    // (so reactive getters track correctly); methods are closures that already
    // bind their own instance, so forwarding the reference is enough.
    const active = getWorkspaceStore().activeStore;
    return Reflect.get(active, prop, active);
  },
});

/**
 * Get access to the active layout store.
 * @returns Store facade forwarding to the active tab's state and actions
 */
export function getLayoutStore(): LayoutStore {
  return layoutStoreFacade;
}

/**
 * Reset the active layout store to initial state (primarily for testing).
 * @param clearStarted - If true, also clears the hasStarted flag (default: true)
 */
export function resetLayoutStore(clearStarted: boolean = true): void {
  getWorkspaceStore().activeStore.resetLayout(clearStarted);
}
