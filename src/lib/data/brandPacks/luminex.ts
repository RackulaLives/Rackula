import type { DeviceType } from "$lib/types";
import { CATEGORY_COLOURS } from "$lib/types/constants";

/** Luminex rack hardware, sourced from manufacturer documentation. */
export const luminexDevices: DeviceType[] = [
  {
    slug: "luminex-gigacore-10i",
    u_height: 1,
    manufacturer: "Luminex",
    model: "GigaCore 10i",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: false,
    slot_width: 1,
    notes: "Single or dual rack mounting. Chassis depth: 296.4 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/gigacore/gigacore-10i/",
      },
    ],
  },
  {
    slug: "luminex-gigacore-10t",
    u_height: 1,
    manufacturer: "Luminex",
    model: "GigaCore 10t",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: true,
    slot_width: 1,
    notes: "Single or dual rack mounting. Chassis depth: 330 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/gigacore/gigacore-10t/",
      },
    ],
  },
  {
    slug: "luminex-gigacore-14r",
    u_height: 1,
    manufacturer: "Luminex",
    model: "GigaCore 14R",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: false,
    notes:
      "Discontinued model. Chassis depth: 204.3 mm. Overall width: 482 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/wp-content/uploads/doccenter/GigaCore_14R_User_Manual-rev-2.8.7.pdf#page=28",
      },
    ],
  },
  {
    slug: "luminex-gigacore-16i",
    u_height: 1,
    manufacturer: "Luminex",
    model: "GigaCore 16i",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: false,
    slot_width: 1,
    notes: "Single or dual rack mounting. Chassis depth: 296.4 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/gigacore/gigacore-16i/",
      },
    ],
  },
  {
    slug: "luminex-gigacore-16t",
    u_height: 1,
    manufacturer: "Luminex",
    model: "GigaCore 16t",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: false,
    notes: "Chassis depth: 204.1 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/gigacore/gigacore-16t/",
      },
    ],
  },
  {
    slug: "luminex-gigacore-16tf",
    u_height: 1,
    manufacturer: "Luminex",
    model: "GigaCore 16tf",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: false,
    notes: "Chassis depth: 237.6 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/wp-content/uploads/doccenter/User-Manual_GigaCore-16tf_rev-1.1.pdf#page=32",
      },
      {
        label: "Product page",
        url: "https://www.luminex.be/products/gigacore/gigacore-16tf/",
      },
    ],
  },
  {
    slug: "luminex-gigacore-18t",
    u_height: 1,
    manufacturer: "Luminex",
    model: "GigaCore 18t",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: false,
    notes: "Chassis depth: 204.1 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/gigacore/gigacore-18t/",
      },
    ],
  },
  {
    slug: "luminex-gigacore-20t",
    u_height: 1,
    manufacturer: "Luminex",
    model: "GigaCore 20t",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: false,
    notes: "Chassis depth: 204.1 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/gigacore/gigacore-20t/",
      },
    ],
  },
  {
    slug: "luminex-gigacore-26i",
    u_height: 1,
    manufacturer: "Luminex",
    model: "GigaCore 26i",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: false,
    notes:
      "Discontinued model. Chassis depth: 270.31 mm. Overall width: 482 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/wp-content/uploads/doccenter/User-Manual_GigaCore-26i_rev-2.8.8.pdf#page=38",
      },
    ],
  },
  {
    slug: "luminex-gigacore-30i-1gb",
    u_height: 1,
    manufacturer: "Luminex",
    model: "GigaCore 30i (1Gb)",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: true,
    notes: "1 Gb uplink version. Chassis depth: 309 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/gigacore/gigacore-30i/",
      },
      {
        label: "Product page",
        url: "https://www.luminex.be/product/gigacore-30i-1gb/",
      },
    ],
  },
  {
    slug: "luminex-gigacore-30i-10gb",
    u_height: 1,
    manufacturer: "Luminex",
    model: "GigaCore 30i (10Gb)",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: true,
    notes: "10 Gb uplink version. Chassis depth: 309 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/gigacore/gigacore-30i/",
      },
      {
        label: "Product page",
        url: "https://www.luminex.be/product/gigacore-30i-10gb/",
      },
    ],
  },
  {
    slug: "luminex-gigacore-o26-i",
    u_height: 1,
    manufacturer: "Luminex",
    model: "GigaCore O26-I",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: false,
    notes: "Chassis depth: 249.6 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/gigacore/gigacore-O26-I/",
      },
    ],
  },
  {
    slug: "luminex-gigacore-s30-i",
    u_height: 1,
    manufacturer: "Luminex",
    model: "GigaCore S30-I",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: false,
    notes: "Chassis depth: 249.6 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/wp-content/uploads/2026/02/Prelimary_Product-specification-sheet-GigaCore-S30-I-v1.0.0.pdf#page=3",
      },
      {
        label: "Product page",
        url: "https://www.luminex.be/product/gigacore-s30-i/",
      },
    ],
  },
  {
    slug: "luminex-rpsu-5580",
    u_height: 1,
    manufacturer: "Luminex",
    model: "RPSU 5580",
    category: "power",
    colour: CATEGORY_COLOURS["power"],
    is_full_depth: false,
    slot_width: 1,
    notes:
      "Fits next to a compatible half-width GigaCore model. Chassis depth: 296.4 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/gigacore/rpsu-5580/",
      },
    ],
  },
  {
    slug: "luminex-lumicore",
    u_height: 1,
    manufacturer: "Luminex",
    model: "LumiCore",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "Chassis depth: 175.3 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/wp-content/uploads/2022/10/Product-specification-sheet-LumiCore-v1.0.1.pdf",
      },
      {
        label: "Product page",
        url: "https://www.luminex.be/products/lumicore/",
      },
    ],
  },
  {
    slug: "luminex-luminode-4",
    u_height: 1,
    manufacturer: "Luminex",
    model: "LumiNode 4",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "Chassis depth: 175.3 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/wp-content/uploads/doccenter/Product-specification-sheet-LumiNode-4-v1.0.6.pdf",
      },
      {
        label: "Product page",
        url: "https://www.luminex.be/products/luminode/luminode-4/",
      },
    ],
  },
  {
    slug: "luminex-luminode-12",
    u_height: 1,
    manufacturer: "Luminex",
    model: "LumiNode 12",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "Chassis depth: 150 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/luminode/luminode-12/",
      },
    ],
  },
  {
    slug: "luminex-luminode-12-rj45",
    u_height: 1,
    manufacturer: "Luminex",
    model: "LumiNode 12 RJ45",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "Chassis depth: 175.3 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/luminode/luminode-12-rj45/",
      },
    ],
  },
  {
    slug: "luminex-lumisplit-1-6",
    u_height: 1,
    manufacturer: "Luminex",
    model: "LumiSplit 1.6",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "Chassis depth: 210 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/lumisplit/lumisplit-1-6/",
      },
    ],
  },
  {
    slug: "luminex-lumisplit-2-10",
    u_height: 1,
    manufacturer: "Luminex",
    model: "LumiSplit 2.10",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "Chassis depth: 204.85 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/lumisplit/lumisplit-2-10/",
      },
    ],
  },
  {
    slug: "luminex-lumisplit-2-10-ethercon",
    u_height: 1,
    manufacturer: "Luminex",
    model: "LumiSplit 2.10 (EtherCON)",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "Chassis depth: 204.85 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.luminex.be/products/lumisplit/lumisplit-2-10-ethercon/",
      },
    ],
  },
];
