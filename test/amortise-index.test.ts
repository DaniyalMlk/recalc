import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { indexedSchedule } from "../src/analysis/amortisation.js";
import { amortiseCommand, parseAmortiseCommand } from "../src/analysis/commands.js";
import { parseA1Range } from "../src/engine/reference.js";
import { Workbook } from "../src/engine/workbook.js";
import { ReplSession } from "../src/repl.js";

/**
 * `.amortise` with a rate that follows an index read off the sheet.
 *
 * The parser never sees the sheet, so it is tested for what it makes of the
 * words; the command is tested for what it makes of the cells, and its output
 * is compared with the library's schedule rather than with figures typed here.
 */

const CURVE = [0.053, 0.044, 0.039, 0.036, 0.035];

function bookWithCurve(curve: readonly number[] = CURVE, column = "B"): Workbook {
  const book = new Workbook();
  const cells: Record<string, number> = {};
  curve.forEach((rate, i) => {
    cells[`${column}${i + 2}`] = rate;
  });
  book.setCells(cells);
  return book;
}

describe("reading an index clause", () => {
  it("divides the margin, the floor and the cap by the payments a year", () => {
    const parsed = parseAmortiseCommand(
      "500000 at B2:B6 + 2.25%/12 every 12 over 60 floor 0.5% cap 9%",
    );
    expect(parsed).toMatchObject({ principal: 500_000, periods: 60, steps: [] });
    if (typeof parsed === "string") throw new Error(parsed);
    expect(parsed.index).toEqual({
      range: parseA1Range("B2:B6"),
      margin: 0.0225 / 12,
      perYear: 12,
      every: 12,
      floor: 0.005 / 12,
      cap: 0.09 / 12,
      adjust: undefined,
    });
  });

  it("divides an adjustment cap by the payments a year too", () => {
    const parsed = parseAmortiseCommand("500000 at B2:B6 + 2.25%/12 every 12 over 60 adjust 1%");
    if (typeof parsed === "string") throw new Error(parsed);
    expect(parsed.index?.adjust).toBe(0.01 / 12);
  });

  it("reads the first reset after the interval, and the first cap anywhere", () => {
    for (const line of [
      "500000 at B2:B6 + 2.25%/12 every 12 from 61 over 360 adjust 2% first-adjust 5%",
      "500000 at B2:B6 + 2.25%/12 every 12 from 61 over 360 first-adjust 5% adjust 2%",
      "500000 at B2:B6 + 2.25%/12 every 12 from 61 first-adjust 5% over 360 adjust 2%",
    ]) {
      const parsed = parseAmortiseCommand(line);
      if (typeof parsed === "string") throw new Error(parsed);
      expect(parsed.periods).toBe(360);
      expect(parsed.index).toMatchObject({
        every: 12,
        firstReset: 61,
        adjust: 0.02 / 12,
        firstAdjust: 0.05 / 12,
      });
    }
  });

  it("leaves the first reset and the first cap unset when they are not written", () => {
    const parsed = parseAmortiseCommand("500000 at B2:B6 + 2.25%/12 every 12 over 60 adjust 1%");
    if (typeof parsed === "string") throw new Error(parsed);
    expect(parsed.index?.firstReset).toBeUndefined();
    expect(parsed.index?.firstAdjust).toBeUndefined();
  });

  it.each([
    ["from 1", "not a period for the first reset, 2 or later: 1"],
    ["from 0", "not a period for the first reset, 2 or later: 0"],
    ["from 6.5", "not a period for the first reset, 2 or later: 6.5"],
    ["from soon", "not a period for the first reset, 2 or later: soon"],
  ])("refuses a first reset written as %s", (written, message) => {
    expect(parseAmortiseCommand(`500000 at B2:B6 + 2.25%/12 every 12 ${written} over 60`)).toBe(
      message,
    );
  });

  it("refuses a first cap that is not a rate, or that has no index to cap", () => {
    expect(
      parseAmortiseCommand("500000 at B2:B6 + 2.25%/12 every 12 over 60 first-adjust lots"),
    ).toBe("not a rate for the first adjustment cap");
    expect(parseAmortiseCommand("500000 at 5%/12 over 60 first-adjust 2%")).toBe(
      "a floor, a cap and an adjustment cap belong to a rate that follows an index",
    );
  });

  it("reads a margin below the index, and a loan with one payment a year", () => {
    const parsed = parseAmortiseCommand("1000 at A1:A3 - 0.5% every 1 over 3");
    if (typeof parsed === "string") throw new Error(parsed);
    expect(parsed.index).toMatchObject({ margin: -0.005, perYear: 1, every: 1 });
    expect(parsed.index?.floor).toBeUndefined();
  });

  it("takes the floor, the cap and the balloon in any order", () => {
    const one = parseAmortiseCommand("1000 at A1:A3 + 1% every 1 over 3 cap 9% balloon 100 floor 0%");
    const two = parseAmortiseCommand("1000 at A1:A3 + 1% every 1 over 3 floor 0% balloon 100 cap 9%");
    expect(one).toEqual(two);
    expect(one).toMatchObject({ balloon: 100 });
  });

  it.each([
    ["1000 at A1:A3 + 1%/12 over 3", /how often it resets/],
    ["1000 at A1:A3 over 3", /how often it resets/],
    ["1000 at A1:A3 + 1% every 1.5 over 3", /between resets: 1\.5/],
    ["1000 at A1:A3 + 1% every 0 over 3", /between resets: 0/],
    ["1000 at A1:A3 + 1%/0 every 1 over 3", /periods a year: 0/],
    ["1000 at A1:A3 + 1% every 1 over 3 floor x", /rate for the floor/],
    ["1000 at A1:A3 + 1% every 1 over 3 cap x", /rate for the cap/],
    ["1000 at 5% over 3 floor 1%", /belong to a rate that follows an index/],
    ["1000 at 5% over 3 cap 9%", /belong to a rate that follows an index/],
    ["1000 at 5% over 3 adjust 2%", /belong to a rate that follows an index/],
    ["1000 at A1:A3 + 1% every 1 over 3 adjust x", /rate for the adjustment cap/],
    ["1000 at A1:A3 + 1% every 1 over 3 then 7% from 2", /does not also take written steps/],
    ["1000 at A1:A3 + 1% every 1 over 2.5", /whole number of periods: 2\.5/],
  ])("refuses %s", (line, message) => {
    expect(parseAmortiseCommand(line)).toMatch(message);
  });
});

describe("the command against the sheet", () => {
  const loan = { nper: 60, pv: 500_000, fv: 0, type: 0 } as const;
  const index = {
    fixings: CURVE.map((rate) => rate / 12),
    margin: 0.0225 / 12,
    every: 12,
  };

  it("writes exactly the library's schedule", () => {
    const book = bookWithCurve();
    const out = amortiseCommand(book, "500000 at B2:B6 + 2.25%/12 every 12 over 60 into D1");
    expect(out).toBe("  427 cell(s) written at D1");
    const expected = indexedSchedule(loan, index);
    expect(book.getValue("E1")).toBe("Rate");
    expected.periods.forEach((row, i) => {
      expect(book.getValue(`D${i + 2}`)).toBe(row.period);
      expect(book.getValue(`E${i + 2}`)).toBe(row.rate);
      expect(book.getValue(`G${i + 2}`)).toBe(row.payment);
      expect(book.getValue(`J${i + 2}`)).toBe(row.closing);
    });
  });

  it("reads a row as readily as a column", () => {
    const column = amortiseCommand(bookWithCurve(), "500000 at B2:B6 + 2.25%/12 every 12 over 60");
    const book = new Workbook();
    book.setCells({ B2: CURVE[0]!, C2: CURVE[1]!, D2: CURVE[2]!, E2: CURVE[3]!, F2: CURVE[4]! });
    expect(amortiseCommand(book, "500000 at B2:F2 + 2.25%/12 every 12 over 60")).toBe(column);
  });

  it("follows the sheet when a fixing changes", () => {
    const book = bookWithCurve();
    const line = "500000 at B2:B6 + 2.25%/12 every 12 over 60";
    const before = amortiseCommand(book, line);
    book.setCell("B6", 0.06);
    const after = amortiseCommand(book, line);
    expect(after).not.toBe(before);
    // Only the last year moved, so the first six printed rows are the same.
    expect(after.split("\n").slice(0, 7)).toEqual(before.split("\n").slice(0, 7));
  });

  it("reads fixings computed by formulas", () => {
    const book = bookWithCurve();
    book.setCell("B6", "=B5-0.001");
    const typed = bookWithCurve();
    expect(amortiseCommand(book, "500000 at B2:B6 + 2.25%/12 every 12 over 60")).toBe(
      amortiseCommand(typed, "500000 at B2:B6 + 2.25%/12 every 12 over 60"),
    );
  });

  it("says how many fixings the term read when the range runs past it", () => {
    const long = [...CURVE, 0.034, 0.033, 0.032];
    const out = amortiseCommand(bookWithCurve(long), "500000 at B2:B9 + 2.25%/12 every 12 over 60");
    expect(out.split("\n").at(-1)).toBe(
      "  5 of the 8 fixings in B2:B9 read; the term ends before the rest",
    );
    const exact = amortiseCommand(bookWithCurve(), "500000 at B2:B6 + 2.25%/12 every 12 over 60");
    expect(exact).not.toMatch(/fixings in/);
  });

  it("applies the floor to the index the sheet holds", () => {
    const falling = [0.053, 0.044, 0.009, -0.001, 0.002];
    const book = bookWithCurve(falling);
    amortiseCommand(book, "500000 at B2:B6 + 2.25%/12 every 12 over 60 floor 0.5% into D1");
    const floored = indexedSchedule(loan, {
      fixings: falling.map((rate) => rate / 12),
      margin: 0.0225 / 12,
      every: 12,
      indexFloor: 0.005 / 12,
    });
    expect(book.getValue("E50")).toBe(floored.periods[48]!.rate);
    expect(book.getValue("E50")).toBe(book.getValue("E38"));
  });

  it("limits each reset by the adjustment cap, as the library does", () => {
    const book = bookWithCurve();
    amortiseCommand(book, "500000 at B2:B6 + 2.25%/12 every 12 over 60 adjust 0.5% into D1");
    const limited = indexedSchedule(loan, { ...index, adjustmentCap: 0.005 / 12 });
    limited.periods.forEach((row, i) => {
      expect(book.getValue(`E${i + 2}`)).toBe(row.rate);
      expect(book.getValue(`J${i + 2}`)).toBe(row.closing);
    });
    // 5.3% to 4.4% is a fall of 0.9 points, so the second year is held at 0.5.
    expect(limited.segments[1]!.rate).toBe(limited.segments[0]!.rate - 0.005 / 12);
  });

  it("holds the opening rate to the first reset and caps that reset apart", () => {
    const book = bookWithCurve();
    amortiseCommand(
      book,
      "500000 at B2:B6 + 2.25%/12 every 12 from 25 over 60 adjust 0.25% first-adjust 0.5% into D1",
    );
    const hybrid = indexedSchedule(loan, {
      ...index,
      firstReset: 25,
      adjustmentCap: 0.0025 / 12,
      firstAdjustmentCap: 0.005 / 12,
    });
    hybrid.periods.forEach((row, i) => {
      expect(book.getValue(`E${i + 2}`)).toBe(row.rate);
      expect(book.getValue(`J${i + 2}`)).toBe(row.closing);
    });
    // Two years at the opening rate, then a fall held to half a point, then
    // a quarter point a year after that.
    expect(hybrid.segments.map((segment) => segment.from)).toEqual([1, 25, 37, 49]);
    expect(hybrid.segments[1]!.rate).toBe(hybrid.segments[0]!.rate - 0.005 / 12);
    expect(hybrid.segments[2]!.rate).toBe(hybrid.segments[1]!.rate - 0.0025 / 12);
  });

  it("says how many fixings a hybrid loan needs when the range is short", () => {
    const book = bookWithCurve([0.05, 0.04]);
    expect(amortiseCommand(book, "500000 at B2:B3 + 2%/12 every 12 from 25 over 60")).toBe(
      "  a loan of 60 periods first resetting at period 25 and then every 12 needs 4 fixings and was given 2",
    );
  });

  it.each<[string, (book: Workbook) => void, RegExp]>([
    ["a blank", (book) => book.setCell("B4", ""), /^ {2}B4 is blank, and every fixing has to be a number$/],
    ["text", (book) => book.setCell("B4", "n/a"), /^ {2}B4 holds text/],
    ["an error", (book) => book.setCell("B4", "=1/0"), /^ {2}B4 holds #DIV\/0!/],
    ["a logical", (book) => book.setCell("B4", "=TRUE"), /^ {2}B4 holds a logical/],
  ])("refuses a curve with %s in it, naming the cell", (_label, spoil, message) => {
    const book = bookWithCurve();
    spoil(book);
    expect(amortiseCommand(book, "500000 at B2:B6 + 2.25%/12 every 12 over 60")).toMatch(message);
  });

  it("refuses a block, which has no one order to read", () => {
    expect(amortiseCommand(bookWithCurve(), "500000 at A2:B6 + 2.25%/12 every 12 over 60")).toBe(
      "  A2:B6 is a block; the fixings have to be one row or one column",
    );
  });

  it("passes the library's refusals through as messages", () => {
    const short = amortiseCommand(bookWithCurve(), "500000 at B2:B3 + 2.25%/12 every 12 over 60");
    expect(short).toBe("  a loan of 60 periods resetting every 12 needs 5 fixings and was given 2");
    const advance = amortiseCommand(
      bookWithCurve(),
      "500000 at B2:B6 + 2.25%/12 every 12 over 60 in advance",
    );
    expect(advance).toMatch(/indexed rate and payments in advance do not combine/);
    const crossed = amortiseCommand(
      bookWithCurve(),
      "500000 at B2:B6 + 2.25%/12 every 12 over 60 floor 8% cap 9%",
    );
    expect(crossed).toMatch(/above the rate cap/);
  });
});

describe("the README's floating-rate transcript", () => {
  it("is what the shell prints for those lines, line for line", () => {
    const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
    const start = readme.indexOf("recalc> .amortise 500000 at B2:B6");
    expect(start).toBeGreaterThan(0);
    const block = readme.slice(start, readme.indexOf("```", start)).trimEnd();

    const session = new ReplSession();
    for (const [cell, rate] of [["B2", "5.3%"], ["B3", "4.4%"], ["B4", "3.9%"], ["B5", "3.6%"], ["B6", "3.5%"]]) {
      session.handle(`${cell} = ${rate}`);
    }
    // The transcript's own command lines, replayed in order.
    const commands = block.split("\n").filter((line) => line.startsWith("recalc> "));
    expect(commands).toHaveLength(3);
    const printed = commands
      .map((line) => {
        const out = String(session.handle(line.slice("recalc> ".length)) ?? "")
          .replace(/\x1b\[[0-9;]*m/g, "")
          .split("\n")
          .map((row) => row.trimEnd())
          .join("\n");
        return `${line}\n${out}`;
      })
      .join("\n\n");
    expect(block).toBe(printed);
  });

  it("quotes the over-36 note as the shell prints it", () => {
    const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8").replace(/\s+/g, " ");
    const out = amortiseCommand(bookWithCurve(), "500000 at B2:B6 + 2.25%/12 every 12 over 36");
    const note = out.split("\n").at(-1)!.trim();
    expect(note).toBe("3 of the 5 fixings in B2:B6 read; the term ends before the rest");
    expect(readme).toContain(`over 36 periods the same line ends \`${note}\``);
  });
});
