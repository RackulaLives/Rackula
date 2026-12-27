import type { DeviceType } from "$lib/types";
import { CATEGORY_COLOURS } from "$lib/types/constants";

/** Allen & Heath rack hardware, sourced from manufacturer documentation. */
export const allenHeathDevices: DeviceType[] = [
  {
    slug: "allen-heath-sq-rack",
    u_height: 4,
    manufacturer: "Allen & Heath",
    model: "SQ-Rack",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "Digital mixer with factory rack ears.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/41228544565649-SQ-Rack-Fitting-Rack-Ears",
      },
    ],
  },
  {
    slug: "allen-heath-cq-20b",
    u_height: 4,
    manufacturer: "Allen & Heath",
    model: "CQ-20B",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "Requires the CQ20B-RK19 kit. The I/O panel faces out.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2023/10/AP12817_CQ20B_RackEarFittingNote_ISS1.pdf#page=1",
      },
    ],
  },
  {
    slug: "allen-heath-qu-sb",
    u_height: 4,
    manufacturer: "Allen & Heath",
    model: "Qu-SB",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "Requires the QU-SB-RK19 kit.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2023/06/Qu-Mixer-Reference-Guide-AP9372_10.pdf#page=87",
      },
    ],
  },
  {
    slug: "allen-heath-qu-pac",
    u_height: 4,
    manufacturer: "Allen & Heath",
    model: "Qu-Pac",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "Rack/desktop digital mixer.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/41402982389777-Qu-Pac-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-qu-5",
    u_height: 11,
    manufacturer: "Allen & Heath",
    model: "Qu-5",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes:
      "Requires the Qu-5 rack-ear kit. Allow access to the rear connectors.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2025/06/Qu-5_Qu-5D-Rack-Ear-Fitting-Guide.pdf#page=1",
      },
    ],
  },
  {
    slug: "allen-heath-qu-5d",
    u_height: 11,
    manufacturer: "Allen & Heath",
    model: "Qu-5D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes:
      "Dante model. Requires the Qu-5 rack-ear kit. Allow access to the rear connectors.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2025/06/Qu-5_Qu-5D-Rack-Ear-Fitting-Guide.pdf#page=1",
      },
    ],
  },
  {
    slug: "allen-heath-dm0",
    u_height: 4,
    manufacturer: "Allen & Heath",
    model: "DM0",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "dLive S Class MixRack. Chassis depth: 355 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40789319135121-DM0-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-dm32",
    u_height: 7,
    manufacturer: "Allen & Heath",
    model: "DM32",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "dLive S Class MixRack.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40720010325649-DM-MixRack-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-dm48",
    u_height: 8,
    manufacturer: "Allen & Heath",
    model: "DM48",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "dLive S Class MixRack.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40720010325649-DM-MixRack-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-dm64",
    u_height: 10,
    manufacturer: "Allen & Heath",
    model: "DM64",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "dLive S Class MixRack.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40720010325649-DM-MixRack-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-cdm32",
    u_height: 5,
    manufacturer: "Allen & Heath",
    model: "CDM32",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "dLive C Class MixRack. Chassis depth: 309 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40573243722641-CDM-MixRack-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-cdm48",
    u_height: 7,
    manufacturer: "Allen & Heath",
    model: "CDM48",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "dLive C Class MixRack. Chassis depth: 309 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40573243722641-CDM-MixRack-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-cdm64",
    u_height: 8,
    manufacturer: "Allen & Heath",
    model: "CDM64",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "dLive C Class MixRack. Chassis depth: 309 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40573243722641-CDM-MixRack-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-gx4816",
    u_height: 5,
    manufacturer: "Allen & Heath",
    model: "GX4816",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "48-in, 16-out GX expander.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40425087154705-GX4816-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-dx32",
    u_height: 4,
    manufacturer: "Allen & Heath",
    model: "DX32",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "Modular DX expander.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2023/06/AP10242_6-DX32-Getting-Started-Guide-Issue-6.pdf#page=5",
      },
    ],
  },
  {
    slug: "allen-heath-dx168-r",
    u_height: 2,
    manufacturer: "Allen & Heath",
    model: "DX168-R",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    airflow: "passive",
    notes: "DX expander with integral rack mounting.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2026/12/DX168-R_TechnicalDatasheet_Iss1.pdf",
      },
      {
        label: "Product page",
        url: "https://www.allen-heath.com/hardware/everything-i-o/dx168-r/",
      },
    ],
  },
  {
    slug: "allen-heath-dx012",
    u_height: 1,
    manufacturer: "Allen & Heath",
    model: "DX012",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "DX output expander.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40427104995857-DX012-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-dx88-p",
    u_height: 1,
    manufacturer: "Allen & Heath",
    model: "DX88-P",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    slot_width: 1,
    notes: "Rack mounting uses the optional kit.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40220128010001-DX88-P-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-dx-hub",
    u_height: 1,
    manufacturer: "Allen & Heath",
    model: "DX Hub",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    slot_width: 1,
    notes: "Up to two units fit in 1U with the optional FULLU-RK19X kit.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40250077208721-DX-Hub-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-ar2412",
    u_height: 3,
    manufacturer: "Allen & Heath",
    model: "AR2412",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "24-in, 12-out dSnake expander.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40221439994385-AR2412-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-ar84",
    u_height: 1,
    manufacturer: "Allen & Heath",
    model: "AR84",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "8-in, 4-out dSnake expander.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2023/06/AR84-Technical-Datasheet.pdf",
      },
    ],
  },
  {
    slug: "allen-heath-me-u",
    u_height: 2,
    manufacturer: "Allen & Heath",
    model: "ME-U",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "Personal monitoring hub. Chassis depth: 253 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2023/06/ME-U-Datasheet-WEB.pdf",
      },
    ],
  },
  {
    slug: "allen-heath-ahm-16",
    u_height: 1,
    manufacturer: "Allen & Heath",
    model: "AHM-16",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "Audio matrix processor.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40079793424273-AHM-32-AHM-16-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-ahm-32",
    u_height: 1,
    manufacturer: "Allen & Heath",
    model: "AHM-32",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "Audio matrix processor.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40079793424273-AHM-32-AHM-16-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-ahm-64",
    u_height: 2,
    manufacturer: "Allen & Heath",
    model: "AHM-64",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "Audio matrix processor.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40139119606417-AHM-64-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-dm0u",
    u_height: 4,
    manufacturer: "Allen & Heath",
    model: "DM0U",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "dLive S Class MixRack with RackUltra FX. Chassis depth: 355 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2025/03/DM0U-Datasheet.pdf",
      },
    ],
  },
  {
    slug: "allen-heath-dm32u",
    u_height: 7,
    manufacturer: "Allen & Heath",
    model: "DM32U",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "dLive S Class MixRack with RackUltra FX.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40720010325649-DM-MixRack-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-dm48u",
    u_height: 8,
    manufacturer: "Allen & Heath",
    model: "DM48U",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "dLive S Class MixRack with RackUltra FX.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40720010325649-DM-MixRack-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-dm64u",
    u_height: 10,
    manufacturer: "Allen & Heath",
    model: "DM64U",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "dLive S Class MixRack with RackUltra FX.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/40720010325649-DM-MixRack-Getting-Started-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-cdm32u",
    u_height: 5,
    manufacturer: "Allen & Heath",
    model: "CDM32U",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "dLive C Class MixRack with RackUltra FX. Chassis depth: 309 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2025/04/AP10643_4-dLive-C-MixRack-Getting-Started-Guide-Issue-4.pdf",
      },
    ],
  },
  {
    slug: "allen-heath-cdm48u",
    u_height: 7,
    manufacturer: "Allen & Heath",
    model: "CDM48U",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "dLive C Class MixRack with RackUltra FX. Chassis depth: 309 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2025/04/AP10643_4-dLive-C-MixRack-Getting-Started-Guide-Issue-4.pdf",
      },
    ],
  },
  {
    slug: "allen-heath-cdm64u",
    u_height: 8,
    manufacturer: "Allen & Heath",
    model: "CDM64U",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "dLive C Class MixRack with RackUltra FX. Chassis depth: 309 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2025/04/AP10643_4-dLive-C-MixRack-Getting-Started-Guide-Issue-4.pdf",
      },
    ],
  },
  {
    slug: "allen-heath-dx84",
    u_height: 1,
    manufacturer: "Allen & Heath",
    model: "DX84",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "8-in, 4-out DX expander.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://support.allen-heath.com/hc/en-gb/articles/48830893970193-DX-GX-System-Guide",
      },
    ],
  },
  {
    slug: "allen-heath-ab168",
    u_height: 4,
    manufacturer: "Allen & Heath",
    model: "AB168",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "Portable dSnake stagebox. Requires the AB168-RK19 kit.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2025/06/AP9589_3-AB168-Rack-ear-fitting-guide.pdf#page=2",
      },
      {
        label: "Product page",
        url: "https://www.allen-heath.com/hardware/everything-i-o/ab168/",
      },
    ],
  },
  {
    slug: "allen-heath-dx168",
    u_height: 4,
    manufacturer: "Allen & Heath",
    model: "DX168",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "Portable DX stagebox. Requires the AB168-RK19 kit.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2023/06/DX168-Datasheet.pdf#page=2",
      },
      {
        label: "Product page",
        url: "https://www.allen-heath.com/hardware/everything-i-o/dx168/",
      },
    ],
  },
  {
    slug: "allen-heath-dt168",
    u_height: 4,
    manufacturer: "Allen & Heath",
    model: "DT168",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "Portable Dante stagebox. Requires the AB168-RK19 kit.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/hardware/everything-i-o/dt168/",
      },
    ],
  },
  {
    slug: "allen-heath-sq-5",
    u_height: 12,
    manufacturer: "Allen & Heath",
    model: "SQ-5",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    notes: "Requires the SQ-5-RK19 kit.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.allen-heath.com/content/uploads/2025/06/SQ-5-RK19_fitting_note_AP11178_2.pdf#page=1",
      },
      {
        label: "Product page",
        url: "https://www.allen-heath.com/hardware/sq/sq-5/",
      },
    ],
  },
];
