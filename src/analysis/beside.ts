import type { StructuralEdit } from "../engine/structure.js";
import { DEFAULT_HISTORY_LIMIT } from "../engine/history.js";
import type { Workbook } from "../engine/workbook.js";
import type { ScenarioSet } from "./scenarios.js";

/**
 * Structural edits for state kept beside a sheet rather than in it.
 *
 * Scenarios are kept beside the sheet on purpose, so that undo cannot forget
 * them, and an interface keeps its column widths there too. Neither moves when
 * the sheet does, so whoever inserts a row has to move them as well — and,
 * until this existed, whoever undid the insert did not move them back. The
 * sheet returned to where it was and the scenarios stayed where the insert had
 * put them, pointing one row off: applying one then wrote its inputs into the
 * wrong cells, over whatever formulas were there.
 *
 * Moving them back by the inverse edit is not enough. Undoing a delete has to
 * restore what the delete dropped — an assumption on a deleted row, the width
 * of a deleted column — and an insert cannot conjure that. So the state is
 * captured before the edit and after it, filed under the number of the
 * journal entry the edit made, and put back when undo or redo reaches that
 * entry. The number is what makes it safe: labels repeat and depths are
 * reused, and a capture filed under either would sooner or later be restored
 * over the wrong edit.
 */

/** One thing kept beside the sheet that a structural edit has to move. */
export interface BesideTheSheet {
  /** Record the current state, returning what puts it back exactly. */
  capture(): () => void;
  /** Move through one structural edit, as the sheet's cells move. */
  adjust(edit: StructuralEdit): void;
}

interface Captured {
  readonly before: readonly (() => void)[];
  readonly after: readonly (() => void)[];
}

export class StructuralHistory {
  private readonly captured = new Map<number, Captured>();

  /**
   * `beside` is asked afresh on every call, so a session that swaps in a new
   * scenario set — opening a document does — is never left moving the old one.
   */
  constructor(private readonly beside: () => readonly BesideTheSheet[]) {}

  /**
   * Make a structural edit to the book and move everything beside it.
   *
   * A refused edit throws before anything moves. An edit that changed no cell
   * still moves what is beside the sheet — a width belongs to its column
   * whether or not the column holds anything — but the book records no entry
   * for it, so there is nothing for undo to reverse and nothing is filed.
   */
  apply(book: Workbook, edit: StructuralEdit): void {
    const companions = this.beside();
    const before = companions.map((companion) => companion.capture());
    const previous = book.undoId;
    book.applyStructuralEdit(edit);
    for (const companion of companions) companion.adjust(edit);

    const id = book.undoId;
    if (id === null || id === previous) return;
    this.captured.set(id, {
      before,
      after: companions.map((companion) => companion.capture()),
    });
    // Entries are numbered in order and the book keeps a bounded history, so
    // one filed this many structural edits ago can no longer be reached.
    if (this.captured.size > DEFAULT_HISTORY_LIMIT) {
      const oldest = this.captured.keys().next().value;
      if (oldest !== undefined) this.captured.delete(oldest);
    }
  }

  /** Undo the book's last operation, and put back what it moved beside it. */
  undo(book: Workbook): boolean {
    const id = book.undoId;
    if (!book.undo()) return false;
    if (id !== null) for (const restore of this.captured.get(id)?.before ?? []) restore();
    return true;
  }

  /** Redo the book's last undone operation, and move what is beside it again. */
  redo(book: Workbook): boolean {
    const id = book.redoId;
    if (!book.redo()) return false;
    if (id !== null) for (const restore of this.captured.get(id)?.after ?? []) restore();
    return true;
  }

  /** Forget every capture, for when the book's own history is cleared. */
  clear(): void {
    this.captured.clear();
  }

  /** How many edits have a capture filed, for tests and nothing else. */
  get size(): number {
    return this.captured.size;
  }
}

/**
 * A scenario set as something beside the sheet. `current` is read on every
 * use, so it can follow a set that gets replaced.
 */
export function scenariosBeside(current: () => ScenarioSet): BesideTheSheet {
  return {
    capture() {
      const set = current();
      const kept = set.list();
      return () => {
        set.clear();
        for (const scenario of kept) {
          set.define(
            scenario.name,
            scenario.assumptions.map(({ address, input }) => [address, input] as const),
          );
        }
      };
    },
    adjust(edit) {
      current().adjust(edit);
    },
  };
}
