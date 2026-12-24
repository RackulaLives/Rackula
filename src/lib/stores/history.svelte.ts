/**
 * History Store for Undo/Redo
 *
 * Manages two stacks: undoStack and redoStack
 * Uses the Command Pattern to execute/undo/redo actions
 *
 * Instantiable via createHistoryStore(): each layout instance owns its own
 * undo/redo stacks. The module keeps an active instance so existing call sites
 * (getHistoryStore) keep working against one history per app session.
 */

import { createBatchCommand, type Command } from "./commands/types";
import { getToastStore } from "$lib/stores/toast.svelte";

/** Maximum number of commands to keep in history */
export const MAX_HISTORY_DEPTH = 50;

/**
 * Create a history store instance with its own undo/redo stacks.
 */
export function createHistoryStore() {
  let undoStack = $state<Command[]>([]);
  let redoStack = $state<Command[]>([]);

  // Derived values
  const canUndo = $derived(undoStack.length > 0);
  const canRedo = $derived(redoStack.length > 0);
  const undoDescription = $derived(
    undoStack.length > 0
      ? `Undo: ${undoStack[undoStack.length - 1]!.description}`
      : null,
  );
  const redoDescription = $derived(
    redoStack.length > 0
      ? `Redo: ${redoStack[redoStack.length - 1]!.description}`
      : null,
  );
  const historyLength = $derived(undoStack.length);

  // While group() runs, executed commands collect here instead of landing on
  // the undo stack one by one.
  let groupBuffer: Command[] | null = null;

  /**
   * Execute a command and add it to history
   */
  function execute(command: Command): void {
    if (groupBuffer) {
      command.execute();
      groupBuffer.push(command);
      return;
    }
    // Any undo-affordance toast on screen targets the previous top of the
    // undo stack. A new command is about to become the top, so that toast's
    // Undo button would now revert the wrong action if left up (#2993,
    // #3028); dismiss it before the new command lands. This runs before the
    // command executes, so a toast this same call is about to raise (e.g. a
    // removal's own undo toast) is created after the dismissal, not caught
    // by it.
    getToastStore().dismissUndoToasts();

    // Execute the command
    command.execute();

    push(command);
  }

  /** Add an already-executed command to the undo stack. */
  function push(command: Command): void {
    // Add to undo stack
    undoStack = [...undoStack, command];

    // Clear redo stack (new action invalidates redo history)
    redoStack = [];

    // Enforce max depth
    if (undoStack.length > MAX_HISTORY_DEPTH) {
      undoStack = undoStack.slice(-MAX_HISTORY_DEPTH);
    }
  }

  /**
   * Run fn so that every command it executes becomes one undo step. A nested
   * group joins the outer one. If fn throws, the commands it ran are undone
   * in reverse and not recorded, so the group is all or nothing, nested too.
   */
  function group<T>(description: string, fn: () => T): T {
    if (groupBuffer) {
      // Nested: join the outer group, but still roll back this group's own
      // commands if fn throws, so a caller that catches stays all or nothing.
      const outer = groupBuffer;
      const mark = outer.length;
      try {
        return fn();
      } catch (error) {
        outer
          .splice(mark)
          .reverse()
          .forEach((cmd) => cmd.undo());
        throw error;
      }
    }
    const buffer: Command[] = [];
    groupBuffer = buffer;
    try {
      return fn();
    } catch (error) {
      groupBuffer = null;
      [...buffer].reverse().forEach((cmd) => cmd.undo());
      buffer.length = 0;
      throw error;
    } finally {
      groupBuffer = null;
      // Like execute(), a new top of the undo stack retires any undo toast. An
      // empty group records nothing, so it leaves the toast alone.
      if (buffer.length > 0) getToastStore().dismissUndoToasts();
      if (buffer.length === 1) {
        push(buffer[0]!);
      } else if (buffer.length > 1) {
        push(createBatchCommand(description, buffer));
      }
    }
  }

  /**
   * Undo the last command
   * @returns true if undo was performed, false if nothing to undo
   */
  function undo(): boolean {
    if (undoStack.length === 0) {
      return false;
    }

    // The command an undo toast names is leaving the top of the stack, so its
    // Undo button would now revert something else (#3735).
    getToastStore().dismissUndoToasts();

    // Pop from undo stack
    const command = undoStack[undoStack.length - 1]!;
    undoStack = undoStack.slice(0, -1);

    // Undo the command
    command.undo();

    // Push to redo stack
    redoStack = [...redoStack, command];

    return true;
  }

  /**
   * Redo the last undone command
   * @returns true if redo was performed, false if nothing to redo
   */
  function redo(): boolean {
    if (redoStack.length === 0) {
      return false;
    }

    // Redo puts a different command on top, so any undo toast is stale.
    getToastStore().dismissUndoToasts();

    // Pop from redo stack
    const command = redoStack[redoStack.length - 1]!;
    redoStack = redoStack.slice(0, -1);

    // Re-execute the command
    command.execute();

    // Push back to undo stack
    undoStack = [...undoStack, command];

    return true;
  }

  /**
   * Clear all history
   */
  function clear(): void {
    undoStack = [];
    redoStack = [];
  }

  return {
    // Reactive state (getters for derived values)
    get canUndo() {
      return canUndo;
    },
    get canRedo() {
      return canRedo;
    },
    get undoDescription() {
      return undoDescription;
    },
    get redoDescription() {
      return redoDescription;
    },
    get historyLength() {
      return historyLength;
    },

    // Actions
    execute,
    group,
    undo,
    redo,
    clear,
  };
}

/** Public type of a history store instance. */
export type HistoryStore = ReturnType<typeof createHistoryStore>;

// Active instance used by the app session (one layout open at a time).
const activeHistory = createHistoryStore();

/**
 * Reset the active history store (primarily for testing).
 * Clears in place so existing instance references stay valid.
 */
export function resetHistoryStore(): void {
  activeHistory.clear();
}

/**
 * Get access to the active history store
 */
export function getHistoryStore(): HistoryStore {
  return activeHistory;
}
