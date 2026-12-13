import { matrix } from "../engine/array.js";
import type { CallResult, Matrix } from "../engine/array.js";
import { NA_ERROR, err, isFormulaError } from "../engine/errors.js";
import type { FormulaError } from "../engine/errors.js";
import { compareValues, kindOf, toNumber } from "../engine/value.js";
import type { Value } from "../engine/value.js";
import { argMatrix, defineFunction } from "./registry.js";
import type { Arg } from "./registry.js";

/**
 * `XLOOKUP` and `XMATCH`: one lookup with the choices `VLOOKUP` and `MATCH`
 * leave out.
 *
 * Exact is the default rather than approximate, the column searched and the
 * one returned are separate arguments rather than an offset into one block,
 * a miss can be given an answer of its own, and the search can run from
 * either end or by halving a sorted line.
 *
 * Two things here differ on purpose from the older lookups, which keep the
 * behaviour they have.
 *
 * - **A blank entry is never matched by a value.** The engine's comparison
 *   has a blank equal to `0` and to `""`, which is right for `=A1=0` and
 *   wrong for a lookup: `XLOOKUP(0, ...)` landing on an empty cell returns the
 *   row of something nobody entered. Looking up a blank finds the first
 *   blank, and nothing else does.
 * - **A next-smaller or next-larger match only lands on the target's kind.**
 *   Under the engine's ordering every text sorts above every number, so the
 *   next value larger than `100` in a mixed column would otherwise be the
 *   first label in it.
 */

/** `0` exact, `-1` exact or next smaller, `1` exact or next larger, `2` wildcard. */
type MatchMode = 0 | -1 | 1 | 2;
/** `1` first to last, `-1` last to first, `2` halving an ascending line, `-2` a descending one. */
type SearchMode = 1 | -1 | 2 | -2;

const MATCH_MODES: readonly MatchMode[] = [0, -1, 1, 2];
const SEARCH_MODES: readonly SearchMode[] = [1, -1, 2, -2];

function omitted(arg: Arg | undefined): boolean {
  return arg === undefined || (arg.kind === "scalar" && arg.value === null);
}

/** A mode argument, defaulted when left out and refused, by name, when unknown. */
function mode<T extends number>(
  name: string,
  what: string,
  arg: Arg | undefined,
  allowed: readonly T[],
  fallback: T,
): T | FormulaError {
  if (omitted(arg)) return fallback;
  const block = argMatrix(arg!);
  if (block.rows * block.cols !== 1) return err("#VALUE!", `${name}'s ${what} is one number`);
  const n = toNumber(block.values[0] ?? null);
  if (isFormulaError(n)) return n;
  const chosen = allowed.find((candidate) => candidate === n);
  if (chosen === undefined) {
    return err("#VALUE!", `${name} has no ${what} ${n}; it takes ${allowed.join(", ")}`);
  }
  return chosen;
}

/**
 * A wildcard pattern as a test on text: `*` any run, `?` any one character,
 * `~` before either (or before itself) the character itself. Whole text,
 * case folded, as the engine's text comparison is.
 */
function wildcardMatcher(pattern: string): (text: string) => boolean {
  let source = "";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === "~" && i + 1 < pattern.length && "*?~".includes(pattern[i + 1]!)) {
      source += escapeRegExp(pattern[i + 1]!);
      i++;
    } else if (ch === "*") {
      source += "[\\s\\S]*";
    } else if (ch === "?") {
      source += "[\\s\\S]";
    } else {
      source += escapeRegExp(ch);
    }
  }
  const regex = new RegExp(`^${source}$`, "i");
  return (text) => regex.test(text);
}

function escapeRegExp(ch: string): string {
  return /[\\^$.*+?()[\]{}|/]/.test(ch) ? `\\${ch}` : ch;
}

/** Whether an entry may be landed on at all when looking for `target`. */
function eligible(entry: Value, target: Value): boolean {
  if (isFormulaError(entry)) return false;
  if (entry === null) return target === null;
  return target !== null;
}

/** Whether `entry` equals `target` under the engine's comparison, blanks aside. */
function equal(entry: Value, target: Value): boolean {
  if (!eligible(entry, target)) return false;
  return compareValues(entry, target) === 0;
}

/**
 * The position of `target` in `line`, or `-1`.
 *
 * Linear search visits the line in the order asked and keeps the first exact
 * hit; failing that, for a next-smaller or next-larger match, the closest
 * value of the target's kind, the first of any ties in visiting order.
 */
function linear(line: readonly Value[], target: Value, match: MatchMode, reverse: boolean): number {
  const order = reverse ? line.map((_, i) => line.length - 1 - i) : line.map((_, i) => i);
  if (match === 2 && typeof target === "string") {
    const test = wildcardMatcher(target);
    for (const i of order) {
      const entry = line[i]!;
      if (typeof entry === "string" && test(entry)) return i;
    }
    return -1;
  }
  let best = -1;
  for (const i of order) {
    const entry = line[i]!;
    if (equal(entry, target)) return i;
    if (match === 0 || match === 2 || !eligible(entry, target)) continue;
    if (kindOf(entry) !== kindOf(target)) continue;
    const side = compareValues(entry, target) as number;
    if (match === -1 ? side > 0 : side < 0) continue;
    if (best === -1) {
      best = i;
      continue;
    }
    const closer = compareValues(entry, line[best]!) as number;
    if (match === -1 ? closer > 0 : closer < 0) best = i;
  }
  return best;
}

/**
 * The position of `target` in a sorted line by halving, or `-1`.
 *
 * The line is trusted to be sorted the way the search mode says. That trust
 * is the whole point of asking for it, and checking it would cost the scan
 * the halving was asked for to avoid; an unsorted line gives an answer that
 * is not meaningful, as it does in every spreadsheet.
 */
function halving(line: readonly Value[], target: Value, match: MatchMode, descending: boolean): number {
  const sign = descending ? -1 : 1;
  // `floor` is the last position at or before the target in sorted order, and
  // `ceil` the first at or after it.
  let low = 0;
  let high = line.length - 1;
  let floor = -1;
  let ceil = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const raw = compareValues(line[mid]!, target);
    if (isFormulaError(raw)) return -1;
    const cmp = sign * raw;
    if (cmp === 0 && equal(line[mid]!, target)) return firstEqual(line, target, mid);
    if (cmp <= 0) {
      floor = mid;
      low = mid + 1;
    } else {
      ceil = mid;
      high = mid - 1;
    }
  }
  if (match === 0) return -1;
  // Next smaller is the floor ascending and the ceiling descending.
  const wantsSmaller = match === -1;
  const candidate = wantsSmaller === !descending ? floor : ceil;
  if (candidate === -1) return -1;
  const entry = line[candidate]!;
  if (!eligible(entry, target) || kindOf(entry) !== kindOf(target)) return -1;
  // The floor is the *last* position at or before the target, so on a run of
  // equal values it is the end of the run; a scan from the start stops at the
  // beginning of it, and so does this.
  return firstEqual(line, entry, candidate);
}

/** Walk back over a run of equal entries to the first, as a linear search would. */
function firstEqual(line: readonly Value[], target: Value, at: number): number {
  let i = at;
  while (i > 0 && equal(line[i - 1]!, target)) i--;
  return i;
}

/** A lookup line: one row or one column, with which of the two it is. */
interface Line {
  readonly values: readonly Value[];
  readonly vertical: boolean;
}

function lineOf(name: string, arg: Arg): Line | FormulaError {
  const block = argMatrix(arg);
  if (block.rows > 1 && block.cols > 1) {
    return err("#VALUE!", `${name} searches one row or one column, not a ${block.rows} by ${block.cols} block`);
  }
  return { values: block.values, vertical: block.cols === 1 };
}

function find(line: Line, target: Value, match: MatchMode, search: SearchMode): number {
  if (search === 2 || search === -2) return halving(line.values, target, match, search === -2);
  return linear(line.values, target, match, search === -1);
}

/**
 * Apply `one` to every lookup value, so a block of them gives a block of
 * answers of the same shape. Each answer has to be one value there: a block of
 * lookups each returning a row has nowhere to put the rows.
 */
function each(
  name: string,
  arg: Arg,
  one: (target: Value) => CallResult,
): CallResult {
  const targets = argMatrix(arg);
  if (targets.rows * targets.cols === 1) return one(targets.values[0] ?? null);
  const out: Value[] = [];
  for (const target of targets.values) {
    const answer = one(target);
    if (typeof answer === "object" && answer !== null && "type" in answer && answer.type === "matrix") {
      if (answer.rows * answer.cols !== 1) {
        return err("#VALUE!", `${name} over several values returns one value for each, not a ${answer.rows} by ${answer.cols} block`);
      }
      out.push(answer.values[0] ?? null);
    } else {
      out.push(answer as Value);
    }
  }
  return matrix(targets.rows, targets.cols, out);
}

/** The row or column of `block` at `index`, collapsed to a value when it is one cell. */
function slice(block: Matrix, index: number, vertical: boolean): CallResult {
  if (vertical) {
    const row = block.values.slice(index * block.cols, (index + 1) * block.cols);
    return row.length === 1 ? (row[0] ?? null) : matrix(1, block.cols, row);
  }
  const column: Value[] = [];
  for (let r = 0; r < block.rows; r++) column.push(block.values[r * block.cols + index] ?? null);
  return column.length === 1 ? (column[0] ?? null) : matrix(block.rows, 1, column);
}

defineFunction({
  name: "XLOOKUP",
  description:
    "Finds a value in one line and returns the matching part of another: XLOOKUP(value, line, returned, [if not found], [match mode], [search mode]).",
  minArgs: 3,
  maxArgs: 6,
  acceptsErrors: true,
  call(args) {
    const line = lineOf("XLOOKUP", args[1]!);
    if (isFormulaError(line)) return line;
    const returned = argMatrix(args[2]!);
    const along = line.vertical ? returned.rows : returned.cols;
    if (along !== line.values.length) {
      const axis = line.vertical ? "rows" : "columns";
      return err("#VALUE!", `XLOOKUP searches ${line.values.length} ${axis} and returns from ${along}`);
    }
    const match = mode("XLOOKUP", "match mode", args[4], MATCH_MODES, 0);
    if (isFormulaError(match)) return match;
    const search = mode("XLOOKUP", "search mode", args[5], SEARCH_MODES, 1);
    if (isFormulaError(search)) return search;
    if (match === 2 && (search === 2 || search === -2)) {
      return err("#VALUE!", "XLOOKUP cannot halve a line to match a wildcard");
    }
    const missing: CallResult = omitted(args[3]) ? NA_ERROR : notFound(args[3]!);

    return each("XLOOKUP", args[0]!, (target) => {
      if (isFormulaError(target)) return target;
      const at = find(line, target, match, search);
      return at === -1 ? missing : slice(returned, at, line.vertical);
    });
  },
});

function notFound(arg: Arg): CallResult {
  const block = argMatrix(arg);
  return block.rows * block.cols === 1 ? (block.values[0] ?? null) : block;
}

defineFunction({
  name: "XMATCH",
  description:
    "The position of a value in one row or column, from 1: XMATCH(value, line, [match mode], [search mode]).",
  minArgs: 2,
  maxArgs: 4,
  acceptsErrors: true,
  call(args) {
    const line = lineOf("XMATCH", args[1]!);
    if (isFormulaError(line)) return line;
    const match = mode("XMATCH", "match mode", args[2], MATCH_MODES, 0);
    if (isFormulaError(match)) return match;
    const search = mode("XMATCH", "search mode", args[3], SEARCH_MODES, 1);
    if (isFormulaError(search)) return search;
    if (match === 2 && (search === 2 || search === -2)) {
      return err("#VALUE!", "XMATCH cannot halve a line to match a wildcard");
    }
    return each("XMATCH", args[0]!, (target) => {
      if (isFormulaError(target)) return target;
      const at = find(line, target, match, search);
      return at === -1 ? NA_ERROR : at + 1;
    });
  },
});
