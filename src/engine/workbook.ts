import "../functions/index.js";

import type { Node } from "./ast.js";
import { CYCLE_ERROR, err } from "./errors.js";
import { evaluate, evaluateResult } from "./evaluator.js";
import type { EvalContext } from "./evaluator.js";
import type { CallResult } from "./array.js";
import { SpillTable } from "./spill.js";
import { DependencyGraph } from "./graph.js";
import { FormatTable } from "./formats.js";
import { EditJournal, diffInputs } from "./history.js";
import type { Change } from "./history.js";
import { SparseGrid } from "./grid.js";
import { NameTable } from "./names.js";
import type { NameBinding, NameEntry } from "./names.js";
import { parseFormula } from "./parser.js";
import { extractPrecedents } from "./precedents.js";
import type { Precedents } from "./precedents.js";
import { printFormula } from "./printer.js";
import { recalculate, type RecalcStats } from "./recalc.js";
import {
  MAX_COLUMNS,
  MAX_ROWS,
  cellKey,
  columnToLabel,
  formatA1,
  formatRange,
  iterateRange,
  normalizeRange,
  parseA1,
  parseA1Range,
  parseCellKey,
  rangeSize,
} from "./reference.js";
import type { CellRef, Coord, RangeRef } from "./reference.js";
import { translateAst } from "./translate.js";
import { adjustAst, adjustCoord, validateEdit } from "./structure.js";
import type { StructuralEdit } from "./structure.js";
import { formatValue, parseNumericText } from "./value.js";
import type { Value } from "./value.js";
import { isGeneralFormat } from "../format/code.js";
import type { FormattedValue } from "../format/render.js";

/** What the user typed, plus everything derived from it. */
export interface CellRecord {
  /** Exactly what was entered, including any leading `=`. */
  readonly input: string;
  /** Parsed formula, or `null` for a literal. */
  readonly ast: Node | null;
  /** Literal value, for non-formula cells. */
  readonly literal: Value;
  /** Last computed value. */
  value: Value;
}

/** A cell address, given either as A1 text or as coordinates. */
export type Address = string | Coord;

/** A rectangular block, given either as `A1:C9` text or as a range. */
export type BlockAddress = string | RangeRef;

function toCoord(address: Address): CellRef | Coord {
  return typeof address === "string" ? parseA1(address) : address;
}

function toRange(block: BlockAddress): RangeRef {
  return typeof block === "string"
    ? parseA1Range(block)
    : normalizeRange(block);
}

/**
 * How a block reads in a menu.
 *
 * A one-cell block is written as the cell. `format A1:A1` is technically
 * accurate and reads like a bug in an undo menu.
 */
function blockLabel(range: RangeRef): string {
  return rangeSize(range) === 1 ? formatA1(range.start) : formatRange(range);
}

/** Render a coordinate as a plain, unanchored A1 address. */
function addressOf(coord: Coord): string {
  return formatA1({ ...coord, colAbsolute: false, rowAbsolute: false });
}

/** How many times a recalculation will chase a moving spill footprint. */
const MAX_SPILL_PASSES = 16;

/** The bounding box covering both, or whichever one exists. */
function unionExtent(
  a: RangeRef | null,
  b: RangeRef | null,
): RangeRef | null {
  if (a === null) return b;
  if (b === null) return a;
  return {
    start: {
      col: Math.min(a.start.col, b.start.col),
      row: Math.min(a.start.row, b.start.row),
      colAbsolute: false,
      rowAbsolute: false,
    },
    end: {
      col: Math.max(a.end.col, b.end.col),
      row: Math.max(a.end.row, b.end.row),
      colAbsolute: false,
      rowAbsolute: false,
    },
  };
}

/** A short description of a structural edit, for the undo history. */
function structuralLabel(edit: StructuralEdit): string {
  const noun = `${edit.axis}${edit.count === 1 ? "" : "s"}`;
  const where =
    edit.axis === "row" ? String(edit.at + 1) : columnToLabel(edit.at);
  return `${edit.operation} ${edit.count} ${noun} at ${where}`;
}

/**
 * Whether two name tables hold the same thing.
 *
 * Compared by serialised form because a binding is a small closed union of
 * plain data - a value, a reference or a range - and writing the comparison out
 * by hand would be three cases that have to be kept in step with the union.
 */
function sameNames(
  before: readonly NameEntry[],
  after: readonly NameEntry[],
): boolean {
  return JSON.stringify(before) === JSON.stringify(after);
}

/**
 * A copied block of cells, holding what was typed rather than what it showed.
 *
 * `origin` is where the block was taken from, which is the only reason a paste
 * can translate: the delta is the distance between the origin and wherever the
 * block lands. A `null` entry is a cell that was blank when it was copied, and
 * pasting one blanks its target rather than leaving what was underneath.
 */
export interface Clipboard {
  readonly origin: Coord;
  readonly width: number;
  readonly height: number;
  /** Row-major, `height` rows of `width` entries. */
  readonly cells: readonly (readonly (string | null)[])[];
  /**
   * The format code on each copied cell, same shape as `cells`.
   *
   * Copying carries the format with the contents, so pasting a formatted
   * block somewhere else reproduces what it looked like — and pasting a cell
   * with no format clears whatever format the target had, the way replacing
   * the contents replaces them.
   */
  readonly formats: readonly (readonly (string | null)[])[];
}

/** Render a dependency-graph cell id as a plain A1 address. */
function addressOfId(id: string): string {
  const [col, row] = id.split(":").map(Number) as [number, number];
  return formatA1({ col, row, colAbsolute: false, rowAbsolute: false });
}

/**
 * Interpret typed input the way a cell does.
 *
 * The order is deliberate: a leading `=` makes it a formula whatever follows,
 * then numeric text becomes a number, then `TRUE`/`FALSE` become booleans, and
 * anything left over stays text. `"007"` therefore becomes the number 7, which
 * is the behaviour people expect and complain about in equal measure.
 *
 * A leading apostrophe comes before all of that and forces text: `'007` keeps
 * its zeros and `'=A1` is the characters, not a formula. The apostrophe is
 * consumed rather than stored, because it is a prefix on the *input* and not
 * the first character of the value — but `getInput` still returns it, since
 * that is what was typed and reopening the cell has to show it again.
 */
export function interpretInput(input: string): {
  ast: Node | null;
  literal: Value;
} {
  if (input.startsWith("'")) {
    return { ast: null, literal: input.slice(1) };
  }
  if (input.startsWith("=")) {
    return { ast: parseFormula(input), literal: null };
  }
  if (input === "") return { ast: null, literal: null };

  const numeric = parseNumericText(input);
  if (numeric !== null) return { ast: null, literal: numeric };

  const upper = input.trim().toUpperCase();
  if (upper === "TRUE") return { ast: null, literal: true };
  if (upper === "FALSE") return { ast: null, literal: false };

  return { ast: null, literal: input };
}

/**
 * Move one cell's typed text by a delta.
 *
 * Pasted text arrives as a string rather than a parsed record, so the formula
 * has to make the round trip through the parser. That is the price of a
 * clipboard that holds text: it can outlive the sheet it came from, and a
 * pre-parsed tree could not.
 */
function translateInputText(
  input: string,
  deltaCol: number,
  deltaRow: number,
): string {
  if (!input.startsWith("=")) return input;
  const ast = parseFormula(input);
  const moved = translateAst(ast, deltaCol, deltaRow);
  return moved === ast ? input : printFormula(moved, true);
}

/**
 * A single sheet: storage, dependency tracking and evaluation behind one API.
 *
 * Every mutation recalculates immediately, and only what the mutation
 * invalidated. There is no explicit "recalculate now" step to forget.
 */
export class Workbook {
  private readonly cells = new SparseGrid<CellRecord>();
  private readonly formats = new FormatTable();
  private readonly graph = new DependencyGraph();
  private readonly nameTable = new NameTable();
  private readonly spills = new SpillTable();

  /**
   * Cells a spill covered or uncovered during the pass now running.
   *
   * A spill's footprint is not a dependency the graph can see: a formula reads
   * `C3`, and whether `C3` has a value depends on the *size* of a block three
   * columns away, which is only known once that block has been computed. So
   * the changes are collected here and fed back as a second wave of seeds.
   */
  private spillTouched: Coord[] = [];

  /**
   * Which cells mention which name.
   *
   * Redefining a name has to reach the formulas that use it, and those
   * formulas are not reachable through the graph — the graph holds the cells a
   * name resolved *to*, not the name itself. Recalculating the whole sheet
   * would be correct and would also throw away the entire point of the graph,
   * so the users are tracked here instead.
   */
  private readonly nameUsers = new Map<string, Set<string>>();

  private readonly journal = new EditJournal();

  /** What the most recent recalculation actually did. */
  private lastRecalcCounts: { readonly evaluated: number; readonly cycled: number } = {
    evaluated: 0,
    cycled: 0,
  };

  /**
   * Set while an operation is being recorded or replayed.
   *
   * Mutators call each other, and undo is itself a write. Only the outermost
   * call is one operation from the user's point of view; anything nested inside
   * belongs to it rather than being a second entry in the journal.
   */
  private recording = false;

  private readonly context: EvalContext = {
    readCell: (coord) => this.valueAt(coord),
    readRange: (range) => this.readRange(range),
    resolveName: (name) => this.nameTable.get(name),
    origin: () => this.evaluating,
  };

  /** The cell whose formula is being evaluated, for `@` to match against. */
  private evaluating: Coord | undefined = undefined;

  /**
   * What a coordinate holds, whether it was typed or spilled into.
   *
   * A typed cell always wins: a spill is never allowed to land on one, so the
   * two can only both be present for the instant before the spill is refused.
   */
  private valueAt(coord: Coord): Value {
    const record = this.cells.get(coord);
    if (record !== undefined) return record.value;
    return this.spills.at(coord)?.value ?? null;
  }

  /** Whether there is an operation to undo. */
  get canUndo(): boolean {
    return this.journal.canUndo;
  }

  /** Whether there is an undone operation to reapply. */
  get canRedo(): boolean {
    return this.journal.canRedo;
  }

  /** A short description of what undo would reverse, for a menu. */
  get undoLabel(): string | null {
    return this.journal.undoLabel;
  }

  /** A short description of what redo would reapply. */
  get redoLabel(): string | null {
    return this.journal.redoLabel;
  }

  /**
   * Which operation undo would reverse, as a number unique to it, or `null`.
   *
   * For whatever is kept beside the sheet rather than in it — scenarios, an
   * interface's column widths — and has to be put back when the operation
   * that moved it is undone. Read it before and after an edit: if it changed,
   * the edit was recorded and this is its number; if not, the edit changed
   * nothing and there is nothing to undo.
   */
  get undoId(): number | null {
    return this.journal.undoId;
  }

  /** Which operation redo would reapply, numbered as {@link undoId} is. */
  get redoId(): number | null {
    return this.journal.redoId;
  }

  /**
   * Reverse the most recent operation. Returns false when there is none.
   *
   * The journal holds inputs, so undo restores what was typed and lets the
   * engine recompute the rest. Restoring values instead would be faster and
   * wrong the moment anything the sheet depends on has moved on.
   */
  undo(): boolean {
    const change = this.journal.takeUndo();
    if (change === null) return false;
    this.applyChange(change, "before");
    return true;
  }

  /** Reapply the most recently undone operation. */
  redo(): boolean {
    const change = this.journal.takeRedo();
    if (change === null) return false;
    this.applyChange(change, "after");
    return true;
  }

  /** Forget the edit history, keeping the sheet as it is. */
  clearHistory(): void {
    this.journal.clear();
  }

  /**
   * Run one operation and record what it changed.
   *
   * `scope` is where to look for changes: the addresses the operation could
   * possibly touch, or `"sheet"` when it could touch anything. Narrowing it is
   * what keeps a one-cell edit from costing a scan of the whole sheet, and
   * getting it wrong loses edits from the journal rather than corrupting
   * anything — so operations that cannot bound their reach say so honestly.
   */
  private transact(
    label: string,
    scope: readonly Coord[] | "sheet",
    body: () => void,
  ): void {
    if (this.recording) {
      body();
      return;
    }

    const namesBefore = this.nameTable.list();
    const before = this.captureInputs(scope);
    const formatsBefore = this.captureFormats(scope);

    this.recording = true;
    try {
      body();
    } finally {
      this.recording = false;
    }

    const after = this.captureInputs(scope);
    const namesAfter = this.nameTable.list();
    const cells = diffInputs(before, after);
    const formats = diffInputs(formatsBefore, this.captureFormats(scope));
    const names = sameNames(namesBefore, namesAfter)
      ? undefined
      : { before: namesBefore, after: namesAfter };

    this.journal.record({
      label,
      cells,
      ...(formats.length > 0 ? { formats } : {}),
      ...(names === undefined ? {} : { names }),
    });
  }

  private captureInputs(
    scope: readonly Coord[] | "sheet",
  ): Map<string, string> {
    const out = new Map<string, string>();
    if (scope === "sheet") {
      for (const [coord, record] of this.cells.entries()) {
        out.set(addressOf(coord), record.input);
      }
      return out;
    }
    for (const coord of scope) {
      const record = this.cells.get(coord);
      if (record !== undefined) out.set(addressOf(coord), record.input);
    }
    return out;
  }

  /** The same snapshot as {@link captureInputs}, for the format table. */
  private captureFormats(
    scope: readonly Coord[] | "sheet",
  ): Map<string, string> {
    const out = new Map<string, string>();
    if (scope === "sheet") {
      for (const [coord, code] of this.formats.entries()) {
        out.set(addressOf(coord), code);
      }
      return out;
    }
    for (const coord of scope) {
      const code = this.formats.get(coord);
      if (code !== null) out.set(addressOf(coord), code);
    }
    return out;
  }

  /**
   * Put the sheet into one side of a recorded change.
   *
   * Restoring names needs more than a table swap: the formulas that mention a
   * name carry the cells it resolved to in the graph, so those edges have to be
   * rebuilt before anything is recomputed.
   */
  private applyChange(change: Change, side: "before" | "after"): void {
    this.recording = true;
    try {
      if (change.names !== undefined) {
        this.nameTable.restore(change.names[side]);
      }
      for (const format of change.formats ?? []) {
        this.formats.set(parseA1(format.address), format[side]);
      }
      this.writeInputs(
        change.cells.map(
          (cell) => [parseA1(cell.address), cell[side]] as const,
        ),
      );
      if (change.names !== undefined) this.rebuildPrecedents();
    } finally {
      this.recording = false;
    }
  }

  /** Re-derive every formula's edges, then recompute the sheet. */
  private rebuildPrecedents(): void {
    this.graph.clear();
    this.nameUsers.clear();
    for (const [coord, record] of this.cells.entries()) {
      this.writePrecedents(coord, record.ast);
    }
    this.recalculateAll();
  }

  /**
   * Enter a value or formula into a cell.
   *
   * Throws {@link ParseError} for a malformed formula; the cell is left
   * untouched in that case, so a bad edit cannot corrupt the sheet.
   */
  setCell(address: Address, input: string | number | boolean | null): void {
    const coord = toCoord(address);
    const text = input === null ? "" : String(input);
    this.transact(`edit ${addressOf(coord)}`, [coord], () => {
      this.writeInputs([[coord, text]]);
    });
  }

  /** Enter many cells, then recalculate once for the whole batch. */
  setCells(entries: Record<string, string | number | boolean | null>): void {
    const updates = Object.entries(entries).map(
      ([address, input]) =>
        [parseA1(address), input === null ? "" : String(input)] as const,
    );
    this.transact(
      `enter ${updates.length} cell${updates.length === 1 ? "" : "s"}`,
      updates.map(([coord]) => coord),
      () => {
        this.writeInputs(updates);
      },
    );
  }

  /**
   * Write a batch of cells and recalculate once for the whole batch.
   *
   * Every bulk operation — filling, pasting, clearing a block, undoing — comes
   * through here, so they all get the one recalculation pass rather than one
   * per cell. An empty string clears its cell.
   */
  private writeInputs(entries: Iterable<readonly [Coord, string]>): void {
    const seeds: Coord[] = [];
    for (const [coord, text] of entries) {
      // Typing into a cell a block covers displaces the block, so the formula
      // that produced it has to be told — it is upstream of this edit, which
      // is the one direction the dependency graph cannot walk.
      const covering = this.spills.anchorAt(coord);
      if (covering !== undefined) seeds.push(covering);

      if (text === "") {
        this.cells.delete(coord);
        this.writePrecedents(coord, null);
        seeds.push(coord);
        continue;
      }
      const { ast, literal } = interpretInput(text);
      this.cells.set(coord, { input: text, ast, literal, value: literal });
      this.writePrecedents(coord, ast);
      seeds.push(coord);
    }
    // Any edit at all may have cleared what was in a refused block's way.
    seeds.push(...this.spills.blockedAnchors());
    this.recalculateFrom(seeds);
  }

  clearCell(address: Address): void {
    const coord = toCoord(address);
    this.transact(`clear ${addressOf(coord)}`, [coord], () => {
      this.writeInputs([[coord, ""]]);
    });
  }

  /**
   * Copy the first row of a block into the rows beneath it.
   *
   * The source row is part of the block, the way a spreadsheet's fill handle
   * works: `fillDown("B2:B10")` copies row 2 into rows 3 to 10. Formulas are
   * translated by the distance travelled, so `=A2*Rate` becomes `=A3*Rate` one
   * row down, while `=A$2*Rate` does not move at all.
   */
  fillDown(block: BlockAddress): void {
    const range = toRange(block);
    const height = range.end.row - range.start.row + 1;
    if (height < 2) return;

    const updates: [Coord, string][] = [];
    const formats: [Coord, string][] = [];
    // The source row is read before anything is written, so a block that
    // overlaps its own source still fills from the original.
    for (let col = range.start.col; col <= range.end.col; col++) {
      const source = this.cells.get({ col, row: range.start.row });
      const format = this.formats.get({ col, row: range.start.row });
      for (let row = range.start.row + 1; row <= range.end.row; row++) {
        updates.push([
          { col, row },
          source === undefined
            ? ""
            : this.translatedInput(source, 0, row - range.start.row),
        ]);
        formats.push([{ col, row }, format ?? ""]);
      }
    }
    this.transact("fill down", updates.map(([coord]) => coord), () => {
      for (const [coord, code] of formats) this.formats.set(coord, code);
      this.writeInputs(updates);
    });
  }

  /** Copy the first column of a block into the columns to its right. */
  fillRight(block: BlockAddress): void {
    const range = toRange(block);
    const width = range.end.col - range.start.col + 1;
    if (width < 2) return;

    const updates: [Coord, string][] = [];
    const formats: [Coord, string][] = [];
    for (let row = range.start.row; row <= range.end.row; row++) {
      const source = this.cells.get({ col: range.start.col, row });
      const format = this.formats.get({ col: range.start.col, row });
      for (let col = range.start.col + 1; col <= range.end.col; col++) {
        updates.push([
          { col, row },
          source === undefined
            ? ""
            : this.translatedInput(source, col - range.start.col, 0),
        ]);
        formats.push([{ col, row }, format ?? ""]);
      }
    }
    this.transact("fill across", updates.map(([coord]) => coord), () => {
      for (const [coord, code] of formats) this.formats.set(coord, code);
      this.writeInputs(updates);
    });
  }

  /** Take a copy of a block, as typed, ready to paste elsewhere. */
  copy(block: BlockAddress): Clipboard {
    const range = toRange(block);
    const cells: (string | null)[][] = [];
    const formats: (string | null)[][] = [];
    for (let row = range.start.row; row <= range.end.row; row++) {
      const line: (string | null)[] = [];
      const formatLine: (string | null)[] = [];
      for (let col = range.start.col; col <= range.end.col; col++) {
        line.push(this.cells.get({ col, row })?.input ?? null);
        formatLine.push(this.formats.get({ col, row }));
      }
      cells.push(line);
      formats.push(formatLine);
    }
    return {
      origin: { col: range.start.col, row: range.start.row },
      width: range.end.col - range.start.col + 1,
      height: range.end.row - range.start.row + 1,
      cells,
      formats,
    };
  }

  /**
   * Paste a copied block with its top-left corner at `target`.
   *
   * Formulas are translated by the distance from where the block was copied,
   * which is why the clipboard remembers its origin. Cells that fall off the
   * edge of the sheet are dropped rather than wrapping or clamping.
   */
  paste(clipboard: Clipboard, target: Address): void {
    const at = toCoord(target);
    const deltaCol = at.col - clipboard.origin.col;
    const deltaRow = at.row - clipboard.origin.row;

    const updates: [Coord, string][] = [];
    const formats: [Coord, string][] = [];
    for (let row = 0; row < clipboard.height; row++) {
      const line = clipboard.cells[row] ?? [];
      const formatLine = clipboard.formats[row] ?? [];
      for (let col = 0; col < clipboard.width; col++) {
        const coord = { col: at.col + col, row: at.row + row };
        if (coord.col >= MAX_COLUMNS || coord.row >= MAX_ROWS) continue;
        const input = line[col] ?? null;
        updates.push([
          coord,
          input === null ? "" : translateInputText(input, deltaCol, deltaRow),
        ]);
        formats.push([coord, formatLine[col] ?? ""]);
      }
    }
    this.transact("paste", updates.map(([coord]) => coord), () => {
      for (const [coord, code] of formats) this.formats.set(coord, code);
      this.writeInputs(updates);
    });
  }

  /** Empty every occupied cell in a block, in one recalculation pass. */
  clearBlock(block: BlockAddress): void {
    const range = toRange(block);
    const updates: [Coord, string][] = [];
    for (const [coord] of this.cells.entriesInRange(range)) {
      updates.push([coord, ""]);
    }
    if (updates.length === 0) return;
    this.transact(
      `clear ${formatRange(range)}`,
      updates.map(([coord]) => coord),
      () => {
        this.writeInputs(updates);
      },
    );
  }

  /**
   * What a cell's input becomes once it has been moved by a delta.
   *
   * A literal is copied exactly, including a leading apostrophe: it is text,
   * and text does not depend on where it sits. A formula is only reprinted when
   * translation actually moved something inside it, so filling a column of
   * `=$B$1*2` leaves every copy spelled the way the first one was.
   */
  private translatedInput(
    record: CellRecord,
    deltaCol: number,
    deltaRow: number,
  ): string {
    if (record.ast === null) return record.input;
    const moved = translateAst(record.ast, deltaCol, deltaRow);
    return moved === record.ast ? record.input : printFormula(moved, true);
  }

  /**
   * Insert blank rows above `at`, pushing everything below them down.
   *
   * `at` is zero-based, so `insertRows(0)` puts a row above row 1.
   */
  insertRows(at: number, count = 1): void {
    this.applyStructuralEdit({ axis: "row", operation: "insert", at, count });
  }

  /** Delete `count` rows starting at `at`, pulling everything below them up. */
  deleteRows(at: number, count = 1): void {
    this.applyStructuralEdit({ axis: "row", operation: "delete", at, count });
  }

  /** Insert blank columns to the left of `at`. */
  insertColumns(at: number, count = 1): void {
    this.applyStructuralEdit({ axis: "column", operation: "insert", at, count });
  }

  /** Delete `count` columns starting at `at`. */
  deleteColumns(at: number, count = 1): void {
    this.applyStructuralEdit({ axis: "column", operation: "delete", at, count });
  }

  /**
   * Move the sheet through one structural edit.
   *
   * Three things move at once and all three have to agree afterwards: the
   * cells, the formulas written in terms of where those cells were, and the
   * names pointing at them. The graph is rebuilt from scratch rather than
   * patched, because an edit on one axis can move every cell in the sheet, so
   * there is no smaller set of edges to repair.
   *
   * A formula is only reprinted when a reference inside it actually moved.
   * `adjustAst` returns the identical tree when nothing changed, which is how a
   * sheet survives a hundred structural edits with the untouched formulas still
   * spelled the way they were typed.
   */
  applyStructuralEdit(edit: StructuralEdit): void {
    validateEdit(edit);
    this.transact(structuralLabel(edit), "sheet", () => {
      this.rewriteSheet(edit);
    });
  }

  private rewriteSheet(edit: StructuralEdit): void {
    const moved: [Coord, CellRecord][] = [];
    for (const [coord, record] of this.cells.entries()) {
      const target = adjustCoord(coord, edit);
      // A cell pushed past the last row or column of the sheet has nowhere to
      // go, so the insert drops it rather than silently keeping two cells at
      // the same address.
      if (target === null) continue;

      let ast = record.ast;
      let input = record.input;
      if (record.ast !== null) {
        const rewritten = adjustAst(record.ast, edit);
        if (rewritten !== record.ast) {
          ast = rewritten;
          input = printFormula(rewritten, true);
        }
      }

      moved.push([
        target,
        { input, ast, literal: record.literal, value: record.literal },
      ]);
    }

    // Formats move on the same rule as the cells, and independently of them:
    // a column formatted as money keeps that format when a row is inserted
    // through it, whether or not the cells in it hold anything yet.
    const movedFormats: [Coord, string][] = [];
    for (const [coord, code] of this.formats.entries()) {
      const target = adjustCoord(coord, edit);
      if (target !== null) movedFormats.push([target, code]);
    }

    this.cells.clear();
    this.formats.clear();
    this.graph.clear();
    this.nameUsers.clear();
    this.nameTable.adjust(edit);

    for (const [coord, code] of movedFormats) this.formats.set(coord, code);
    for (const [coord, record] of moved) this.cells.set(coord, record);
    for (const [coord, record] of moved) this.writePrecedents(coord, record.ast);

    this.recalculateAll();
  }

  /** Define a named constant, usable as a bare word in formulas. */
  setName(name: string, value: Value): void {
    this.transact(`name ${name.toUpperCase()}`, [], () => {
      this.rebindName(this.nameTable.setValue(name, value));
    });
  }

  /**
   * Define a name for a cell or a range, given as A1 text.
   *
   * `book.defineName("Revenue", "B2:B13")` makes `SUM(Revenue)` behave exactly
   * as though the range had been typed out, invalidation included.
   */
  defineName(name: string, target: string): void {
    this.transact(`name ${name.toUpperCase()}`, [], () => {
      this.rebindName(this.nameTable.setReference(name, target));
    });
  }

  /** Remove a name. Formulas that used it fall back to `#NAME?`. */
  deleteName(name: string): boolean {
    let removed = false;
    this.transact(`remove name ${name.toUpperCase()}`, [], () => {
      removed = this.nameTable.delete(name);
      if (removed) this.rebindName(name.toUpperCase());
    });
    return removed;
  }

  /** What a name currently stands for, or `undefined`. */
  lookupName(name: string): NameBinding | undefined {
    return this.nameTable.get(name);
  }

  /** Every defined name, sorted. */
  names(): NameEntry[] {
    return this.nameTable.list();
  }

  /**
   * Attach a number format to every cell in a block.
   *
   * The code is compiled here, so a malformed one throws
   * {@link FormatCodeError} and the sheet is left untouched — the same
   * discipline `setCell` applies to a malformed formula. `General` and the
   * empty string remove the format.
   *
   * A format is attached to the *cell*, not to its contents, so it lands on
   * empty cells in the block too and stays there when they are later filled.
   */
  setFormat(block: BlockAddress, code: string): void {
    const range = toRange(block);
    const coords = [...iterateRange(range)];
    const label = isGeneralFormat(code) || code === ""
      ? `clear format on ${blockLabel(range)}`
      : `format ${blockLabel(range)}`;
    this.transact(label, coords, () => {
      for (const coord of coords) this.formats.set(coord, code);
    });
  }

  /** Return a block to the general format, leaving its contents alone. */
  clearFormat(block: BlockAddress): void {
    this.setFormat(block, "");
  }

  /** The format code on a cell, or `null` when it uses the general format. */
  formatOf(address: Address): string | null {
    return this.formats.get(toCoord(address));
  }

  /** How many cells carry a format. */
  get formatCount(): number {
    return this.formats.size;
  }

  /** Every cell carrying a format, in address order. */
  formatEntries(): { address: string; code: string }[] {
    const out = [...this.formats.entries()].map(([coord, code]) => ({
      address: addressOf(coord),
      code,
      coord,
    }));
    out.sort((a, b) => a.coord.row - b.coord.row || a.coord.col - b.coord.col);
    return out.map(({ address, code }) => ({ address, code }));
  }

  getValue(address: Address): Value {
    return this.valueAt(toCoord(address));
  }

  /**
   * The region a formula's block occupies, or `null` when it does not spill.
   *
   * Given a cell inside a block rather than its anchor, this still answers
   * with the whole block, so a caller holding any cell of it can draw or
   * select the lot.
   */
  spillRegionOf(address: Address): RangeRef | null {
    const coord = toCoord(address);
    const anchor = this.spills.anchorAt(coord) ?? coord;
    return this.spills.regionOf(anchor);
  }

  /** The anchor of the block covering this cell, as A1, or `null`. */
  spillAnchorOf(address: Address): string | null {
    const anchor = this.spills.anchorAt(toCoord(address));
    return anchor === undefined ? null : addressOf(anchor);
  }

  /** Whether this cell holds a spilled value rather than one that was typed. */
  isSpilled(address: Address): boolean {
    const coord = toCoord(address);
    return !this.cells.has(coord) && this.spills.covers(coord);
  }

  /** Whether this cell is the anchor of a block larger than itself. */
  isSpillAnchor(address: Address): boolean {
    return this.spills.regionOf(toCoord(address)) !== null;
  }

  /** The value as it would be displayed in the cell, format applied. */
  getDisplay(address: Address): string {
    return this.getFormatted(address).text;
  }

  /**
   * The displayed text together with any colour the format asked for.
   *
   * The colour is reported rather than applied: this layer has no idea whether
   * it is drawing to a terminal, a DOM node or nothing at all.
   */
  getFormatted(address: Address): FormattedValue {
    const coord = toCoord(address);
    return this.formats.render(coord, this.valueAt(coord));
  }

  /** Exactly what was typed into the cell. */
  getInput(address: Address): string {
    return this.cells.get(toCoord(address))?.input ?? "";
  }

  /** The canonical spelling of the cell's formula, or `null` for a literal. */
  getFormula(address: Address): string | null {
    const ast = this.cells.get(toCoord(address))?.ast;
    return ast == null ? null : printFormula(ast, true);
  }

  /** Whether the cell shows anything, whether it was typed or spilled into. */
  has(address: Address): boolean {
    const coord = toCoord(address);
    return this.cells.has(coord) || this.spills.covers(coord);
  }

  get cellCount(): number {
    return this.cells.size;
  }

  /**
   * How many cells the most recent mutation actually evaluated.
   *
   * The whole design rests on an edit costing what depends on it rather than
   * the size of the sheet, and until now that claim could only be checked
   * against the dependency graph — which is the engine's own *prediction* of
   * what it will do, not a record of what it did. The two agreeing is worth
   * asserting; an engine that re-evaluated a whole sheet while the graph
   * reported three dependents would look identical from the outside and be
   * wrong in the way that matters.
   *
   * Counted across every spill pass of the edit, since a moving spill
   * footprint can take several and the cost of the edit is all of them.
   */
  get lastRecalculated(): number {
    return this.lastRecalcCounts.evaluated;
  }

  /** Cells short-circuited by a circular reference in that same recalculation. */
  get lastCycled(): number {
    return this.lastRecalcCounts.cycled;
  }

  /**
   * Bounding box of everything the sheet shows, or `null` when empty.
   *
   * Spilled cells count: they are on the sheet, an export has to include them,
   * and a viewport that stopped at the last typed cell would cut a block in
   * half.
   */
  extent(): RangeRef | null {
    return unionExtent(this.cells.extent(), this.spills.extent());
  }

  /** A1 addresses of the cells this cell reads directly. */
  precedentsOf(address: Address): string[] {
    const coord = toCoord(address);
    return [
      ...this.graph.precedentsOf(coord).map(addressOfId),
      ...this.graph.rangePrecedentsOf(coord).map(formatRange),
    ];
  }

  /** A1 addresses of the cells that read this cell. */
  dependentsOf(address: Address): string[] {
    return this.graph.dependentsOf(toCoord(address)).map(addressOfId);
  }

  /**
   * The order cells would be recomputed in if `address` changed, as A1
   * addresses. Useful for explaining why an edit is expensive.
   */
  recalculationOrder(address: Address): string[] {
    return this.graph
      .planRecalculation([toCoord(address)])
      .order.map(addressOfId);
  }

  /** Circular references currently in the sheet, as A1 address groups. */
  cycles(): string[][] {
    const seeds = [...this.cells.coords()];
    const plan = this.graph.planRecalculation(seeds);
    return plan.cycles.map((cycle) => cycle.map(addressOfId));
  }

  /**
   * Recompute every cell, in dependency order.
   *
   * Spills are dropped first rather than updated in place. A pass over the
   * whole sheet is exactly the case where a block may have moved, shrunk or
   * lost its formula entirely, and rebuilding from nothing is both simpler and
   * the only way to be sure no cell is left covered by a block that no longer
   * exists.
   */
  recalculateAll(): void {
    this.spills.clear();
    this.recalculateFrom([...this.cells.coords()]);
  }

  /**
   * Whether `dependent` would be recomputed if `precedent` changed.
   *
   * The graph already knows this exactly, which is worth more than it sounds:
   * an analysis that asks "does this output respond to this input" can get a
   * definite no instead of iterating a hundred times and reporting that it
   * failed to converge. The two answers look the same from the outside and
   * mean entirely different things.
   *
   * A cell is not treated as depending on itself, so a formula asked about its
   * own cell answers false rather than true-by-reflexivity.
   */
  dependsOn(dependent: Address, precedent: Address): boolean {
    const from = toCoord(precedent);
    const to = toCoord(dependent);
    if (from.col === to.col && from.row === to.row) return false;
    return this.graph.transitiveDependents([from]).has(cellKey(to));
  }

  /**
   * Run `body` with some cells temporarily holding different input, then put
   * the sheet back exactly as it was.
   *
   * This is the primitive underneath goal seek and sensitivity tables: both
   * need to know what the sheet *would* show, thousands of times, without any
   * of those probes becoming an edit. Nothing is journalled, so the undo
   * history is untouched, and the restore runs on the exception path as well —
   * a body that throws must not be able to leave a trial value in the sheet.
   *
   * Recalculation still runs incrementally, so a trial costs what the override
   * actually invalidated rather than a pass over the sheet. That is the whole
   * reason a table of a thousand points is affordable.
   */
  trial<T>(
    overrides: Iterable<readonly [Address, string]>,
    body: () => T,
  ): T {
    const updates = [...overrides].map(
      ([address, input]) => [toCoord(address), input] as const,
    );
    const restore = updates.map(
      ([coord]) => [coord, this.cells.get(coord)?.input ?? ""] as const,
    );

    // A nested trial must not clear the flag its caller set, so the previous
    // value is restored rather than assumed to have been false.
    const wasRecording = this.recording;
    this.recording = true;
    try {
      this.writeInputs(updates);
      return body();
    } finally {
      this.writeInputs(restore);
      this.recording = wasRecording;
    }
  }

  /**
   * What `read` would show if `overrides` were entered.
   *
   * The common shape of a trial, named because analysis code asks this
   * question far more often than it asks anything else.
   */
  probe(
    overrides: Iterable<readonly [Address, string]>,
    read: Address,
  ): Value {
    return this.trial(overrides, () => this.getValue(read));
  }

  /**
   * Record what a cell reads, with any names it mentions expanded to the
   * cells and ranges they stand for.
   *
   * The expansion is what makes a named range behave like a written-out one.
   * Without it, `SUM(Revenue)` would carry no edge to `B7` and editing `B7`
   * would leave a stale total on screen — the worst kind of spreadsheet bug,
   * because nothing about it looks wrong.
   */
  private writePrecedents(coord: Coord, ast: Node | null): void {
    const key = cellKey(coord);
    for (const users of this.nameUsers.values()) users.delete(key);

    if (ast === null) {
      this.graph.clearPrecedents(coord);
      return;
    }

    const precedents = extractPrecedents(ast);
    for (const name of precedents.names) {
      const users = this.nameUsers.get(name);
      if (users === undefined) this.nameUsers.set(name, new Set([key]));
      else users.add(key);
    }

    this.graph.setPrecedents(coord, this.expandNames(precedents));
  }

  /** Add the cells and ranges the mentioned names resolve to. */
  private expandNames(precedents: Precedents): Precedents {
    if (precedents.names.length === 0) return precedents;

    const cells = [...precedents.cells];
    const ranges = [...precedents.ranges];
    let expanded = false;

    for (const name of precedents.names) {
      const binding = this.nameTable.get(name);
      if (binding === undefined) continue;
      if (binding.kind === "cell") {
        cells.push(binding.ref);
        expanded = true;
      } else if (binding.kind === "range") {
        ranges.push(binding.range);
        expanded = true;
      }
    }

    return expanded ? { cells, ranges, names: precedents.names } : precedents;
  }

  /**
   * Re-point every formula that mentions a name, then recalculate from them.
   *
   * Only the users are touched, so defining a name in a large sheet costs what
   * the name is actually used by rather than the size of the sheet.
   */
  private rebindName(key: string): void {
    const users = this.nameUsers.get(key);
    if (users === undefined || users.size === 0) return;

    const seeds: Coord[] = [];
    for (const id of [...users]) {
      const coord = parseCellKey(id);
      const record = this.cells.get(coord);
      if (record === undefined || record.ast === null) continue;
      this.graph.setPrecedents(
        coord,
        this.expandNames(extractPrecedents(record.ast)),
      );
      seeds.push(coord);
    }

    this.recalculateFrom(seeds);
  }

  /**
   * Recompute from a set of edits, then again from whatever the spills moved.
   *
   * One pass is enough for the graph's own edges, but not for spills: a block
   * that grew or shrank has changed which cells hold anything, and a formula
   * reading one of those cells has no edge to the block that covers it. Those
   * cells are re-seeded and the pass repeats until nothing moves.
   *
   * The iteration is bounded. A sheet whose spill sizes chase each other in a
   * loop has no fixed point to find, and grinding forever is worse than
   * stopping with the sheet in the state the last pass left it.
   */
  private recalculateFrom(seeds: readonly Coord[]): void {
    let wave: readonly Coord[] = seeds;
    let evaluated = 0;
    let cycled = 0;
    for (let pass = 0; pass < MAX_SPILL_PASSES && wave.length > 0; pass++) {
      this.spillTouched = [];
      const stats = this.runRecalculation(wave);
      evaluated += stats.evaluated;
      cycled += stats.cycled;
      wave = this.spillTouched;
    }
    this.spillTouched = [];
    // Summed over the spill passes rather than taken from the last one: a
    // moving spill footprint can take several, and the cost of the edit is
    // all of them.
    this.lastRecalcCounts = { evaluated, cycled };
  }

  private runRecalculation(seeds: readonly Coord[]): RecalcStats {
    return recalculate<CallResult>(this.graph, seeds, {
      evaluate: (coord) => this.evaluateCell(coord),
      cycleValue: (_coord, cycle) =>
        err(
          "#CYCLE!",
          `circular reference: ${cycle
            .map((c) =>
              formatA1({ ...c, colAbsolute: false, rowAbsolute: false }),
            )
            .join(" -> ")}`,
        ),
      write: (coord, result) => {
        const record = this.cells.get(coord);
        if (record === undefined) {
          // A seed with no record is a cell a spill uncovered; there is
          // nothing to store, but its dependents were still replanned.
          this.spills.retract(coord);
          return;
        }
        const placement = this.spills.place(coord, result, (target) =>
          this.cells.has(target),
        );
        record.value = placement.value;
        if (placement.touched.length > 0) {
          this.spillTouched.push(...placement.touched);
        }
      },
    });
  }

  private evaluateCell(coord: Coord): CallResult {
    const record = this.cells.get(coord);
    if (record === undefined) return null;
    if (record.ast === null) return record.literal;
    this.evaluating = coord;
    try {
      return evaluateResult(record.ast, this.context);
    } finally {
      this.evaluating = undefined;
    }
  }

  private readRange(range: RangeRef): Value[] {
    const out: Value[] = [];
    for (const coord of iterateRange(range)) {
      out.push(this.valueAt(coord));
    }
    return out;
  }

  /** Every occupied cell as `{ A1: input }`, for serialisation and tests. */
  toInputMap(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [coord, record] of this.cells.entries()) {
      out[
        formatA1({ ...coord, colAbsolute: false, rowAbsolute: false })
      ] = record.input;
    }
    return out;
  }
}

export { CYCLE_ERROR, cellKey };
