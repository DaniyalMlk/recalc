/**
 * The shell's what-if commands, kept out of the shell.
 *
 * Parsing `.goalseek B5 = 0 by B1` and rendering the answer are two different
 * jobs from reading a line of input, and only the first two are worth testing
 * directly. Both are pure: text in, text out, with the workbook as the only
 * thing they touch.
 */

import {
  formatA1,
  formatRange,
  iterateRange,
  normalizeRange,
  parseA1,
  parseA1Range,
  rangeHeight,
  rangeWidth,
} from "../engine/reference.js";
import type { RangeRef } from "../engine/reference.js";
import { ReferenceError_ } from "../engine/reference.js";
import type { Value } from "../engine/value.js";
import type { Workbook } from "../engine/workbook.js";
import {
  TTestError,
  parseTTestCommand,
  runTTest,
} from "./ttest.js";
import type { TTestReport } from "./ttest.js";
import { parseAxis } from "./axis.js";
import { applyGoalSeek, goalSeek } from "./goalseek.js";
import {
  TableError,
  oneWayTable,
  twoWayTable,
  writeOneWayTable,
  writeTwoWayTable,
} from "./table.js";
import type { OneWayTable, TwoWayTable } from "./table.js";
import {
  ScheduleError,
  amortisationSchedule,
  indexedSchedule,
  indexedSteps,
  steppedSchedule,
  writeSchedule,
} from "./amortisation.js";
import type { IndexedRate, RateStep, Schedule } from "./amortisation.js";
import { RegressionError, parseRegressCommand, summarise } from "./regression.js";
import type { Summary } from "./regression.js";

/** How the caller wants a line of output decorated. */
export interface Ink {
  ok(text: string): string;
  bad(text: string): string;
  dim(text: string): string;
}

/** No decoration at all, which is what the tests want. */
export const PLAIN: Ink = {
  ok: (text) => text,
  bad: (text) => text,
  dim: (text) => text,
};

/** `B5 = 0 by B1 [apply]` */
const GOAL_SEEK =
  /^(\$?[A-Za-z]{1,3}\$?[0-9]{1,7})\s*=\s*(\S+)\s+by\s+(\$?[A-Za-z]{1,3}\$?[0-9]{1,7})\s*(apply)?$/i;

const ADDRESS = /^\$?[A-Za-z]{1,3}\$?[0-9]{1,7}$/;

function address(text: string): string | null {
  if (!ADDRESS.test(text.trim())) return null;
  try {
    const coord = parseA1(text.trim());
    return formatA1({ ...coord, colAbsolute: false, rowAbsolute: false });
  } catch (error) {
    if (error instanceof ReferenceError_) return null;
    throw error;
  }
}

/** Six significant figures, trailing zeros dropped. */
function short(value: number): string {
  if (!Number.isFinite(value)) return "n/a";
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return String(value);
  return String(Number(value.toPrecision(8)));
}

/** One computed value, as a table cell. */
function cell(value: Value): string {
  if (value === null) return "";
  if (typeof value === "number") return short(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "string") return value;
  return value.code;
}

export const GOAL_SEEK_USAGE = "usage: .goalseek B5 = 0 by B1 [apply]";

/**
 * `.goalseek <target> = <value> by <changing> [apply]`
 *
 * Without `apply` the sheet is not touched: the answer is reported and
 * whoever asked decides. That is the safer default for a command that would
 * otherwise silently overwrite an assumption.
 */
export function goalSeekCommand(
  book: Workbook,
  tail: string,
  ink: Ink = PLAIN,
): string {
  const match = GOAL_SEEK.exec(tail.trim());
  if (match === null) return ink.bad(`  ${GOAL_SEEK_USAGE}`);

  const target = address(match[1]!);
  const changing = address(match[3]!);
  if (target === null || changing === null) {
    return ink.bad(`  ${GOAL_SEEK_USAGE}`);
  }

  const to = Number(match[2]!);
  if (!Number.isFinite(to)) {
    return ink.bad(`  the goal must be a number: ${match[2]}`);
  }

  const commit = match[4] !== undefined;
  const request = { target, to, changing };
  const result = commit
    ? applyGoalSeek(book, request)
    : goalSeek(book, request);

  if (!result.converged) {
    const detail = result.message ?? "the search did not converge";
    const closest =
      result.evaluations === 0
        ? ""
        : ink.dim(
            `\n  closest: ${changing} = ${short(result.value)} gives ` +
              `${target} = ${short(result.achieved)} ` +
              `after ${result.evaluations} recalculation(s)`,
          );
    return ink.bad(`  ${detail}`) + closest;
  }

  // Inside the tolerance is arrival, by the caller's own definition, so the
  // line says the goal rather than giving eight significant figures to a
  // residual that means nothing at this scale.
  const reached =
    Math.abs(result.achieved - to) <= result.tolerance ? to : result.achieved;

  const applied = commit
    ? `  ${changing} set to ${short(result.value)}`
    : `  ${changing} = ${short(result.value)}` +
      ink.dim("  (not applied - add `apply` to write it)");

  return (
    `${applied}\n` +
    ink.dim(
      `  ${target} reaches ${short(reached)} ` +
        `from ${short(result.startedFrom)} ` +
        `in ${result.evaluations} recalculation(s)`,
    )
  );
}

export const TABLE_USAGE =
  "usage: .table B6 by B1 = 20..40/5 [x B2 = 500..2000/4] [into D1]";

/** `B5,B6 by B1 = 20..40/5 x B2 = 1,2,3 into D1` */
interface TableCommand {
  readonly results: string[];
  readonly rowInput: string;
  readonly rowAxis: string;
  readonly columnInput?: string;
  readonly columnAxis?: string;
  readonly into?: string;
}

/**
 * Pull a command apart on its keywords.
 *
 * `into` is taken from the end first, then `x` splits the two axes, and each
 * axis splits on its own `=`. Doing it in that order means an axis is free to
 * contain a comma, a `..` or a formula without any of them being mistaken for
 * structure.
 */
export function parseTableCommand(tail: string): TableCommand | string {
  let rest = tail.trim();
  if (rest === "") return TABLE_USAGE;

  let into: string | undefined;
  const intoAt = rest.search(/\s+into\s+/i);
  if (intoAt >= 0) {
    const target = rest.slice(intoAt).replace(/^\s+into\s+/i, "").trim();
    const parsed = address(target);
    if (parsed === null) return `${target} is not a cell`;
    into = parsed;
    rest = rest.slice(0, intoAt);
  }

  const byAt = rest.search(/\s+by\s+/i);
  if (byAt < 0) return TABLE_USAGE;

  const resultText = rest.slice(0, byAt).trim();
  const results: string[] = [];
  for (const part of resultText.split(",")) {
    const parsed = address(part);
    if (parsed === null) return `${part.trim()} is not a cell`;
    results.push(parsed);
  }

  let axes = rest.slice(byAt).replace(/^\s+by\s+/i, "");
  let columnInput: string | undefined;
  let columnAxis: string | undefined;

  const crossAt = axes.search(/\s+x\s+/i);
  if (crossAt >= 0) {
    const second = axes.slice(crossAt).replace(/^\s+x\s+/i, "");
    const split = splitAxis(second);
    if (typeof split === "string") return split;
    columnInput = split.input;
    columnAxis = split.axis;
    axes = axes.slice(0, crossAt);
  }

  const first = splitAxis(axes);
  if (typeof first === "string") return first;

  return {
    results,
    rowInput: first.input,
    rowAxis: first.axis,
    ...(columnInput === undefined ? {} : { columnInput }),
    ...(columnAxis === undefined ? {} : { columnAxis }),
    ...(into === undefined ? {} : { into }),
  };
}

function splitAxis(text: string): { input: string; axis: string } | string {
  const equals = text.indexOf("=");
  if (equals < 0) return TABLE_USAGE;
  const input = address(text.slice(0, equals));
  if (input === null) return `${text.slice(0, equals).trim()} is not a cell`;
  const axis = text.slice(equals + 1).trim();
  if (axis === "") return "an axis needs some values";
  return { input, axis };
}

/** `.table ...` — build a sensitivity table and print it. */
export function tableCommand(
  book: Workbook,
  tail: string,
  ink: Ink = PLAIN,
): string {
  const parsed = parseTableCommand(tail);
  if (typeof parsed === "string") return ink.bad(`  ${parsed}`);

  try {
    if (parsed.columnInput !== undefined && parsed.columnAxis !== undefined) {
      const first = parsed.results[0];
      if (first === undefined || parsed.results.length !== 1) {
        return ink.bad("  a two-way table reads exactly one result cell");
      }
      const table = twoWayTable(book, {
        rowInput: parsed.rowInput,
        rowValues: parseAxis(parsed.rowAxis),
        columnInput: parsed.columnInput,
        columnValues: parseAxis(parsed.columnAxis),
        result: first,
      });
      if (parsed.into !== undefined) {
        const { cells } = writeTwoWayTable(book, parsed.into, table);
        return `  ${cells} cell(s) written at ${parsed.into}`;
      }
      return renderTwoWay(table, ink);
    }

    const table = oneWayTable(book, {
      input: parsed.rowInput,
      values: parseAxis(parsed.rowAxis),
      results: parsed.results,
    });
    if (parsed.into !== undefined) {
      const { cells } = writeOneWayTable(book, parsed.into, table);
      return `  ${cells} cell(s) written at ${parsed.into}`;
    }
    return renderOneWay(table, ink);
  } catch (error) {
    if (error instanceof TableError) return ink.bad(`  ${error.message}`);
    throw error;
  }
}

/** Lay out rows of text in aligned, right-justified columns. */
function grid(rows: readonly (readonly string[])[]): string[] {
  const widths: number[] = [];
  for (const row of rows) {
    row.forEach((text, i) => {
      widths[i] = Math.max(widths[i] ?? 0, text.length);
    });
  }
  return rows.map(
    (row) =>
      "  " +
      row.map((text, i) => text.padStart(widths[i] ?? 0)).join("  "),
  );
}

function renderOneWay(table: OneWayTable, ink: Ink): string {
  if (table.values.length === 0) return ink.dim("  (no values to try)");
  const header = [table.input, ...table.results];
  const body = table.values.map((value, r) => [
    value,
    ...(table.rows[r] ?? []).map(cell),
  ]);
  const lines = grid([header, ...body]);
  const [first, ...rest] = lines;
  return [ink.ok(first ?? ""), ...rest].join("\n");
}

function renderTwoWay(table: TwoWayTable, ink: Ink): string {
  if (table.rowValues.length === 0 || table.columnValues.length === 0) {
    return ink.dim("  (no values to try)");
  }
  const header = [table.result, ...table.columnValues];
  const body = table.rowValues.map((value, r) => [
    value,
    ...(table.grid[r] ?? []).map(cell),
  ]);
  const lines = grid([header, ...body]);
  const [first, ...rest] = lines;
  return [ink.ok(first ?? ""), ...rest].join("\n");
}


// ---------------------------------------------------------------------------
// `.amortise`
// ---------------------------------------------------------------------------

const AMORTISE_USAGE =
  "usage: .amortise 250000 at 5.5%/12 over 360 " +
  "[then 7% from 121] [in advance] [balloon 100000] [into D1], " +
  "or at B2:B31 + 2.25%/12 every 12 [from 61] [floor 0.5%] [cap 9%] [adjust 2%] " +
  "[first-adjust 5%] for a rate that follows an index";

const CELL = String.raw`\$?[A-Za-z]{1,3}\$?[0-9]{1,7}`;

/**
 * `at B2:B31 + 2.25%/12 every 12 from 61`: the margin signed, the divisor
 * optional, and the period of the first reset optional after the interval.
 */
const INDEX_CLAUSE = new RegExp(
  String.raw`\s+at\s+(${CELL}:${CELL})\s*([+-])\s*([0-9.]+%?)` +
    String.raw`(?:\s*\/\s*(\S+?))?\s+every\s+(\S+)(?:\s+from\s+(\S+))?`,
  "i",
);

/** A range after `at` written any other way, so the usage can say what is missing. */
const INDEX_START = new RegExp(String.raw`\s+at\s+${CELL}:${CELL}`, "i");

/** Where a floating rate's fixings are and how to read them, before the sheet is. */
interface IndexClause {
  readonly range: RangeRef;
  readonly margin: number;
  readonly perYear: number;
  readonly every: number;
  readonly firstReset: number | undefined;
  readonly floor: number | undefined;
  readonly cap: number | undefined;
  readonly adjust: number | undefined;
  readonly firstAdjust: number | undefined;
}

interface AmortiseCommand {
  readonly principal: number;
  /** The periodic rate, or NaN when the rate follows an index instead. */
  readonly rate: number;
  readonly periods: number;
  /** What is still owed at the end, as a positive amount. */
  readonly balloon: number;
  /** 1 when payments are made at the start of each period. */
  readonly type: 0 | 1;
  readonly into?: string | undefined;
  /** Rate changes, in the order they were written. */
  readonly steps: readonly RateStep[];
  /** Present when the rate follows an index read off the sheet. */
  readonly index: IndexClause | undefined;
}

/**
 * `250000 at 5.5%/12 over 360 [in advance] [balloon 100000] [into D1]`
 *
 * The rate is written the way it is quoted — an annual percentage over the
 * number of payments in a year — because that is how a term sheet states it,
 * and dividing it by hand before typing is exactly the step people get wrong.
 */
export function parseAmortiseCommand(tail: string): AmortiseCommand | string {
  const text = tail.trim();
  if (text === "") return AMORTISE_USAGE;

  let rest = text;
  let into: string | undefined;
  const intoMatch = /\s+into\s+(\S+)$/i.exec(rest);
  if (intoMatch !== null) {
    const target = address(intoMatch[1]!);
    if (target === null) return `not a cell address: ${intoMatch[1]}`;
    into = target;
    rest = rest.slice(0, intoMatch.index);
  }

  // `in advance` is read before the balloon so the two can be written in
  // either order, and it is spelled in words rather than as `type 1` because
  // the shell is the surface a person types at.
  let type: 0 | 1 = 0;
  const advanceMatch = /\s+in\s+advance\b/i.exec(rest);
  if (advanceMatch !== null) {
    type = 1;
    rest = rest.slice(0, advanceMatch.index) + rest.slice(advanceMatch.index + advanceMatch[0].length);
  }

  // `then <rate> from <period>`, repeatable, lifted out before the balloon
  // and the main pattern so that either of those may be written after it.
  // A step's rate is quoted the way the loan's own is; written without a
  // divisor it inherits the loan's, since a term sheet quoting 5.5%/12 goes
  // on to quote the reset as 7% and means 7%/12 by it.
  const quotedSteps: { rate: number; perYear: number | null; from: number }[] = [];
  const stepPattern = /\s+then\s+(\S+?)(?:\s*\/\s*(\d+(?:\.\d+)?))?\s+from\s+(\S+)/gi;
  let stepMatch = stepPattern.exec(rest);
  while (stepMatch !== null) {
    const quoted = rate_(stepMatch[1]!);
    if (quoted === null) return `not a rate: ${stepMatch[1]}`;
    let perYear: number | null = null;
    if (stepMatch[2] !== undefined) {
      const divisor = Number(stepMatch[2]);
      if (!Number.isFinite(divisor) || divisor <= 0) {
        return `not a number of periods a year: ${stepMatch[2]}`;
      }
      perYear = divisor;
    }
    const from = Number(stepMatch[3]);
    if (!Number.isInteger(from) || from < 2) {
      return `not a period a rate can step at: ${stepMatch[3]}`;
    }
    quotedSteps.push({ rate: quoted, perYear, from });
    stepMatch = stepPattern.exec(rest);
  }
  rest = rest.replace(stepPattern, "");

  // `floor` and `cap` belong to an index, and are lifted out wherever they
  // were written so either may come before the balloon or after it.
  const bound = (word: string): number | null | undefined => {
    const pattern = new RegExp(String.raw`\s+${word}\s+(\S+)`, "i");
    const found = pattern.exec(rest);
    if (found === null) return undefined;
    rest = rest.slice(0, found.index) + rest.slice(found.index + found[0].length);
    return rate_(found[1]!);
  };
  // Lifted out before `adjust`, though `adjust` could not match inside it:
  // the pattern wants a space before the word, and here there is a hyphen.
  const firstAdjustQuoted = bound("first-adjust");
  if (firstAdjustQuoted === null) return "not a rate for the first adjustment cap";
  const floorQuoted = bound("floor");
  if (floorQuoted === null) return "not a rate for the floor";
  const capQuoted = bound("cap");
  if (capQuoted === null) return "not a rate for the cap";
  const adjustQuoted = bound("adjust");
  if (adjustQuoted === null) return "not a rate for the adjustment cap";

  let indexQuoted: Omit<IndexClause, "floor" | "cap" | "adjust" | "firstAdjust"> | undefined;
  const indexMatch = INDEX_CLAUSE.exec(rest);
  if (indexMatch !== null) {
    let range: RangeRef;
    try {
      range = normalizeRange(parseA1Range(indexMatch[1]!));
    } catch {
      return `not a block of cells: ${indexMatch[1]}`;
    }
    const margin = rate_(indexMatch[3]!);
    if (margin === null) return `not a margin: ${indexMatch[3]}`;
    let perYear = 1;
    if (indexMatch[4] !== undefined) {
      const divisor = Number(indexMatch[4]);
      if (!Number.isFinite(divisor) || divisor <= 0) {
        return `not a number of periods a year: ${indexMatch[4]}`;
      }
      perYear = divisor;
    }
    const every = Number(indexMatch[5]);
    if (!Number.isInteger(every) || every < 1) {
      return `not a number of periods between resets: ${indexMatch[5]}`;
    }
    let firstReset: number | undefined;
    if (indexMatch[6] !== undefined) {
      firstReset = Number(indexMatch[6]);
      if (!Number.isInteger(firstReset) || firstReset < 2) {
        return `not a period for the first reset, 2 or later: ${indexMatch[6]}`;
      }
    }
    indexQuoted = {
      range,
      margin: (indexMatch[2] === "-" ? -margin : margin) / perYear,
      perYear,
      every,
      firstReset,
    };
    rest =
      rest.slice(0, indexMatch.index) +
      rest.slice(indexMatch.index + indexMatch[0].length);
  } else if (INDEX_START.test(rest)) {
    return "an index is written with its margin and how often it resets: at B2:B31 + 2.25%/12 every 12";
  }

  if (
    indexQuoted === undefined &&
    (floorQuoted !== undefined ||
      capQuoted !== undefined ||
      adjustQuoted !== undefined ||
      firstAdjustQuoted !== undefined)
  ) {
    return "a floor, a cap and an adjustment cap belong to a rate that follows an index";
  }
  if (indexQuoted !== undefined && quotedSteps.length > 0) {
    return "a rate that follows an index does not also take written steps";
  }

  let balloon = 0;
  const balloonMatch = /\s+balloon\s+(\S+)$/i.exec(rest);
  if (balloonMatch !== null) {
    const amount = amount_(balloonMatch[1]!);
    if (amount === null) return `not an amount: ${balloonMatch[1]}`;
    balloon = amount;
    rest = rest.slice(0, balloonMatch.index);
  }

  if (indexQuoted !== undefined) {
    const floating = /^(\S+)\s+over\s+(\S+)$/i.exec(rest.trim());
    if (floating === null) return AMORTISE_USAGE;
    const principal = amount_(floating[1]!);
    if (principal === null) return `not an amount: ${floating[1]}`;
    const periods = Number(floating[2]);
    if (!Number.isInteger(periods) || periods < 1) {
      return `not a whole number of periods: ${floating[2]}`;
    }
    const perYear = indexQuoted.perYear;
    return {
      principal,
      rate: Number.NaN,
      periods,
      balloon,
      type,
      into,
      steps: [],
      index: {
        ...indexQuoted,
        floor: floorQuoted === undefined ? undefined : floorQuoted / perYear,
        cap: capQuoted === undefined ? undefined : capQuoted / perYear,
        adjust: adjustQuoted === undefined ? undefined : adjustQuoted / perYear,
        firstAdjust: firstAdjustQuoted === undefined ? undefined : firstAdjustQuoted / perYear,
      },
    };
  }

  const main =
    /^(\S+)\s+at\s+(\S+?)(?:\s*\/\s*(\S+))?\s+over\s+(\S+)$/i.exec(rest.trim());
  if (main === null) return AMORTISE_USAGE;

  const principal = amount_(main[1]!);
  if (principal === null) return `not an amount: ${main[1]}`;
  const quoted = rate_(main[2]!);
  if (quoted === null) return `not a rate: ${main[2]}`;
  let perYear = 1;
  if (main[3] !== undefined) {
    const divisor = Number(main[3]);
    if (!Number.isFinite(divisor) || divisor <= 0) {
      return `not a number of periods a year: ${main[3]}`;
    }
    perYear = divisor;
  }
  const periods = Number(main[4]);
  if (!Number.isInteger(periods) || periods < 1) {
    return `not a whole number of periods: ${main[4]}`;
  }

  const steps = quotedSteps.map((step) => ({
    from: step.from,
    rate: step.rate / (step.perYear ?? perYear),
  }));

  return {
    principal,
    rate: quoted / perYear,
    periods,
    balloon,
    type,
    into,
    steps,
    index: undefined,
  };
}

/**
 * Read a floating rate's fixings off the sheet, as periodic rates.
 *
 * A line of cells only: a block has no single order to read a curve in, and
 * guessing rows-first is how a curve comes out transposed without a murmur.
 * Every cell has to hold a number, and the first that does not is named,
 * since a blank in a curve is a missing fixing rather than a zero one.
 */
function readFixings(book: Workbook, range: RangeRef, perYear: number): number[] | string {
  if (rangeHeight(range) > 1 && rangeWidth(range) > 1) {
    return `${formatRange(range)} is a block; the fixings have to be one row or one column`;
  }
  const fixings: number[] = [];
  for (const coord of iterateRange(range)) {
    const value = book.getValue(coord);
    const where = formatA1({ ...coord, colAbsolute: false, rowAbsolute: false });
    if (typeof value !== "number") {
      const held =
        value === null
          ? "is blank"
          : typeof value === "object"
            ? `holds ${value.code}`
            : `holds ${typeof value === "string" ? "text" : "a logical"}`;
      return `${where} ${held}, and every fixing has to be a number`;
    }
    fixings.push(value / perYear);
  }
  return fixings;
}

function amount_(text: string): number | null {
  const cleaned = text.replace(/[_,]/g, "");
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function rate_(text: string): number | null {
  if (text.endsWith("%")) {
    const value = Number(text.slice(0, -1));
    return Number.isFinite(value) ? value / 100 : null;
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** `.amortise ...` — build a debt schedule and print it, or lay it into the sheet. */
export function amortiseCommand(
  book: Workbook,
  tail: string,
  ink: Ink = PLAIN,
): string {
  const parsed = parseAmortiseCommand(tail);
  if (typeof parsed === "string") return ink.bad(`  ${parsed}`);

  try {
    const terms = {
      rate: parsed.rate,
      nper: parsed.periods,
      pv: parsed.principal,
      fv: -parsed.balloon,
      type: parsed.type,
    };
    let unread = "";
    let schedule: Schedule;
    if (parsed.index !== undefined) {
      const clause = parsed.index;
      const fixings = readFixings(book, clause.range, clause.perYear);
      if (typeof fixings === "string") return ink.bad(`  ${fixings}`);
      const index: IndexedRate = {
        fixings,
        margin: clause.margin,
        every: clause.every,
        ...(clause.firstReset === undefined ? {} : { firstReset: clause.firstReset }),
        ...(clause.floor === undefined ? {} : { indexFloor: clause.floor }),
        ...(clause.cap === undefined ? {} : { rateCap: clause.cap }),
        ...(clause.adjust === undefined ? {} : { adjustmentCap: clause.adjust }),
        ...(clause.firstAdjust === undefined
          ? {}
          : { firstAdjustmentCap: clause.firstAdjust }),
      };
      schedule = indexedSchedule(
        { nper: terms.nper, pv: terms.pv, fv: terms.fv, type: terms.type },
        index,
      );
      const read = indexedSteps(schedule.periods.length, index).fixingsRead;
      if (read < fixings.length) {
        unread = `  ${read} of the ${fixings.length} fixings in ${formatRange(clause.range)} read; the term ends before the rest`;
      }
    } else {
      schedule =
        parsed.steps.length > 0
          ? steppedSchedule(terms, parsed.steps)
          : amortisationSchedule(terms);
    }
    if (parsed.into !== undefined) {
      const { cells } = writeSchedule(book, parsed.into, schedule);
      const written = `  ${cells} cell(s) written at ${parsed.into}`;
      return unread === "" ? written : `${written}\n${ink.dim(unread)}`;
    }
    const table = renderSchedule(schedule, ink);
    return unread === "" ? table : `${table}\n${ink.dim(unread)}`;
  } catch (error) {
    if (error instanceof ScheduleError) return ink.bad(`  ${error.message}`);
    throw error;
  }
}

/**
 * Print a schedule, eliding the middle when it is long.
 *
 * A 360-row schedule scrolled past is worse than useless. What a reader checks
 * is the first rows, the last rows and the totals, so those are what a long
 * schedule prints, with a count of what was left out.
 */
function renderSchedule(schedule: Schedule, ink: Ink): string {
  // A rate column is only worth its width once there is more than one rate to
  // put in it, which for a loan on a single rate is the loan's own heading.
  const stepped = schedule.segments.length > 1;
  const header = [
    "period",
    ...(stepped ? ["rate"] : []),
    "opening",
    "payment",
    "interest",
    "principal",
    "closing",
  ];
  const row = (period: Schedule["periods"][number]): string[] => [
    String(period.period),
    ...(stepped ? [`${(period.rate * 100).toFixed(4)}%`] : []),
    short(period.opening),
    short(period.payment),
    short(period.interest),
    short(period.principal),
    short(period.closing),
  ];

  const gap = new Array(header.length - 1).fill("");
  const shown = schedule.periods.length <= 14
    ? schedule.periods.map(row)
    : [
        ...schedule.periods.slice(0, 6).map(row),
        [`… ${schedule.periods.length - 12} more`, ...gap],
        ...schedule.periods.slice(-6).map(row),
      ];

  const totals = [
    "total",
    ...(stepped ? [""] : []),
    "",
    short(schedule.totalInterest + schedule.totalPrincipal),
    short(schedule.totalInterest),
    short(schedule.totalPrincipal),
    "",
  ];

  const lines = grid([header, ...shown, totals]);
  const [first, ...rest] = lines;
  const last = rest.pop() ?? "";
  return [ink.ok(first ?? ""), ...rest, ink.dim(last)].join("\n");
}

export const REGRESS_USAGE =
  "usage: .regress B2:B12 by C2:F12 [as power] [through zero]";

/**
 * `.regress <y> by <x> [as <curve>] [through zero]`
 *
 * A fit, laid out the way a summary is read rather than the way `LINEST`
 * returns it: one line per term with its coefficient, standard error and t
 * statistic, then the fit's own statistics underneath.
 */
export function regressCommand(
  book: Workbook,
  tail: string,
  ink: Ink = PLAIN,
): string {
  const parsed = parseRegressCommand(tail);
  if (typeof parsed === "string") return ink.bad(`  ${parsed}`);

  try {
    return renderSummary(
      summarise(book, parsed.y, parsed.x, parsed.withIntercept, parsed.model),
      ink,
    );
  } catch (error) {
    if (error instanceof RegressionError) return ink.bad(`  ${error.message}`);
    throw error;
  }
}

/**
 * A probability, rounded to where it stops being readable.
 *
 * Eight significant figures on a p-value is noise — nobody acts on the seventh
 * digit of 0.0431 — but the exponent matters, so a small one keeps its
 * magnitude rather than collapsing to `0`.
 */
function probability(value: number): string {
  if (!Number.isFinite(value)) return "n/a";
  if (value === 0) return "0";
  if (value < 1e-4) return value.toExponential(2);
  return value.toFixed(6);
}

function renderSummary(summary: Summary, ink: Ink): string {
  const header = ["term", "coefficient", "std error", "t", "p"];
  // A dropped column's row carries a zero coefficient and nothing else, which
  // reads as "measured, and exactly nothing" unless it is marked. The mark
  // goes on the label, where a reader is already looking for the column.
  const rows = summary.terms.map((term) => [
    term.counted ? term.label : `${term.label} (dropped)`,
    short(term.coefficient),
    term.counted ? short(term.standardError) : "—",
    term.counted ? short(term.t) : "—",
    term.counted ? probability(term.p) : "—",
  ]);
  const lines = grid([header, ...rows]);
  const [first, ...rest] = lines;

  // Adjusted R-squared beside the raw one, because the raw one can only go up
  // as columns are added and on its own says nothing about whether they helped.
  // The rank is printed only when a column was dropped as dependent, which is
  // the one case where the degrees of freedom cannot be worked out from the
  // predictor count. A line on every fit would be one more thing to interpret;
  // a line here says a column did not count.
  const columns = summary.predictors + (summary.withIntercept ? 1 : 0);

  // Every statistic here belongs to the fit in the space it was taken in, so
  // a model fitted on a transform says which space that was, and labels its
  // R-squared accordingly rather than leaving the reader to assume `y`.
  const transformed = summary.fittedOn !== "y";
  const stats = grid([
    ["observations", String(summary.observations)],
    ["predictors", String(summary.predictors)],
    ...(summary.rank < columns
      ? [
          ["columns that counted", String(summary.rank)] as [string, string],
          // Named, rather than left to be inferred from a zero. Which of a
          // dependent set is dropped follows the order the columns were given
          // in and not the data, so this says what the fit did without.
          //
          // Always a predictor: the columns are visited left to right, so the
          // intercept is kept whenever one was asked for, and a rank below
          // the column count means some predictor went.
          ["fitted without", summary.dropped.join(", ")] as [string, string],
        ]
      : []),
    ["degrees of freedom", String(summary.df)],
    ...(transformed
      ? [
          ["fitted on", summary.fittedOn] as [string, string],
          [`r squared (on ${summary.fittedOn})`, short(summary.rSquared)] as [string, string],
          ["r squared (on the data)", short(summary.rSquaredOnData)] as [string, string],
        ]
      : [["r squared", short(summary.rSquared)] as [string, string]]),
    ["adjusted r squared", short(summary.adjustedRSquared)],
    ["standard error", short(summary.standardError)],
    ["f", short(summary.f)],
    ["significance f", probability(summary.significanceF)],
  ]).map((line) => ink.dim(line));

  return [
    ink.ok(first ?? ""),
    ...rest,
    ...(summary.curve === null ? [] : ["", ink.ok(`  ${curveLine(summary)}`)]),
    "",
    ...stats,
  ].join("\n");
}

/**
 * The curve written out in its own parameters.
 *
 * The point of the line is that the number a reader wants is not the one in
 * the table above it: the table carries the log-space intercept, and the
 * curve's `b` is its exponential.
 */
function curveLine(summary: Summary): string {
  const curve = summary.curve;
  if (curve === null) return "";
  const labels = summary.terms
    .filter((term) => term.label !== "intercept")
    .map((term) => term.label);
  const parts = curve.factors.map((factor, index) => {
    const name = labels[index] ?? `x${index + 1}`;
    return summary.model === "power"
      ? `${name}^${short(factor)}`
      : `${short(factor)}^${name}`;
  });
  return `y = ${short(curve.scale)} · ${parts.join(" · ")}`;
}

/**
 * `.ttest <a> vs <b> [paired|pooled|welch] [one-tailed]`
 *
 * The comparison laid out with the things that decide how to read it: how many
 * observations each side had, what each mean and spread was, and the
 * difference the test is about — then the statistic, its degrees of freedom
 * and the probability.
 */
export function tTestCommand(
  book: Workbook,
  tail: string,
  ink: Ink = PLAIN,
): string {
  const parsed = parseTTestCommand(tail);
  if (typeof parsed === "string") return ink.bad(`  ${parsed}`);

  let report: TTestReport;
  try {
    report = runTTest(book, parsed);
  } catch (error) {
    if (error instanceof TTestError) return ink.bad(`  ${error.message}`);
    throw error;
  }

  const header = ["sample", "n", "mean", "variance"];
  const rows = [report.first, report.second].map((sample) => [
    sample.label,
    String(sample.count),
    short(sample.mean),
    short(sample.variance),
  ]);
  const lines = grid([header, ...rows]);
  const [first, ...rest] = lines;

  // The degrees of freedom are shown because Welch's are fractional, and a
  // reader checking the result against a table needs to know that.
  const stats = grid([
    ["test", `${report.kind}, ${report.tails === 1 ? "one" : "two"}-tailed`],
    ["difference in means", short(report.difference)],
    ["t", short(report.t)],
    ["degrees of freedom", short(report.df)],
    ["p", probability(report.p)],
  ]).map((line) => ink.dim(line));

  return [ink.ok(first ?? ""), ...rest, "", ...stats].join("\n");
}
