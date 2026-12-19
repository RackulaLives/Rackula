/**
 * Export utilities for generating images from rack layouts
 */

import type {
  Rack,
  RackGroup,
  DeviceType,
  ExportOptions,
  DeviceCategory,
  DeviceRotation,
} from "$lib/types";
import type { DeviceImageData, ImageStoreMap } from "$lib/types/images";
import { placementKey } from "$lib/utils/placement-key";
import { getBlockedSlots } from "../blocked-slots";
import { effectiveFace } from "$lib/utils/effective-face";
import {
  fitTextToWidth,
  DEVICE_LABEL_MAX_FONT,
  DEVICE_LABEL_MIN_FONT,
  DEVICE_LABEL_ICON_SPACE_LEFT,
  DEVICE_LABEL_ICON_SPACE_RIGHT,
} from "../text-sizing";
import {
  U_HEIGHT_PX,
  BASE_RACK_WIDTH,
  RAIL_WIDTH,
  RACK_PADDING_HIDDEN,
} from "$lib/constants/layout";
import { toHumanUnits } from "$lib/utils/position";
import {
  drawnUHeight,
  getRotation,
  orientDeviceType,
} from "$lib/utils/device-width";
import { getChildYInSlot } from "$lib/utils/slot-geometry";
import {
  imageFaceOrder,
  resolvePlacementImage,
  type ImageFace,
} from "$lib/utils/placement-image";
import { slotLayout } from "$lib/utils/slot-layout";

// Aliases for export context (export uses hidden padding since view labels show rack name)
const U_HEIGHT = U_HEIGHT_PX;
const RACK_WIDTH = BASE_RACK_WIDTH;
const RACK_PADDING = RACK_PADDING_HIDDEN;
const RACK_GAP = 40;
const LEGEND_PADDING = 20;
const LEGEND_ITEM_HEIGHT = 24;
const EXPORT_PADDING = 20;
const RACK_NAME_HEIGHT = 18; // Space for rack name above rack
const VIEW_LABEL_HEIGHT = 15; // Space for FRONT/REAR labels
const RACK_BOTTOM_PADDING = 2; // Visual breathing room below bottom rail
const BAYED_ROW_GAP = 10; // Gap between front and rear rows in bayed layout
const BAYED_BAY_LABEL_HEIGHT = 14; // Height for "Bay 1", "Bay 2" labels

// Legend text sizing constants
const LEGEND_MAX_FONT_SIZE = 12;
const LEGEND_MIN_FONT_SIZE = 9;
const LEGEND_TEXT_WIDTH = 160; // Available width for legend device names

// QR Code export constants
const QR_SIZE = 150; // Size of QR code in pixels for screen exports
const QR_PADDING = 10; // Padding around QR code
const QR_LABEL_HEIGHT = 20; // Height for "Scan to open in Rackula" label

// Brand colours for QR label
const BRAND_PURPLE_DARK = "#BD93F9";
const BRAND_PURPLE_LIGHT = "#644AC9";

// Theme colours
const DARK_BG = "#1a1a1a";
const LIGHT_BG = "#f5f5f5";
const DARK_RACK_INTERIOR = "#2d2d2d";
const LIGHT_RACK_INTERIOR = "#e0e0e0";
const DARK_RACK_RAIL = "#404040";
const LIGHT_RACK_RAIL = "#c0c0c0";
const DARK_TEXT = "#ffffff";
const LIGHT_TEXT = "#1a1a1a";
const DARK_GRID = "#505050";
const LIGHT_GRID = "#a0a0a0";
// Blocked-slot hatch: neutral grey, since a half-depth device on the other
// face is a normal state. Dark matches the canvas --colour-blocked-* tokens
// (--neutral-400); light uses --neutral-600 to stay visible on a pale interior.
const DARK_BLOCKED_RGB = "161, 161, 170";
const LIGHT_BLOCKED_RGB = "82, 82, 91";

/**
 * Filter devices by face for export.
 *
 * Mirrors the live preview in Rack.svelte: a device is visible on a face when
 * its effective face is "both" or matches the requested face. The effective
 * face is derived on read via effectiveFace, which looks the placement's type
 * up in deviceLibrary and returns "both" for any full-depth device regardless
 * of its stored face. Stored face is therefore non-authoritative for full-depth
 * devices, and the per-device library lookup is required to resolve depth.
 */
function filterDevicesByFace(
  devices: Rack["devices"],
  faceFilter: "front" | "rear" | undefined,
  deviceLibrary: DeviceType[],
): Rack["devices"] {
  if (!faceFilter) return devices;
  return devices.filter((d) => {
    const face = effectiveFace(
      d,
      deviceLibrary.find((dt) => dt.slug === d.device_type),
    );
    return face === "both" || face === faceFilter;
  });
}

/**
 * Create SVG elements for a category icon
 * Returns an array of SVG elements to append to a parent group
 */
function createCategoryIconElements(
  category: DeviceCategory,
  color: string,
  bgColor: string,
): SVGElement[] {
  const elements: SVGElement[] = [];
  const ns = "http://www.w3.org/2000/svg";

  switch (category) {
    case "server": {
      // Server: Horizontal lines (like rack server front)
      for (const [y, h] of [
        [3, 3],
        [7, 3],
        [11, 2],
      ] as const) {
        const rect = document.createElementNS(ns, "rect");
        rect.setAttribute("x", "2");
        rect.setAttribute("y", String(y));
        rect.setAttribute("width", "12");
        rect.setAttribute("height", String(h));
        rect.setAttribute("rx", "0.5");
        rect.setAttribute("fill", color);
        elements.push(rect);
      }
      break;
    }
    case "network": {
      // Network: Connected nodes
      for (const [cx, cy] of [
        [8, 4],
        [4, 12],
        [12, 12],
      ] as const) {
        const circle = document.createElementNS(ns, "circle");
        circle.setAttribute("cx", String(cx));
        circle.setAttribute("cy", String(cy));
        circle.setAttribute("r", "2");
        circle.setAttribute("fill", color);
        elements.push(circle);
      }
      for (const [x1, y1, x2, y2] of [
        [8, 6, 4, 10],
        [8, 6, 12, 10],
      ] as const) {
        const line = document.createElementNS(ns, "line");
        line.setAttribute("x1", String(x1));
        line.setAttribute("y1", String(y1));
        line.setAttribute("x2", String(x2));
        line.setAttribute("y2", String(y2));
        line.setAttribute("stroke", color);
        line.setAttribute("stroke-width", "1.5");
        elements.push(line);
      }
      break;
    }
    case "firewall": {
      // Firewall: Brick wall (running bond)
      const wall = document.createElementNS(ns, "rect");
      wall.setAttribute("x", "2");
      wall.setAttribute("y", "4");
      wall.setAttribute("width", "12");
      wall.setAttribute("height", "9");
      wall.setAttribute("rx", "0.5");
      wall.setAttribute("fill", "none");
      wall.setAttribute("stroke", color);
      wall.setAttribute("stroke-width", "1.5");
      elements.push(wall);

      for (const [x1, y1, x2, y2] of [
        // Mortar courses
        [2, 7, 14, 7],
        [2, 10, 14, 10],
        // Offset head joints per course
        [8, 4, 8, 7],
        [5, 7, 5, 10],
        [11, 7, 11, 10],
        [8, 10, 8, 13],
      ] as const) {
        const line = document.createElementNS(ns, "line");
        line.setAttribute("x1", String(x1));
        line.setAttribute("y1", String(y1));
        line.setAttribute("x2", String(x2));
        line.setAttribute("y2", String(y2));
        line.setAttribute("stroke", color);
        line.setAttribute("stroke-width", "1.5");
        elements.push(line);
      }
      break;
    }
    case "patch-panel": {
      // Patch Panel: Grid of dots
      for (const [cx, cy] of [
        [4, 5],
        [8, 5],
        [12, 5],
        [4, 11],
        [8, 11],
        [12, 11],
      ] as const) {
        const circle = document.createElementNS(ns, "circle");
        circle.setAttribute("cx", String(cx));
        circle.setAttribute("cy", String(cy));
        circle.setAttribute("r", "1.5");
        circle.setAttribute("fill", color);
        elements.push(circle);
      }
      break;
    }
    case "power": {
      // Power: Lightning bolt
      const polygon = document.createElementNS(ns, "polygon");
      polygon.setAttribute("points", "9,1 5,8 8,8 7,15 11,6 8,6");
      polygon.setAttribute("fill", color);
      elements.push(polygon);
      break;
    }
    case "storage": {
      // Storage: Stacked drives
      for (const y of [2, 6, 10]) {
        const rect = document.createElementNS(ns, "rect");
        rect.setAttribute("x", "2");
        rect.setAttribute("y", String(y));
        rect.setAttribute("width", "12");
        rect.setAttribute("height", "3");
        rect.setAttribute("rx", "0.5");
        rect.setAttribute("fill", color);
        elements.push(rect);
      }
      for (const cy of [3.5, 7.5, 11.5]) {
        const circle = document.createElementNS(ns, "circle");
        circle.setAttribute("cx", "12");
        circle.setAttribute("cy", String(cy));
        circle.setAttribute("r", "0.75");
        circle.setAttribute("fill", bgColor);
        elements.push(circle);
      }
      break;
    }
    case "kvm": {
      // KVM: Monitor with keyboard
      const monitor = document.createElementNS(ns, "rect");
      monitor.setAttribute("x", "3");
      monitor.setAttribute("y", "2");
      monitor.setAttribute("width", "10");
      monitor.setAttribute("height", "7");
      monitor.setAttribute("rx", "0.5");
      monitor.setAttribute("fill", color);
      elements.push(monitor);

      const screen = document.createElementNS(ns, "rect");
      screen.setAttribute("x", "4");
      screen.setAttribute("y", "3");
      screen.setAttribute("width", "8");
      screen.setAttribute("height", "5");
      screen.setAttribute("fill", bgColor);
      elements.push(screen);

      const keyboard = document.createElementNS(ns, "rect");
      keyboard.setAttribute("x", "2");
      keyboard.setAttribute("y", "11");
      keyboard.setAttribute("width", "12");
      keyboard.setAttribute("height", "3");
      keyboard.setAttribute("rx", "0.5");
      keyboard.setAttribute("fill", color);
      elements.push(keyboard);
      break;
    }
    case "av-media": {
      // AV/Media: Speaker
      const base = document.createElementNS(ns, "rect");
      base.setAttribute("x", "3");
      base.setAttribute("y", "4");
      base.setAttribute("width", "4");
      base.setAttribute("height", "8");
      base.setAttribute("rx", "0.5");
      base.setAttribute("fill", color);
      elements.push(base);

      const cone = document.createElementNS(ns, "path");
      cone.setAttribute("d", "M8 3 L12 1 L12 15 L8 13 Z");
      cone.setAttribute("fill", color);
      elements.push(cone);
      break;
    }
    case "cooling": {
      // Cooling: Fan blades
      const outer = document.createElementNS(ns, "circle");
      outer.setAttribute("cx", "8");
      outer.setAttribute("cy", "8");
      outer.setAttribute("r", "6");
      outer.setAttribute("fill", "none");
      outer.setAttribute("stroke", color);
      outer.setAttribute("stroke-width", "1.5");
      elements.push(outer);

      const center = document.createElementNS(ns, "circle");
      center.setAttribute("cx", "8");
      center.setAttribute("cy", "8");
      center.setAttribute("r", "1.5");
      center.setAttribute("fill", color);
      elements.push(center);

      for (const [x1, y1, x2, y2] of [
        [8, 3, 8, 6],
        [8, 10, 8, 13],
        [3, 8, 6, 8],
        [10, 8, 13, 8],
      ] as const) {
        const line = document.createElementNS(ns, "line");
        line.setAttribute("x1", String(x1));
        line.setAttribute("y1", String(y1));
        line.setAttribute("x2", String(x2));
        line.setAttribute("y2", String(y2));
        line.setAttribute("stroke", color);
        line.setAttribute("stroke-width", "1.5");
        elements.push(line);
      }
      break;
    }
    case "shelf": {
      // Shelf: Horizontal platform with angled supports
      const platform = document.createElementNS(ns, "rect");
      platform.setAttribute("x", "2");
      platform.setAttribute("y", "7");
      platform.setAttribute("width", "12");
      platform.setAttribute("height", "2");
      platform.setAttribute("rx", "0.3");
      platform.setAttribute("fill", color);
      elements.push(platform);

      for (const [x1, x2] of [
        [3, 4],
        [13, 12],
      ] as const) {
        const leg = document.createElementNS(ns, "line");
        leg.setAttribute("x1", String(x1));
        leg.setAttribute("y1", "9");
        leg.setAttribute("x2", String(x2));
        leg.setAttribute("y2", "13");
        leg.setAttribute("stroke", color);
        leg.setAttribute("stroke-width", "1.5");
        elements.push(leg);
      }
      break;
    }
    case "blank": {
      // Blank: Empty rectangle
      const rect = document.createElementNS(ns, "rect");
      rect.setAttribute("x", "2");
      rect.setAttribute("y", "4");
      rect.setAttribute("width", "12");
      rect.setAttribute("height", "8");
      rect.setAttribute("rx", "0.5");
      rect.setAttribute("fill", "none");
      rect.setAttribute("stroke", color);
      rect.setAttribute("stroke-width", "1.5");
      elements.push(rect);
      break;
    }
    default: {
      // Other: Question mark in circle
      const circle = document.createElementNS(ns, "circle");
      circle.setAttribute("cx", "8");
      circle.setAttribute("cy", "8");
      circle.setAttribute("r", "6");
      circle.setAttribute("fill", "none");
      circle.setAttribute("stroke", color);
      circle.setAttribute("stroke-width", "1.5");
      elements.push(circle);

      const text = document.createElementNS(ns, "text");
      text.setAttribute("x", "8");
      text.setAttribute("y", "11");
      text.setAttribute("text-anchor", "middle");
      text.setAttribute("font-size", "8");
      text.setAttribute("font-weight", "bold");
      text.setAttribute("fill", color);
      text.textContent = "?";
      elements.push(text);
      break;
    }
  }

  return elements;
}

/**
 * Generate an SVG element for export
 * @param racks - Racks to export
 * @param deviceLibrary - Device library for device definitions
 * @param options - Export options including displayMode
 * @param images - Optional map of device images (required when displayMode is 'image')
 */
export function generateExportSVG(
  racks: Rack[],
  deviceLibrary: DeviceType[],
  options: ExportOptions,
  images?: ImageStoreMap,
  rackGroups?: RackGroup[],
  layoutId?: string,
): SVGElement {
  const {
    includeNames,
    includeLegend,
    background,
    exportView,
    displayMode = "label",
    includeQR,
    qrCodeDataUrl,
  } = options;

  // Determine if we should render QR code
  const shouldRenderQR = includeQR === true && !!qrCodeDataUrl;

  // Determine if we're doing dual-view export
  const isDualView = exportView === "both";

  // Build render items: identify bayed groups vs standalone racks
  // A render item is either { type: 'bayed', group, racks } or { type: 'standalone', rack }
  type RenderItem =
    | { type: "bayed"; group: RackGroup; racks: Rack[] }
    | { type: "standalone"; rack: Rack };

  const renderItems: RenderItem[] = [];
  const racksInBayedGroups = new Set<string>();

  // Identify bayed groups (layout_preset === 'bayed')
  const bayedGroups = (rackGroups ?? []).filter(
    (g) => g.layout_preset === "bayed",
  );

  // Process bayed groups - add as render items and track their rack IDs
  for (const group of bayedGroups) {
    const groupRacks = group.rack_ids
      .map((id) => racks.find((r) => r.id === id))
      .filter((r): r is Rack => r !== undefined);

    if (groupRacks.length > 0) {
      renderItems.push({ type: "bayed", group, racks: groupRacks });
      for (const rackId of group.rack_ids) {
        racksInBayedGroups.add(rackId);
      }
    }
  }

  // Add standalone racks (not part of any bayed group)
  for (const rack of racks) {
    if (!racksInBayedGroups.has(rack.id)) {
      renderItems.push({ type: "standalone", rack });
    }
  }

  // Get unique devices used in racks for legend
  const usedDeviceSlugs = new Set<string>();
  for (const rack of racks) {
    for (const device of rack.devices) {
      usedDeviceSlugs.add(device.device_type);
    }
  }
  const usedDevices = deviceLibrary.filter((d) => usedDeviceSlugs.has(d.slug));

  // Calculate dimensions based on render items
  const maxRackHeight = Math.max(...racks.map((r) => r.height), 0);

  // Calculate total width needed for all render items
  let totalRackWidth = 0;
  let maxRackAreaHeight = 0;

  for (const [i, item] of renderItems.entries()) {
    if (i > 0) totalRackWidth += RACK_GAP;

    if (item.type === "bayed") {
      // Bayed group: all bays side-by-side
      const numBays = item.racks.length;
      const groupWidth = numBays * RACK_WIDTH;
      totalRackWidth += groupWidth;

      // Bayed groups always show front and rear in stacked layout
      // Height: name + (FRONT label + bay labels + front row) + gap + (REAR label + bay labels + rear row)
      const groupMaxHeight = Math.max(...item.racks.map((r) => r.height), 0);
      const singleRowHeight =
        groupMaxHeight * U_HEIGHT +
        RACK_PADDING +
        RAIL_WIDTH * 2 +
        RACK_BOTTOM_PADDING;
      const bayedGroupHeight =
        (includeNames && item.group.name ? RACK_NAME_HEIGHT : 0) +
        VIEW_LABEL_HEIGHT + // FRONT label
        BAYED_BAY_LABEL_HEIGHT + // Bay labels
        singleRowHeight +
        BAYED_ROW_GAP +
        VIEW_LABEL_HEIGHT + // REAR label
        BAYED_BAY_LABEL_HEIGHT + // Bay labels
        singleRowHeight;
      maxRackAreaHeight = Math.max(maxRackAreaHeight, bayedGroupHeight);
    } else {
      // Standalone rack
      const rack = item.rack;
      const shouldShowRear = rack.show_rear !== false;
      const effectiveDualView = isDualView && shouldShowRear;

      if (effectiveDualView) {
        // Dual view: front and rear side-by-side
        totalRackWidth += RACK_WIDTH * 2 + RACK_GAP;
      } else {
        // Single view
        totalRackWidth += RACK_WIDTH;
      }
    }
  }

  // Calculate header space for standalone racks (bayed groups handle their own headers)
  const headerSpace = includeNames
    ? isDualView
      ? RACK_NAME_HEIGHT + VIEW_LABEL_HEIGHT // Name + view labels
      : RACK_NAME_HEIGHT // Just name
    : isDualView
      ? VIEW_LABEL_HEIGHT // Just view labels
      : 0;

  // Rack internal height for standalone racks
  const standaloneRackHeight =
    maxRackHeight * U_HEIGHT +
    RACK_PADDING +
    RAIL_WIDTH * 2 +
    RACK_BOTTOM_PADDING +
    headerSpace;

  // Use the larger of bayed group height or standalone rack height
  const rackAreaHeight = Math.max(maxRackAreaHeight, standaloneRackHeight);
  // The legend group is only rendered when it has at least one item (see the
  // `includeLegend && usedDevices.length > 0` guard below). Mirror that exact
  // condition here so the layout budget never reserves legend space (width or
  // height) for a legend that will not be drawn - otherwise an empty-rack
  // export leaves a phantom gap above the QR block.
  const hasLegend = includeLegend && usedDevices.length > 0;
  const legendWidth = hasLegend ? 180 : 0;
  const legendHeight = hasLegend
    ? usedDevices.length * LEGEND_ITEM_HEIGHT + LEGEND_PADDING * 2
    : 0;

  // Calculate QR code dimensions
  const qrTotalSize = QR_SIZE + QR_PADDING * 2; // QR size including padding
  const qrAreaHeight = qrTotalSize + QR_LABEL_HEIGHT; // QR + label above it

  // Calculate sidebar (legend + QR column) dimensions
  // QR code shares the same column as legend, positioned at the bottom
  const hasSidebar = hasLegend || shouldRenderQR;
  const sidebarWidth = Math.max(legendWidth, shouldRenderQR ? qrTotalSize : 0);

  const contentWidth =
    totalRackWidth + (hasSidebar ? LEGEND_PADDING + sidebarWidth : 0);
  // The QR block sits below the legend in the same sidebar column, so the
  // column height budget must reserve space for both, not just the taller of
  // the two (#2929).
  const contentHeight = Math.max(
    rackAreaHeight,
    legendHeight + (shouldRenderQR ? qrAreaHeight : 0),
  );

  const svgWidth = contentWidth + EXPORT_PADDING * 2;
  const svgHeight = contentHeight + EXPORT_PADDING * 2;

  // Determine colours based on background
  const isDark = background === "dark";
  const bgColor =
    background === "transparent"
      ? "none"
      : background === "dark"
        ? DARK_BG
        : LIGHT_BG;
  const rackInterior = isDark ? DARK_RACK_INTERIOR : LIGHT_RACK_INTERIOR;
  const rackRail = isDark ? DARK_RACK_RAIL : LIGHT_RACK_RAIL;
  const textColor = isDark ? DARK_TEXT : LIGHT_TEXT;
  const gridColor = isDark ? DARK_GRID : LIGHT_GRID;
  const blockedRgb = isDark ? DARK_BLOCKED_RGB : LIGHT_BLOCKED_RGB;

  // Create SVG
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", String(svgWidth));
  svg.setAttribute("height", String(svgHeight));
  svg.setAttribute("viewBox", `0 0 ${svgWidth} ${svgHeight}`);
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");

  // Background
  if (background !== "transparent") {
    const bgRect = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "rect",
    );
    bgRect.setAttribute("class", "export-background");
    bgRect.setAttribute("x", "0");
    bgRect.setAttribute("y", "0");
    bgRect.setAttribute("width", String(svgWidth));
    bgRect.setAttribute("height", String(svgHeight));
    bgRect.setAttribute("fill", bgColor);
    svg.appendChild(bgRect);
  } else {
    // Add transparent background marker for tests
    const bgRect = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "rect",
    );
    bgRect.setAttribute("class", "export-background");
    bgRect.setAttribute("x", "0");
    bgRect.setAttribute("y", "0");
    bgRect.setAttribute("width", String(svgWidth));
    bgRect.setAttribute("height", String(svgHeight));
    bgRect.setAttribute("fill", "none");
    svg.appendChild(bgRect);
  }

  // Helper function to render a single rack view
  function renderRackView(
    rack: Rack,
    xOffset: number,
    yOffset: number,
    faceFilter: "front" | "rear" | undefined,
    viewLabel?: string,
    suppressName = false,
  ): SVGGElement {
    const rackGroup = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "g",
    );
    rackGroup.setAttribute("transform", `translate(${xOffset}, ${yOffset})`);

    const rackHeight = rack.height * U_HEIGHT;

    // Rack interior
    const interior = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "rect",
    );
    interior.setAttribute("x", String(RAIL_WIDTH));
    interior.setAttribute("y", String(RACK_PADDING + RAIL_WIDTH));
    interior.setAttribute("width", String(RACK_WIDTH - RAIL_WIDTH * 2));
    interior.setAttribute("height", String(rackHeight));
    interior.setAttribute("fill", rackInterior);
    rackGroup.appendChild(interior);

    // Top bar (horizontal)
    const topBar = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "rect",
    );
    topBar.setAttribute("x", "0");
    topBar.setAttribute("y", String(RACK_PADDING));
    topBar.setAttribute("width", String(RACK_WIDTH));
    topBar.setAttribute("height", String(RAIL_WIDTH));
    topBar.setAttribute("fill", rackRail);
    rackGroup.appendChild(topBar);

    // Bottom bar (horizontal)
    const bottomBar = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "rect",
    );
    bottomBar.setAttribute("x", "0");
    bottomBar.setAttribute("y", String(RACK_PADDING + RAIL_WIDTH + rackHeight));
    bottomBar.setAttribute("width", String(RACK_WIDTH));
    bottomBar.setAttribute("height", String(RAIL_WIDTH));
    bottomBar.setAttribute("fill", rackRail);
    rackGroup.appendChild(bottomBar);

    // Left rail (vertical)
    const leftRail = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "rect",
    );
    leftRail.setAttribute("x", "0");
    leftRail.setAttribute("y", String(RACK_PADDING + RAIL_WIDTH));
    leftRail.setAttribute("width", String(RAIL_WIDTH));
    leftRail.setAttribute("height", String(rackHeight));
    leftRail.setAttribute("fill", rackRail);
    rackGroup.appendChild(leftRail);

    // Right rail (vertical)
    const rightRail = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "rect",
    );
    rightRail.setAttribute("x", String(RACK_WIDTH - RAIL_WIDTH));
    rightRail.setAttribute("y", String(RACK_PADDING + RAIL_WIDTH));
    rightRail.setAttribute("width", String(RAIL_WIDTH));
    rightRail.setAttribute("height", String(rackHeight));
    rightRail.setAttribute("fill", rackRail);
    rackGroup.appendChild(rightRail);

    // Grid lines
    for (let i = 0; i <= rack.height; i++) {
      const line = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "line",
      );
      const y = i * U_HEIGHT + RACK_PADDING + RAIL_WIDTH;
      line.setAttribute("x1", String(RAIL_WIDTH));
      line.setAttribute("y1", String(y));
      line.setAttribute("x2", String(RACK_WIDTH - RAIL_WIDTH));
      line.setAttribute("y2", String(y));
      line.setAttribute("stroke", gridColor);
      line.setAttribute("stroke-width", "1");
      rackGroup.appendChild(line);
    }

    // Mounting holes on both rails (3 per U) - matches Rack.svelte exactly
    const holeColor = isDark ? "#505050" : "#a0a0a0";
    const leftHoleX = RAIL_WIDTH - 4;
    const rightHoleX = RACK_WIDTH - RAIL_WIDTH + 1;

    for (let i = 0; i < rack.height; i++) {
      const baseY = i * U_HEIGHT + RACK_PADDING + RAIL_WIDTH + 4;

      // Three holes per U, matching canvas offsets: -2, 5, 12
      for (const offsetY of [-2, 5, 12]) {
        // Left rail holes
        const leftHole = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "rect",
        );
        leftHole.setAttribute("x", String(leftHoleX));
        leftHole.setAttribute("y", String(baseY + offsetY));
        leftHole.setAttribute("width", "3");
        leftHole.setAttribute("height", "4");
        leftHole.setAttribute("rx", "0.5");
        leftHole.setAttribute("fill", holeColor);
        rackGroup.appendChild(leftHole);

        // Right rail holes
        const rightHole = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "rect",
        );
        rightHole.setAttribute("x", String(rightHoleX));
        rightHole.setAttribute("y", String(baseY + offsetY));
        rightHole.setAttribute("width", "3");
        rightHole.setAttribute("height", "4");
        rightHole.setAttribute("rx", "0.5");
        rightHole.setAttribute("fill", holeColor);
        rackGroup.appendChild(rightHole);
      }
    }

    // U labels on left rail
    // Respect desc_units and starting_unit settings (mirrors Rack.svelte logic)
    const startUnit = rack.starting_unit ?? 1;
    for (let i = 0; i < rack.height; i++) {
      const uNumber = rack.desc_units
        ? startUnit + i // Descending: lowest number at top
        : startUnit + (rack.height - 1) - i; // Ascending: highest number at top
      const labelY = i * U_HEIGHT + U_HEIGHT / 2 + RACK_PADDING + RAIL_WIDTH;

      const label = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "text",
      );
      label.setAttribute("x", String(RAIL_WIDTH / 2));
      label.setAttribute("y", String(labelY));
      label.setAttribute("fill", textColor);
      label.setAttribute("font-size", "10");
      label.setAttribute("text-anchor", "middle");
      label.setAttribute("dominant-baseline", "middle");
      label.setAttribute("font-family", "system-ui, sans-serif");
      label.textContent = String(uNumber);
      rackGroup.appendChild(label);
    }

    // Render blocked slots (hatching for half-depth devices on opposite face)
    if (faceFilter) {
      const blockedSlots = getBlockedSlots(rack, faceFilter, deviceLibrary);
      if (blockedSlots.length > 0) {
        // Create pattern definition if not already in defs
        const patternId = `blocked-stripe-pattern-${faceFilter}`;
        let defs = svg.querySelector("defs");
        if (!defs) {
          defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
          svg.insertBefore(defs, svg.firstChild);
        }
        if (!defs.querySelector(`#${patternId}`)) {
          const pattern = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "pattern",
          );
          pattern.setAttribute("id", patternId);
          pattern.setAttribute("patternUnits", "userSpaceOnUse");
          pattern.setAttribute("width", "8");
          pattern.setAttribute("height", "8");
          pattern.setAttribute("patternTransform", "rotate(45)");
          const rect = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "rect",
          );
          rect.setAttribute("width", "4");
          rect.setAttribute("height", "8");
          rect.setAttribute("fill", `rgba(${blockedRgb}, 0.35)`);
          pattern.appendChild(rect);
          defs.appendChild(pattern);
        }

        // Render blocked slot rectangles
        for (const slot of blockedSlots) {
          const slotY =
            (rack.height - slot.top) * U_HEIGHT + RACK_PADDING + RAIL_WIDTH;
          const slotHeight = (slot.top - slot.bottom + 1) * U_HEIGHT;
          const slotWidth = RACK_WIDTH - 2 * RAIL_WIDTH;

          // Background wash
          const bgRect = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "rect",
          );
          bgRect.setAttribute("x", String(RAIL_WIDTH));
          bgRect.setAttribute("y", String(slotY));
          bgRect.setAttribute("width", String(slotWidth));
          bgRect.setAttribute("height", String(slotHeight));
          bgRect.setAttribute("fill", `rgba(${blockedRgb}, 0.08)`);
          bgRect.setAttribute("opacity", "0.5");
          rackGroup.appendChild(bgRect);

          // Stripe pattern
          const stripeRect = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "rect",
          );
          stripeRect.setAttribute("x", String(RAIL_WIDTH));
          stripeRect.setAttribute("y", String(slotY));
          stripeRect.setAttribute("width", String(slotWidth));
          stripeRect.setAttribute("height", String(slotHeight));
          stripeRect.setAttribute("fill", `url(#${patternId})`);
          stripeRect.setAttribute("opacity", "0.8");
          rackGroup.appendChild(stripeRect);
        }
      }
    }

    // Rail-level devices are placed by rack position. A carrier child's
    // position is relative to its carrier, so children are drawn inside their
    // carrier below and follow the carrier's face.
    const fullInteriorWidth = RACK_WIDTH - RAIL_WIDTH * 2;
    const railDevices = filterDevicesByFace(
      rack.devices.filter((d) => !d.container_id),
      faceFilter,
      deviceLibrary,
    );
    // Image faces follow the rail placement; its container children use the
    // container's order, as on the canvas (RackDevice.svelte).
    const viewFace = faceFilter === "rear" ? "rear" : "front";
    for (const placedDevice of railDevices) {
      const device = deviceLibrary.find(
        (d) => d.slug === placedDevice.device_type,
      );
      if (!device) continue;
      const imageFaces = imageFaceOrder(
        viewFace,
        placedDevice.face,
        device.is_full_depth,
      );

      // Device Y position matches Rack.svelte: includes RACK_PADDING + RAIL_WIDTH offset
      // Convert position from internal units to human U
      const positionU = toHumanUnits(placedDevice.position);
      const deviceY =
        (rack.height - positionU - device.u_height + 1) * U_HEIGHT +
        RACK_PADDING +
        RAIL_WIDTH;

      // Carrier-first: rail-mounted devices are whole-U full-width. Sub-U /
      // half-width gear mounts inside a carrier rather than splitting a rail
      // slot, so a rack-level device always spans the full interior width.
      drawDevice(
        placedDevice,
        device,
        RAIL_WIDTH + 2,
        deviceY,
        fullInteriorWidth - 4,
        device.u_height * U_HEIGHT - 2,
        imageFaces,
      );

      if (!device.slots?.length) continue;

      // Each child sits in its slot's cell, with the same geometry the canvas
      // uses in RackDevice.svelte.
      const containerHeight = device.u_height * U_HEIGHT;
      const cells = new Map(
        slotLayout(
          device,
          fullInteriorWidth,
          rack.width,
          containerHeight,
        ).slots.map((band) => [band.id, band]),
      );
      for (const child of rack.devices) {
        if (child.container_id !== placedDevice.id || !child.slot_id) continue;
        const libraryType = deviceLibrary.find(
          (d) => d.slug === child.device_type,
        );
        const cell = cells.get(child.slot_id);
        if (!libraryType || !cell) continue;
        // Sized by its turned footprint, as on the canvas.
        const childType = orientDeviceType(libraryType, child.rotation);
        const childUHeight = drawnUHeight(childType);
        const childHeight = childUHeight * U_HEIGHT;
        // A thin measured child is drawn under 2 px, so its inset shrinks
        // with it rather than turning its box inside out.
        const childInset = Math.min(1, childHeight / 4);
        const childY = getChildYInSlot(
          cell,
          containerHeight,
          child.position,
          childUHeight,
          U_HEIGHT,
        );
        drawDevice(
          child,
          childType,
          RAIL_WIDTH + cell.x + 2,
          deviceY + childY + childInset - 1,
          cell.width - 4,
          childHeight - 2 * childInset,
          imageFaces,
          // The image covers the whole cell box, as on the canvas, so it keeps
          // the aspect its crop frame was shaped to.
          {
            x: RAIL_WIDTH + cell.x,
            y: deviceY + childY,
            width: cell.width,
            height: childHeight,
            rotation: getRotation(childType, child.rotation),
          },
        );
      }
    }

    // Draw one device. The body rect spans (deviceX, deviceY + 1) at
    // deviceWidth x deviceHeight, with its image or icon and label on top.
    // The image fills imageBox when given, otherwise the body rect; a turned
    // image is laid out flat, centred, then turned into the box.
    function drawDevice(
      placedDevice: Rack["devices"][number],
      device: DeviceType,
      deviceX: number,
      deviceY: number,
      deviceWidth: number,
      deviceHeight: number,
      imageFaces: ImageFace[],
      imageBox: {
        x: number;
        y: number;
        width: number;
        height: number;
        rotation: DeviceRotation;
      } = {
        x: deviceX,
        y: deviceY + 1,
        width: deviceWidth,
        height: deviceHeight,
        rotation: 0,
      },
    ): void {
      const deviceDisplayName = device.model ?? device.slug;

      // Always render device rect as background
      const deviceRect = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "rect",
      );
      deviceRect.setAttribute("x", String(deviceX));
      deviceRect.setAttribute("y", String(deviceY + 1));
      deviceRect.setAttribute("width", String(deviceWidth));
      deviceRect.setAttribute("height", String(deviceHeight));
      deviceRect.setAttribute(
        "fill",
        placedDevice.colour_override ?? device.colour,
      );
      deviceRect.setAttribute("rx", "2");
      deviceRect.setAttribute("ry", "2");
      rackGroup.appendChild(deviceRect);

      // Check if we should show an image. Same lookup as the canvas
      // (resolvePlacementImage): placement image wins per face, else the
      // device-type image, over the faces the caller ordered.
      const placementImages = images?.get(
        layoutId
          ? placementKey(layoutId, placedDevice.id)
          : `placement-${placedDevice.id}`,
      );
      const slugImages = images?.get(device.slug);
      // Support both URL-based (bundled) and dataUrl-based (user upload) images
      const faceUrls = (data: DeviceImageData | undefined) => ({
        front: data?.front?.url ?? data?.front?.dataUrl,
        rear: data?.rear?.url ?? data?.rear?.dataUrl,
      });
      const resolved = resolvePlacementImage(imageFaces, {
        placement: faceUrls(placementImages),
        deviceType: faceUrls(slugImages),
      });
      const imageUrl = resolved.kind === "image" ? resolved.url : undefined;
      const isImageMode =
        displayMode === "image" || displayMode === "image-label";
      const showImage = isImageMode && imageUrl;

      if (showImage) {
        // Render device image
        const imageEl = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "image",
        );
        const onSide = imageBox.rotation === 90;
        const imageWidth = onSide ? imageBox.height : imageBox.width;
        const imageHeight = onSide ? imageBox.width : imageBox.height;
        const centreX = imageBox.x + imageBox.width / 2;
        const centreY = imageBox.y + imageBox.height / 2;
        imageEl.setAttribute("x", String(centreX - imageWidth / 2));
        imageEl.setAttribute("y", String(centreY - imageHeight / 2));
        imageEl.setAttribute("width", String(imageWidth));
        imageEl.setAttribute("height", String(imageHeight));
        if (onSide) {
          imageEl.setAttribute("transform", `rotate(90 ${centreX} ${centreY})`);
        }
        imageEl.setAttribute("href", imageUrl);
        imageEl.setAttribute("preserveAspectRatio", "xMidYMid slice");
        // A turned image is clipped through a group, so the clip stays in the
        // box's own coordinates rather than turning with the image.
        const clipped = onSide
          ? document.createElementNS("http://www.w3.org/2000/svg", "g")
          : imageEl;
        if (onSide) clipped.appendChild(imageEl);
        rackGroup.appendChild(clipped);

        // Clip the image to rounded corners
        const clipId = `clip-${rack.id}-${placedDevice.id}-${viewFace}`;
        const clipPath = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "clipPath",
        );
        clipPath.setAttribute("id", clipId);
        const clipRect = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "rect",
        );
        clipRect.setAttribute("x", String(imageBox.x));
        clipRect.setAttribute("y", String(imageBox.y));
        clipRect.setAttribute("width", String(imageBox.width));
        clipRect.setAttribute("height", String(imageBox.height));
        clipRect.setAttribute("rx", "2");
        clipRect.setAttribute("ry", "2");
        clipPath.appendChild(clipRect);
        rackGroup.appendChild(clipPath);
        clipped.setAttribute("clip-path", `url(#${clipId})`);
      } else {
        // Category icon (only for devices tall enough and with a category)
        if (deviceHeight >= 20 && device.category) {
          const iconSize = 12;
          const iconX = deviceX + 4;
          const iconY = deviceY + (deviceHeight - iconSize) / 2 + 1;

          const iconSvg = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "svg",
          );
          iconSvg.setAttribute("x", String(iconX));
          iconSvg.setAttribute("y", String(iconY));
          iconSvg.setAttribute("width", String(iconSize));
          iconSvg.setAttribute("height", String(iconSize));
          iconSvg.setAttribute("viewBox", "0 0 16 16");

          // White icon with slight transparency for visibility on coloured backgrounds
          const iconColor = "rgba(255, 255, 255, 0.85)";
          const iconBgColor = placedDevice.colour_override ?? device.colour;
          const iconElements = createCategoryIconElements(
            device.category,
            iconColor,
            iconBgColor,
          );
          for (const el of iconElements) {
            iconSvg.appendChild(el);
          }
          rackGroup.appendChild(iconSvg);
        }
      }

      // Device name (always shown unless image mode without labels)
      // In image mode, name is still shown as overlay for accessibility
      const labelText = placedDevice.name || deviceDisplayName;

      // Calculate available width for text (using shared constants from text-sizing.ts)
      const textAvailableWidth = showImage
        ? deviceWidth - 16 // Small padding in image mode
        : deviceWidth -
          DEVICE_LABEL_ICON_SPACE_LEFT -
          DEVICE_LABEL_ICON_SPACE_RIGHT;

      // Apply auto-sizing to fit text within available width
      const fittedLabel = fitTextToWidth(labelText, {
        maxFontSize: DEVICE_LABEL_MAX_FONT,
        minFontSize: DEVICE_LABEL_MIN_FONT,
        availableWidth: textAvailableWidth,
      });

      const deviceNameEl = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "text",
      );
      deviceNameEl.setAttribute("x", String(deviceX + deviceWidth / 2));
      deviceNameEl.setAttribute("y", String(deviceY + deviceHeight / 2 + 1));
      deviceNameEl.setAttribute("fill", "#ffffff");
      // A thin measured child can be shorter than the fitted font, so the
      // label shrinks to its box, as the canvas shrinks a child's label.
      deviceNameEl.setAttribute(
        "font-size",
        String(Math.min(fittedLabel.fontSize, deviceHeight)),
      );
      deviceNameEl.setAttribute("text-anchor", "middle");
      deviceNameEl.setAttribute("dominant-baseline", "middle");
      deviceNameEl.setAttribute("font-family", "system-ui, sans-serif");
      deviceNameEl.textContent = fittedLabel.text;
      if (showImage) {
        // Dark outline behind the label for visibility over images. It is a
        // separate copy drawn first, because a stroke on the label itself
        // paints over the thin white fill, and svg2pdf ignores paint-order
        // (#3542).
        const outlineEl = deviceNameEl.cloneNode(true) as SVGTextElement;
        outlineEl.setAttribute("fill", "none");
        outlineEl.setAttribute("stroke", "rgba(0,0,0,0.7)");
        outlineEl.setAttribute("stroke-width", "2.5");
        outlineEl.setAttribute("stroke-linejoin", "round");
        outlineEl.setAttribute("aria-hidden", "true");
        rackGroup.appendChild(outlineEl);
      }
      rackGroup.appendChild(deviceNameEl);
    }

    // View label (FRONT/REAR) for dual-view export
    if (viewLabel) {
      const viewLabelText = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "text",
      );
      viewLabelText.setAttribute("x", String(RACK_WIDTH / 2));
      viewLabelText.setAttribute("y", "-8");
      viewLabelText.setAttribute("fill", textColor);
      viewLabelText.setAttribute("font-size", "11");
      viewLabelText.setAttribute("text-anchor", "middle");
      viewLabelText.setAttribute("font-family", "system-ui, sans-serif");
      viewLabelText.setAttribute("font-weight", "500");
      viewLabelText.textContent = viewLabel;
      rackGroup.appendChild(viewLabelText);
    }

    // Rack name (positioned above rack) - only for non-dual-view
    // In dual-view, the name is rendered separately above both front/rear views.
    // In bayed groups, the bay label already identifies each bay, so suppress the
    // rack's own name to avoid drawing it on top of the bay label (#1740).
    if (includeNames && !viewLabel && !suppressName) {
      const nameText = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "text",
      );
      nameText.setAttribute("class", "rack-name");
      nameText.setAttribute("x", String(RACK_WIDTH / 2));
      // Position above the rack (negative Y relative to rackGroup)
      nameText.setAttribute("y", String(-5));
      nameText.setAttribute("fill", textColor);
      nameText.setAttribute("font-size", "13");
      nameText.setAttribute("text-anchor", "middle");
      nameText.setAttribute("font-family", "system-ui, sans-serif");
      nameText.textContent = rack.name;
      rackGroup.appendChild(nameText);
    }

    return rackGroup;
  }

  // Helper function to render a bayed rack group as a connected unit
  // Layout: Group name -> FRONT label -> front row -> REAR label -> rear row
  function renderBayedGroup(
    group: RackGroup,
    groupRacks: Rack[],
    xOffset: number,
    yOffset: number,
  ): { element: SVGGElement; width: number } {
    const bayedGroup = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "g",
    );
    bayedGroup.setAttribute("class", "bayed-rack-group");
    bayedGroup.setAttribute("transform", `translate(${xOffset}, ${yOffset})`);

    const numBays = groupRacks.length;
    const groupWidth = numBays * RACK_WIDTH;
    const groupMaxHeight = Math.max(...groupRacks.map((r) => r.height), 0);
    const singleRowHeight =
      groupMaxHeight * U_HEIGHT +
      RACK_PADDING +
      RAIL_WIDTH * 2 +
      RACK_BOTTOM_PADDING;

    let currentY = 0;

    // Group name (if present)
    if (includeNames && group.name) {
      const nameText = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "text",
      );
      nameText.setAttribute("class", "bayed-group-name");
      nameText.setAttribute("x", String(groupWidth / 2));
      nameText.setAttribute("y", String(currentY + 14));
      nameText.setAttribute("fill", textColor);
      nameText.setAttribute("font-size", "14");
      nameText.setAttribute("font-weight", "600");
      nameText.setAttribute("text-anchor", "middle");
      nameText.setAttribute("font-family", "system-ui, sans-serif");
      nameText.textContent = group.name;
      bayedGroup.appendChild(nameText);
      currentY += RACK_NAME_HEIGHT;
    }

    // FRONT label
    const frontLabel = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "text",
    );
    frontLabel.setAttribute("class", "row-label");
    frontLabel.setAttribute("x", String(groupWidth / 2));
    frontLabel.setAttribute("y", String(currentY + 12));
    frontLabel.setAttribute("fill", textColor);
    frontLabel.setAttribute("font-size", "11");
    frontLabel.setAttribute("font-weight", "600");
    frontLabel.setAttribute("text-anchor", "middle");
    frontLabel.setAttribute("font-family", "system-ui, sans-serif");
    frontLabel.setAttribute("letter-spacing", "0.1em");
    frontLabel.textContent = "FRONT";
    bayedGroup.appendChild(frontLabel);
    currentY += VIEW_LABEL_HEIGHT;

    // Bay labels for front row
    groupRacks.forEach((_, bayIndex) => {
      const bayLabel = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "text",
      );
      bayLabel.setAttribute("class", "bay-label");
      bayLabel.setAttribute(
        "x",
        String(bayIndex * RACK_WIDTH + RACK_WIDTH / 2),
      );
      bayLabel.setAttribute("y", String(currentY + 10));
      bayLabel.setAttribute("fill", textColor);
      bayLabel.setAttribute("font-size", "10");
      bayLabel.setAttribute("text-anchor", "middle");
      bayLabel.setAttribute("font-family", "system-ui, sans-serif");
      bayLabel.setAttribute("opacity", "0.7");
      bayLabel.textContent = `Bay ${bayIndex + 1}`;
      bayedGroup.appendChild(bayLabel);
    });
    currentY += BAYED_BAY_LABEL_HEIGHT;

    // Front row: render each bay's front view
    groupRacks.forEach((rack, bayIndex) => {
      const bayX = bayIndex * RACK_WIDTH;
      const bayY = currentY + (groupMaxHeight - rack.height) * U_HEIGHT;
      const frontView = renderRackView(
        rack,
        bayX,
        bayY,
        "front",
        undefined,
        true,
      );
      bayedGroup.appendChild(frontView);
    });
    currentY += singleRowHeight + BAYED_ROW_GAP;

    // REAR label
    const rearLabel = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "text",
    );
    rearLabel.setAttribute("class", "row-label");
    rearLabel.setAttribute("x", String(groupWidth / 2));
    rearLabel.setAttribute("y", String(currentY + 12));
    rearLabel.setAttribute("fill", textColor);
    rearLabel.setAttribute("font-size", "11");
    rearLabel.setAttribute("font-weight", "600");
    rearLabel.setAttribute("text-anchor", "middle");
    rearLabel.setAttribute("font-family", "system-ui, sans-serif");
    rearLabel.setAttribute("letter-spacing", "0.1em");
    rearLabel.textContent = "REAR";
    bayedGroup.appendChild(rearLabel);
    currentY += VIEW_LABEL_HEIGHT;

    // Bay labels for rear row (mirrored order: Bay N on left, Bay 1 on right)
    const reversedRacks = [...groupRacks].reverse();
    reversedRacks.forEach((_, reversedIndex) => {
      const bayIndex = groupRacks.length - 1 - reversedIndex;
      const bayLabel = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "text",
      );
      bayLabel.setAttribute("class", "bay-label");
      bayLabel.setAttribute(
        "x",
        String(reversedIndex * RACK_WIDTH + RACK_WIDTH / 2),
      );
      bayLabel.setAttribute("y", String(currentY + 10));
      bayLabel.setAttribute("fill", textColor);
      bayLabel.setAttribute("font-size", "10");
      bayLabel.setAttribute("text-anchor", "middle");
      bayLabel.setAttribute("font-family", "system-ui, sans-serif");
      bayLabel.setAttribute("opacity", "0.7");
      bayLabel.textContent = `Bay ${bayIndex + 1}`;
      bayedGroup.appendChild(bayLabel);
    });
    currentY += BAYED_BAY_LABEL_HEIGHT;

    // Rear row: render each bay's rear view (mirrored order)
    reversedRacks.forEach((rack, reversedIndex) => {
      const bayX = reversedIndex * RACK_WIDTH;
      const bayY = currentY + (groupMaxHeight - rack.height) * U_HEIGHT;
      const rearView = renderRackView(
        rack,
        bayX,
        bayY,
        "rear",
        undefined,
        true,
      );
      bayedGroup.appendChild(rearView);
    });

    return { element: bayedGroup, width: groupWidth };
  }

  // Render each render item (bayed group or standalone rack)
  // Track cumulative X position to handle mixed items properly
  let currentX = EXPORT_PADDING;

  for (const item of renderItems) {
    if (item.type === "bayed") {
      // Render bayed group as connected unit
      const { element, width } = renderBayedGroup(
        item.group,
        item.racks,
        currentX,
        EXPORT_PADDING,
      );
      svg.appendChild(element);
      currentX += width + RACK_GAP;
    } else {
      // Standalone rack - use original logic
      const rack = item.rack;
      // Position rack below header space (name/labels)
      const rackY =
        EXPORT_PADDING + headerSpace + (maxRackHeight - rack.height) * U_HEIGHT;

      // Respect rack's show_rear setting - if false, force front-only even when isDualView
      const shouldShowRear = rack.show_rear !== false;
      const effectiveDualView = isDualView && shouldShowRear;

      if (effectiveDualView) {
        // Dual view: render front and rear side-by-side
        const dualRackWidth = RACK_WIDTH * 2 + RACK_GAP;
        const baseX = currentX;

        // Render rack name centered above both views
        if (includeNames) {
          const nameText = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "text",
          );
          nameText.setAttribute("class", "rack-name");
          nameText.setAttribute("x", String(baseX + dualRackWidth / 2));
          // Position name at top of header space (above view labels)
          const nameY = rackY - VIEW_LABEL_HEIGHT - 5;
          nameText.setAttribute("y", String(nameY));
          nameText.setAttribute("fill", textColor);
          nameText.setAttribute("font-size", "13");
          nameText.setAttribute("text-anchor", "middle");
          nameText.setAttribute("font-family", "system-ui, sans-serif");
          nameText.textContent = rack.name;
          svg.appendChild(nameText);
        }

        // Front view on the left
        const frontGroup = renderRackView(rack, baseX, rackY, "front", "FRONT");
        svg.appendChild(frontGroup);

        // Rear view on the right
        const rearX = baseX + RACK_WIDTH + RACK_GAP;
        const rearGroup = renderRackView(rack, rearX, rackY, "rear", "REAR");
        svg.appendChild(rearGroup);

        // Advance X position for next item
        currentX += dualRackWidth + RACK_GAP;
      } else {
        // Single view: render with optional face filter
        // Note: Rack name is handled inside renderRackView when no viewLabel is provided
        const rackX = currentX;
        // A "both" export with a hidden rear falls into this single-view
        // branch (effectiveDualView is false above). Without an explicit
        // filter, filterDevicesByFace returns every device, so rear-face
        // devices would draw on top of the front view. Default to "front" so
        // the single view matches what show_rear: false actually shows (#2938).
        const faceFilter =
          exportView === "front" || exportView === "rear"
            ? exportView
            : exportView === "both" && !shouldShowRear
              ? "front"
              : undefined;
        const rackGroup = renderRackView(rack, rackX, rackY, faceFilter);

        svg.appendChild(rackGroup);

        // Advance X position for next item
        currentX += RACK_WIDTH + RACK_GAP;
      }
    }
  }

  // Legend
  if (includeLegend && usedDevices.length > 0) {
    const legendX = EXPORT_PADDING + totalRackWidth + LEGEND_PADDING;
    const legendY = EXPORT_PADDING;

    const legendGroup = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "g",
    );
    legendGroup.setAttribute("class", "export-legend");
    legendGroup.setAttribute("transform", `translate(${legendX}, ${legendY})`);

    // Add background box when using transparent background (so legend text is legible)
    if (background === "transparent") {
      const legendBgPadding = 8;
      const legendBgWidth = legendWidth + legendBgPadding * 2;
      const legendBgHeight = legendHeight + legendBgPadding;

      const legendBg = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "rect",
      );
      legendBg.setAttribute("class", "legend-background");
      legendBg.setAttribute("x", String(-legendBgPadding));
      legendBg.setAttribute("y", "0");
      legendBg.setAttribute("width", String(legendBgWidth));
      legendBg.setAttribute("height", String(legendBgHeight));
      legendBg.setAttribute("fill", "rgba(255, 255, 255, 0.95)");
      legendBg.setAttribute("rx", "4");
      legendBg.setAttribute("ry", "4");
      legendGroup.appendChild(legendBg);
    }

    // Legend title
    const legendTitle = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "text",
    );
    legendTitle.setAttribute("x", "0");
    legendTitle.setAttribute("y", "16");
    legendTitle.setAttribute("fill", textColor);
    legendTitle.setAttribute("font-size", "14");
    legendTitle.setAttribute("font-weight", "bold");
    legendTitle.setAttribute("font-family", "system-ui, sans-serif");
    legendTitle.textContent = "Legend";
    legendGroup.appendChild(legendTitle);

    // Legend items
    usedDevices.forEach((device, i) => {
      const itemY = LEGEND_PADDING + 8 + i * LEGEND_ITEM_HEIGHT;
      const deviceDisplayName = device.model ?? device.slug;

      const itemGroup = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "g",
      );
      itemGroup.setAttribute("class", "legend-item");

      // Category icon (replaces colour swatch) or fallback to colour swatch
      if (device.category) {
        const iconGroup = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "svg",
        );
        iconGroup.setAttribute("x", "0");
        iconGroup.setAttribute("y", String(itemY));
        iconGroup.setAttribute("width", "16");
        iconGroup.setAttribute("height", "16");
        iconGroup.setAttribute("viewBox", "0 0 16 16");

        const iconElements = createCategoryIconElements(
          device.category,
          textColor,
          bgColor,
        );
        for (const el of iconElements) {
          iconGroup.appendChild(el);
        }
        itemGroup.appendChild(iconGroup);
      } else {
        // Fallback to colour swatch if no category
        const swatch = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "rect",
        );
        swatch.setAttribute("x", "0");
        swatch.setAttribute("y", String(itemY));
        swatch.setAttribute("width", "16");
        swatch.setAttribute("height", "16");
        swatch.setAttribute("fill", device.colour);
        swatch.setAttribute("rx", "2");
        itemGroup.appendChild(swatch);
      }

      // Device name with auto-sizing
      const legendLabelText = `${deviceDisplayName} (${device.u_height}U)`;
      const fittedLegendLabel = fitTextToWidth(legendLabelText, {
        maxFontSize: LEGEND_MAX_FONT_SIZE,
        minFontSize: LEGEND_MIN_FONT_SIZE,
        availableWidth: LEGEND_TEXT_WIDTH,
      });

      const nameText = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "text",
      );
      nameText.setAttribute("x", "24");
      nameText.setAttribute("y", String(itemY + 12));
      nameText.setAttribute("fill", textColor);
      nameText.setAttribute("font-size", String(fittedLegendLabel.fontSize));
      nameText.setAttribute("font-family", "system-ui, sans-serif");
      nameText.textContent = fittedLegendLabel.text;
      itemGroup.appendChild(nameText);

      legendGroup.appendChild(itemGroup);
    });

    svg.appendChild(legendGroup);
  }

  // QR Code (in sidebar column, at bottom)
  if (shouldRenderQR && qrCodeDataUrl) {
    const qrGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
    qrGroup.setAttribute("class", "export-qr");

    // Position QR in sidebar column (same X as legend), at bottom of content area
    const sidebarX = EXPORT_PADDING + totalRackWidth + LEGEND_PADDING;
    const qrY = EXPORT_PADDING + contentHeight - qrAreaHeight;
    qrGroup.setAttribute(
      "transform",
      `translate(${sidebarX}, ${Math.max(qrY, EXPORT_PADDING)})`,
    );

    // Label: "Scan to open in Rackula" with Rackula in brand purple
    const labelGroup = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "text",
    );
    labelGroup.setAttribute("x", String(qrTotalSize / 2));
    labelGroup.setAttribute("y", "12");
    labelGroup.setAttribute("text-anchor", "middle");
    labelGroup.setAttribute("font-size", "11");
    labelGroup.setAttribute("font-family", "system-ui, sans-serif");

    const labelPart1 = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "tspan",
    );
    labelPart1.setAttribute("fill", textColor);
    labelPart1.textContent = "Scan to open in ";
    labelGroup.appendChild(labelPart1);

    const labelPart2 = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "tspan",
    );
    labelPart2.setAttribute(
      "fill",
      isDark ? BRAND_PURPLE_DARK : BRAND_PURPLE_LIGHT,
    );
    labelPart2.setAttribute("font-weight", "600");
    labelPart2.textContent = "Rackula";
    labelGroup.appendChild(labelPart2);

    qrGroup.appendChild(labelGroup);

    // White background for QR code visibility (below the label)
    const qrBg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    qrBg.setAttribute("x", "0");
    qrBg.setAttribute("y", String(QR_LABEL_HEIGHT));
    qrBg.setAttribute("width", String(qrTotalSize));
    qrBg.setAttribute("height", String(qrTotalSize));
    qrBg.setAttribute("fill", "#ffffff");
    qrBg.setAttribute("rx", "4");
    qrBg.setAttribute("ry", "4");
    qrGroup.appendChild(qrBg);

    // QR code image
    const qrImage = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "image",
    );
    qrImage.setAttribute("x", String(QR_PADDING));
    qrImage.setAttribute("y", String(QR_LABEL_HEIGHT + QR_PADDING));
    qrImage.setAttribute("width", String(QR_SIZE));
    qrImage.setAttribute("height", String(QR_SIZE));
    qrImage.setAttribute("href", qrCodeDataUrl);
    qrImage.setAttribute("preserveAspectRatio", "xMidYMid meet");
    qrGroup.appendChild(qrImage);

    svg.appendChild(qrGroup);
  }

  return svg;
}

/**
 * Generate an SVG element for a single rack
 * This is a simpler version of generateExportSVG for multi-rack exports
 *
 * @param rack - Single rack to export
 * @param deviceLibrary - Device library for device definitions
 * @param options - Export options
 * @param images - Optional map of device images
 */
export function generateSingleRackSVG(
  rack: Rack,
  deviceLibrary: DeviceType[],
  options: ExportOptions,
  images?: ImageStoreMap,
  layoutId?: string,
): SVGElement {
  return generateExportSVG(
    [rack],
    deviceLibrary,
    options,
    images,
    undefined,
    layoutId,
  );
}
