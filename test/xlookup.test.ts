import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { iterateRange } from "../src/engine/reference.js";
import { Workbook } from "../src/engine/workbook.js";
import type { Value } from "../src/engine/value.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * A small price list: a code in A, a name in B, a price in C. The codes are
 * ascending so the halving searches have something sorted to work on.
 */
const LIST: Record<string, Value | string> = {
  A1: 100, B1: "bolt", C1: 0.25,
  A2: 200, B2: "nut", C2: 0.1,
  A3: 300, B3: "washer", C3: 0.05,
  A4: 400, B4: "screw", C4: 0.3,
};

function shown(value: Value): Value | string {
  return typeof value === "object" && value !== null && "code" in value ? value.code : value;
}

/** The value at J1, or the whole block it spilled, as rows. */
function result(formula: string, cells: Record<string, Value | string> = LIST): unknown {
  const book = new Workbook();
  book.setCells({ ...cells, J1: formula });
  const region = book.spillRegionOf("J1");
  if (region === null) return shown(book.getValue("J1"));
  const rows: (Value | string)[][] = [];
  let current = -1;
  for (const coord of iterateRange(region)) {
    if (coord.row !== current) {
      rows.push([]);
      current = coord.row;
    }
    rows[rows.length - 1]!.push(shown(book.getValue(coord)));
  }
  return rows;
}

function detail(formula: string, cells: Record<string, Value | string> = LIST): string | undefined {
  const book = new Workbook();
  book.setCells({ ...cells, J1: formula });
  const value = book.getValue("J1");
  return typeof value === "object" && value !== null && "detail" in value ? value.detail : undefined;
}

describe("XLOOKUP, exact", () => {
  it("finds a value in one column and returns from another", () => {
    expect(result("=XLOOKUP(300,A1:A4,B1:B4)")).toBe("washer");
  });

  it("returns to the left of the searched column, which VLOOKUP cannot", () => {
    expect(result('=XLOOKUP("nut",B1:B4,A1:A4)')).toBe(200);
  });

  it("returns a whole row when the returned block is wider than one column", () => {
    expect(result("=XLOOKUP(200,A1:A4,B1:C4)")).toEqual([["nut", 0.1]]);
  });

  it("searches a row and returns a column of a block", () => {
    const cells = { A1: "q1", B1: "q2", C1: "q3", A2: 5, B2: 6, C2: 7, A3: 50, B3: 60, C3: 70 };
    expect(result('=XLOOKUP("q2",A1:C1,A2:C3)', cells)).toEqual([[6], [60]]);
  });

  it("matches text without regard to case, as the engine compares text", () => {
    expect(result('=XLOOKUP("WASHER",B1:B4,C1:C4)')).toBe(0.05);
  });

  it("is #N/A on a miss, or the answer given for one", () => {
    expect(result("=XLOOKUP(250,A1:A4,B1:B4)")).toBe("#N/A");
    expect(result('=XLOOKUP(250,A1:A4,B1:B4,"none")')).toBe("none");
    expect(result("=XLOOKUP(250,A1:A4,B1:B4,0)")).toBe(0);
  });

  it("takes an omitted answer for a miss as no answer, not as a blank", () => {
    expect(result("=XLOOKUP(250,A1:A4,B1:B4,,0)")).toBe("#N/A");
  });

  it("gives a block of answers for a block of lookup values", () => {
    const cells = { ...LIST, E1: 400, E2: 100, E3: 999 };
    expect(result("=XLOOKUP(E1:E3,A1:A4,B1:B4)", cells)).toEqual([["screw"], ["bolt"], ["#N/A"]]);
  });

  it("refuses a block of lookup values each returning a row", () => {
    const cells = { ...LIST, E1: 400, E2: 100 };
    expect(detail("=XLOOKUP(E1:E2,A1:A4,B1:C4)", cells)).toBe(
      "XLOOKUP over several values returns one value for each, not a 1 by 2 block",
    );
  });

  it("answers with an error in the lookup value, and steps over one in the line", () => {
    expect(result("=XLOOKUP(1/0,A1:A4,B1:B4)")).toBe("#DIV/0!");
    expect(result("=XLOOKUP(300,A1:A4,B1:B4)", { ...LIST, A2: "=1/0" })).toBe("washer");
  });

  it("does not land on a blank when looking up zero or empty text", () => {
    const cells = { A1: 5, A3: 0, B1: "five", B2: "empty", B3: "zero" };
    expect(result("=XLOOKUP(0,A1:A3,B1:B3)", cells)).toBe("zero");
    expect(result('=XLOOKUP("",A1:A3,B1:B3)', cells)).toBe("#N/A");
  });

  it("finds a blank when a blank is what it was asked for", () => {
    const cells = { A1: 5, A3: 0, B1: "five", B2: "empty", B3: "zero" };
    expect(result("=XLOOKUP(Z99,A1:A3,B1:B3)", cells)).toBe("empty");
  });
});

describe("XLOOKUP, next smaller and next larger", () => {
  it("lands on the closest value below or above when there is no exact one", () => {
    expect(result("=XLOOKUP(250,A1:A4,B1:B4,,-1)")).toBe("nut");
    expect(result("=XLOOKUP(250,A1:A4,B1:B4,,1)")).toBe("washer");
  });

  it("prefers an exact match to a near one", () => {
    expect(result("=XLOOKUP(300,A1:A4,B1:B4,,-1)")).toBe("washer");
    expect(result("=XLOOKUP(300,A1:A4,B1:B4,,1)")).toBe("washer");
  });

  it("does not need the line sorted when searching from one end to the other", () => {
    const cells = { A1: 30, A2: 10, A3: 40, A4: 20, B1: "a", B2: "b", B3: "c", B4: "d" };
    expect(result("=XLOOKUP(25,A1:A4,B1:B4,,-1)", cells)).toBe("d");
    expect(result("=XLOOKUP(25,A1:A4,B1:B4,,1)", cells)).toBe("a");
  });

  it("is #N/A off either end", () => {
    expect(result("=XLOOKUP(50,A1:A4,B1:B4,,-1)")).toBe("#N/A");
    expect(result("=XLOOKUP(500,A1:A4,B1:B4,,1)")).toBe("#N/A");
  });

  it("lands only on the target's kind, though every text sorts above every number", () => {
    const cells = { A1: 10, A2: "label", A3: 50, B1: "ten", B2: "text", B3: "fifty" };
    expect(result("=XLOOKUP(20,A1:A3,B1:B3,,1)", cells)).toBe("fifty");
    expect(result("=XLOOKUP(60,A1:A3,B1:B3,,1)", cells)).toBe("#N/A");
  });

  it("takes the first of tied candidates in the order searched", () => {
    const cells = { A1: 10, A2: 20, A3: 20, B1: "a", B2: "first", B3: "second" };
    expect(result("=XLOOKUP(25,A1:A3,B1:B3,,-1)", cells)).toBe("first");
    expect(result("=XLOOKUP(25,A1:A3,B1:B3,,-1,-1)", cells)).toBe("second");
  });
});

describe("XLOOKUP, wildcards", () => {
  it("matches * against any run and ? against one character", () => {
    expect(result('=XLOOKUP("w*",B1:B4,A1:A4,,2)')).toBe(300);
    expect(result('=XLOOKUP("?ut",B1:B4,A1:A4,,2)')).toBe(200);
    expect(result('=XLOOKUP("*r*",B1:B4,A1:A4,,2)')).toBe(300);
  });

  it("matches the whole text, not part of it", () => {
    expect(result('=XLOOKUP("ut",B1:B4,A1:A4,,2)')).toBe("#N/A");
    expect(result('=XLOOKUP("bol",B1:B4,A1:A4,,2)')).toBe("#N/A");
  });

  it("takes ~ to mean the next character as itself", () => {
    const cells = { A1: "a*b", A2: "axb", A3: "a?", A4: "a~", B1: 1, B2: 2, B3: 3, B4: 4 };
    expect(result('=XLOOKUP("a~*b",A1:A4,B1:B4,,2)', cells)).toBe(1);
    expect(result('=XLOOKUP("a*b",A1:A4,B1:B4,,2,-1)', cells)).toBe(2);
    expect(result('=XLOOKUP("a~?",A1:A4,B1:B4,,2)', cells)).toBe(3);
    expect(result('=XLOOKUP("a~~",A1:A4,B1:B4,,2)', cells)).toBe(4);
  });

  it("reads a regular expression's own characters as plain text", () => {
    const cells = { A1: "x.y", A2: "x+y", A3: "(x)", B1: 1, B2: 2, B3: 3 };
    expect(result('=XLOOKUP("x+y",A1:A3,B1:B3,,2)', cells)).toBe(2);
    expect(result('=XLOOKUP("(x)",A1:A3,B1:B3,,2)', cells)).toBe(3);
    expect(result('=XLOOKUP("x.?",A1:A3,B1:B3,,2)', { ...cells, A1: "xzz" })).toBe("#N/A");
  });

  it("is an exact match for a lookup value that is not text", () => {
    expect(result("=XLOOKUP(200,A1:A4,B1:B4,,2)")).toBe("nut");
  });

  it("refuses to halve a line to match a wildcard", () => {
    expect(detail('=XLOOKUP("w*",B1:B4,A1:A4,,2,2)')).toBe(
      "XLOOKUP cannot halve a line to match a wildcard",
    );
  });
});

describe("XLOOKUP, searching from the end and by halving", () => {
  it("finds the last of repeated values when searching from the end", () => {
    const cells = { A1: "x", A2: "y", A3: "x", B1: 1, B2: 2, B3: 3 };
    expect(result('=XLOOKUP("x",A1:A3,B1:B3)', cells)).toBe(1);
    expect(result('=XLOOKUP("x",A1:A3,B1:B3,,0,-1)', cells)).toBe(3);
  });

  it("finds the first of repeated values when halving, as a scan from the start would", () => {
    const cells = { A1: 1, A2: 2, A3: 2, A4: 2, A5: 3, B1: "a", B2: "b", B3: "c", B4: "d", B5: "e" };
    expect(result("=XLOOKUP(2,A1:A5,B1:B5,,0,2)", cells)).toBe("b");
  });

  it("agrees with the linear search on a sorted line, for every mode and target", () => {
    const ascending: Record<string, Value | string> = {};
    const descending: Record<string, Value | string> = {};
    const values = [3, 7, 7, 12, 20, 21, 35, 50];
    values.forEach((value, i) => {
      ascending[`A${i + 1}`] = value;
      descending[`A${i + 1}`] = values[values.length - 1 - i]!;
    });
    let compared = 0;
    for (let target = 0; target <= 55; target++) {
      for (const match of [0, -1, 1]) {
        expect(result(`=XMATCH(${target},A1:A8,${match},2)`, ascending)).toEqual(
          result(`=XMATCH(${target},A1:A8,${match},1)`, ascending),
        );
        // Descending: the halving finds the same value, and on a repeat the
        // first of the run, which is where a scan from the start stops too.
        expect(result(`=XMATCH(${target},A1:A8,${match},-2)`, descending)).toEqual(
          result(`=XMATCH(${target},A1:A8,${match},1)`, descending),
        );
        compared += 2;
      }
    }
    expect(compared).toBe(336);
    // The README quotes this sweep; the figure there is this counter's.
    const readme = readFileSync(join(ROOT, "README.md"), "utf8").replace(/\s+/g, " ");
    expect(readme).toContain(`agree in all ${compared} comparisons`);
  });
});

describe("XLOOKUP, refusals", () => {
  it("refuses a search line that is a block, naming its shape", () => {
    expect(detail("=XLOOKUP(1,A1:B4,C1:C4)")).toBe(
      "XLOOKUP searches one row or one column, not a 4 by 2 block",
    );
  });

  it("refuses a returned block of a different length, naming both", () => {
    expect(detail("=XLOOKUP(100,A1:A4,B1:B3)")).toBe("XLOOKUP searches 4 rows and returns from 3");
  });

  it("refuses a mode it does not have, listing the ones it does", () => {
    expect(detail("=XLOOKUP(100,A1:A4,B1:B4,,3)")).toBe(
      "XLOOKUP has no match mode 3; it takes 0, -1, 1, 2",
    );
    expect(detail("=XLOOKUP(100,A1:A4,B1:B4,,0,0)")).toBe(
      "XLOOKUP has no search mode 0; it takes 1, -1, 2, -2",
    );
  });
});

describe("XMATCH", () => {
  it("gives the position from 1, exact by default", () => {
    expect(result('=XMATCH("washer",B1:B4)')).toBe(3);
    expect(result("=XMATCH(250,A1:A4)")).toBe("#N/A");
  });

  it("takes the same match and search modes as XLOOKUP", () => {
    expect(result("=XMATCH(250,A1:A4,-1)")).toBe(2);
    expect(result("=XMATCH(250,A1:A4,1)")).toBe(3);
    expect(result('=XMATCH("s*",B1:B4,2)')).toBe(4);
    expect(result("=XMATCH(250,A1:A4,1,2)")).toBe(3);
  });

  it("is what INDEX needs to return from the position it finds", () => {
    expect(result('=INDEX(C1:C4,XMATCH("nut",B1:B4))')).toBe(0.1);
  });

  it("differs from MATCH in its default, which is exact rather than approximate", () => {
    expect(result("=MATCH(250,A1:A4)")).toBe(2);
    expect(result("=XMATCH(250,A1:A4)")).toBe("#N/A");
  });

  it("gives a block of positions for a block of values", () => {
    const cells = { ...LIST, E1: "screw", E2: "bolt" };
    expect(result("=XMATCH(E1:E2,B1:B4)", cells)).toEqual([[4], [1]]);
  });

  it("refuses a search line that is a block", () => {
    expect(detail("=XMATCH(1,A1:B4)")).toBe("XMATCH searches one row or one column, not a 4 by 2 block");
  });
});
