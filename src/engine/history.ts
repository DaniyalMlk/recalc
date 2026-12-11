/**
 * The edit journal behind undo and redo.
 *
 * An entry records what an operation changed rather than what the sheet looked
 * like before it. Snapshotting the sheet on every keystroke is the obvious
 * implementation and is quadratic in the size of the sheet for a session of
 * ordinary typing; recording the difference makes a one-cell edit cost one
 * entry no matter how large the sheet is.
 *
 * What is recorded is the *input* of each cell, never its value. Values are
 * derived, so restoring the inputs and recalculating reproduces them exactly,
 * and a journal of values would go stale the moment anything upstream changed.
 */

import type { NameEntry } from "./names.js";

/** One cell's text before and after an operation. `""` means empty. */
export interface CellChange {
  readonly address: string;
  readonly before: string;
  readonly after: string;
}

/** One undoable operation. */
export interface Change {
  /** Short description, for an undo menu. */
  readonly label: string;
  readonly cells: readonly CellChange[];
  /**
   * Format codes before and after, for the cells whose format moved.
   *
   * Kept apart from the inputs because the two are independent: typing in a
   * cell changes contents without touching its format, applying a format
   * changes no contents at all, and a structural edit moves both. `""` means
   * the cell carried no format.
   */
  readonly formats?: readonly CellChange[];
  /**
   * The whole name table before and after, when the operation touched it.
   *
   * Names are few and the table is small, so there is nothing to gain from
   * recording them individually, and an operation that redefines a name can
   * change several at once.
   */
  readonly names?: {
    readonly before: readonly NameEntry[];
    readonly after: readonly NameEntry[];
  };
}

/** An operation in the journal, with the number it keeps for its lifetime. */
interface Entry {
  readonly id: number;
  readonly change: Change;
}

/** How many operations a journal keeps by default. */
export const DEFAULT_HISTORY_LIMIT = 200;

/**
 * A bounded undo stack.
 *
 * Recording a new operation discards the redo stack, which is the behaviour
 * every editor has: once you have branched away from a future, that future is
 * no longer reachable and pretending otherwise makes redo unpredictable.
 */
export class EditJournal {
  private readonly past: Entry[] = [];
  private readonly future: Entry[] = [];
  private nextId = 1;

  constructor(private readonly limit: number = DEFAULT_HISTORY_LIMIT) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError(`history limit must be a positive integer: ${limit}`);
    }
  }

  /** Add an operation. Ignored when it changed nothing. */
  record(change: Change): void {
    if (
      change.cells.length === 0 &&
      change.names === undefined &&
      (change.formats === undefined || change.formats.length === 0)
    ) {
      return;
    }
    this.past.push({ id: this.nextId, change });
    this.nextId += 1;
    if (this.past.length > this.limit) this.past.shift();
    this.future.length = 0;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** What undo would reverse, for labelling a menu item. */
  get undoLabel(): string | null {
    return this.past[this.past.length - 1]?.change.label ?? null;
  }

  /** What redo would reapply. */
  get redoLabel(): string | null {
    return this.future[this.future.length - 1]?.change.label ?? null;
  }

  /**
   * Which operation undo would reverse, as a number no other operation in
   * this journal has had or will have, or `null` when there is none.
   *
   * Labels repeat — two column inserts are both "insert 1 column at B" — and
   * stack depths are reused once an edit is undone and another made, so
   * neither can tie something kept outside the journal to one operation.
   * This can: an operation keeps its number through any amount of undoing
   * and redoing, and a number is never handed out twice, not even after
   * {@link clear}.
   */
  get undoId(): number | null {
    return this.past[this.past.length - 1]?.id ?? null;
  }

  /** Which operation redo would reapply, numbered as {@link undoId} is. */
  get redoId(): number | null {
    return this.future[this.future.length - 1]?.id ?? null;
  }

  get depth(): number {
    return this.past.length;
  }

  /** Take the most recent operation off the undo stack, for reversing. */
  takeUndo(): Change | null {
    const entry = this.past.pop();
    if (entry === undefined) return null;
    this.future.push(entry);
    return entry.change;
  }

  /** Take the most recently undone operation back, for reapplying. */
  takeRedo(): Change | null {
    const entry = this.future.pop();
    if (entry === undefined) return null;
    this.past.push(entry);
    return entry.change;
  }

  clear(): void {
    this.past.length = 0;
    this.future.length = 0;
  }
}

/**
 * Build one half of a change from two address-to-text maps.
 *
 * Used for both the inputs and the format codes; the two are the same shape,
 * and a missing key means "nothing there" in either case.
 *
 * The union of the two key sets is what matters, not either one alone: a cell
 * that only exists afterwards has to be recorded so undo can remove it, and one
 * that only existed before has to be recorded so undo can put it back.
 */
export function diffInputs(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): CellChange[] {
  const changes: CellChange[] = [];
  const addresses = new Set([...before.keys(), ...after.keys()]);
  for (const address of addresses) {
    const from = before.get(address) ?? "";
    const to = after.get(address) ?? "";
    if (from !== to) changes.push({ address, before: from, after: to });
  }
  return changes;
}
