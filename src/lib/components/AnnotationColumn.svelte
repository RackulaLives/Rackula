<!--
  AnnotationColumn Component
  Displays metadata field values aligned with device U positions
  Positioned to the left of the rack view
-->
<script lang="ts">
  import type {
    Rack as RackType,
    DeviceType,
    AnnotationField,
  } from "$lib/types";
  import {
    ANNOTATION_WIDTH,
    ANNOTATION_TRUNCATE_LENGTH,
    ANNOTATION_TRUNCATE_LENGTH_COMPACT,
    ANNOTATION_WIDTH_COMPACT,
    RACK_PADDING_HIDDEN,
    RAIL_WIDTH,
    U_HEIGHT_PX,
  } from "$lib/constants/layout";
  import { buildAnnotations } from "$lib/utils/annotations";

  interface Props {
    rack: RackType;
    deviceLibrary: DeviceType[];
    annotationField: AnnotationField;
    /** Width of the annotation column in pixels */
    width?: number;
    /** Filter to show only front or rear mounted devices */
    faceFilter?: "front" | "rear";
  }

  let {
    rack,
    deviceLibrary,
    annotationField,
    width = ANNOTATION_WIDTH,
    faceFilter,
  }: Props = $props();

  // Determine truncation length based on width
  const truncateLength = $derived(
    width <= ANNOTATION_WIDTH_COMPACT
      ? ANNOTATION_TRUNCATE_LENGTH_COMPACT
      : ANNOTATION_TRUNCATE_LENGTH,
  );

  // Padding from right edge for text alignment
  const TEXT_PADDING = 8;

  // Calculate total SVG height to match rack
  const svgHeight = $derived(
    RACK_PADDING_HIDDEN + RAIL_WIDTH * 2 + rack.height * U_HEIGHT_PX,
  );

  const deviceTypes = $derived(
    new Map(deviceLibrary.map((dt) => [dt.slug, dt])),
  );

  const annotations = $derived(
    buildAnnotations(rack, deviceTypes, annotationField, faceFilter),
  );

  // Truncate long values
  function truncate(value: string, maxLength: number): string {
    if (value.length <= maxLength) return value;
    return value.slice(0, maxLength - 1) + "…";
  }
</script>

<div class="annotation-column" style="width: {width}px;">
  <svg
    {width}
    height={svgHeight}
    viewBox="0 0 {width} {svgHeight}"
    class="annotation-svg"
    role="presentation"
    aria-hidden="true"
  >
    {#each annotations as annotation (annotation.id)}
      <text
        x={width - TEXT_PADDING}
        y={annotation.y}
        class="annotation-text"
        class:empty={annotation.isEmpty}
        dominant-baseline="middle"
        text-anchor="end"
      >
        <title>{annotation.value}</title>
        {truncate(annotation.value, truncateLength)}
      </text>
    {/each}
  </svg>
</div>

<style>
  .annotation-column {
    display: flex;
    flex-shrink: 0;
  }

  .annotation-svg {
    display: block;
  }

  .annotation-text {
    font-family: var(
      --font-family-mono,
      "SF Mono",
      "Monaco",
      "Consolas",
      monospace
    );
    font-size: var(--font-size-2xs, 10px);
    fill: var(--colour-text);
    user-select: none;
  }

  .annotation-text.empty {
    fill: var(--colour-text-muted);
    opacity: 0.5;
  }
</style>
