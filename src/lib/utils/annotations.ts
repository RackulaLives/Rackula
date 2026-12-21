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

export interface Annotation {
  id: string;
  value: string;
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

export function buildAnnotations(
  rack: Rack,
  deviceLibrary: DeviceType[],
  field: AnnotationField,
  faceFilter?: "front" | "rear",
): Annotation[] {
  const deviceTypeMap = new Map(deviceLibrary.map((dt) => [dt.slug, dt]));

  // A carrier child's position is relative to its carrier, so it has no rack
  // row of its own: its value labels the carrier's row instead (#3731).
  const childrenByContainer = new Map<string, PlacedDevice[]>();
  for (const device of rack.devices) {
    if (!device.container_id) continue;
    const siblings = childrenByContainer.get(device.container_id) ?? [];
    siblings.push(device);
    childrenByContainer.set(device.container_id, siblings);
  }

  // Full-depth devices occupy both faces, so they annotate on either side.
  // Children follow their carrier's face.
  const railDevices = rack.devices.filter((d) => {
    if (d.container_id) return false;
    if (!faceFilter) return true;
    const face = effectiveFace(d, deviceTypeMap.get(d.device_type));
    return face === "both" || face === faceFilter;
  });

  return railDevices.map((device) => {
    const deviceType = deviceTypeMap.get(device.device_type);
    const uHeight = deviceType?.u_height ?? 1;
    const childValues = (childrenByContainer.get(device.id) ?? [])
      .map((child) =>
        getAnnotationValue(child, deviceTypeMap.get(child.device_type), field),
      )
      .filter(Boolean);
    const value =
      childValues.length > 0
        ? childValues.join(", ")
        : getAnnotationValue(device, deviceType, field);
    return {
      id: device.id,
      value: value || "—",
      y: getAnnotationY(rack.height, device.position, uHeight),
      isEmpty: !value,
    };
  });
}
