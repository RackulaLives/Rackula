/**
 * Annotation column values: one label per device, aligned with its rack row.
 */
import type {
  Rack,
  DeviceType,
  PlacedDevice,
  AnnotationField,
} from "$lib/types";
import {
  U_HEIGHT_PX,
  RAIL_WIDTH,
  RACK_PADDING_HIDDEN,
} from "$lib/constants/layout";
import { toHumanUnits } from "$lib/utils/position";
import { effectiveFace } from "$lib/utils/effective-face";
import { slotsInGridOrder } from "$lib/utils/slot-geometry";

export interface Annotation {
  id: string;
  /** The device's value, or the first carried device's value */
  value: string;
  /** Further carried devices with a value, shown as a " +N" suffix */
  extraCount: number;
  /** SVG y of the label, vertically centred on the device's rows */
  y: number;
  isEmpty: boolean;
}

function getAnnotationValue(
  placedDevice: PlacedDevice,
  deviceType: DeviceType | undefined,
  field: AnnotationField,
): string {
  switch (field) {
    case "name":
      return placedDevice.name ?? deviceType?.model ?? deviceType?.slug ?? "";
    case "ip": {
      const ip = placedDevice.custom_fields?.ip;
      return typeof ip === "string" ? ip : "";
    }
    case "notes":
      return placedDevice.notes ?? "";
    case "asset_tag":
      return deviceType?.asset_tag ?? "";
    case "serial":
      return deviceType?.serial_number ?? "";
    case "manufacturer":
      return deviceType?.manufacturer ?? "";
    default:
      return "";
  }
}

// Position is in internal units (1/6U), converted to human U for the row math.
// The top offset is RACK_PADDING_HIDDEN (dual-view hides the rack name) plus
// RAIL_WIDTH (top bar).
function getAnnotationY(
  rackHeight: number,
  positionInternal: number,
  uHeight: number,
): number {
  const positionU = toHumanUnits(positionInternal);
  const topOffset = RACK_PADDING_HIDDEN + RAIL_WIDTH;
  const deviceTopY =
    (rackHeight - positionU - uHeight + 1) * U_HEIGHT_PX + topOffset;
  return deviceTopY + (uHeight * U_HEIGHT_PX) / 2;
}

function onFace(
  device: PlacedDevice,
  deviceType: DeviceType | undefined,
  faceFilter: "front" | "rear" | undefined,
): boolean {
  if (!faceFilter) return true;
  const face = effectiveFace(device, deviceType);
  return face === "both" || face === faceFilter;
}

/**
 * Build one label per rail device.
 *
 * @param deviceTypes - Device types keyed by slug
 */
export function buildAnnotations(
  rack: Rack,
  deviceTypes: Map<string, DeviceType>,
  field: AnnotationField,
  faceFilter?: "front" | "rear",
): Annotation[] {
  // A carrier child's position is relative to its carrier, so it has no rack
  // row of its own: its value labels the carrier's row instead (#3731).
  // Children are filtered by their own effective face, as on the canvas.
  const childrenByContainer = new Map<string, PlacedDevice[]>();
  for (const device of rack.devices) {
    if (!device.container_id) continue;
    if (!onFace(device, deviceTypes.get(device.device_type), faceFilter)) {
      continue;
    }
    const siblings = childrenByContainer.get(device.container_id) ?? [];
    siblings.push(device);
    childrenByContainer.set(device.container_id, siblings);
  }

  // Full-depth devices occupy both faces, so they annotate on either side.
  const railDevices = rack.devices.filter(
    (d) =>
      !d.container_id && onFace(d, deviceTypes.get(d.device_type), faceFilter),
  );

  return railDevices.map((device) => {
    const deviceType = deviceTypes.get(device.device_type);
    const uHeight = deviceType?.u_height ?? 1;
    // Children read in the carrier's slot grid order: bottom row first, left
    // to right.
    const slotOrder = new Map(
      slotsInGridOrder(deviceType?.slots ?? []).map((slot, i) => [slot.id, i]),
    );
    const slotIndex = (child: PlacedDevice) =>
      slotOrder.get(child.slot_id ?? "") ?? slotOrder.size;
    const childValues = [...(childrenByContainer.get(device.id) ?? [])]
      .sort((a, b) => slotIndex(a) - slotIndex(b) || a.position - b.position)
      .map((child) =>
        getAnnotationValue(child, deviceTypes.get(child.device_type), field),
      )
      .filter(Boolean);
    const value =
      childValues[0] ?? getAnnotationValue(device, deviceType, field);
    return {
      id: device.id,
      value: value || "—",
      extraCount: Math.max(0, childValues.length - 1),
      y: getAnnotationY(rack.height, device.position, uHeight),
      isEmpty: !value,
    };
  });
}

/**
 * Label text for an annotation. With maxLength the value is truncated so the
 * " +N" suffix always fits; without it the full label is returned (for the
 * hover title).
 */
export function annotationLabel(
  annotation: Pick<Annotation, "value" | "extraCount">,
  maxLength?: number,
): string {
  const suffix = annotation.extraCount > 0 ? ` +${annotation.extraCount}` : "";
  const { value } = annotation;
  if (maxLength === undefined) return value + suffix;
  const room = maxLength - suffix.length;
  const shown = value.length <= room ? value : value.slice(0, room - 1) + "…";
  return shown + suffix;
}
