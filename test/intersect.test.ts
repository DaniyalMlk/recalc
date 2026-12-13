import { describe, expect, it } from "vitest";
import { evaluate } from "../src/engine/evaluator.js";
import { parseFormula } from "../src/engine/parser.js";
import { printFormula, stripGroups } from "../src/engine/printer.js";
import { Workbook } from "../src/engine/workbook.js";
import type { Value } from "../src/engine/value.js";

function errorOf(value: Value): { code: string; detail?: string } | null {
  return typeof value === "object" && value !== null && "code" in value
    ? (value as { code: string; detail?: string })
    : null;
}

/** A column of three values in A1:A3 and a row of three in B1:D1. */
function seeded(): Workbook {
  const book = new Workbook();
  book.setCells({ A1: 10, A2: 20, A3: 30, B1: 1, C1: 2, D1: 3 });
  return book;
}

describe("parsing @", () => {
  it("applies to the whole range, not to its first cell", () => {
    expect(parseFormula("=@A1:A3")).toEqual({
      kind: "intersect",
      operand: parseFormula("=A1:A3"),
    });
  });

  it("binds tighter than arithmetic, so the picked value is what is multiplied", () => {
    const tree = parseFormula("=@A1:A3*2");
    expect(tree.kind).toBe("binary");
    expect(tree.kind === "binary" && tree.left.kind).toBe("intersect");
  });

  it("binds looser than a sign's operand would let it: -@ negates the value picked", () => {
    const tree = parseFormula("=-@A1:A3");
    expect(tree).toEqual({
      kind: "unary",
      op: "-",
      operand: { kind: "intersect", operand: parseFormula("=A1:A3") },
    });
  });

  it("applies to a call and to a name as readily as to a range", () => {
    expect(parseFormula("=@SEQUENCE(3)").kind).toBe("intersect");
    expect(parseFormula("=@Revenue").kind).toBe("intersect");
  });

  it("is refused between two operands, where it would be infix", () => {
    expect(() => parseFormula("=1@2")).toThrow(/unexpected "@"/);
  });

  it("is refused with nothing after it", () => {
    expect(() => parseFormula("=@")).toThrow(/unexpected end of formula/);
  });

  it.each([
    "@A1:A3",
    "@A1:A3*2",
    "-@A1:A3",
    "@SEQUENCE(3)+1",
    "SUM(@A1:A3,B1)",
    "@(A1:A3)",
    "@-A1",
    "@A1:A3%",
  ])("prints %s back to a formula that parses to the same tree", (source) => {
    const tree = parseFormula(source);
    const printed = printFormula(tree);
    expect(printed.startsWith("@") || printed.includes("@")).toBe(true);
    expect(stripGroups(parseFormula(printed))).toEqual(stripGroups(tree));
  });

  it("prints a sign under @ in parentheses, since @- would not say the same", () => {
    expect(printFormula(parseFormula("=@-A1"))).toBe("@(-A1)");
    expect(printFormula(parseFormula("=-@A1"))).toBe("-@A1");
  });
});

describe("evaluating @ in a cell", () => {
  it("reads the row of a column the formula sits beside", () => {
    const book = seeded();
    book.setCells({ F1: "=@A1:A3", F2: "=@A1:A3", F3: "=@A1:A3" });
    expect([book.getValue("F1"), book.getValue("F2"), book.getValue("F3")]).toEqual([10, 20, 30]);
  });

  it("reads the column of a row the formula sits under", () => {
    const book = seeded();
    book.setCells({ B5: "=@B1:D1", C5: "=@B1:D1", D5: "=@B1:D1" });
    expect([book.getValue("B5"), book.getValue("C5"), book.getValue("D5")]).toEqual([1, 2, 3]);
  });

  it("matches a block on both axes, so a formula outside it misses on one", () => {
    // The only cell inside both a block's rows and its columns is a cell of
    // the block, where the formula would read itself. So each miss is named.
    const book = new Workbook();
    book.setCells({ C3: 5, D3: 6, C4: 7, D4: 8 });
    book.setCells({ E4: "=@C3:D4" });
    expect(errorOf(book.getValue("E4"))?.detail).toBe("@ over C3:D4: column E is outside it");
    book.setCells({ E4: null, D9: "=@C3:D4" });
    expect(errorOf(book.getValue("D9"))?.detail).toBe("@ over C3:D4: row 9 is outside it");
  });

  it("gives a function that needs one value the value in the formula's row", () => {
    const book = new Workbook();
    book.setCells({ A1: 1.25, A2: 2.5, A3: 3.75, F2: "=ROUND(@A1:A3, 0)", G2: "=ROUND(A1:A3, 0)" });
    expect(book.getValue("F2")).toBe(3);
    expect(errorOf(book.getValue("G2"))?.code).toBe("#VALUE!");
  });

  it("reads a one-cell range whatever the formula's position", () => {
    const book = seeded();
    book.setCells({ Z99: "=@A2:A2" });
    expect(book.getValue("Z99")).toBe(20);
  });

  it("is #VALUE! with the missed row named, never the nearest cell", () => {
    const book = seeded();
    book.setCells({ F5: "=@A1:A3" });
    const error = errorOf(book.getValue("F5"));
    expect(error?.code).toBe("#VALUE!");
    expect(error?.detail).toBe("@ over A1:A3: row 5 is outside it");
  });

  it("is #VALUE! with the missed column named", () => {
    const book = seeded();
    book.setCells({ F2: "=@B1:D1" });
    const error = errorOf(book.getValue("F2"));
    expect(error?.code).toBe("#VALUE!");
    expect(error?.detail).toBe("@ over B1:D1: column F is outside it");
  });

  it("reads a blank in the matched cell as a blank", () => {
    const book = seeded();
    book.setCells({ A2: null, F2: "=@A1:A3", G2: "=ISBLANK(@A1:A3)" });
    expect(book.getValue("F2")).toBe(null);
    expect(book.getValue("G2")).toBe(true);
  });

  it("passes an error in the matched cell through", () => {
    const book = seeded();
    book.setCells({ A2: "=1/0", F2: "=@A1:A3" });
    expect(errorOf(book.getValue("F2"))?.code).toBe("#DIV/0!");
  });

  it("intersects a named range exactly as it would the range written out", () => {
    const book = seeded();
    book.defineName("Revenue", "A1:A3");
    book.setCells({ F3: "=@Revenue", G3: "=@A1:A3" });
    expect(book.getValue("F3")).toBe(30);
    expect(book.getValue("F3")).toEqual(book.getValue("G3"));
  });

  it("reads the top-left value of a computed block, which has no rows to match", () => {
    const book = seeded();
    book.setCells({ H7: "=@SEQUENCE(3,2,5)" });
    expect(book.getValue("H7")).toBe(5);
  });

  it("is the value itself on something that was one value already", () => {
    const book = seeded();
    book.setCells({ F1: "=@A3", G1: "=@7" });
    expect(book.getValue("F1")).toBe(30);
    expect(book.getValue("G1")).toBe(7);
  });

  it("leaves an unmarked range where one value is needed as #VALUE!, as before", () => {
    const book = seeded();
    book.setCells({ F2: "=A1:A3", G2: "=IF(A1:A3>15,1,0)", H2: "=@A1:A3" });
    expect(errorOf(book.getValue("F2"))?.code).toBe("#VALUE!");
    expect(errorOf(book.getValue("G2"))?.code).toBe("#VALUE!");
    expect(book.getValue("H2")).toBe(20);
  });

  it("leaves arithmetic on an unmarked range spilling, as before", () => {
    const book = seeded();
    book.setCells({ F1: "=A1:A3*2", G2: "=@A1:A3*2" });
    expect([book.getValue("F1"), book.getValue("F2"), book.getValue("F3")]).toEqual([20, 40, 60]);
    expect(book.getValue("G2")).toBe(40);
    expect(book.getValue("G3")).toBe(null);
  });

  it("does not spill: one value comes out, so nothing lands beside the cell", () => {
    const book = seeded();
    book.setCells({ F2: "=@SEQUENCE(3)" });
    expect(book.getValue("F2")).toBe(1);
    expect(book.getValue("F3")).toBe(null);
  });

  it("recomputes when the matched cell changes, and also when a cell beside it does", () => {
    const book = seeded();
    book.setCells({ F2: "=@A1:A3" });
    book.setCells({ A2: 25 });
    expect(book.getValue("F2")).toBe(25);
    // A1 is not the cell picked, but it is in the range read, so the formula
    // is a dependant of it like any formula reading A1:A3.
    book.setCells({ A1: 11 });
    expect(book.getValue("F2")).toBe(25);
  });
});

describe("@ outside a cell", () => {
  const context = {
    readCell: () => null,
    readRange: () => [1, 2, 3] as Value[],
  };

  it("has no row to match against, and says so", () => {
    const value = evaluate(parseFormula("=@A1:A3"), context);
    const error = errorOf(value);
    expect(error?.code).toBe("#VALUE!");
    expect(error?.detail).toBe(
      "@ over A1:A3 needs a row to match, and the formula is not in a cell",
    );
  });

  it("still reads an axis one cell long, which needs no match", () => {
    expect(evaluate(parseFormula("=@A1:C1"), {
      ...context,
      origin: () => ({ row: 0, col: 1 }),
    })).toBe(2);
  });
});

describe("@ through edits", () => {
  it("fills down with the range inside it translated like any other reference", () => {
    const book = seeded();
    book.setCells({ F1: "=@A1:A3" });
    book.fillDown("F1:F2");
    expect(book.getFormula("F2")).toBe("=@A2:A4");
    expect(book.getValue("F2")).toBe(20);
  });

  it("keeps an anchored range still when filled, and so picks the next row", () => {
    const book = seeded();
    book.setCells({ F1: "=@$A$1:$A$3" });
    book.fillDown("F1:F3");
    expect(book.getFormula("F3")).toBe("=@$A$1:$A$3");
    expect([book.getValue("F1"), book.getValue("F2"), book.getValue("F3")]).toEqual([10, 20, 30]);
  });

  it("follows a row inserted above the range, and still picks the same value", () => {
    const book = seeded();
    book.setCells({ F2: "=@A1:A3" });
    book.insertRows(0);
    expect(book.getFormula("F3")).toBe("=@A2:A4");
    expect(book.getValue("F3")).toBe(20);
  });

  it("is #REF! when its whole range is deleted, as any reference would be", () => {
    const book = seeded();
    book.setCells({ F2: "=@B1:D1" });
    book.deleteRows(0);
    expect(book.getFormula("F1")).toBe("=@#REF!");
    expect(errorOf(book.getValue("F1"))?.code).toBe("#REF!");
  });
});
