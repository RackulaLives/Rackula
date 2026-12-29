<!--
  BrandIcon Component
  Brand logos from simple-icons for device library sections
-->
<script lang="ts">
  import {
    siUbiquiti,
    siMikrotik,
    siSynology,
    siDell,
    siSupermicro,
    siTplink,
    siHp,
    siSchneiderelectric,
    siFortinet,
    siNetgear,
    siPaloaltonetworks,
    siJunipernetworks,
    siCisco,
    siQnap,
    siLenovo,
    siBlackmagicdesign,
    siApple,
    siIntel,
    siRaspberrypi,
  } from "simple-icons";
  import { Zap } from "@lucide/svelte";
  import {
    acInfinityPath,
    aristaPath,
    cyberPowerPath,
    deskPiPath,
    netgatePath,
    fsPath,
    beelinkPath,
    zimaPath,
    ibmPath,
    eatonPath,
    vertivPath,
    kwsPath,
    shurePath,
    luminexPath,
    yamahaPath,
    allenHeathPath,
  } from "./customBrandIcons";

  interface Props {
    /** simple-icons slug or custom icon slug */
    slug?: string;
    size?: number;
  }

  let { slug, size = 16 }: Props = $props();

  // Map slugs to simple-icons objects
  const iconMap: Record<string, { path: string; hex: string }> = {
    ubiquiti: siUbiquiti,
    mikrotik: siMikrotik,
    synology: siSynology,
    dell: siDell,
    supermicro: siSupermicro,
    tplink: siTplink,
    hp: siHp,
    schneiderelectric: siSchneiderelectric,
    fortinet: siFortinet,
    netgear: siNetgear,
    paloaltonetworks: siPaloaltonetworks,
    junipernetworks: siJunipernetworks,
    cisco: siCisco,
    qnap: siQnap,
    lenovo: siLenovo,
    blackmagicdesign: siBlackmagicdesign,
    apple: siApple,
    intel: siIntel,
    raspberrypi: siRaspberrypi,
    // Custom brand icons (not in simple-icons)
    arista: { path: aristaPath, hex: "FFFFFF" },
    acinfinity: { path: acInfinityPath, hex: "FFFFFF" },
    cyberpower: { path: cyberPowerPath, hex: "FFFFFF" },
    deskpi: { path: deskPiPath, hex: "FFFFFF" },
    netgate: { path: netgatePath, hex: "FFFFFF" },
    fs: { path: fsPath, hex: "E31837" },
    beelink: { path: beelinkPath, hex: "FFFFFF" },
    zima: { path: zimaPath, hex: "FFFFFF" },
    ibm: { path: ibmPath, hex: "FFFFFF" },
    eaton: { path: eatonPath, hex: "FFFFFF" },
    vertiv: { path: vertivPath, hex: "FFFFFF" },
    kws: { path: kwsPath, hex: "FFFFFF" },
    shure: { path: shurePath, hex: "FFFFFF" },
    luminex: { path: luminexPath, hex: "FFFFFF" },
    yamaha: { path: yamahaPath, hex: "FFFFFF" },
    "allen-heath": { path: allenHeathPath, hex: "FFFFFF" },
  };

  const icon = $derived(slug ? iconMap[slug] : undefined);
</script>

{#if icon}
  <span class="brand-icon" style="--icon-size: {size}px">
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d={icon.path} />
    </svg>
  </span>
{:else}
  <!-- Fallback for brands not in simple-icons (e.g., APC) -->
  <span class="brand-icon brand-icon-fallback">
    <Zap {size} aria-hidden="true" />
  </span>
{/if}

<style>
  .brand-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    vertical-align: middle;
    color: currentColor;
    flex-shrink: 0;
  }

  .brand-icon :global(svg) {
    display: block;
  }

  .brand-icon-fallback {
    opacity: 0.7;
  }
</style>
