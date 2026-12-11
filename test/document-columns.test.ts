import { describe, expect, it } from "vitest";
import { ScenarioSet } from "../src/analysis/scenarios.js";
import { Workbook } from "../src/engine/workbook.js";
import {
  DocumentError,
  EMPTY_VIEW,
  fromDocument,
  readDocument,
  toDocument,
  writeDocument,
} from "../src/io/document.js";

/**
 * Column widths in a document.
 *
 * They are the one part of a view a document keeps, and the two promises that
 * matter are on either side of the change: a sheet with widths gets them back,
 * and a sheet without any writes exactly what it wrote before widths existed,
 * so every document already in a repository is still byte-for-byte what this
 * writer produces.
 */

function sheet(): Workbook {
  const book = new Workbook();
  book.setCells({ A1: "Label", B1: "10", C1: "=B1*2" });
  book.setFormat("B1", "0.0");
  return book;
}

/** The bytes the writer produced before widths existed, for `sheet()`. */
const WITHOUT_WIDTHS = `{
  "recalc": 1,
  "cells": {
    "A1": "Label",
    "B1": "10",
    "C1": "=B1*2"
  },
  "formats": [
    {
      "address": "B1",
      "code": "0.0"
    }
  ],
  "names": [],
  "scenarios": []
}
`;

describe("a document with column widths", () => {
  it("writes nothing new for a sheet nobody resized", () => {
    expect(writeDocument(sheet())).toBe(WITHOUT_WIDTHS);
    expect(writeDocument(sheet(), new ScenarioSet(), EMPTY_VIEW)).toBe(WITHOUT_WIDTHS);
    expect(writeDocument(sheet(), new ScenarioSet(), { columns: {} })).toBe(WITHOUT_WIDTHS);
    expect("columns" in toDocument(sheet())).toBe(false);
  });

  it("reads a document written before widths as having none", () => {
    expect(readDocument(WITHOUT_WIDTHS).view).toEqual({ columns: {} });
  });

  it("gets its widths back", () => {
    const view = { columns: { A: 180, C: 64 } };
    const read = readDocument(writeDocument(sheet(), new ScenarioSet(), view));
    expect(read.view).toEqual(view);
    expect(read.book.getValue("C1")).toBe(20);
  });

  it("writes them last, in column order rather than letter order", () => {
    // A plain sort of the letters puts AA before B; a reader of the diff
    // expects the order the columns sit in on the sheet.
    const text = writeDocument(sheet(), new ScenarioSet(), {
      columns: { AA: 90, B: 120, Z: 70 },
    });
    expect(text.endsWith(`  "columns": {
    "B": 120,
    "Z": 70,
    "AA": 90
  }
}
`)).toBe(true);
    expect(Object.keys(JSON.parse(text) as object)).toEqual([
      "recalc",
      "cells",
      "formats",
      "names",
      "scenarios",
      "columns",
    ]);
  });

  it("writes the same bytes after a round trip", () => {
    const view = { columns: { D: 150, A: 200 } };
    const text = writeDocument(sheet(), new ScenarioSet(), view);
    const read = readDocument(text);
    expect(writeDocument(read.book, read.scenarios, read.view)).toBe(text);
  });

  it("writes a lower-case letter in upper case", () => {
    const text = writeDocument(sheet(), new ScenarioSet(), { columns: { b: 120 } });
    expect(readDocument(text).view).toEqual({ columns: { B: 120 } });
  });

  it("refuses to write a width it could not read back", () => {
    const write = (columns: Record<string, number>): string =>
      writeDocument(sheet(), new ScenarioSet(), { columns });
    expect(() => write({ B: 0 })).toThrow("columns.B must be a positive number of pixels");
    expect(() => write({ B: Number.NaN })).toThrow("columns.B must be a positive number");
    expect(() => write({ B: Infinity })).toThrow("columns.B must be a positive number");
    expect(() => write({ B1: 90 })).toThrow("columns.B1: B1 is not a column");
    expect(() => write({ b: 90, B: 100 })).toThrow("columns.B is given more than one width");
  });
});

describe("a document reader refuses widths it cannot read", () => {
  const base = JSON.parse(WITHOUT_WIDTHS) as Record<string, unknown>;
  const refuses = (columns: unknown, message: string): void => {
    const document = { ...base, columns };
    expect(() => fromDocument(document)).toThrow(DocumentError);
    expect(() => fromDocument(document)).toThrow(message);
  };

  it("refuses columns that are not an object", () => {
    refuses([120], "columns must be an object");
    refuses(120, "columns must be an object");
    refuses(null, "columns must be an object");
  });

  it("refuses a width that is not a positive number", () => {
    refuses({ B: "120" }, "columns.B must be a positive number of pixels");
    refuses({ B: -4 }, "columns.B must be a positive number of pixels");
    refuses({ B: null }, "columns.B must be a positive number of pixels");
  });

  it("refuses a key that is not a column, or not as a writer spells one", () => {
    refuses({ "1": 120 }, "columns.1: 1 is not a column");
    refuses({ B2: 120 }, "columns.B2: B2 is not a column");
    refuses({ "": 120 }, "columns.:  is not a column");
    refuses({ b: 120 }, "columns.b: write the column as B");
    refuses({ ZZZZ: 120 }, "columns.ZZZZ: ZZZZ is not a column");
  });
});
