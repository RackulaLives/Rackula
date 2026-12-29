import type { DeviceType } from "$lib/types";
import { CATEGORY_COLOURS } from "$lib/types/constants";

/** Shure rack hardware, sourced from manufacturer documentation. */
export const shureDevices: DeviceType[] = [
  {
    slug: "shure-axient-digital-ad4d",
    u_height: 1,
    manufacturer: "Shure",
    model: "AD4D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Axient Digital dual receiver. Chassis depth: 333 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/AD4D",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/axient_digital/ad4d",
      },
    ],
  },
  {
    slug: "shure-axient-digital-ad4q",
    u_height: 1,
    manufacturer: "Shure",
    model: "AD4Q",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Axient Digital quad receiver. Chassis depth: 333 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/AD4Q",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/axient_digital/ad4q",
      },
    ],
  },
  {
    slug: "shure-anx4",
    u_height: 1,
    manufacturer: "Shure",
    model: "ANX4",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes:
      "Scalable receiver for Axient Digital and ULX-D. Chassis depth: 286 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ANX4",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/anx/anx4",
      },
    ],
  },
  {
    slug: "shure-axient-digital-psm-adtd",
    u_height: 1,
    manufacturer: "Shure",
    model: "ADTD",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Axient Digital PSM dual transmitter. Chassis depth: 385 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ADPSM",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/in-ear-monitoring/adpsm/adtd",
      },
    ],
  },
  {
    slug: "shure-axient-digital-psm-adtq",
    u_height: 1,
    manufacturer: "Shure",
    model: "ADTQ",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Axient Digital PSM quad transmitter. Chassis depth: 385 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ADPSM",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/in-ear-monitoring/adpsm/adtq",
      },
    ],
  },
  {
    slug: "shure-axient-digital-psm-ad8c",
    u_height: 1,
    manufacturer: "Shure",
    model: "AD8C",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Axient Digital PSM antenna combiner. Chassis depth: 385 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ADPSM",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/accessories/ad8c",
      },
    ],
  },
  {
    slug: "shure-axient-digital-psm-ad8cdc",
    u_height: 1,
    manufacturer: "Shure",
    model: "AD8CDC",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes:
      "Axient Digital PSM antenna combiner with redundant DC input. Chassis depth: 385 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ADPSM",
      },
    ],
  },
  {
    slug: "shure-axient-digital-ad600",
    u_height: 1,
    manufacturer: "Shure",
    model: "AD600",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "Axient Digital Spectrum Manager. Chassis depth: 285.7 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/AD600",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/accessories/ad600",
      },
    ],
  },
  {
    slug: "shure-axient-axt630",
    u_height: 1,
    manufacturer: "Shure",
    model: "AXT630",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Axient antenna distribution system. Chassis depth: 366 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/AXT630",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/accessories/axt630",
      },
    ],
  },
  {
    slug: "shure-psm1000-p10t",
    u_height: 1,
    manufacturer: "Shure",
    model: "P10T",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes:
      "PSM 1000 dual transmitter. Discontinued in Germany, included for existing racks. Chassis depth: 343 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/PSM1000",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/de-DE/produkte/in-ear-monitoring/psm1000/p10t",
      },
    ],
  },
  {
    slug: "shure-psm900-p9t",
    u_height: 1,
    manufacturer: "Shure",
    model: "P9T",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "PSM 900 half-width transmitter. Chassis depth: 177 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/PSM900",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/in-ear-monitoring/psm900/p9t",
      },
    ],
  },
  {
    slug: "shure-psm300-p3t",
    u_height: 1,
    manufacturer: "Shure",
    model: "P3T",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "PSM 300 half-width transmitter. Chassis depth: 172 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/PSM300",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/in-ear-monitoring/psm300/p3t",
      },
    ],
  },
  {
    slug: "shure-pa421b",
    u_height: 1,
    manufacturer: "Shure",
    model: "PA421B",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Four-input IEM antenna combiner. Chassis depth: 365 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/PA421B-PA821B",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/accessories/pa421b",
      },
    ],
  },
  {
    slug: "shure-pa821b",
    u_height: 1,
    manufacturer: "Shure",
    model: "PA821B",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Eight-input IEM antenna combiner. Chassis depth: 365 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/PA421B-PA821B",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/accessories/pa821b",
      },
    ],
  },
  {
    slug: "shure-ua844-plus",
    u_height: 1,
    manufacturer: "Shure",
    model: "UA844+",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "Antenna distribution system. Chassis depth: 172 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/UA844",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/accessories/ua844p",
      },
    ],
  },
  {
    slug: "shure-ua845uwb",
    u_height: 1,
    manufacturer: "Shure",
    model: "UA845UWB",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "Antenna distribution system. Chassis depth: 295.3 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/UA845UWB",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/accessories/ua845uwb",
      },
    ],
  },
  {
    slug: "shure-sbrc",
    u_height: 1,
    manufacturer: "Shure",
    model: "SBRC",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Modular battery rack charger. Chassis depth: 366 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/SBRC",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/accessories/sbrc",
      },
    ],
  },
  {
    slug: "shure-ulx-d-ulxd4",
    u_height: 1,
    manufacturer: "Shure",
    model: "ULXD4",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "ULX-D half-width receiver. Chassis depth: 171 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ULXD",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/ulx-d_digital_wireless/ulxd4",
      },
    ],
  },
  {
    slug: "shure-ulx-d-ulxd4d",
    u_height: 1,
    manufacturer: "Shure",
    model: "ULXD4D",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "ULX-D dual receiver. Chassis depth: 274 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ULXD-DQ",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/ulx-d_digital_wireless/ulxd4d",
      },
    ],
  },
  {
    slug: "shure-ulx-d-ulxd4q",
    u_height: 1,
    manufacturer: "Shure",
    model: "ULXD4Q",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "ULX-D quad receiver. Chassis depth: 274 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ULXD-DQ",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/ulx-d_digital_wireless/ulxd4q",
      },
    ],
  },
  {
    slug: "shure-ulx-d-ulxd4-gv",
    u_height: 1,
    manufacturer: "Shure",
    model: "ULXD4-GV",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes:
      "ULX-D half-width receiver, government version. Chassis depth: 171 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ULXD",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/ulx-d_digital_wireless/ulxd4gv",
      },
    ],
  },
  {
    slug: "shure-ulx-d-ulxd4d-gv",
    u_height: 1,
    manufacturer: "Shure",
    model: "ULXD4D-GV",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "ULX-D dual receiver, government version. Chassis depth: 274 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ULXD-DQ",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/ulx-d_digital_wireless/ulxd4dgv",
      },
    ],
  },
  {
    slug: "shure-ulx-d-ulxd4q-gv",
    u_height: 1,
    manufacturer: "Shure",
    model: "ULXD4Q-GV",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "ULX-D quad receiver, government version. Chassis depth: 274 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ULXD-DQ",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/ulx-d_digital_wireless/ulxd4qgv",
      },
    ],
  },
  {
    slug: "shure-slx-d-slxd4-plus",
    u_height: 1,
    manufacturer: "Shure",
    model: "SLXD4+",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "SLX-D+ half-width single receiver. Chassis depth: 152 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/SLXD4plus",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/slxd-plus/slxd4plus",
      },
    ],
  },
  {
    slug: "shure-slx-d-slxd4d-plus",
    u_height: 1,
    manufacturer: "Shure",
    model: "SLXD4D+",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "SLX-D+ half-width dual receiver. Chassis depth: 152 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/SLXD4plus",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/slxd-plus/slxd4dplus",
      },
    ],
  },
  {
    slug: "shure-slx-d-slxd4q-plus",
    u_height: 1,
    manufacturer: "Shure",
    model: "SLXD4Q+",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "SLX-D+ quad receiver. Chassis depth: 152 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/SLXD4Qplus",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/slxd-plus/slxd4qplus",
      },
    ],
  },
  {
    slug: "shure-slx-d-slxd4qdan-plus",
    u_height: 1,
    manufacturer: "Shure",
    model: "SLXD4QDAN+",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "SLX-D+ quad receiver with Dante. Chassis depth: 152 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/SLXD4Qplus",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/slxd-plus/slxd4q-dan-plus",
      },
    ],
  },
  {
    slug: "shure-qlx-d-qlxd4",
    u_height: 1,
    manufacturer: "Shure",
    model: "QLXD4",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "QLX-D half-width receiver. Chassis depth: 151 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/QLXD",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/qlx-d_digital_wireless/qlxd4",
      },
    ],
  },
  {
    slug: "shure-glx-d-glxd4r-plus",
    u_height: 1,
    manufacturer: "Shure",
    model: "GLXD4R+",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "GLX-D+ half-width rack receiver. Chassis depth: 162.97 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/GLXD4RPLUS",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/glx-d_plus/glxd4rp",
      },
    ],
  },
  {
    slug: "shure-scm262",
    u_height: 1,
    manufacturer: "Shure",
    model: "SCM262",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "Stereo microphone mixer. Chassis depth: 162 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/SCM262",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/mixers/scm262",
      },
    ],
  },
  {
    slug: "shure-scm268",
    u_height: 1,
    manufacturer: "Shure",
    model: "SCM268",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "Four-channel microphone mixer. Chassis depth: 162 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/SCM268",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/mixers/scm268",
      },
    ],
  },
  {
    slug: "shure-scm410",
    u_height: 1,
    manufacturer: "Shure",
    model: "SCM410",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "Four-channel automatic mixer. Chassis depth: 267 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/SCM410",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/mixers/scm410",
      },
    ],
  },
  {
    slug: "shure-scm800",
    u_height: 1,
    manufacturer: "Shure",
    model: "SCM800",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Eight-channel microphone mixer. Chassis depth: 317 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/SCM800",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/mixers/scm800",
      },
    ],
  },
  {
    slug: "shure-scm810",
    u_height: 1,
    manufacturer: "Shure",
    model: "SCM810",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: true,
    notes: "Eight-channel automatic mixer. Chassis depth: 317 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/SCM810",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/mixers/scm810",
      },
    ],
  },
  {
    slug: "shure-p300",
    u_height: 1,
    manufacturer: "Shure",
    model: "P300",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    width_mm: 210,
    height_mm: 40,
    notes:
      "IntelliMix audio conferencing processor. Rack mounting requires the CRT1 tray. Chassis depth: 226 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/P300",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/mixers/p300",
      },
    ],
  },
  {
    slug: "shure-ani22",
    u_height: 1,
    manufacturer: "Shure",
    model: "ANI22",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    width_mm: 140,
    height_mm: 40,
    notes:
      "Audio network interface. Rack mounting requires the CRT1 tray. Chassis depth: 128 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ANI22",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/mixers/ani22",
      },
    ],
  },
  {
    slug: "shure-ani4in",
    u_height: 1,
    manufacturer: "Shure",
    model: "ANI4IN",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    width_mm: 140,
    height_mm: 40,
    notes:
      "Audio network input interface. Rack mounting requires the CRT1 tray. Chassis depth: 128 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ANI4IN",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/mixers/ani4in",
      },
    ],
  },
  {
    slug: "shure-ani4out",
    u_height: 1,
    manufacturer: "Shure",
    model: "ANI4OUT",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    width_mm: 140,
    height_mm: 40,
    notes:
      "Audio network output interface. Rack mounting requires the CRT1 tray. Chassis depth: 128 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ANI4OUT",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/mixers/ani4out",
      },
    ],
  },
  {
    slug: "shure-blx-blx4r",
    u_height: 1,
    manufacturer: "Shure",
    model: "BLX4R",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    slot_width: 1,
    notes: "BLX half-width rack receiver. Chassis depth: 163 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/BLX4R",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/wireless-systems/blx_wireless/blx4r",
      },
    ],
  },
  {
    slug: "shure-aniusb-matrix",
    u_height: 1,
    manufacturer: "Shure",
    model: "ANIUSB-MATRIX",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    width_mm: 140,
    height_mm: 40,
    notes:
      "Audio network interface. Rack mounting requires the CRT1 tray. Chassis depth: 128 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/ANIUSB-Matrix",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/mixers/aniusb-matrix",
      },
    ],
  },
  {
    slug: "shure-glx-d-glxd-plusfm",
    u_height: 1,
    manufacturer: "Shure",
    model: "GLXD+FM",
    category: "av-media",
    colour: CATEGORY_COLOURS["av-media"],
    is_full_depth: false,
    notes: "GLX-D+ frequency manager. Chassis depth: 189.82 mm.",
    links: [
      {
        label: "Manufacturer specifications",
        url: "https://www.shure.com/en-US/docs/guide/GLXDplusFM",
      },
      {
        label: "Product page",
        url: "https://www.shure.com/en-US/products/accessories/glxdp_fm",
      },
    ],
  },
];
