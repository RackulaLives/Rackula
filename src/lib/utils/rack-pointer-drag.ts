/**
 * Rack Pointer Drag Listeners
 * Attaches document-level listeners for custom pointer-based drag events.
 * This is the Safari #397 workaround: RackDevice dispatches rackula:dragmove
 * and rackula:dragend instead of native DnD on pointer-event browsers.
 *
 * Extracted from Rack.svelte to reduce component size.
 */

import type { Rack, DeviceType, DeviceFace } from "$lib/types";
import type { ContainerHoverInfo } from "$lib/utils/dragdrop";
import {
  resolveDropTarget,
  resolveDropAction,
  resolvePointerU,
  type RackDimensions,
} from "$lib/utils/rack-drop-coordinator";
import { isInMultiSelection } from "$lib/actions/selection-actions";
import { canMoveDevicesBy } from "$lib/utils/device-movement";
import { getSelectionStore } from "$lib/stores/selection.svelte";
import { toHumanUnits } from "$lib/utils/position";
import { hapticError } from "$lib/utils/haptics";
import { getUIStore } from "$lib/stores/ui.svelte";
import { effectiveFace } from "$lib/utils/effective-face";
import {
  dispatchDropAction,
  type RackEventCallbacks,
} from "$lib/utils/rack-drop-handlers";
import type { DropPreviewState } from "$lib/utils/rack-interaction-handlers";
import type { getLayoutStore } from "$lib/stores/layout.svelte";
import type { getToastStore } from "$lib/stores/toast.svelte";

export interface PointerDragContext {
  getSvgElement: () => SVGSVGElement | null;
  getRack: () => Rack;
  getDeviceLibrary: () => DeviceType[];
  getRackDims: () => RackDimensions;
  getFaceFilter: () => DeviceFace | undefined;
  getSelectedDeviceId: () => string | null | undefined;
  getEventCallbacks: () => RackEventCallbacks;
  setDropPreview: (preview: DropPreviewState | null) => void;
  setContainerHoverInfo: (info: ContainerHoverInfo | null) => void;
  onDragFinished: () => void;
  layoutStore: ReturnType<typeof getLayoutStore>;
  toastStore: ReturnType<typeof getToastStore>;
}

// Document-level drag events fire on every rack listener. Without a bounds
// check, racks process events whose pointer is over a sibling rack, causing
// stale previews and incorrect drop dispatch in multi-rack layouts (#1467).
function isPointerOutsideSvg(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
): boolean {
  const rect = svg.getBoundingClientRect();
  return (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  );
}

/**
 * Create and attach pointer drag event listeners.
 * Returns a cleanup function that removes the listeners.
 */
// The devices a group drag moves (#3735), captured on the gesture's first
// dragmove so a selection change mid-drag cannot widen or narrow it. Empty for
// a single-device drag, null between gestures. Module-level because every
// rack's listener sees the same gesture. Keyed by the gesture id RackDevice
// sends with each drag event, so a capture whose gesture was cut short (the
// device removed mid-drag) is never reused by a later drag.
let gestureGroup: { gestureId: string; ids: string[] } | null = null;

/** Capture the gesture's group on its first event; later events reuse it. */
function captureGestureGroup(
  gestureId: string,
  rackId: string,
  deviceId: string,
): string[] {
  if (gestureGroup?.gestureId !== gestureId) {
    gestureGroup = {
      gestureId,
      ids: isInMultiSelection(rackId, deviceId)
        ? [...getSelectionStore().selectedDeviceIds]
        : [],
    };
  }
  return gestureGroup.ids;
}

/**
 * End the gesture after every rack's listener has seen the closing event, so
 * the drop rack still reads the captured group.
 */
function releaseGestureGroup(): void {
  setTimeout(() => {
    gestureGroup = null;
  }, 0);
}

export function attachPointerDragListeners(
  ctx: PointerDragContext,
): () => void {
  /**
   * The group move for a drag of a multi-selected device (#3735), or null when
   * the drag is a plain single-device drag: the U the pointer would land the
   * dragged device on, and that U's offset from where the device sits now.
   */
  function groupDrag(
    detail: { rackId: string; deviceIndex: number; gestureId?: string },
    svgElement: SVGSVGElement,
    clientX: number,
    clientY: number,
  ): { ids: string[]; targetU: number; delta: number } | null {
    const sourceRack = ctx.layoutStore.getRackById(detail.rackId);
    const dragged = sourceRack?.devices[detail.deviceIndex];
    if (!dragged) return null;
    const ids = captureGestureGroup(
      detail.gestureId ?? "",
      detail.rackId,
      dragged.id,
    );
    if (ids.length === 0) return null;
    const targetU = resolvePointerU(
      { svgElement, clientX, clientY },
      ctx.getRackDims(),
    );
    return { ids, targetU, delta: targetU - toHumanUnits(dragged.position) };
  }

  /**
   * Whether a group can drop on this rack's view at all: same rack, layout
   * not read-only, and every member visible in the view under the pointer.
   * A group never changes face, so a drop on the other face's view is refused
   * rather than moving devices the user cannot see there.
   */
  function groupDropAllowed(
    rack: Rack,
    sourceRackId: string,
    ids: string[],
  ): boolean {
    if (rack.id !== sourceRackId || getUIStore().readOnly) return false;
    const view = ctx.getFaceFilter();
    if (view === undefined || view === "both") return true;
    const deviceTypes = ctx.getDeviceLibrary();
    return rack.devices
      .filter((d) => ids.includes(d.id))
      .every((d) => {
        const face = effectiveFace(
          d,
          deviceTypes.find((t) => t.slug === d.device_type),
        );
        return face === "both" || face === view;
      });
  }

  function handleDragMove(event: CustomEvent) {
    // Every rack captures the group on the gesture's first event, whether or
    // not the pointer is over it yet.
    const dragged = ctx.layoutStore.getRackById(event.detail.rackId)?.devices[
      event.detail.deviceIndex
    ];
    if (dragged) {
      captureGestureGroup(
        event.detail.gestureId ?? "",
        event.detail.rackId,
        dragged.id,
      );
    }

    const svgElement = ctx.getSvgElement();
    if (!svgElement) return;
    const { clientX, clientY, device } = event.detail;
    if (isPointerOutsideSvg(svgElement, clientX, clientY)) {
      // Pointer left this rack — clear any preview/hover state we set earlier.
      // Otherwise a stale drop preview remains visible while the user drags
      // over a sibling rack.
      ctx.setContainerHoverInfo(null);
      ctx.setDropPreview(null);
      return;
    }
    const rack = ctx.getRack();
    const isInternalMove = event.detail.rackId === rack.id;

    const group = groupDrag(event.detail, svgElement, clientX, clientY);
    if (group !== null) {
      // The preview follows the dragged device; its colour reports whether the
      // whole selection fits. A selection never moves to another rack.
      const fits =
        groupDropAllowed(rack, event.detail.rackId, group.ids) &&
        (group.delta === 0 ||
          canMoveDevicesBy(
            rack,
            ctx.getDeviceLibrary(),
            group.ids,
            group.delta,
          ));
      ctx.setContainerHoverInfo(null);
      ctx.setDropPreview({
        position: group.targetU,
        height: device.u_height,
        feedback: fits ? "valid" : "blocked",
      });
      return;
    }

    const excludeIndex = isInternalMove ? event.detail.deviceIndex : undefined;

    const result = resolveDropTarget(
      { svgElement, clientX, clientY },
      ctx.getRackDims(),
      rack,
      ctx.getDeviceLibrary(),
      device,
      ctx.getFaceFilter(),
      excludeIndex,
    );

    ctx.setContainerHoverInfo(result.containerHoverInfo);
    ctx.setDropPreview(result.dropPreview);
  }

  function handleDragEnd(event: CustomEvent) {
    releaseGestureGroup();
    const svgElement = ctx.getSvgElement();
    if (!svgElement) return;
    const {
      clientX,
      clientY,
      device,
      rackId: sourceRackId,
      deviceIndex,
    } = event.detail;

    // Always clear this rack's local drag state, even if the drop landed
    // elsewhere — the source rack still needs its preview/hover cleared.
    ctx.setDropPreview(null);
    ctx.setContainerHoverInfo(null);

    // Only the rack containing the pointer at drop time should dispatch the
    // drop action. Other racks must skip dispatch to avoid duplicate/incorrect
    // drops in multi-rack layouts (#1467).
    if (isPointerOutsideSvg(svgElement, clientX, clientY)) {
      ctx.onDragFinished();
      return;
    }

    const rack = ctx.getRack();

    const group = groupDrag(event.detail, svgElement, clientX, clientY);
    if (group !== null) {
      if (getUIStore().readOnly) {
        ctx.onDragFinished();
        return;
      }
      const moved =
        groupDropAllowed(rack, sourceRackId, group.ids) &&
        (group.delta === 0 ||
          ctx.layoutStore.moveDevicesBy(rack.id, group.ids, group.delta));
      if (!moved) {
        hapticError();
        ctx.toastStore.showToast(
          sourceRackId === rack.id
            ? "Can't move the selected devices here"
            : "Selected devices can only move within their rack",
          "warning",
          3000,
        );
      }
      ctx.onDragFinished();
      return;
    }

    const deviceLibrary = ctx.getDeviceLibrary();
    const faceFilter = ctx.getFaceFilter();

    const coords = { svgElement, clientX, clientY };
    const dims = ctx.getRackDims();

    const action = resolveDropAction(
      coords,
      dims,
      rack,
      deviceLibrary,
      { type: "rack-device", device, sourceRackId, sourceIndex: deviceIndex },
      faceFilter,
      false,
    );

    dispatchDropAction(action, ctx.getEventCallbacks(), {
      rack,
      deviceLibrary,
      faceFilter,
      toastStore: ctx.toastStore,
      layoutStore: ctx.layoutStore,
      coords,
      dims,
    });

    ctx.onDragFinished();
  }

  // An Escape-cancelled drag (#2935) never reaches handleDragEnd: it must not
  // resolve or dispatch a drop, only discard whatever preview/hover state the
  // last dragmove left behind. Every rack clears its own local state; there is
  // no source/target rack distinction like dragend has.
  //
  // It must also arm the same click-suppression debounce dragend uses
  // (onDragFinished). The browser synthesises a trailing click on the pointer
  // release that follows the Escape cancel; without arming the debounce that
  // click reaches handleClick and would select the rack or place a pending
  // device. onDragFinished only arms suppression, it does not dispatch a drop.
  function handleDragCancel() {
    releaseGestureGroup();
    ctx.setDropPreview(null);
    ctx.setContainerHoverInfo(null);
    ctx.onDragFinished();
  }

  document.addEventListener(
    "rackula:dragmove",
    handleDragMove as EventListener,
  );
  document.addEventListener("rackula:dragend", handleDragEnd as EventListener);
  document.addEventListener("rackula:dragcancel", handleDragCancel);

  return () => {
    // A rack unmounted mid-drag may never see the closing event, so it must
    // not leave its capture behind for the next gesture.
    releaseGestureGroup();
    document.removeEventListener(
      "rackula:dragmove",
      handleDragMove as EventListener,
    );
    document.removeEventListener(
      "rackula:dragend",
      handleDragEnd as EventListener,
    );
    document.removeEventListener("rackula:dragcancel", handleDragCancel);
  };
}
