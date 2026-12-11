import { describe, expect, it } from "vitest";

import { StructuralHistory, scenariosBeside } from "../src/analysis/beside.js";
import type { BesideTheSheet } from "../src/analysis/beside.js";
import { ScenarioSet } from "../src/analysis/scenarios.js";
import type { StructuralEdit } from "../src/engine/structure.js";
import { Workbook } from "../src/engine/workbook.js";

/** A sheet whose scenario sets a cell that a formula reads. */
function setup(): { book: Workbook; set: ScenarioSet; history: StructuralHistory } {
  const book = new Workbook();
  book.setCells({ B1: "10", C1: "=B1*2", B5: "3" });
  book.clearHistory();
  const set = new ScenarioSet();
  set.define("High", [
    ["B1", "100"],
    ["B5", "7"],
  ]);
  const history = new StructuralHistory(() => [scenariosBeside(() => set)]);
  return { book, set, history };
}

function addresses(set: ScenarioSet, name = "High"): string[] {
  return set.get(name)?.assumptions.map((assumption) => assumption.address) ?? [];
}

const INSERT_A: StructuralEdit = { axis: "column", operation: "insert", at: 0, count: 1 };

describe("a structural edit, undone", () => {
  it("puts the scenarios back where the sheet went back to", () => {
    // The defect this exists for: after an undone insert, applying the
    // scenario wrote 100 over C1's formula and left B1 at 10.
    const { book, set, history } = setup();
    history.apply(book, INSERT_A);
    expect(addresses(set)).toEqual(["C1", "C5"]);
    expect(history.undo(book)).toBe(true);
    expect(addresses(set)).toEqual(["B1", "B5"]);

    set.apply(book, "High");
    expect(book.getInput("B1")).toBe("100");
    expect(book.getInput("C1")).toBe("=B1*2");
    expect(book.getValue("C1")).toBe(200);
  });

  it("moves them again on redo", () => {
    const { book, set, history } = setup();
    history.apply(book, INSERT_A);
    history.undo(book);
    expect(history.redo(book)).toBe(true);
    expect(addresses(set)).toEqual(["C1", "C5"]);
    expect(book.getInput("D1")).toBe("=C1*2");
  });

  it("restores an assumption that a delete dropped, which the inverse insert could not", () => {
    const { book, set, history } = setup();
    history.apply(book, { axis: "row", operation: "delete", at: 4, count: 1 });
    expect(addresses(set)).toEqual(["B1"]);
    history.undo(book);
    expect(set.get("High")?.assumptions).toEqual([
      { address: "B1", input: "100" },
      { address: "B5", input: "7" },
    ]);
  });

  it("keeps each edit's capture apart through a run of them", () => {
    const { book, set, history } = setup();
    history.apply(book, INSERT_A);
    history.apply(book, { axis: "row", operation: "insert", at: 0, count: 2 });
    history.apply(book, INSERT_A);
    expect(addresses(set)).toEqual(["D3", "D7"]);

    history.undo(book);
    expect(addresses(set)).toEqual(["C3", "C7"]);
    history.undo(book);
    expect(addresses(set)).toEqual(["C1", "C5"]);
    history.redo(book);
    expect(addresses(set)).toEqual(["C3", "C7"]);
    history.undo(book);
    history.undo(book);
    expect(addresses(set)).toEqual(["B1", "B5"]);
    expect(history.undo(book)).toBe(false);
  });

  it("leaves the scenarios alone when undo reverses an ordinary edit", () => {
    const { book, set, history } = setup();
    history.apply(book, INSERT_A);
    book.setCell("A9", "typed");
    history.undo(book);
    expect(addresses(set)).toEqual(["C1", "C5"]);
    history.undo(book);
    expect(addresses(set)).toEqual(["B1", "B5"]);
  });

  it("does not restore over a later, unrelated edit at the same depth", () => {
    // Undo an insert, then make a different edit: it lands at the depth the
    // insert had. A capture filed by depth would be put back when this one is
    // undone; one filed by the entry's number is not.
    const { book, set, history } = setup();
    history.apply(book, INSERT_A);
    history.undo(book);
    book.setCell("A9", "typed");
    set.define("Low", [["B1", "1"]]);
    history.undo(book);
    expect(addresses(set)).toEqual(["B1", "B5"]);
    expect(addresses(set, "Low")).toEqual(["B1"]);
  });
});

describe("a structural edit that moved no cell", () => {
  it("still moves what is beside the sheet, and files nothing to undo", () => {
    const book = new Workbook();
    book.setCell("A1", "1");
    book.clearHistory();
    const set = new ScenarioSet();
    set.define("Blank", [["F1", "5"]]);
    const history = new StructuralHistory(() => [scenariosBeside(() => set)]);

    history.apply(book, { axis: "column", operation: "insert", at: 3, count: 1 });
    expect(addresses(set, "Blank")).toEqual(["G1"]);
    expect(book.canUndo).toBe(false);
    expect(history.size).toBe(0);
  });
});

describe("a refused structural edit", () => {
  it("moves nothing beside the sheet", () => {
    const { book, set, history } = setup();
    expect(() =>
      history.apply(book, { axis: "column", operation: "delete", at: 0, count: 0 }),
    ).toThrow();
    expect(addresses(set)).toEqual(["B1", "B5"]);
    expect(history.size).toBe(0);
  });
});

describe("what is beside the sheet", () => {
  it("is asked for afresh, so a replaced scenario set is the one that moves", () => {
    const book = new Workbook();
    book.setCell("B1", "1");
    let set = new ScenarioSet();
    const history = new StructuralHistory(() => [scenariosBeside(() => set)]);
    const replaced = set;
    set = new ScenarioSet();
    set.define("Now", [["B1", "2"]]);
    history.apply(book, INSERT_A);
    expect(addresses(set, "Now")).toEqual(["C1"]);
    expect(replaced.size).toBe(0);
  });

  it("can be anything that captures and adjusts", () => {
    // The browser's column widths go through this, so the contract is
    // checked here on a stand-in with nothing to do with scenarios.
    const book = new Workbook();
    book.setCell("A1", "1");
    let marks: number[] = [2, 5];
    const columns: BesideTheSheet = {
      capture() {
        const kept = [...marks];
        return () => {
          marks = kept;
        };
      },
      adjust(edit) {
        if (edit.axis !== "column") return;
        marks =
          edit.operation === "insert"
            ? marks.map((col) => (col >= edit.at ? col + edit.count : col))
            : marks
                .filter((col) => col < edit.at || col >= edit.at + edit.count)
                .map((col) => (col >= edit.at ? col - edit.count : col));
      },
    };
    const history = new StructuralHistory(() => [columns]);
    history.apply(book, { axis: "column", operation: "delete", at: 0, count: 3 });
    expect(marks).toEqual([2]);
    history.undo(book);
    expect(marks).toEqual([2, 5]);
  });

  it("keeps at most as many captures as the book keeps history", () => {
    const { book, history } = setup();
    for (let n = 0; n < 230; n += 1) history.apply(book, INSERT_A);
    expect(history.size).toBe(200);
    history.clear();
    expect(history.size).toBe(0);
  });
});
