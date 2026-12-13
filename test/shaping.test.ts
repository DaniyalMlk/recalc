import { describe, expect, it } from "vitest";
import { formatRange, iterateRange } from "../src/engine/reference.js";
import { Workbook } from "../src/engine/workbook.js";
import type { Value } from "../src/engine/value.js";

/**
 * A four-by-three fixture in A1:C4, numbered so every cell says where it came
 * from: the tens are the row and the units the column, so 23 is row 2,
 * column 3. A result that has picked the wrong cell cannot look right.
 */
const FIXTURE = {
  A1: 11, B1: 12, C1: 13,
  A2: 21, B2: 22, C2: 23,
  A3: 31, B3: 32, C3: 33,
  A4: 41, B4: 42, C4: 43,
} as const;

/** An error shown by its code, so a block reads as plain data in a test. */
function shown(value: Value): Value | string {
  return typeof value === "object" && value !== null && "code" in value ? value.code : value;
}

/** Evaluate at J1 and read back the whole block it spilled, as rows. */
function spilled(formula: string, cells: Record<string, Value | string> = FIXTURE): (Value | string)[][] {
  const book = new Workbook();
  book.setCells({ ...cells, J1: formula });
  const region = book.spillRegionOf("J1");
  if (region === null) return [[shown(book.getValue("J1"))]];
  const rows: (Value | string)[][] = [];
  let current = -1;
  for (const coord of iterateRange(region)) {
    if (coord.row !== current) {
      rows.push([]);
      current = coord.row;
    }
    rows[rows.length - 1]!.push(shown(book.getValue({ row: coord.row, col: coord.col })));
  }
  expect(formatRange(region).startsWith("J1:")).toBe(true);
  return rows;
}

/** The value and the message a one-cell answer carries. */
function refusal(formula: string, cells: Record<string, Value | string> = FIXTURE) {
  const book = new Workbook();
  book.setCells({ ...cells, J1: formula });
  const value = book.getValue("J1");
  if (typeof value !== "object" || value === null || !("code" in value)) {
    throw new Error(`${formula} gave ${JSON.stringify(value)}, not an error`);
  }
  return { code: value.code, detail: value.detail };
}

describe("TAKE", () => {
  it("keeps rows from the start, and from the end when the count is negative", () => {
    expect(spilled("=TAKE(A1:C4,2)")).toEqual([[11, 12, 13], [21, 22, 23]]);
    expect(spilled("=TAKE(A1:C4,-2)")).toEqual([[31, 32, 33], [41, 42, 43]]);
  });

  it("keeps columns, and rows and columns together", () => {
    expect(spilled("=TAKE(A1:C4,,1)")).toEqual([[11], [21], [31], [41]]);
    expect(spilled("=TAKE(A1:C4,-1,-2)")).toEqual([[42, 43]]);
  });

  it("keeps everything when the count is past the edge, rather than refusing", () => {
    expect(spilled("=TAKE(A1:C4,9,-9)")).toEqual(spilled("=A1:C4*1"));
  });

  it("truncates a fractional count towards zero", () => {
    expect(spilled("=TAKE(A1:C4,1.9)")).toEqual([[11, 12, 13]]);
    expect(spilled("=TAKE(A1:C4,-1.9)")).toEqual([[41, 42, 43]]);
  });

  it("is #CALC! for zero rows or columns, which would be an empty block", () => {
    expect(refusal("=TAKE(A1:C4,0)")).toEqual({
      code: "#CALC!",
      detail: "TAKE of zero rows is an empty block",
    });
    expect(refusal("=TAKE(A1:C4,1,0)").detail).toBe("TAKE of zero columns is an empty block");
  });

  it("answers with an error in the count, and carries one in the data", () => {
    expect(refusal("=TAKE(A1:C4,1/0)").code).toBe("#DIV/0!");
    expect(refusal('=TAKE(A1:C4,"two")').code).toBe("#VALUE!");
    expect(spilled("=TAKE(A1:C4,2,1)", { ...FIXTURE, A2: "=1/0" })).toEqual([[11], ["#DIV/0!"]]);
  });
});

describe("DROP", () => {
  it("removes rows from the start, and from the end when the count is negative", () => {
    expect(spilled("=DROP(A1:C4,3)")).toEqual([[41, 42, 43]]);
    expect(spilled("=DROP(A1:C4,-3)")).toEqual([[11, 12, 13]]);
  });

  it("removes columns, and both together", () => {
    expect(spilled("=DROP(A1:C4,,2)")).toEqual([[13], [23], [33], [43]]);
    expect(spilled("=DROP(A1:C4,1,-1)")).toEqual([[21, 22], [31, 32], [41, 42]]);
  });

  it("removes nothing for a count of zero", () => {
    expect(spilled("=DROP(A1:C4,0)")).toEqual(spilled("=A1:C4*1"));
  });

  it("is #CALC! when nothing would be left, naming how much was asked of how much", () => {
    expect(refusal("=DROP(A1:C4,4)")).toEqual({
      code: "#CALC!",
      detail: "DROP of 4 rows leaves none of 4",
    });
    expect(refusal("=DROP(A1:C4,,-7)").detail).toBe("DROP of 7 columns leaves none of 3");
  });

  it("is the complement of TAKE: the two halves stack back into the block", () => {
    for (let n = 1; n < 4; n++) {
      expect(spilled(`=VSTACK(TAKE(A1:C4,${n}),DROP(A1:C4,${n}))`)).toEqual(spilled("=A1:C4*1"));
      expect(spilled(`=VSTACK(DROP(A1:C4,-${n}),TAKE(A1:C4,-${n}))`)).toEqual(spilled("=A1:C4*1"));
    }
  });
});

describe("CHOOSEROWS and CHOOSECOLS", () => {
  it("pick lines in the order asked, repeats and negatives included", () => {
    expect(spilled("=CHOOSEROWS(A1:C4,3,1,-1,1)")).toEqual([
      [31, 32, 33],
      [11, 12, 13],
      [41, 42, 43],
      [11, 12, 13],
    ]);
    expect(spilled("=CHOOSECOLS(A1:C4,-1,2)")).toEqual([[13, 12], [23, 22], [33, 32], [43, 42]]);
  });

  it("take the indexes from a block as readily as from a list", () => {
    expect(spilled("=CHOOSECOLS(A1:C4,HSTACK(3,1))")).toEqual(spilled("=CHOOSECOLS(A1:C4,3,1)"));
    expect(spilled("=CHOOSEROWS(A1:C4,SEQUENCE(2,1,4,-1))")).toEqual([[41, 42, 43], [31, 32, 33]]);
  });

  it("refuse an index of zero or past the edge, naming it", () => {
    expect(refusal("=CHOOSEROWS(A1:C4,0)")).toEqual({
      code: "#VALUE!",
      detail: "CHOOSEROWS: there is no row 0 in a block of 4",
    });
    expect(refusal("=CHOOSECOLS(A1:C4,1,-4)").detail).toBe(
      "CHOOSECOLS: there is no column -4 in a block of 3",
    );
  });

  it("narrow a block for SORT, which only works on whole lines", () => {
    // The gap this exists for: sorting by the second column of a wider block
    // and keeping only two of its columns.
    const cells = { A1: "c", B1: 3, C1: "x", A2: "a", B2: 1, C2: "y", A3: "b", B3: 2, C3: "z" };
    expect(spilled("=SORT(CHOOSECOLS(A1:C3,1,2),2)", cells)).toEqual([["a", 1], ["b", 2], ["c", 3]]);
  });
});

describe("VSTACK and HSTACK", () => {
  it("join blocks end to end", () => {
    expect(spilled("=VSTACK(A1:C1,A4:C4)")).toEqual([[11, 12, 13], [41, 42, 43]]);
    expect(spilled("=HSTACK(A1:A2,C1:C2)")).toEqual([[11, 13], [21, 23]]);
  });

  it("pad the shorter side with #N/A, which is the functions' stated contract", () => {
    expect(spilled("=VSTACK(A1:C1,A2:A3)")).toEqual([
      [11, 12, 13],
      [21, "#N/A", "#N/A"],
      [31, "#N/A", "#N/A"],
    ]);
    expect(spilled("=HSTACK(A1:A3,C1)")).toEqual([[11, 13], [21, "#N/A"], [31, "#N/A"]]);
  });

  it("take single values as blocks of one", () => {
    expect(spilled('=VSTACK("total",SUM(A1:A4))')).toEqual([["total"], [104]]);
    expect(spilled("=HSTACK(1,2,3)")).toEqual([[1, 2, 3]]);
  });

  it("carry an error inside a block where it was, rather than answering with it", () => {
    expect(spilled("=HSTACK(A1:A2,B1:B2)", { ...FIXTURE, B2: "=1/0" })).toEqual([
      [11, 12],
      [21, "#DIV/0!"],
    ]);
  });
});

describe("EXPAND", () => {
  it("grows a block, padding with #N/A when no value is given", () => {
    expect(spilled("=EXPAND(A1:B1,2,3)")).toEqual([[11, 12, "#N/A"], ["#N/A", "#N/A", "#N/A"]]);
  });

  it("pads with the value given, and leaves an omitted size as it was", () => {
    expect(spilled("=EXPAND(A1:B2,,3,0)")).toEqual([[11, 12, 0], [21, 22, 0]]);
    expect(spilled('=EXPAND(A1,2,,"-")')).toEqual([[11], ["-"]]);
  });

  it("refuses to shrink, naming the sizes", () => {
    expect(refusal("=EXPAND(A1:C4,2)")).toEqual({
      code: "#VALUE!",
      detail: "EXPAND cannot shrink 4 rows to 2",
    });
  });

  it("refuses a block as padding rather than padding with the #VALUE! it collapses to", () => {
    expect(refusal("=EXPAND(A1,2,2,A1:A2)").detail).toBe("EXPAND pads with one value, not a 2 by 1 block");
  });

  it("refuses a size that does not fit on a sheet", () => {
    expect(refusal("=EXPAND(A1,2000000)").code).toBe("#NUM!");
  });
});

describe("WRAPROWS and WRAPCOLS", () => {
  const line = { A1: 1, A2: 2, A3: 3, A4: 4, A5: 5 };

  it("fold a column into rows, the last one padded", () => {
    expect(spilled("=WRAPROWS(A1:A5,2)", line)).toEqual([[1, 2], [3, 4], [5, "#N/A"]]);
    expect(spilled("=WRAPROWS(A1:A5,2,0)", line)).toEqual([[1, 2], [3, 4], [5, 0]]);
  });

  it("fold a line into columns, filling each column in turn", () => {
    expect(spilled("=WRAPCOLS(A1:A5,2)", line)).toEqual([[1, 3, 5], [2, 4, "#N/A"]]);
  });

  it("fold a row as readily as a column", () => {
    expect(spilled("=WRAPROWS(A1:C1,2)")).toEqual(spilled("=WRAPROWS(TOCOL(A1:C1),2)"));
  });

  it("are undone by TOCOL when nothing was padded", () => {
    expect(spilled("=TOCOL(WRAPROWS(SEQUENCE(6),3))", {})).toEqual(spilled("=SEQUENCE(6)", {}));
    expect(spilled("=TOCOL(TRANSPOSE(WRAPCOLS(SEQUENCE(6),3)))", {})).toEqual(spilled("=SEQUENCE(6)", {}));
  });

  it("refuse a block, which has no one order to be read in", () => {
    expect(refusal("=WRAPROWS(A1:C4,2)").detail).toBe(
      "WRAPROWS folds one row or one column, not a 4 by 3 block",
    );
  });

  it("refuse a length below one", () => {
    expect(refusal("=WRAPCOLS(A1:A3,0)", line)).toEqual({
      code: "#NUM!",
      detail: "WRAPCOLS needs lines at least 1 long, not 0",
    });
  });
});
