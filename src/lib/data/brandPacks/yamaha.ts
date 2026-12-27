import type { DeviceType } from "$lib/types";
import { CATEGORY_COLOURS } from "$lib/types/constants";

/** Yamaha rack hardware, sourced from manufacturer documentation. */
export const yamahaDevices: DeviceType[] = [
  {
    slug: "yamaha-rio3224-d3",
    u_height: 5,
    manufacturer: "Yamaha",
    model: "Rio3224-D3",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Dante I/O rack. Chassis depth: 370 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://europe.yamaha.com/en/business/audio/products/interfaces/r-series-adda-3/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-rio1608-d3",
    u_height: 3,
    manufacturer: "Yamaha",
    model: "Rio1608-D3",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Dante I/O rack. Chassis depth: 370 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://europe.yamaha.com/en/business/audio/products/interfaces/r-series-adda-3/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-rio3224-d2",
    u_height: 5,
    manufacturer: "Yamaha",
    model: "Rio3224-D2",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Dante I/O rack. Chassis depth: 368 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/interfaces/r-series-adda-2/index.html",
      },
    ],
  },
  {
    slug: "yamaha-rio1608-d2",
    u_height: 3,
    manufacturer: "Yamaha",
    model: "Rio1608-D2",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Dante I/O rack. Chassis depth: 368 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/interfaces/r-series-adda-2/index.html",
      },
    ],
  },
  {
    slug: "yamaha-tio1608-d2",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "Tio1608-D2",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Dante I/O rack. Chassis depth: 364 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://europe.yamaha.com/en/audio/portable-pa/products/accessories/tio1608-d2/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-ri8-d",
    u_height: 1,
    manufacturer: "Yamaha",
    model: "Ri8-D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Dante input rack. Chassis depth: 362 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://data.yamaha.com/download/files/2109215#page=23",
      },
    ],
  },
  {
    slug: "yamaha-ro8-d",
    u_height: 1,
    manufacturer: "Yamaha",
    model: "Ro8-D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Dante output rack. Chassis depth: 362 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://data.yamaha.com/download/files/2109215#page=23",
      },
    ],
  },
  {
    slug: "yamaha-rsio64-d",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "RSio64-D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Dante and Mini-YGDAI conversion rack. Chassis depth: 365 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/products/proaudio/interfaces/rsio64-d/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-rmio64-d",
    u_height: 1,
    manufacturer: "Yamaha",
    model: "RMio64-D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Dante and MADI interface. Chassis depth: 374 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://data.yamaha.com/files/download/other_assets/2/332662/rmio64d_en_om_e1.pdf#page=21",
      },
    ],
  },
  {
    slug: "yamaha-dme7",
    u_height: 3,
    manufacturer: "Yamaha",
    model: "DME7",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Open-architecture signal processor. Chassis depth: 363 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://manual.yamaha.com/pa/processor/dme7/en/16_appendix_en.html",
      },
      {
        label: "Product page",
        url: "https://usa.yamaha.com/business/audio/products/processors/dme7/index.html",
      },
    ],
  },
  {
    slug: "yamaha-mmp1",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "MMP1",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Studio monitor management processor. Chassis depth: 368 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/processors/mmp1/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-mrx7-d",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "MRX7-D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Open-architecture signal processor. Chassis depth: 366 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://europe.yamaha.com/files/download/brochure/6/818896/MRX7-D_Brochure_en.pdf#page=1",
      },
    ],
  },
  {
    slug: "yamaha-mtx3",
    u_height: 1,
    manufacturer: "Yamaha",
    model: "MTX3",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Matrix processor. Chassis depth: 362 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/processors/mtx/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-mtx5-d",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "MTX5-D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Matrix processor with Dante. Chassis depth: 351 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/processors/mtx/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-exi8",
    u_height: 1,
    manufacturer: "Yamaha",
    model: "EXi8",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "MTX series input expander. Chassis depth: 351 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/processors/mtx/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-exo8",
    u_height: 1,
    manufacturer: "Yamaha",
    model: "EXo8",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "MTX series output expander. Chassis depth: 351 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/processors/mtx/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-px3",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "PX3",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Power amplifier. Chassis depth: 388 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://data.yamaha.com/files/download/other_assets/6/792726/px10_en_ts_c0.pdf#page=1",
      },
    ],
  },
  {
    slug: "yamaha-px5",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "PX5",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Power amplifier. Chassis depth: 388 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://data.yamaha.com/files/download/other_assets/6/792726/px10_en_ts_c0.pdf#page=1",
      },
    ],
  },
  {
    slug: "yamaha-px8",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "PX8",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Power amplifier. Chassis depth: 388 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://data.yamaha.com/files/download/other_assets/6/792726/px10_en_ts_c0.pdf#page=1",
      },
    ],
  },
  {
    slug: "yamaha-px10",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "PX10",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Power amplifier. Chassis depth: 388 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://data.yamaha.com/files/download/other_assets/6/792726/px10_en_ts_c0.pdf#page=1",
      },
    ],
  },
  {
    slug: "yamaha-ma2120",
    u_height: 1,
    manufacturer: "Yamaha",
    model: "MA2120",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes:
      "Mixer amplifier. Follow the manufacturer's installation clearance requirements. Chassis depth: 379 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/power-amplifiers/ma-pa/",
      },
    ],
  },
  {
    slug: "yamaha-pa2120",
    u_height: 1,
    manufacturer: "Yamaha",
    model: "PA2120",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes:
      "Power amplifier. Follow the manufacturer's installation clearance requirements. Chassis depth: 379 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/power-amplifiers/ma-pa/",
      },
    ],
  },
  {
    slug: "yamaha-swp2-10smf",
    u_height: 1,
    manufacturer: "Yamaha",
    model: "SWP2-10SMF",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: true,
    notes: "Dante network switch, single-mode fiber. Chassis depth: 362 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/network-devices/swp2/",
      },
    ],
  },
  {
    slug: "yamaha-swp2-10mmf",
    u_height: 1,
    manufacturer: "Yamaha",
    model: "SWP2-10MMF",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: true,
    notes: "Dante network switch, multimode fiber. Chassis depth: 362 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/network-devices/swp2/",
      },
    ],
  },
  {
    slug: "yamaha-dm3",
    u_height: 11,
    manufacturer: "Yamaha",
    model: "DM3",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes:
      "Requires optional RK-DM3 rack rails. Yamaha recommends reserving 13U for access to the rear connectors.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://faq.yamaha.com/my/s/article/000027724",
      },
    ],
  },
  {
    slug: "yamaha-dm3-standard",
    u_height: 11,
    manufacturer: "Yamaha",
    model: "DM3 Standard",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes:
      "Requires optional RK-DM3 rack rails. Yamaha recommends reserving 13U for access to the rear connectors.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://faq.yamaha.com/my/s/article/000027724",
      },
    ],
  },
  {
    slug: "yamaha-dsp-rx-ex",
    u_height: 5,
    manufacturer: "Yamaha",
    model: "DSP-RX-EX",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "RIVAGE PM DSP engine. Chassis depth: 491 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://europe.yamaha.com/en/business/audio/products/mixers/rivage-pm/components.html",
      },
    ],
  },
  {
    slug: "yamaha-dsp-rx",
    u_height: 5,
    manufacturer: "Yamaha",
    model: "DSP-RX",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "RIVAGE PM DSP engine. Chassis depth: 491 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://europe.yamaha.com/en/business/audio/products/mixers/rivage-pm/components.html",
      },
    ],
  },
  {
    slug: "yamaha-dsp-r10",
    u_height: 5,
    manufacturer: "Yamaha",
    model: "DSP-R10",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "RIVAGE PM DSP engine. Chassis depth: 490.8 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://europe.yamaha.com/en/business/audio/products/mixers/rivage-pm/components.html",
      },
    ],
  },
  {
    slug: "yamaha-rpio622",
    u_height: 10,
    manufacturer: "Yamaha",
    model: "RPio622",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "RIVAGE PM modular I/O rack. Chassis depth: 489.7 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://europe.yamaha.com/en/business/audio/products/mixers/rivage-pm/components.html",
      },
    ],
  },
  {
    slug: "yamaha-rpio222",
    u_height: 5,
    manufacturer: "Yamaha",
    model: "RPio222",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "RIVAGE PM modular I/O rack. Chassis depth: 491 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://europe.yamaha.com/en/business/audio/products/mixers/rivage-pm/components.html",
      },
    ],
  },
  {
    slug: "yamaha-swp1-16mmf",
    u_height: 1,
    manufacturer: "Yamaha",
    model: "SWP1-16MMF",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: true,
    notes: "Dante network switch. Chassis depth: 362 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://europe.yamaha.com/en/business/audio/products/mixers/rivage-pm/components.html",
      },
    ],
  },
  {
    slug: "yamaha-swp1-8mmf",
    u_height: 1,
    manufacturer: "Yamaha",
    model: "SWP1-8MMF",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: true,
    notes: "Dante network switch. Chassis depth: 362 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://europe.yamaha.com/en/business/audio/products/mixers/rivage-pm/components.html",
      },
    ],
  },
  {
    slug: "yamaha-swp1-8",
    u_height: 1,
    manufacturer: "Yamaha",
    model: "SWP1-8",
    category: "network",
    colour: CATEGORY_COLOURS["network"],
    is_full_depth: true,
    notes: "Dante network switch. Chassis depth: 362 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://europe.yamaha.com/en/business/audio/products/mixers/rivage-pm/components.html",
      },
    ],
  },
  {
    slug: "yamaha-pc412-d",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "PC412-D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Touring power amplifier. Chassis depth: 528 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://jp.yamaha.com/products/proaudio/power_amps/pc-d_di/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-pc406-d",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "PC406-D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Touring power amplifier. Chassis depth: 528 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://jp.yamaha.com/products/proaudio/power_amps/pc-d_di/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-pc412-di",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "PC412-DI",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Installation power amplifier. Chassis depth: 528 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://jp.yamaha.com/products/proaudio/power_amps/pc-d_di/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-pc406-di",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "PC406-DI",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Installation power amplifier. Chassis depth: 528 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://jp.yamaha.com/products/proaudio/power_amps/pc-d_di/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-xmv4140",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "XMV4140",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Installation power amplifier. Chassis depth: 422 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/power-amplifiers/xmv/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-xmv4140-d",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "XMV4140-D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Installation power amplifier with Dante. Chassis depth: 422 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/power-amplifiers/xmv/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-xmv4280",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "XMV4280",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Installation power amplifier. Chassis depth: 422 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/power-amplifiers/xmv/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-xmv4280-d",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "XMV4280-D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Installation power amplifier with Dante. Chassis depth: 422 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/power-amplifiers/xmv/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-xmv8140",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "XMV8140",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Installation power amplifier. Chassis depth: 422 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/power-amplifiers/xmv/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-xmv8140-d",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "XMV8140-D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Installation power amplifier with Dante. Chassis depth: 422 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/power-amplifiers/xmv/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-xmv8280",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "XMV8280",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Installation power amplifier. Chassis depth: 422 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/power-amplifiers/xmv/specs.html",
      },
    ],
  },
  {
    slug: "yamaha-xmv8280-d",
    u_height: 2,
    manufacturer: "Yamaha",
    model: "XMV8280-D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Installation power amplifier with Dante. Chassis depth: 422 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://usa.yamaha.com/business/audio/products/power-amplifiers/xmv/specs.html",
      },
    ],
  },
];
