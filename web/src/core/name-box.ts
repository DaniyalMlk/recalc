import { NameError, validateName } from "../../../src/engine/names.js";
import type { NameBinding, NameEntry } from "../../../src/engine/names.js";
import { columnToLabel, normalizeRange, parseA1Range } from "../../../src/engine/reference.js";
import type { RangeRef } from "../../../src/engine/reference.js";
import type { Bounds, CellRect } from "./selection.js";

/**
 * The box at the left of the formula bar, read as a command.
 *
 * It shows where the selection is, and it takes three kinds of text back:
 * an address to go to, a defined name to go to, or a new name to give the
 * selected cells. Which of the three a piece of text is decides everything,
 * and the decision is made here with no DOM in sight, so that it can be checked
 * directly rather than by typing into a browser.
 *
 * An existing name typed into the box goes to its cells, as in every other
 * spreadsheet; it does not move the name onto the selection. Redefining a name
 * by typing over it would make the most common use of the box — jumping to a
 * name — destroy the name whenever the selection happened to be elsewhere.
 */

export type NameBoxAction =
  /** Nothing typed, or only spaces: put the box back as it was. */
  | { readonly kind: "none" }
  /** Select a block: an address typed out, or the cells a name stands for. */
  | { readonly kind: "select"; readonly rect: CellRect; readonly name: string | null }
  /** Give the selected block a new name. */
  | { readonly kind: "define"; readonly name: string; readonly target: string }
  /** The text cannot be used, and why, in words for the person who typed it. */
  | { readonly kind: "refuse"; readonly message: string };

/** How the box learns what a name stands for. */
export type NameLookup = (name: string) => NameBinding | undefined;

/** Decide what the text typed into the box asks for. */
export function interpretNameBox(
  text: string,
  selection: CellRect,
  bounds: Bounds,
  lookupName: NameLookup,
): NameBoxAction {
  const typed = text.trim();
  if (typed === "") return { kind: "none" };

  const reference = asRange(typed);
  if (reference !== null) {
    const rect = toRect(reference);
    const outside = outsideSheet(rect, bounds);
    if (outside !== null) return { kind: "refuse", message: outside };
    return { kind: "select", rect, name: null };
  }

  const binding = lookupName(typed);
  if (binding !== undefined) {
    const name = typed.toUpperCase();
    if (binding.kind === "value") {
      return {
        kind: "refuse",
        message: `${name} is a constant, so it has no cells to go to`,
      };
    }
    const rect = toRect(
      binding.kind === "cell" ? { start: binding.ref, end: binding.ref } : binding.range,
    );
    const outside = outsideSheet(rect, bounds);
    if (outside !== null) return { kind: "refuse", message: outside };
    return { kind: "select", rect, name };
  }

  try {
    return { kind: "define", name: validateName(typed), target: rectLabel(selection) };
  } catch (error) {
    if (error instanceof NameError) return { kind: "refuse", message: error.message };
    throw error;
  }
}

/**
 * The name whose cells are exactly the selected block, if there is one.
 *
 * The box shows it in place of the address, which is how someone who selects
 * `G7:G13` learns that the block already has a name. When two names cover the
 * same block, the first in the book's sorted order is the one shown, so the
 * box does not change its mind between two identical selections.
 */
export function nameForRect(rect: CellRect, names: readonly NameEntry[]): string | null {
  for (const entry of names) {
    const { binding } = entry;
    if (binding.kind === "value") continue;
    const covered = toRect(
      binding.kind === "cell" ? { start: binding.ref, end: binding.ref } : binding.range,
    );
    if (
      covered.top === rect.top &&
      covered.left === rect.left &&
      covered.bottom === rect.bottom &&
      covered.right === rect.right
    ) {
      return entry.name;
    }
  }
  return null;
}

/** A block in A1 text, without anchors, written as a cell when it is one. */
export function rectLabel(rect: CellRect): string {
  const start = `${columnToLabel(rect.left)}${rect.top + 1}`;
  if (rect.top === rect.bottom && rect.left === rect.right) return start;
  return `${start}:${columnToLabel(rect.right)}${rect.bottom + 1}`;
}

function asRange(text: string): RangeRef | null {
  try {
    return parseA1Range(text);
  } catch {
    return null;
  }
}

function toRect(range: RangeRef): CellRect {
  const { start, end } = normalizeRange(range);
  return { top: start.row, left: start.col, bottom: end.row, right: end.col };
}

/**
 * Why a block cannot be selected, or `null` when it can.
 *
 * The engine's references reach far past the sheet the interface draws, so an
 * address can be perfectly valid and still name cells nobody could see.
 */
function outsideSheet(rect: CellRect, bounds: Bounds): string | null {
  if (rect.bottom < bounds.rows && rect.right < bounds.cols) return null;
  const last = `${columnToLabel(bounds.cols - 1)}${bounds.rows}`;
  return `${rectLabel(rect)} is outside the sheet, which ends at ${last}`;
}
