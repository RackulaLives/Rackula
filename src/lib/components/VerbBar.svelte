<!--
  VerbBar Component (#2075)

  A presentation-only floating toolbar that renders a row of icon verb buttons
  for the current selection. It does not position itself, read stores, or own
  layering: the overlay measures geometry, positions a container, and passes the
  ordered, already-enabled verbs plus a dispatch callback in as props.

  Accessibility: the toolbar uses a roving tabindex (one button in the tab order
  at a time) with ArrowLeft/ArrowRight wrapping and Home/End jumps. Each button
  is icon-only with an aria-label and title. Activation (click, Enter, Space) is
  handled natively by the buttons and forwarded through ondispatch.
-->
<script lang="ts">
  import type { ActionId } from "$lib/actions/registry";
  import { getActionTooltip } from "$lib/actions/registry";
  import { ICON_SIZE } from "$lib/constants/sizing";
  import { nextRovingIndex } from "$lib/utils/roving-index";
  import type { Component } from "svelte";
  import Tooltip from "./Tooltip.svelte";
  import {
    IconChevronUp,
    IconChevronDown,
    IconChevronLeft,
    IconChevronRight,
    IconCopy,
    IconDownloadBold,
    IconFitAllBold,
    IconPlus,
    IconTransitionRight,
    IconTrash,
  } from "./icons";

  export interface VerbItem {
    id: ActionId;
    label: string;
    /** Rendered but not activatable, e.g. a reorder chevron at a row end. */
    disabled?: boolean;
    /** Draw a divider before this item, separating position from object verbs. */
    dividerBefore?: boolean;
    /** Overrides the id's default icon, e.g. up/down chevrons for a group. */
    icon?: Component<{ size?: number }>;
  }

  interface Props {
    verbs: VerbItem[];
    ariaLabel: string;
    ondispatch: (id: ActionId) => void;
    /** True while the canvas is being panned or zoomed. Drops the live
        backdrop-filter to the solid fallback to avoid per-frame blur repaints. */
    interacting?: boolean;
    /** Short text shown before the buttons, e.g. "2 devices selected". */
    caption?: string;
  }

  let {
    verbs,
    ariaLabel,
    ondispatch,
    interacting = false,
    caption,
  }: Props = $props();

  const iconForVerb: Partial<Record<ActionId, Component<{ size?: number }>>> = {
    "move-device-up": IconChevronUp,
    "move-device-down": IconChevronDown,
    "move-device-slot": IconChevronRight,
    "move-rack-left": IconChevronLeft,
    "move-rack-right": IconChevronRight,
    "bay-rack": IconPlus,
    "flip-device-face": IconTransitionRight,
    "duplicate-selection": IconCopy,
    "delete-selection": IconTrash,
    "focus-rack": IconFitAllBold,
    "export-rack": IconDownloadBold,
  };

  // The active button is the only one in the tab order. It defaults to the
  // first button. Keydown moves it; the verb list changing can leave it stale,
  // so the rendered tabindex reads from a clamped derived value rather than
  // mutating state in an effect.
  let activeIndex = $state(0);
  let buttons = $state<HTMLButtonElement[]>([]);

  const clampedActiveIndex = $derived(
    verbs.length > 0 ? Math.min(activeIndex, verbs.length - 1) : 0,
  );

  function isDestructive(id: ActionId): boolean {
    return id === "delete-selection";
  }

  function handleKeydown(event: KeyboardEvent) {
    const next = nextRovingIndex(clampedActiveIndex, event.key, verbs.length);
    if (next === clampedActiveIndex) return;
    event.preventDefault();
    activeIndex = next;
    buttons[next]?.focus();
  }
</script>

{#if verbs.length > 0}
  <div
    class="verb-bar"
    class:is-interacting={interacting}
    role="toolbar"
    aria-label={ariaLabel}
    aria-orientation="horizontal"
    tabindex="-1"
    onkeydown={handleKeydown}
  >
    {#if caption}
      <span class="verb-caption">{caption}</span>
    {/if}
    {#each verbs as verb, index (verb.id)}
      {@const Icon = verb.icon ?? iconForVerb[verb.id]}
      {@const shortcut = getActionTooltip(verb.id)?.shortcut}
      {#if verb.dividerBefore}
        <span class="verb-divider" aria-hidden="true"></span>
      {/if}
      <Tooltip text={verb.label} {shortcut}>
        {#snippet triggerChild({ props })}
          <button
            {...props}
            bind:this={buttons[index]}
            class="verb-button"
            class:destructive={isDestructive(verb.id)}
            type="button"
            aria-label={verb.label}
            aria-disabled={verb.disabled ? "true" : undefined}
            tabindex={index === clampedActiveIndex ? 0 : -1}
            onclick={() => {
              if (!verb.disabled) ondispatch(verb.id);
            }}
          >
            {#if Icon}
              <Icon size={ICON_SIZE.md} />
            {/if}
          </button>
        {/snippet}
      </Tooltip>
    {/each}
  </div>
{/if}

<style>
  .verb-bar {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1);
    border-radius: var(--radius-full);
    border: 1px solid var(--verb-bar-border);
    /* Sheen gradient layered over the translucent body so the bar reads as a
       lens catching light, not frosted plastic. */
    background: var(--verb-bar-sheen), var(--verb-bar-bg);
    backdrop-filter: var(--verb-bar-backdrop);
    -webkit-backdrop-filter: var(--verb-bar-backdrop);
    /* Specular rim (inset light top edge + dark bottom) plus the floating
       drop shadow. */
    box-shadow: var(--verb-bar-rim), var(--shadow-lg);
  }

  /* Without backdrop-filter the translucent body has no blur to separate it
     from the canvas, so fall back to a near-solid background. */
  @supports not (
    (backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))
  ) {
    .verb-bar {
      background: var(--verb-bar-bg-solid);
    }
  }

  /* Fall back to a near-solid background when the user reduces transparency,
     so icon contrast stays legible without the backdrop blur. */
  @media (prefers-reduced-transparency: reduce) {
    .verb-bar {
      background: var(--verb-bar-bg-solid);
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
    }
  }

  /* While the canvas is being panned or zoomed, a live backdrop-filter repaints
     every frame as content moves behind the bar. Drop to the same solid
     fallback for the duration of the gesture; the static rim and border keep
     the bar's shape, so only the expensive live blur is shed. */
  .verb-bar.is-interacting {
    background: var(--verb-bar-bg-solid);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }

  .verb-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: var(--touch-target-min);
    min-height: var(--touch-target-min);
    width: var(--touch-target-min);
    height: var(--touch-target-min);
    padding: 0;
    border: none;
    border-radius: var(--radius-full);
    background: transparent;
    color: var(--colour-text);
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
  }

  .verb-button:hover {
    background: var(--colour-overlay-hover);
    color: var(--colour-primary);
  }

  .verb-button:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring-glow);
    color: var(--colour-primary);
  }

  .verb-button.destructive:hover,
  .verb-button.destructive:focus-visible {
    color: var(--colour-button-destructive);
  }

  /* A disabled reorder chevron stays visible and focusable (aria-disabled, not
     the native attribute, so the roving toolbar stays reachable at a row end)
     but reads as inert and does not react to hover. */
  .verb-button[aria-disabled="true"] {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .verb-button[aria-disabled="true"]:hover {
    background: transparent;
    color: var(--colour-text);
  }

  .verb-caption {
    padding-inline: var(--space-2) var(--space-1);
    font-size: var(--font-size-sm);
    color: var(--colour-text);
    white-space: nowrap;
  }

  /* Hairline separating the leading position verbs from the object verbs. */
  .verb-divider {
    flex: none;
    width: 1px;
    height: var(--space-5);
    margin-inline: var(--space-1);
    background: var(--verb-bar-border);
  }

  @media (prefers-reduced-motion: no-preference) {
    .verb-button {
      transition:
        background-color var(--duration-fast) var(--ease-out),
        color var(--duration-fast) var(--ease-out),
        transform var(--duration-fast) var(--ease-out);
    }

    .verb-button:active {
      transform: scale(0.97);
    }
  }
</style>
