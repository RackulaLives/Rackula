/**
 * Extreme Networks Brand Pack
 * Pre-defined device types for Summit and ExtremeSwitching appliances
 * Source: NetBox community devicetype-library; Extreme Networks hardware guides
 */

import type { DeviceType, InterfaceTemplate, PowerPort } from "$lib/types";
import { CATEGORY_COLOURS } from "$lib/types/constants";

const POE_AT = {
  poe_mode: "pse",
  poe_type: "type2-ieee802.3at",
} as const;

const POE_BT = {
  poe_mode: "pse",
  poe_type: "type4-ieee802.3bt",
} as const;

/**
 * Numbered front-panel ports.
 */
function ports(
  start: number,
  end: number,
  type: InterfaceTemplate["type"],
  extra: Partial<InterfaceTemplate> = {},
): InterfaceTemplate[] {
  return Array.from({ length: end - start + 1 }, (_, i) => ({
    name: String(start + i),
    type,
    ...extra,
  }));
}

/**
 * Console ports use the console interface type; USB consoles keep their
 * connector type.
 */
function consolePort(name = "Console"): InterfaceTemplate {
  return { name, type: "console" };
}

function usbConsole(): InterfaceTemplate {
  return { name: "USB console", type: "usb-micro-b", mgmt_only: true };
}

function c14Power(name: string, maximumDraw: number): PowerPort {
  return {
    name,
    type: "iec-60320-c14",
    maximum_draw: maximumDraw,
  };
}

/**
 * Extreme Networks device definitions (11 devices)
 * Covers older Summit X150/X440 appliances and newer ExtremeSwitching
 * X440-G2, X590, X620, X690, X695, 4120, 4220, 5120, and 5320 platforms.
 */
export const extremeDevices: DeviceType[] = [
  {
    slug: "extreme-networks-x150-24t",
    u_height: 1,
    manufacturer: "Extreme Networks",
    model: "Summit X150-24t",
    is_full_depth: false,
    airflow: "right-to-left",
    front_image: true,
    colour: CATEGORY_COLOURS.network,
    category: "network",
    interfaces: [
      ...ports(1, 24, "100base-tx"),
      // Ports 25-26 are combination RJ45/SFP ports.
      ...ports(25, 26, "1000base-t"),
      { name: "SFP 25", type: "1000base-x-sfp" },
      { name: "SFP 26", type: "1000base-x-sfp" },
      { name: "Mgmt", type: "1000base-t", mgmt_only: true },
      consolePort(),
    ],
    power_ports: [c14Power("DCE2", 36)],
  },
  {
    slug: "extreme-networks-x440-48p",
    u_height: 1,
    manufacturer: "Extreme Networks",
    model: "Summit X440-48p",
    is_full_depth: false,
    airflow: "right-to-left",
    front_image: true,
    rear_image: true,
    colour: CATEGORY_COLOURS.network,
    category: "network",
    interfaces: [
      ...ports(1, 48, "1000base-t", POE_AT),
      // Ports 45-48 are combination ports shared with four SFP cages.
      { name: "SFP 45", type: "1000base-x-sfp" },
      { name: "SFP 46", type: "1000base-x-sfp" },
      { name: "SFP 47", type: "1000base-x-sfp" },
      { name: "SFP 48", type: "1000base-x-sfp" },
      { name: "Mgmt", type: "1000base-t", mgmt_only: true },
      consolePort(),
    ],
    power_ports: [c14Power("C14", 600)],
  },
  {
    slug: "extreme-networks-x440-g2-48p-10ge4",
    u_height: 1,
    manufacturer: "Extreme Networks",
    model: "ExtremeSwitching X440-G2-48p-10GE4",
    is_full_depth: false,
    airflow: "left-to-right",
    front_image: true,
    rear_image: true,
    colour: CATEGORY_COLOURS.network,
    category: "network",
    interfaces: [
      { name: "Mgmt-port", type: "1000base-t", mgmt_only: true },
      ...ports(1, 48, "1000base-t", POE_AT),
      // Front combo ports 45-48 pair copper with SFP cages.
      { name: "SFP 45", type: "1000base-x-sfp" },
      { name: "SFP 46", type: "1000base-x-sfp" },
      { name: "SFP 47", type: "1000base-x-sfp" },
      { name: "SFP 48", type: "1000base-x-sfp" },
      // Rear ports 49-52 are SFP+; 51-52 are also copper combo ports.
      ...ports(49, 50, "10gbase-x-sfpp"),
      ...ports(51, 52, "1000base-t"),
      { name: "SFP+ 51", type: "10gbase-x-sfpp" },
      { name: "SFP+ 52", type: "10gbase-x-sfpp" },
      consolePort(),
    ],
    power_ports: [c14Power("PSU1", 961), { name: "RPS1", type: "dc-terminal" }],
  },
  {
    slug: "extreme-networks-x590-24t-1q-2c",
    u_height: 1,
    manufacturer: "Extreme Networks",
    model: "ExtremeSwitching X590-24t-1q-2c",
    is_full_depth: true,
    front_image: true,
    rear_image: true,
    colour: CATEGORY_COLOURS.network,
    category: "network",
    interfaces: [
      { name: "Mgmt-port", type: "1000base-t", mgmt_only: true },
      ...ports(1, 24, "10gbase-t"),
      { name: "25", type: "40gbase-x-qsfpp" },
      ...ports(29, 29, "100gbase-x-qsfp28"),
      ...ports(33, 33, "100gbase-x-qsfp28"),
      consolePort(),
    ],
  },
  {
    slug: "extreme-networks-x620-16t",
    u_height: 1,
    manufacturer: "Extreme Networks",
    model: "ExtremeSwitching X620-16t",
    is_full_depth: true,
    front_image: true,
    rear_image: true,
    colour: CATEGORY_COLOURS.network,
    category: "network",
    interfaces: [
      { name: "Mgmt-port", type: "1000base-t", mgmt_only: true },
      ...ports(1, 16, "10gbase-t"),
      // Ports 13-16 are combination copper/SFP+ ports.
      { name: "SFP+ 13", type: "10gbase-x-sfpp" },
      { name: "SFP+ 14", type: "10gbase-x-sfpp" },
      { name: "SFP+ 15", type: "10gbase-x-sfpp" },
      { name: "SFP+ 16", type: "10gbase-x-sfpp" },
      consolePort(),
    ],
  },
  {
    slug: "extreme-networks-x690-48t-2q-4c",
    u_height: 1,
    manufacturer: "Extreme Networks",
    model: "ExtremeSwitching X690-48t-2q-4c",
    is_full_depth: true,
    front_image: true,
    rear_image: true,
    colour: CATEGORY_COLOURS.network,
    category: "network",
    interfaces: [
      { name: "Mgmt", type: "1000base-t", mgmt_only: true },
      ...ports(1, 48, "10gbase-t"),
      ...ports(49, 49, "40gbase-x-qsfpp"),
      ...ports(53, 53, "40gbase-x-qsfpp"),
      ...ports(57, 57, "100gbase-x-qsfp28"),
      ...ports(61, 61, "100gbase-x-qsfp28"),
      ...ports(65, 65, "100gbase-x-qsfp28"),
      ...ports(69, 69, "100gbase-x-qsfp28"),
      consolePort(),
    ],
  },
  {
    slug: "extreme-networks-x695-48y-8c",
    u_height: 1,
    manufacturer: "Extreme Networks",
    model: "ExtremeSwitching X695-48Y-8C",
    is_full_depth: true,
    front_image: true,
    rear_image: true,
    colour: CATEGORY_COLOURS.network,
    category: "network",
    interfaces: [
      { name: "Mgmt", type: "1000base-t", mgmt_only: true },
      ...ports(1, 48, "25gbase-x-sfp28"),
      ...ports(49, 51, "100gbase-x-qsfp28"),
      ...ports(55, 56, "100gbase-x-qsfp28"),
      ...ports(60, 62, "100gbase-x-qsfp28"),
      consolePort(),
    ],
  },
  {
    slug: "extreme-networks-4120-24mw-4y",
    u_height: 1,
    manufacturer: "Extreme Networks",
    model: "ExtremeSwitching 4120-24MW-4Y",
    is_full_depth: false,
    airflow: "front-to-rear",
    front_image: true,
    rear_image: true,
    colour: CATEGORY_COLOURS.network,
    category: "network",
    interfaces: [
      { name: "Mgmt", type: "1000base-t", mgmt_only: true },
      ...ports(1, 24, "2.5gbase-t", POE_BT),
      ...ports(25, 28, "25gbase-x-sfp28"),
      { name: "U1", type: "100gbase-x-qsfp28" },
      { name: "U2", type: "100gbase-x-qsfp28" },
      consolePort(),
      usbConsole(),
    ],
    power_ports: [c14Power("PSU1", 860)],
  },
  {
    slug: "extreme-networks-4220-24p-4x",
    u_height: 1,
    manufacturer: "Extreme Networks",
    model: "ExtremeSwitching 4220-24P-4X",
    is_full_depth: false,
    airflow: "left-to-right",
    front_image: true,
    rear_image: true,
    colour: CATEGORY_COLOURS.network,
    category: "network",
    interfaces: [
      { name: "Mgmt", type: "1000base-t", mgmt_only: true },
      ...ports(1, 24, "1000base-t", POE_AT),
      ...ports(25, 26, "10gbase-x-sfpp"),
      { name: "U1", type: "10gbase-x-sfpp" },
      { name: "U2", type: "10gbase-x-sfpp" },
      consolePort(),
      usbConsole(),
    ],
    power_ports: [c14Power("Power", 370)],
  },
  {
    slug: "extreme-networks-5120-24x-4y",
    u_height: 1,
    manufacturer: "Extreme Networks",
    model: "ExtremeSwitching 5120-24X-4Y",
    is_full_depth: true,
    front_image: true,
    rear_image: true,
    colour: CATEGORY_COLOURS.network,
    category: "network",
    interfaces: [
      { name: "Mgmt", type: "1000base-t", mgmt_only: true },
      ...ports(1, 24, "10gbase-x-sfpp"),
      ...ports(25, 26, "25gbase-x-sfp28"),
      { name: "U1", type: "25gbase-x-sfp28" },
      { name: "U2", type: "25gbase-x-sfp28" },
      consolePort(),
      usbConsole(),
    ],
  },
  {
    slug: "extreme-networks-5320-48p-8xe",
    u_height: 1,
    manufacturer: "Extreme Networks",
    model: "ExtremeSwitching 5320-48P-8XE",
    is_full_depth: false,
    airflow: "left-to-right",
    front_image: true,
    rear_image: true,
    colour: CATEGORY_COLOURS.network,
    category: "network",
    interfaces: [
      ...ports(1, 48, "1000base-t", POE_AT),
      ...ports(49, 56, "10gbase-x-sfpp"),
      consolePort(),
      usbConsole(),
    ],
    power_ports: [c14Power("C14", 924)],
  },
];
