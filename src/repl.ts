import { Workbook, interpretInput } from "./engine/workbook.js";
import type { Clipboard } from "./engine/workbook.js";
import {
  MAX_ROWS,
  formatA1,
  ReferenceError_,
  formatRange,
  iterateRange,
  labelToColumn,
  rangeHeight,
  rangeWidth,
  parseA1,
  parseA1Range,
} from "./engine/reference.js";
import type { CellRef } from "./engine/reference.js";
import { StructureError } from "./engine/structure.js";
import type { Axis, StructuralOperation } from "./engine/structure.js";
import { registeredFunctionNames, lookupFunction } from "./functions/index.js";
import { NameError, parseTarget } from "./engine/names.js";
import { FormatCodeError, isGeneralFormat } from "./format/code.js";
import {
  amortiseCommand,
  goalSeekCommand,
  regressCommand,
  tTestCommand,
  tableCommand,
} from "./analysis/commands.js";
import {
  applyScenarioCommand,
  forgetScenarioCommand,
  scenarioCommand,
  summaryCommand,
} from "./analysis/scenario-commands.js";
import { ScenarioSet } from "./analysis/scenarios.js";
import { StructuralHistory, scenariosBeside } from "./analysis/beside.js";
import type { Ink } from "./analysis/commands.js";
import { exportCsv, importCsv } from "./io/csv.js";
import { DocumentError, EMPTY_VIEW, readDocument, writeDocument } from "./io/document.js";
import type { DocumentView, Model } from "./io/document.js";

// Written as an escape sequence so the source stays plain text.
const ESC = "\u001b[";
const DIM = `${ESC}2m`;
const BOLD = `${ESC}1m`;
const RED = `${ESC}31m`;
const CYAN = `${ESC}36m`;
const RESET = `${ESC}0m`;

const useColour = process.stdout.isTTY === true;
export const paint = (code: string, text: string) =>
  useColour ? `${code}${text}${RESET}` : text;

const ASSIGNMENT = /^(\$?[A-Za-z]{1,3}\$?[0-9]{1,7})\s*=\s*(.*)$/;
const ADDRESS = /^\$?[A-Za-z]{1,3}\$?[0-9]{1,7}$/;

export const HELP = `
  ${paint(BOLD, "Entering data")}
    A1 = 42                 store a number
    A1 = hello              store text
    B1 = =SUM(A1:A9)        store a formula (note the second =)
    A1                      show a cell's value and formula

  ${paint(BOLD, "Inspecting")}
    .list                   every non-empty cell
    .show A1:C9             a rectangular block
    .prec A1                what A1 reads
    .deps A1                what reads A1
    .plan A1                recalculation order if A1 changed
    .cycles                 circular references in the sheet
    .spill A1               the block a cell belongs to, and its anchor

  ${paint(BOLD, "Other")}
    .fns [prefix]           registered functions
    .help FN                one function's signature
    .demo                   load a small discounted cash flow model
    .clear A1               empty a cell, or .clear A1:C9 a block
    .reset                  start an empty sheet
    .quit

  ${paint(BOLD, "Formats")}
    .format B2:B13 = #,##0.00   apply a format code to a cell or block
    .format B2                  show the code on a cell
    .format B2 = General        back to the general format
    .format B2 = yyyy-mm-dd     dates: yyyy mm mmm mmmm dd ddd dddd
    .format B2 = [h]:mm         durations, hours past a day included
    .formats                    every cell carrying a format

  ${paint(BOLD, "Names")}
    .name Revenue = B2:B13  name a cell or a range
    .name Rate = 0.11       name a constant
    .names                  every defined name
    .unname Revenue         remove a name

  ${paint(BOLD, "Blocks")}
    .filldown B1:B9         copy the first row of the block down
    .fillright B2:F2        copy the first column of the block across
    .copy A1:C3             take a copy of a block
    .paste D5               paste it, with references translated
    .undo / .redo           step back and forward through the edits

  ${paint(BOLD, "Rows and columns")}
    .insertrow 3 [n]        open n blank rows above row 3
    .deleterow 3 [n]        remove n rows from row 3 down
    .insertcol C [n]        open n blank columns left of column C
    .deletecol C [n]        remove n columns from column C right

  ${paint(BOLD, "What-if")}
    .goalseek B5 = 0 by B1  find the B1 that brings B5 to 0
    .goalseek B5 = 0 by B1 apply
                            and write it into B1
    .table B6 by B1 = 20..40/5
                            walk B1 from 20 to 40 in 5 steps
    .table B5,B6 by B1 = 30~5/7
                            7 steps of 5 either side of 30
    .table B6 by B1 = 25,30,35 x B2 = 500..2000/4
                            cross two inputs against one result
    .table B6 by B1 = 20..40/5 into D1
                            write the table into the sheet

  ${paint(BOLD, "Regression")}
    .regress B2:B12 by C2:C12
                            fit one column against another
    .regress E1:E11 by A1:D11
                            several predictors at once
    .regress B2:B12 by C2:C12 through zero
                            with no intercept
    .ttest A1:A9 vs B1:B9   compare two samples, Welch by default
    .ttest A1:A9 vs B1:B9 paired one-tailed
                            paired, and only one side of it

  ${paint(BOLD, "Debt")}
    .amortise 250000 at 5.5%/12 over 360
                            a schedule, the rate quoted as it would be
    .amortise 1000000 at 6%/4 over 20 balloon 400000
                            with a balance left at the end
    .amortise 50000 at 5% over 10 into D1
                            write the schedule into the sheet
    .amortise 500000 at B2:B6 + 2.25%/12 every 12 over 60
                            a rate that follows the index in B2:B6

  ${paint(BOLD, "Scenarios")}
    .scenario Base = B1:B3  capture those cells as they stand
    .scenario Down = B1=25, B2=700
                            define one explicitly
    .scenario Down          show it against the sheet
    .scenarios              every scenario
    .apply Down             write it into the sheet
    .unscenario Down        forget it
    .summary B6:B8          every scenario, read over these results

  ${paint(BOLD, "CSV")}
    .csv [formulas|display] print the sheet as CSV
    .import data.csv [A1]   read a CSV file into the sheet
    .export out.csv [formulas|display]
                            write the sheet to a CSV file

  ${paint(BOLD, "Documents")}
    .save model.json        write the whole model: cells, formats,
                            names and scenarios
    .open model.json        read one back, replacing the sheet
`;

/** How the what-if commands colour their output at this prompt. */
const INK: Ink = {
  ok: (text) => paint(BOLD, text),
  bad: (text) => paint(RED, text),
  dim: (text) => paint(DIM, text),
};

/**
 * File access, injected rather than imported.
 *
 * `handle` is deliberately free of I/O so tests can drive it directly, and
 * reaching for `node:fs` here would end that. The shell passes the real thing
 * in; a test passes an in-memory pair; anything else gets a clear refusal
 * instead of a crash.
 */
export interface FileAccess {
  read(path: string): string;
  write(path: string, text: string): void;
}

const DEMO: Record<string, string | number> = {
  A1: "Discount rate",
  B1: 0.09,
  A2: "Year",
  B2: 0,
  C2: 1,
  D2: 2,
  E2: 3,
  F2: 4,
  A3: "Free cash flow",
  B3: -250000,
  C3: 60000,
  D3: 85000,
  E3: 110000,
  F3: 140000,
  A4: "Cumulative",
  C4: "=B3+C3",
  D4: "=C4+D3",
  E4: "=D4+E3",
  F4: "=E4+F3",
  A6: "NPV",
  B6: "=B3+NPV(B1,C3:F3)",
  A7: "IRR",
  B7: "=IRR(B3:F3)",
  A8: "Profitability index",
  B8: "=NPV(B1,C3:F3)/-B3",
  A9: "Years to payback",
  B9: "=MATCH(0,C4:F4,1)+1",
  A10: "Verdict",
  B10: '=IF(B6>0,"accept","reject")',
};

function loadDemo(book: Workbook): void {
  book.setCells(DEMO);
}

function describeCell(book: Workbook, address: string): string {
  const formula = book.getFormula(address);
  const value = book.getValue(address);
  // The shell shows what the cell shows, format included, so what is printed
  // here cannot disagree with what a grid would paint.
  const rendered = book.getDisplay(address);
  const shown = rendered === "" ? paint(DIM, "(blank)") : rendered;
  const detail =
    typeof value === "object" && value !== null && "detail" in value
      ? paint(DIM, `  ${value.detail ?? ""}`)
      : "";
  const source = formula === null ? "" : paint(DIM, `   ${formula}`);
  // A spilled cell has no formula of its own, so it says where it came from
  // instead; without that, a listing shows values with no visible origin.
  const anchor = book.spillAnchorOf(address);
  const origin =
    formula !== null || anchor === null || anchor === address
      ? ""
      : paint(DIM, `   spilled from ${anchor}`);
  const region = book.spillRegionOf(address);
  const spread =
    formula === null || region === null
      ? ""
      : paint(DIM, ` -> ${formatRange(region)}`);
  const code = book.formatOf(address);
  const shownCode = code === null ? "" : paint(DIM, `   [${code}]`);
  return `  ${paint(CYAN, address)}  ${shown}${source}${spread}${origin}${shownCode}${detail}`;
}

function listCells(book: Workbook): string[] {
  const extent = book.extent();
  if (extent === null) return [paint(DIM, "  (empty sheet)")];
  const lines: string[] = [];
  for (const coord of iterateRange(extent)) {
    const address = formatA1({
      ...coord,
      colAbsolute: false,
      rowAbsolute: false,
    });
    if (book.has(address)) lines.push(describeCell(book, address));
  }
  return lines;
}

/**
 * A shell session over one workbook.
 *
 * The command handling is kept separate from the readline loop so it can be
 * driven directly by tests: `handle` takes a line and returns what would have
 * been printed, with no I/O of its own.
 */
export class ReplSession {
  private book = new Workbook();

  /**
   * The copied block, if there is one.
   *
   * It belongs to the session rather than the workbook: a clipboard outlives
   * the sheet it was taken from, which is the whole reason it stores text.
   */
  private clipboard: Clipboard | null = null;

  /**
   * The session's scenarios.
   *
   * Beside the sheet rather than inside it, so undo cannot forget them - and
   * so a structural edit has to move them explicitly, which `handle` does.
   */
  private scenarios = new ScenarioSet();

  /**
   * The column widths of the document last opened.
   *
   * The shell draws no columns, so it cannot change them, but it must not
   * lose them either: a model laid out in the browser, opened here, edited and
   * saved, should still open at its widths.
   */
  private view: DocumentView = EMPTY_VIEW;

  /**
   * Structural edits and their undoing, for the scenarios beside the sheet.
   * Asked for the scenarios on each use, since `.open` replaces the set.
   */
  private readonly history = new StructuralHistory(() => [
    scenariosBeside(() => this.scenarios),
  ]);

  /** Signals that the caller should exit; `handle` never exits by itself. */
  static readonly QUIT = Symbol("quit");

  constructor(private readonly files: FileAccess | null = null) {}

  get workbook(): Workbook {
    return this.book;
  }

  handle(line: string): string | typeof ReplSession.QUIT | null {
    return handle(
      line,
      this.book,
      (model) => {
        this.book = model === null ? new Workbook() : model.book;
        this.clipboard = null;
        this.scenarios =
          model === null ? new ScenarioSet() : model.scenarios;
        this.view = model === null ? EMPTY_VIEW : model.view;
        this.history.clear();
      },
      this.files,
      {
        get: () => this.clipboard,
        set: (clipboard) => {
          this.clipboard = clipboard;
        },
      },
      this.scenarios,
      this.view,
      this.history,
    );
  }

  get scenarioSet(): ScenarioSet {
    return this.scenarios;
  }
}

/** The session's clipboard slot, handed to the command handler. */
export interface ClipboardSlot {
  get(): Clipboard | null;
  set(clipboard: Clipboard): void;
}

const STRUCTURAL_COMMANDS: readonly [string, Axis, StructuralOperation][] = [
  [".insertrow", "row", "insert"],
  [".deleterow", "row", "delete"],
  [".insertcol", "column", "insert"],
  [".deletecol", "column", "delete"],
];

/**
 * Read the line a structural command names.
 *
 * Rows are given the way they are shown, one-based, and columns by their
 * letter — `.deletecol C` and not `.deletecol 2`. The engine indexes from zero,
 * so the conversion happens here rather than leaking a second numbering into
 * what the user types.
 */
function parseLineIndex(axis: Axis, text: string): number | null {
  if (axis === "column") {
    try {
      return labelToColumn(text);
    } catch {
      return null;
    }
  }
  if (!/^[0-9]{1,7}$/.test(text)) return null;
  const row = Number(text);
  if (row < 1 || row > MAX_ROWS) return null;
  return row - 1;
}

function structuralEdit(
  book: Workbook,
  tail: string,
  axis: Axis,
  operation: StructuralOperation,
  history: StructuralHistory,
): string {
  const usageAt = axis === "row" ? "3" : "C";
  const command = `.${operation}${axis === "row" ? "row" : "col"}`;
  const [where, howMany] = splitArgs(tail);
  if (where === undefined) {
    return paint(RED, `  usage: ${command} ${usageAt} [n]`);
  }

  const at = parseLineIndex(axis, where);
  if (at === null) {
    return paint(RED, `  ${where} is not a ${axis}`);
  }

  const count = howMany === undefined ? 1 : Number(howMany);
  if (!Number.isInteger(count) || count < 1) {
    return paint(RED, `  count must be a positive whole number: ${howMany}`);
  }

  try {
    // Scenarios are not part of the sheet, so the sheet moving cannot move
    // them. Left alone they would quietly start pointing at whatever landed
    // at the old address — and `.undo` has to move them back, which is what
    // going through the history rather than the book is for.
    history.apply(book, { axis, operation, at, count });
  } catch (error) {
    if (error instanceof StructureError) return paint(RED, `  ${error.message}`);
    throw error;
  }

  const noun = `${axis}${count === 1 ? "" : "s"}`;
  const label = axis === "row" ? String(at + 1) : where.toUpperCase();
  return operation === "insert"
    ? `  ${count} ${noun} inserted at ${label}`
    : `  ${count} ${noun} deleted from ${label}`;
}

/**
 * Read a block argument, accepting a single address as a one-cell block.
 *
 * Returns null rather than throwing so the caller can answer with a message
 * instead of a stack trace: a mistyped address is a normal thing to do at a
 * prompt, not a programmer error.
 */
/** How a block reads in a message: a one-cell block reads as the cell. */
function blockLabel(range: { start: CellRef; end: CellRef }): string {
  return range.start.col === range.end.col && range.start.row === range.end.row
    ? formatA1(range.start)
    : formatRange(range);
}

/**
 * What a document amounts to, in one line.
 *
 * Every part is counted, including the ones at zero, because the useful thing
 * to know on opening a file is whether the formats and the scenarios came with
 * it, and a line that leaves out whatever happens to be empty cannot answer
 * that.
 */
function describeModel(book: Workbook, scenarios: ScenarioSet | null): string {
  const plural = (count: number, noun: string): string =>
    `${count} ${noun}${count === 1 ? "" : "s"}`;
  return [
    plural(book.cellCount, "cell"),
    plural(book.formatCount, "format"),
    plural(book.names().length, "name"),
    plural(scenarios?.size ?? 0, "scenario"),
  ].join(", ");
}

/** Which of the three export modes a command tail asks for. */
function exportMode(tail: string): "values" | "formulas" | "display" {
  const word = tail.trim().toLowerCase();
  if (word === "formulas") return "formulas";
  if (word === "display") return "display";
  return "values";
}

function readBlock(text: string) {
  try {
    return parseA1Range(text);
  } catch (error) {
    if (error instanceof ReferenceError_) return null;
    throw error;
  }
}

/** Split a command tail into its whitespace-separated arguments. */
function splitArgs(tail: string): (string | undefined)[] {
  return tail.trim().split(/\s+/).filter((part) => part !== "");
}

function handle(
  line: string,
  book: Workbook,
  /**
   * Put a different sheet in front of the session: a document that has just
   * been read, or `null` for an empty one.
   *
   * `.reset` and `.open` are the same operation seen twice — the session's
   * sheet, scenarios and clipboard are all replaced together — and keeping
   * them one callback is what stops `.open` leaving the previous sheet's
   * scenarios sitting over the new one.
   */
  replace: (model: Model | null) => void,
  files: FileAccess | null = null,
  clipboard: ClipboardSlot | null = null,
  scenarios: ScenarioSet | null = null,
  view: DocumentView = EMPTY_VIEW,
  history: StructuralHistory = new StructuralHistory(() =>
    scenarios === null ? [] : [scenariosBeside(() => scenarios)],
  ),
): string | typeof ReplSession.QUIT | null {
  if (line === ".quit" || line === ".exit") {
    return ReplSession.QUIT;
  }

  if (line === ".help") return HELP;

  if (line.startsWith(".help ")) {
    const name = line.slice(6).trim().toUpperCase();
    const def = lookupFunction(name);
    if (def === undefined) return paint(RED, `  no function named ${name}`);
    const max = def.maxArgs === Infinity ? "..." : String(def.maxArgs);
    return `  ${paint(CYAN, def.name)}  ${def.minArgs}-${max} args\n  ${def.description}`;
  }

  if (line === ".reset") {
    replace(null);
    return "  new sheet";
  }

  if (line === ".demo") {
    loadDemo(book);
    return listCells(book).join("\n");
  }

  if (line === ".list") return listCells(book).join("\n");

  if (line === ".cycles") {
    const cycles = book.cycles();
    if (cycles.length === 0) return paint(DIM, "  no circular references");
    return cycles.map((cycle) => `  ${cycle.join(" -> ")}`).join("\n");
  }

  if (line.startsWith(".fns")) {
    const prefix = line.slice(4).trim().toUpperCase();
    const names = registeredFunctionNames().filter((name) =>
      name.startsWith(prefix),
    );
    if (names.length === 0) return paint(DIM, "  none");
    return `  ${names.join("  ")}\n  ${paint(DIM, `${names.length} function(s)`)}`;
  }

  if (line.startsWith(".show ")) {
    const [from, to] = line.slice(6).trim().split(":");
    if (from === undefined || to === undefined) {
      return paint(RED, "  usage: .show A1:C9");
    }
    const range = { start: parseA1(from), end: parseA1(to) };
    const lines: string[] = [];
    for (const coord of iterateRange(range)) {
      const address = formatA1({
        ...coord,
        colAbsolute: false,
        rowAbsolute: false,
      });
      if (book.has(address)) lines.push(describeCell(book, address));
    }
    return lines.length === 0 ? paint(DIM, "  (empty)") : lines.join("\n");
  }

  for (const [command, action] of [
    [".prec ", (address: string) => book.precedentsOf(address)],
    [".deps ", (address: string) => book.dependentsOf(address)],
  ] as const) {
    if (line.startsWith(command)) {
      const address = line.slice(command.length).trim();
      const result = action(address);
      return result.length === 0
        ? paint(DIM, "  none")
        : `  ${result.join("  ")}`;
    }
  }

  if (line.startsWith(".spill ")) {
    const address = line.slice(7).trim();
    let coord: CellRef;
    try {
      coord = parseA1(address);
    } catch {
      return paint(RED, `  ${address} is not a cell`);
    }
    const region = book.spillRegionOf(coord);
    if (region === null) {
      return paint(DIM, `  ${address} is not part of a block`);
    }
    const anchor = book.spillAnchorOf(coord) ?? address;
    const size = `${rangeHeight(region)}x${rangeWidth(region)}`;
    return [
      `  ${paint(CYAN, formatRange(region))}  ${size}, from ${anchor}`,
      paint(DIM, `  ${book.getFormula(anchor) ?? ""}`),
    ].join("\n");
  }

  if (line.startsWith(".plan ")) {
    const address = line.slice(6).trim();
    const order = book.recalculationOrder(address);
    return order.length <= 1
      ? `  ${address}` + paint(DIM, "  (nothing else would change)")
      : `  ${order.join(" -> ")}`;
  }

  if (line.startsWith(".clear ")) {
    const target = line.slice(7).trim();
    const range = readBlock(target);
    if (range === null) return paint(RED, `  ${target} is not a cell or block`);
    book.clearBlock(range);
    return `  cleared ${formatRange(range)}`;
  }

  if (line === ".undo" || line === ".redo") {
    const label = line === ".undo" ? book.undoLabel : book.redoLabel;
    const done = line === ".undo" ? history.undo(book) : history.redo(book);
    if (!done) {
      return paint(DIM, `  nothing to ${line === ".undo" ? "undo" : "redo"}`);
    }
    return `  ${line === ".undo" ? "undid" : "redid"} ${label ?? "the last edit"}`;
  }

  for (const [command, fill] of [
    [".filldown", (block: string) => book.fillDown(block)],
    [".fillright", (block: string) => book.fillRight(block)],
  ] as const) {
    if (line !== command && !line.startsWith(`${command} `)) continue;
    const target = line.slice(command.length).trim();
    if (target === "") return paint(RED, `  usage: ${command} B1:B9`);
    const range = readBlock(target);
    if (range === null) return paint(RED, `  ${target} is not a block`);
    fill(formatRange(range));
    return `  filled ${formatRange(range)}`;
  }

  if (line === ".copy" || line.startsWith(".copy ")) {
    if (clipboard === null) return paint(RED, "  no clipboard in this session");
    const target = line.slice(5).trim();
    if (target === "") return paint(RED, "  usage: .copy A1:C3");
    const range = readBlock(target);
    if (range === null) return paint(RED, `  ${target} is not a block`);
    const copied = book.copy(range);
    clipboard.set(copied);
    return `  copied ${copied.width}x${copied.height} from ${formatRange(range)}`;
  }

  if (line === ".paste" || line.startsWith(".paste ")) {
    if (clipboard === null) return paint(RED, "  no clipboard in this session");
    const held = clipboard.get();
    if (held === null) return paint(DIM, "  nothing copied yet");
    const target = line.slice(6).trim();
    if (!ADDRESS.test(target)) return paint(RED, "  usage: .paste D5");
    book.paste(held, target);
    return `  pasted ${held.width}x${held.height} at ${target.toUpperCase()}`;
  }

  if (line === ".formats") {
    const entries = book.formatEntries();
    if (entries.length === 0) return paint(DIM, "  no formats applied");
    const width = Math.max(...entries.map((entry) => entry.address.length));
    return entries
      .map(
        (entry) =>
          `  ${paint(CYAN, entry.address.padEnd(width))}  ${entry.code}`,
      )
      .join("\n");
  }

  if (line === ".format" || line.startsWith(".format ")) {
    const tail = line.slice(7).trim();
    if (tail === "") return paint(RED, "  usage: .format B2:B13 = #,##0.00");

    const equals = tail.indexOf("=");
    // With no `=` this is a question rather than an instruction: show the
    // code on that cell instead of applying one.
    if (equals < 0) {
      if (!ADDRESS.test(tail)) return paint(RED, `  ${tail} is not a cell`);
      const code = book.formatOf(tail);
      return code === null
        ? paint(DIM, `  ${tail.toUpperCase()} uses the general format`)
        : `  ${paint(CYAN, tail.toUpperCase())}  ${code}`;
    }

    const target = tail.slice(0, equals).trim();
    const code = tail.slice(equals + 1).trim();
    const range = readBlock(target);
    if (range === null) return paint(RED, `  ${target} is not a cell or block`);

    try {
      book.setFormat(range, code);
    } catch (error) {
      if (error instanceof FormatCodeError) {
        return paint(RED, `  ${error.message} (at ${error.offset})`);
      }
      throw error;
    }

    const where = blockLabel(range);
    return code === "" || isGeneralFormat(code)
      ? `  cleared the format on ${where}`
      : `  formatted ${where} as ${code}`;
  }

  if (line === ".names") {
    const names = book.names();
    if (names.length === 0) return paint(DIM, "  no names defined");
    const width = Math.max(...names.map((entry) => entry.name.length));
    return names
      .map(
        (entry) =>
          `  ${paint(CYAN, entry.name.padEnd(width))}  ${entry.target}` +
          paint(DIM, `  (${entry.binding.kind})`),
      )
      .join("\n");
  }

  if (line.startsWith(".name ")) {
    const equals = line.indexOf("=", 6);
    if (equals < 0) return paint(RED, "  usage: .name Revenue = B2:B13");
    const name = line.slice(6, equals).trim();
    const target = line.slice(equals + 1).trim();

    try {
      // A target that reads as a reference becomes one; anything else is
      // stored as the constant it looks like, using the same rules a cell uses.
      if (parseTarget(target) !== null) {
        book.defineName(name, target);
      } else {
        book.setName(name, interpretInput(target).literal);
      }
    } catch (error) {
      if (error instanceof NameError) return paint(RED, `  ${error.message}`);
      throw error;
    }

    const binding = book.lookupName(name);
    return `  ${name.toUpperCase()} = ${target}` + paint(DIM, `  (${binding?.kind})`);
  }

  if (line.startsWith(".unname ")) {
    const name = line.slice(8).trim();
    return book.deleteName(name)
      ? `  removed ${name.toUpperCase()}`
      : paint(RED, `  no name called ${name}`);
  }

  for (const [command, axis, operation] of STRUCTURAL_COMMANDS) {
    if (line !== command && !line.startsWith(`${command} `)) continue;
    return structuralEdit(
      book,
      line.slice(command.length),
      axis,
      operation,
      history,
    );
  }

  if (line === ".scenarios") {
    if (scenarios === null) return paint(RED, "  no scenarios in this session");
    return scenarioCommand(book, scenarios, "", INK);
  }

  if (line === ".scenario" || line.startsWith(".scenario ")) {
    if (scenarios === null) return paint(RED, "  no scenarios in this session");
    return scenarioCommand(book, scenarios, line.slice(9), INK);
  }

  if (line === ".apply" || line.startsWith(".apply ")) {
    if (scenarios === null) return paint(RED, "  no scenarios in this session");
    return applyScenarioCommand(book, scenarios, line.slice(6), INK);
  }

  if (line === ".unscenario" || line.startsWith(".unscenario ")) {
    if (scenarios === null) return paint(RED, "  no scenarios in this session");
    return forgetScenarioCommand(scenarios, line.slice(11), INK);
  }

  if (line === ".summary" || line.startsWith(".summary ")) {
    if (scenarios === null) return paint(RED, "  no scenarios in this session");
    return summaryCommand(book, scenarios, line.slice(8), INK);
  }

  if (line === ".goalseek" || line.startsWith(".goalseek ")) {
    return goalSeekCommand(book, line.slice(9), INK);
  }

  if (line === ".amortise" || line.startsWith(".amortise ")) {
    return amortiseCommand(book, line.slice(9), INK);
  }

  if (line === ".regress" || line.startsWith(".regress ")) {
    return regressCommand(book, line.slice(8), INK);
  }

  if (line === ".ttest" || line.startsWith(".ttest ")) {
    return tTestCommand(book, line.slice(6), INK);
  }

  if (line === ".table" || line.startsWith(".table ")) {
    return tableCommand(book, line.slice(6), INK);
  }

  if (line === ".csv" || line.startsWith(".csv ")) {
    const text = exportCsv(book, {
      mode: exportMode(line.slice(4)),
      newline: "\n",
    });
    return text === "" ? paint(DIM, "  (empty sheet)") : text;
  }

  if (line.startsWith(".import ")) {
    if (files === null) return paint(RED, "  no file access in this session");
    const [path, origin] = splitArgs(line.slice(8));
    if (path === undefined) return paint(RED, "  usage: .import data.csv [A1]");
    const result = importCsv(book, files.read(path), {
      ...(origin === undefined ? {} : { origin }),
    });
    return result.range === null
      ? paint(DIM, "  nothing to import")
      : `  ${result.cells} cell(s) into ${formatRange(result.range)}`;
  }

  if (line.startsWith(".export ")) {
    if (files === null) return paint(RED, "  no file access in this session");
    const [path, mode] = splitArgs(line.slice(8));
    if (path === undefined) {
      return paint(RED, "  usage: .export out.csv [formulas]");
    }
    const text = exportCsv(book, { mode: exportMode(mode ?? "") });
    files.write(path, text);
    return `  ${book.cellCount} cell(s) to ${path}`;
  }

  if (line === ".save" || line.startsWith(".save ")) {
    if (files === null) return paint(RED, "  no file access in this session");
    const [path] = splitArgs(line.slice(5));
    if (path === undefined) return paint(RED, "  usage: .save model.json");
    let text: string;
    try {
      text = writeDocument(book, scenarios ?? undefined, view);
    } catch (error) {
      if (error instanceof DocumentError) return paint(RED, `  ${error.message}`);
      throw error;
    }
    files.write(path, text);
    return `  ${describeModel(book, scenarios)} to ${path}`;
  }

  if (line === ".open" || line.startsWith(".open ")) {
    if (files === null) return paint(RED, "  no file access in this session");
    const [path] = splitArgs(line.slice(5));
    if (path === undefined) return paint(RED, "  usage: .open model.json");
    let model: Model;
    try {
      model = readDocument(files.read(path));
    } catch (error) {
      if (error instanceof DocumentError) return paint(RED, `  ${error.message}`);
      throw error;
    }
    // Replacing rather than merging: a document is a whole sheet, and reading
    // one into the sheet already open would leave the previous model's cells
    // wherever the new one has nothing, which is not a file having been
    // opened. The scenarios go with it for the same reason.
    replace(model);
    return `  ${describeModel(model.book, model.scenarios)} from ${path}`;
  }

  if (line.startsWith(".")) {
    return paint(RED, `  unknown command: ${line.split(" ")[0]}`);
  }

  const assignment = ASSIGNMENT.exec(line);
  if (assignment !== null) {
    const address = assignment[1]!;
    book.setCell(address, assignment[2]!);
    return describeCell(book, address);
  }

  if (ADDRESS.test(line)) {
    return describeCell(book, line);
  }

  return paint(RED, "  not understood - try .help");
}
