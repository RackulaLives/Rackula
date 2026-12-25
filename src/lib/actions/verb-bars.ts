/**
 * Verb-bar projection: maps the action registry onto the floating verb bars
 * shown when a device or rack is selected. Consumers render these lists
 * directly; dispatch is wired at the call site.
 *
 * Priority: when isDeviceSelected is true, the device list is used regardless
 * of isRackSelected (device selection takes precedence).
 *
 * Two projection modes: the desktop floating verb bar filters out disabled
 * verbs (getVerbsForSelection), while the mobile selection inspector keeps
 * disabled verbs visible but flagged (getSelectionVerbsWithState) so the user
 * sees the control but cannot activate it at a rack boundary.
 */

import {
  getActionById,
  isMultiDeviceContext,
  resolveActionLabel,
  type ActionDefinition,
  type ActionEnabledContext,
  type ActionId,
} from "$lib/actions/registry";

/** Ordered verb ids shown when a device is selected. */
export const DEVICE_VERB_IDS: ActionId[] = [
  "move-device-up",
  "move-device-down",
  "move-device-slot",
  "flip-device-face",
  "duplicate-selection",
  "delete-selection",
];

/**
 * Verb ids shown when 2+ devices are selected (#3735). Group move is drag and
 * arrow keys only, so delete is the one verb.
 */
export const MULTI_DEVICE_VERB_IDS: ActionId[] = ["delete-selection"];

/** Ordered verb ids shown when a rack is selected. */
export const RACK_VERB_IDS: ActionId[] = [
  "duplicate-selection",
  "focus-rack",
  "export-rack",
  "delete-selection",
];

/**
 * Return the verb bar actions appropriate for the current selection, filtered
 * by each action's enabledWhen predicate. Returns an empty array when nothing
 * is selected. Preserves list order.
 */
export function getVerbsForSelection(
  ctx: ActionEnabledContext,
): ActionDefinition[] {
  let ids: ActionId[];

  if (isMultiDeviceContext(ctx)) {
    ids = MULTI_DEVICE_VERB_IDS;
  } else if (ctx.isDeviceSelected) {
    ids = DEVICE_VERB_IDS;
  } else if (ctx.isRackSelected) {
    ids = RACK_VERB_IDS;
  } else {
    return [];
  }

  const result: ActionDefinition[] = [];
  for (const id of ids) {
    const action = getActionById(id);
    if (!action) continue;
    if (action.enabledWhen === undefined || action.enabledWhen(ctx)) {
      result.push(action);
    }
  }
  return result;
}

/** A projected verb with its resolved disabled state, for surfaces that show disabled controls. */
export interface SelectionVerbItem {
  id: ActionId;
  label: string;
  disabled: boolean;
}

/**
 * Project the selection verbs with their enabledWhen-derived disabled state.
 * Unlike getVerbsForSelection (which filters out disabled verbs for the
 * desktop floating bar), this keeps every verb visible so the mobile
 * selection inspector can render disabled buttons at rack boundaries rather
 * than hiding the control. Returns an empty array when nothing is selected.
 */
export function getSelectionVerbsWithState(
  ctx: ActionEnabledContext,
): SelectionVerbItem[] {
  let ids: ActionId[];

  if (isMultiDeviceContext(ctx)) {
    ids = MULTI_DEVICE_VERB_IDS;
  } else if (ctx.isDeviceSelected) {
    ids = DEVICE_VERB_IDS;
  } else if (ctx.isRackSelected) {
    ids = RACK_VERB_IDS;
  } else {
    return [];
  }

  const result: SelectionVerbItem[] = [];
  for (const id of ids) {
    const action = getActionById(id);
    if (!action) continue;
    result.push({
      id: action.id,
      label: resolveActionLabel(action, ctx),
      disabled: action.enabledWhen ? !action.enabledWhen(ctx) : false,
    });
  }
  return result;
}
