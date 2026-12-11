import { describe, expect, it } from "vitest";

import { Workbook } from "../src/engine/workbook.js";
import {
  interpretNameBox,
  nameForRect,
  rectLabel,
} from "../web/src/core/name-box.js";
import type { NameLookup } from "../web/src/core/name-box.js";
import type { CellRect } from "../web/src/core/selection.js";

const SHEET = { rows: 4096, cols: 64 };

/** B2:B13, the block most of these tests select. */
const BLOCK: CellRect = { top: 1, left: 1, bottom: 12, right: 1 };
const ONE_CELL: CellRect = { top: 2, left: 2, bottom: 2, right: 2 };

function book(): Workbook {
  const workbook = new Workbook();
  workbook.defineName("Revenue", "B2:B13");
  workbook.defineName("Rate", "$C$3");
  workbook.setName("Tax", 0.2);
  return workbook;
}

function lookup(workbook: Workbook): NameLookup {
  return (name) => workbook.lookupName(name);
}

function read(text: string, selection: CellRect = BLOCK, workbook = book()) {
  return interpretNameBox(text, selection, SHEET, lookup(workbook));
}

describe("the name box, given an address", () => {
  it("selects a cell", () => {
    expect(read("D4")).toEqual({
      kind: "select",
      rect: { top: 3, left: 3, bottom: 3, right: 3 },
      name: null,
    });
  });

  it("selects a block, whichever corner it is written from", () => {
    const forward = read("B2:D9");
    const backward = read("D9:B2");
    expect(forward).toEqual({
      kind: "select",
      rect: { top: 1, left: 1, bottom: 8, right: 3 },
      name: null,
    });
    expect(backward).toEqual(forward);
  });

  it("ignores anchors, case and surrounding spaces", () => {
    expect(read("  $d$4 ")).toEqual(read("D4"));
  });

  it("refuses an address past the edge of the sheet, and says where the edge is", () => {
    expect(read("A4097")).toEqual({
      kind: "refuse",
      message: "A4097 is outside the sheet, which ends at BL4096",
    });
    expect(read("BM1")).toMatchObject({ kind: "refuse" });
    // The last cell itself is inside.
    expect(read("BL4096")).toMatchObject({ kind: "select" });
  });
});

describe("the name box, given a name that exists", () => {
  it("goes to the block a range name stands for", () => {
    expect(read("Revenue", ONE_CELL)).toEqual({
      kind: "select",
      rect: BLOCK,
      name: "REVENUE",
    });
  });

  it("goes to a cell name's cell, anchors and all", () => {
    expect(read("rate")).toEqual({
      kind: "select",
      rect: { top: 2, left: 2, bottom: 2, right: 2 },
      name: "RATE",
    });
  });

  it("does not move the name onto the selection", () => {
    // Typing an existing name is how one jumps to it. If it redefined the
    // name instead, every jump from elsewhere would destroy it.
    const workbook = book();
    read("Revenue", ONE_CELL, workbook);
    expect(workbook.lookupName("Revenue")).toMatchObject({ kind: "range" });
    expect(read("Revenue", ONE_CELL, workbook)).toMatchObject({ rect: BLOCK });
  });

  it("refuses a constant, which has no cells to go to", () => {
    expect(read("Tax")).toEqual({
      kind: "refuse",
      message: "TAX is a constant, so it has no cells to go to",
    });
  });
});

describe("the name box, given a new name", () => {
  it("names the selected block", () => {
    expect(read("Costs")).toEqual({ kind: "define", name: "COSTS", target: "B2:B13" });
  });

  it("names a single selected cell as a cell", () => {
    expect(read("Growth", ONE_CELL)).toEqual({ kind: "define", name: "GROWTH", target: "C3" });
  });

  it("gives a target the book accepts, and the name then goes back to it", () => {
    const workbook = book();
    const action = read("Costs", BLOCK, workbook);
    if (action.kind !== "define") throw new Error(`expected define, got ${action.kind}`);
    workbook.defineName(action.name, action.target);
    expect(read("costs", ONE_CELL, workbook)).toEqual({
      kind: "select",
      rect: BLOCK,
      name: "COSTS",
    });
  });

  it.each([
    ["TRUE", "TRUE is a boolean literal, not a name"],
    ["2nd", "2nd is not a valid name: use a letter or underscore, then letters, digits, dots or underscores"],
    ["net cost", "net cost is not a valid name: use a letter or underscore, then letters, digits, dots or underscores"],
  ])("refuses %s with the book's own reason", (text, message) => {
    expect(read(text)).toEqual({ kind: "refuse", message });
  });

  it("reads a word that is a cell address as the address, never as a name", () => {
    // `AB12` is column AB, row 12, so it can never become a name; the box
    // goes there rather than reporting the collision.
    expect(read("AB12")).toMatchObject({ kind: "select", name: null });
  });

  it("does nothing with an empty box", () => {
    expect(read("")).toEqual({ kind: "none" });
    expect(read("   ")).toEqual({ kind: "none" });
  });
});

describe("nameForRect", () => {
  it("finds the name whose cells are exactly the selection", () => {
    const names = book().names();
    expect(nameForRect(BLOCK, names)).toBe("REVENUE");
    expect(nameForRect({ top: 2, left: 2, bottom: 2, right: 2 }, names)).toBe("RATE");
  });

  it("does not report a name for a block that only overlaps or contains it", () => {
    const names = book().names();
    expect(nameForRect({ top: 1, left: 1, bottom: 11, right: 1 }, names)).toBeNull();
    expect(nameForRect({ top: 0, left: 1, bottom: 12, right: 1 }, names)).toBeNull();
    expect(nameForRect({ top: 1, left: 1, bottom: 12, right: 2 }, names)).toBeNull();
  });

  it("skips constants and is stable when two names cover one block", () => {
    const workbook = book();
    workbook.defineName("Sales", "B2:B13");
    // `names()` is sorted, so the answer is the alphabetically first one,
    // every time.
    expect(nameForRect(BLOCK, workbook.names())).toBe("REVENUE");
    workbook.deleteName("Revenue");
    expect(nameForRect(BLOCK, workbook.names())).toBe("SALES");
  });
});

describe("rectLabel", () => {
  it("writes a cell as a cell and a block as a range", () => {
    expect(rectLabel(ONE_CELL)).toBe("C3");
    expect(rectLabel(BLOCK)).toBe("B2:B13");
    expect(rectLabel({ top: 0, left: 26, bottom: 9, right: 27 })).toBe("AA1:AB10");
  });
});
