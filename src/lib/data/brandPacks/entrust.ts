/**
 * Entrust Brand Pack
 * Pre-defined device types for Entrust nShield hardware security modules
 * Sources: Entrust nShield 5c and nShield 5c 10G Quick Start Guides
 * (nshielddocs.entrust.com) and the nShield Hardware Install and Setup Guide
 */

import type { DeviceType, InterfaceTemplate, PowerPort } from "$lib/types";
import { CATEGORY_COLOURS } from "$lib/types/constants";

function dualPsus(): PowerPort[] {
  return [
    { name: "PS1", type: "iec-60320-c14" },
    { name: "PS2", type: "iec-60320-c14" },
  ];
}

const serialConsole: InterfaceTemplate = {
  name: "Console",
  type: "console",
  direction: "bidirectional",
  position: "rear",
};

export const entrustDevices: DeviceType[] = [
  {
    slug: "entrust-nshield-5c",
    u_height: 1,
    manufacturer: "Entrust",
    model: "nShield 5c",
    is_full_depth: true,
    airflow: "front-to-rear",
    colour: CATEGORY_COLOURS.network,
    category: "network",
    front_image: true,
    rear_image: true,
    interfaces: [
      {
        name: "USB console",
        type: "usb-a",
        direction: "bidirectional",
        position: "front",
      },
      serialConsole,
      {
        name: "ETH1",
        type: "1000base-t",
        direction: "bidirectional",
        position: "rear",
      },
      {
        name: "ETH2",
        type: "1000base-t",
        direction: "bidirectional",
        position: "rear",
      },
    ],
    power_ports: dualPsus(),
  },
  {
    slug: "entrust-nshield-5c-10g",
    u_height: 1,
    manufacturer: "Entrust",
    model: "nShield 5c 10G",
    is_full_depth: true,
    airflow: "front-to-rear",
    colour: CATEGORY_COLOURS.network,
    category: "network",
    front_image: true,
    rear_image: true,
    // Four SFP+ 10G ports: eno1/eno2 are management interfaces (combined
    // traffic in the default single-port profile), eno3/eno4 are data-only.
    interfaces: [
      serialConsole,
      {
        name: "eno1",
        type: "10gbase-x-sfpp",
        direction: "bidirectional",
        position: "rear",
      },
      {
        name: "eno2",
        type: "10gbase-x-sfpp",
        direction: "bidirectional",
        position: "rear",
      },
      {
        name: "eno3",
        type: "10gbase-x-sfpp",
        direction: "bidirectional",
        position: "rear",
      },
      {
        name: "eno4",
        type: "10gbase-x-sfpp",
        direction: "bidirectional",
        position: "rear",
      },
    ],
    power_ports: dualPsus(),
  },
];
