/**
 * Opengear Brand Pack
 * Pre-defined device types for Opengear console servers
 * Source: Opengear CM7100 datasheet (https://resources.opengear.com/cm/datasheets/cm7100/)
 */

import type { DeviceType, InterfaceTemplate } from "$lib/types";
import { CATEGORY_COLOURS } from "$lib/types/constants";

/**
 * Serial RJ45 console ports, numbered sequentially as on the panel.
 */
function serialPorts(
  count: number,
  position: "front" | "rear",
  start = 1,
): InterfaceTemplate[] {
  return Array.from({ length: count }, (_, i) => ({
    name: `Port ${start + i}`,
    type: "rs-232",
    direction: "bidirectional",
    position,
  }));
}

/**
 * CM7116/CM7132/CM7148 interfaces: console and USB on the front, serial ports
 * and network ports on the rear.
 */
function cm71xxInterfaces(serialCount: number): InterfaceTemplate[] {
  return [
    { name: "Console", type: "console", position: "front" },
    { name: "USB 1", type: "usb-a", position: "front" },
    { name: "USB 2", type: "usb-a", position: "front" },
    ...serialPorts(serialCount, "rear"),
    { name: "NET1", type: "1000base-t", position: "rear", mgmt_only: true },
    { name: "NET2", type: "1000base-t", position: "rear", mgmt_only: true },
  ];
}

/**
 * CM7196A interfaces: serial ports 1-48 and paired RJ45/SFP network ports on
 * the front, serial ports 49-96 on the rear.
 */
function cm7196Interfaces(): InterfaceTemplate[] {
  return [
    { name: "Console", type: "console", position: "front" },
    { name: "USB 1", type: "usb-a", position: "front" },
    { name: "USB 2", type: "usb-a", position: "front" },
    {
      name: "NET1(C)",
      type: "1000base-t",
      position: "front",
      mgmt_only: true,
    },
    {
      name: "NET1(S)",
      type: "1000base-x-sfp",
      position: "front",
      mgmt_only: true,
    },
    {
      name: "NET2(C)",
      type: "1000base-t",
      position: "front",
      mgmt_only: true,
    },
    {
      name: "NET2(S)",
      type: "1000base-x-sfp",
      position: "front",
      mgmt_only: true,
    },
    ...serialPorts(48, "front", 1),
    ...serialPorts(48, "rear", 49),
  ];
}

// Rackula models a half-depth device as one face only. The CM7100 is
// physically 175 mm deep, but its serial ports and network ports are on the
// rear panel (CM7196A has serial ports on both faces), so these are marked
// full-depth to expose both faces in the layout.
export const opengearDevices: DeviceType[] = [
  {
    slug: "opengear-cm7116-2-dac",
    u_height: 1,
    manufacturer: "Opengear",
    model: "CM7116-2-DAC",
    is_full_depth: true,
    airflow: "passive",
    colour: CATEGORY_COLOURS.kvm,
    category: "kvm",
    front_image: true,
    rear_image: true,
    interfaces: cm71xxInterfaces(16),
  },
  {
    slug: "opengear-cm7116-2-sac",
    u_height: 1,
    manufacturer: "Opengear",
    model: "CM7116-2-SAC",
    is_full_depth: true,
    airflow: "passive",
    colour: CATEGORY_COLOURS.kvm,
    category: "kvm",
    front_image: true,
    rear_image: true,
    interfaces: cm71xxInterfaces(16),
  },
  {
    slug: "opengear-cm7132-2-dac",
    u_height: 1,
    manufacturer: "Opengear",
    model: "CM7132-2-DAC",
    is_full_depth: true,
    airflow: "passive",
    colour: CATEGORY_COLOURS.kvm,
    category: "kvm",
    front_image: true,
    rear_image: true,
    interfaces: cm71xxInterfaces(32),
  },
  {
    slug: "opengear-cm7148-2-dac",
    u_height: 1,
    manufacturer: "Opengear",
    model: "CM7148-2-DAC",
    is_full_depth: true,
    airflow: "passive",
    colour: CATEGORY_COLOURS.kvm,
    category: "kvm",
    front_image: true,
    rear_image: true,
    interfaces: cm71xxInterfaces(48),
  },
  {
    slug: "opengear-cm7148-2-sac",
    u_height: 1,
    manufacturer: "Opengear",
    model: "CM7148-2-SAC",
    is_full_depth: true,
    airflow: "passive",
    colour: CATEGORY_COLOURS.kvm,
    category: "kvm",
    front_image: true,
    rear_image: true,
    interfaces: cm71xxInterfaces(48),
  },
  {
    slug: "opengear-cm7196a-2-dac",
    u_height: 1,
    manufacturer: "Opengear",
    model: "CM7196A-2-DAC",
    is_full_depth: true,
    airflow: "passive",
    colour: CATEGORY_COLOURS.kvm,
    category: "kvm",
    front_image: true,
    rear_image: true,
    interfaces: cm7196Interfaces(),
  },
];
