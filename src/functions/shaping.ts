import { matrix } from "../engine/array.js";
import type { Matrix } from "../engine/array.js";
import { NA_ERROR, err, isFormulaError } from "../engine/errors.js";
import type { FormulaError } from "../engine/errors.js";
import { MAX_COLUMNS, MAX_ROWS } from "../engine/reference.js";
import { toNumber } from "../engine/value.js";
import type { Value } from "../engine/value.js";
import { argMatrix, argValue, argValues, defineFunction, numberArg } from "./registry.js";
import type { Arg } from "./registry.js";

/**
 * Cutting blocks down and joining them up.
 *
 * `SORT` and `FILTER` work on whole lines, so the way to sort one column of a
 * wider block, or keep part of a row, is to narrow the block first and hand
 * the narrower one on. These are the functions that narrow, and the ones that
 * put the pieces back together.
 *
 * Every one of them takes its data with errors inside it and passes those
 * errors through where they land: a `#DIV/0!` in the third row of a block is
 * still there after `TAKE` keeps the first three rows, and is not the answer
 * of the whole formula. Only the arguments that say *how* to cut are read as
 * values, and an error in one of those is the answer.
 */

/** An argument left out, or written as nothing: `TAKE(A1:C9,,2)`. */
function omitted(arg: Arg | undefined): boolean {
  return arg === undefined || (arg.kind === "scalar" && arg.value === null);
}

/** A count or an index, truncated towards zero the way a spreadsheet does. */
function whole(arg: Arg): number | FormulaError {
  const n = numberArg(arg);
  return isFormulaError(n) ? n : Math.trunc(n);
}

/** The rows of `block` at `rows` and the columns at `cols`, in that order. */
function pick(block: Matrix, rows: readonly number[], cols: readonly number[]): Matrix {
  const values: Value[] = [];
  for (const r of rows) {
    for (const c of cols) values.push(block.values[r * block.cols + c] ?? null);
  }
  return matrix(rows.length, cols.length, values);
}

function span(from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = from; i < to; i++) out.push(i);
  return out;
}

/** The lines `TAKE` keeps from `size` of them: from the start, or from the end. */
function taken(count: number, size: number): number[] {
  if (Math.abs(count) >= size) return span(0, size);
  return count > 0 ? span(0, count) : span(size + count, size);
}

/** The lines `DROP` keeps from `size` of them. */
function kept(count: number, size: number): number[] {
  if (Math.abs(count) >= size) return [];
  return count >= 0 ? span(count, size) : span(0, size + count);
}

defineFunction({
  name: "TAKE",
  description:
    "Keeps rows and columns from the start of a block, or from its end when the count is negative: TAKE(block, rows, [cols]).",
  minArgs: 2,
  maxArgs: 3,
  acceptsErrors: true,
  call(args) {
    const block = argMatrix(args[0]!);
    let rows = span(0, block.rows);
    let cols = span(0, block.cols);
    for (const [index, axis] of [[1, "rows"], [2, "columns"]] as const) {
      const arg = args[index];
      if (omitted(arg)) continue;
      const count = whole(arg!);
      if (isFormulaError(count)) return count;
      if (count === 0) return err("#CALC!", `TAKE of zero ${axis} is an empty block`);
      if (axis === "rows") rows = taken(count, block.rows);
      else cols = taken(count, block.cols);
    }
    return pick(block, rows, cols);
  },
});

defineFunction({
  name: "DROP",
  description:
    "Removes rows and columns from the start of a block, or from its end when the count is negative: DROP(block, rows, [cols]).",
  minArgs: 2,
  maxArgs: 3,
  acceptsErrors: true,
  call(args) {
    const block = argMatrix(args[0]!);
    let rows = span(0, block.rows);
    let cols = span(0, block.cols);
    for (const [index, axis] of [[1, "rows"], [2, "columns"]] as const) {
      const arg = args[index];
      if (omitted(arg)) continue;
      const count = whole(arg!);
      if (isFormulaError(count)) return count;
      const size = axis === "rows" ? block.rows : block.cols;
      const left = kept(count, size);
      if (left.length === 0) {
        return err("#CALC!", `DROP of ${Math.abs(count)} ${axis} leaves none of ${size}`);
      }
      if (axis === "rows") rows = left;
      else cols = left;
    }
    return pick(block, rows, cols);
  },
});

/**
 * The line indexes named by `args`, each given as a value or as a block of
 * them, counted from 1 or from the end when negative.
 */
function chosen(
  name: string,
  axis: "row" | "column",
  args: readonly Arg[],
  size: number,
): number[] | FormulaError {
  const out: number[] = [];
  for (const arg of args) {
    for (const value of argValues(arg)) {
      const n = toNumber(value);
      if (isFormulaError(n)) return n;
      const index = Math.trunc(n);
      if (index === 0 || Math.abs(index) > size) {
        return err("#VALUE!", `${name}: there is no ${axis} ${index} in a block of ${size}`);
      }
      out.push(index > 0 ? index - 1 : size + index);
    }
  }
  return out;
}

defineFunction({
  name: "CHOOSEROWS",
  description:
    "The rows of a block at the indexes given, negative counting from the end: CHOOSEROWS(block, index, ...).",
  minArgs: 2,
  maxArgs: Infinity,
  acceptsErrors: true,
  call(args) {
    const block = argMatrix(args[0]!);
    const rows = chosen("CHOOSEROWS", "row", args.slice(1), block.rows);
    if (isFormulaError(rows)) return rows;
    return pick(block, rows, span(0, block.cols));
  },
});

defineFunction({
  name: "CHOOSECOLS",
  description:
    "The columns of a block at the indexes given, negative counting from the end: CHOOSECOLS(block, index, ...).",
  minArgs: 2,
  maxArgs: Infinity,
  acceptsErrors: true,
  call(args) {
    const block = argMatrix(args[0]!);
    const cols = chosen("CHOOSECOLS", "column", args.slice(1), block.cols);
    if (isFormulaError(cols)) return cols;
    return pick(block, span(0, block.rows), cols);
  },
});

/** Every argument as a block; a single value is a block of one. */
function blocks(args: readonly Arg[]): Matrix[] {
  return args.map((arg) => argMatrix(arg));
}

defineFunction({
  name: "VSTACK",
  description:
    "Blocks stacked one under another; a narrower one is padded with #N/A: VSTACK(block, ...).",
  minArgs: 1,
  maxArgs: Infinity,
  acceptsErrors: true,
  call(args) {
    const parts = blocks(args);
    const width = Math.max(...parts.map((part) => part.cols));
    const height = parts.reduce((total, part) => total + part.rows, 0);
    if (height > MAX_ROWS) return err("#NUM!", `VSTACK makes ${height} rows`);
    const values: Value[] = [];
    for (const part of parts) {
      for (let r = 0; r < part.rows; r++) {
        for (let c = 0; c < width; c++) {
          values.push(c < part.cols ? (part.values[r * part.cols + c] ?? null) : NA_ERROR);
        }
      }
    }
    return matrix(height, width, values);
  },
});

defineFunction({
  name: "HSTACK",
  description:
    "Blocks set side by side; a shorter one is padded with #N/A: HSTACK(block, ...).",
  minArgs: 1,
  maxArgs: Infinity,
  acceptsErrors: true,
  call(args) {
    const parts = blocks(args);
    const height = Math.max(...parts.map((part) => part.rows));
    const width = parts.reduce((total, part) => total + part.cols, 0);
    if (width > MAX_COLUMNS) return err("#NUM!", `HSTACK makes ${width} columns`);
    const values: Value[] = [];
    for (let r = 0; r < height; r++) {
      for (const part of parts) {
        for (let c = 0; c < part.cols; c++) {
          values.push(r < part.rows ? (part.values[r * part.cols + c] ?? null) : NA_ERROR);
        }
      }
    }
    return matrix(height, width, values);
  },
});

/**
 * The value to pad with: `#N/A` when left out. A block is refused rather than
 * read as the `#VALUE!` it collapses to, which would pad with an error the
 * formula did not write.
 */
function padding(name: string, arg: Arg | undefined): { pad: Value } | FormulaError {
  if (omitted(arg)) return { pad: NA_ERROR };
  const block = argMatrix(arg!);
  if (block.rows * block.cols !== 1) {
    return err("#VALUE!", `${name} pads with one value, not a ${block.rows} by ${block.cols} block`);
  }
  return { pad: argValue(arg!) };
}

defineFunction({
  name: "EXPAND",
  description:
    "A block grown to a size, padded with #N/A or a value of your choosing: EXPAND(block, rows, [cols], [pad]).",
  minArgs: 2,
  maxArgs: 4,
  acceptsErrors: true,
  call(args) {
    const block = argMatrix(args[0]!);
    const size = { rows: block.rows, columns: block.cols };
    for (const [index, axis] of [[1, "rows"], [2, "columns"]] as const) {
      const arg = args[index];
      if (omitted(arg)) continue;
      const target = whole(arg!);
      if (isFormulaError(target)) return target;
      if (target < size[axis]) {
        return err("#VALUE!", `EXPAND cannot shrink ${size[axis]} ${axis} to ${target}`);
      }
      size[axis] = target;
    }
    if (size.rows > MAX_ROWS || size.columns > MAX_COLUMNS) {
      return err("#NUM!", `EXPAND to ${size.rows} by ${size.columns} does not fit on a sheet`);
    }
    const padded = padding("EXPAND", args[3]);
    if (isFormulaError(padded)) return padded;
    const { pad } = padded;
    const values: Value[] = [];
    for (let r = 0; r < size.rows; r++) {
      for (let c = 0; c < size.columns; c++) {
        values.push(r < block.rows && c < block.cols ? (block.values[r * block.cols + c] ?? null) : pad);
      }
    }
    return matrix(size.rows, size.columns, values);
  },
});

/**
 * Fold one line into lines of `count`, the last one padded.
 *
 * `byRows` fills each row in turn, which is `WRAPROWS`; otherwise each column
 * in turn, which is `WRAPCOLS`. The input has to be one line: a block has two
 * orders it could be read in and neither is the obvious one.
 */
function wrap(name: string, args: readonly Arg[], byRows: boolean): Matrix | FormulaError {
  const line = argMatrix(args[0]!);
  if (line.rows > 1 && line.cols > 1) {
    return err("#VALUE!", `${name} folds one row or one column, not a ${line.rows} by ${line.cols} block`);
  }
  const count = whole(args[1]!);
  if (isFormulaError(count)) return count;
  if (count < 1) return err("#NUM!", `${name} needs lines at least 1 long, not ${count}`);
  const padded = padding(name, args[2]);
  if (isFormulaError(padded)) return padded;
  const { pad } = padded;
  const n = line.values.length;
  const across = Math.ceil(n / count);
  const rows = byRows ? across : count;
  const cols = byRows ? count : across;
  const values: Value[] = new Array<Value>(rows * cols).fill(pad);
  for (let i = 0; i < n; i++) {
    const which = Math.floor(i / count);
    const along = i % count;
    const [r, c] = byRows ? [which, along] : [along, which];
    values[r * cols + c] = line.values[i] ?? null;
  }
  return matrix(rows, cols, values);
}

defineFunction({
  name: "WRAPROWS",
  description:
    "One row or column folded into rows of a given length, the last padded: WRAPROWS(line, length, [pad]).",
  minArgs: 2,
  maxArgs: 3,
  acceptsErrors: true,
  call: (args) => wrap("WRAPROWS", args, true),
});

defineFunction({
  name: "WRAPCOLS",
  description:
    "One row or column folded into columns of a given length, the last padded: WRAPCOLS(line, length, [pad]).",
  minArgs: 2,
  maxArgs: 3,
  acceptsErrors: true,
  call: (args) => wrap("WRAPCOLS", args, false),
});
