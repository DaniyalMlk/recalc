import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { indexedSchedule, type IndexedRate } from "../src/analysis/amortisation.js";
import {
  measure,
  renderTable,
  walkFloatingLoan,
  wanderingIndex,
  type Check,
} from "../scripts/evidence.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const README = readFileSync(join(ROOT, "README.md"), "utf8");

const checks: readonly Check[] = measure();

/** The rows of the README's evidence table, exactly as written. */
function readmeRows(): readonly string[] {
  const section = /## What is checked, and against what\n([\s\S]*?)\n## /.exec(README);
  if (section === null) throw new Error("the README has no evidence section");
  return (section[1] as string)
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) => line.trim());
}

describe("the evidence gate", () => {
  it("measures something, and every check passes", () => {
    expect(checks.length).toBeGreaterThan(4);
    for (const check of checks) {
      expect(check.ok, `${check.label}: ${check.complaint ?? ""}`).toBe(true);
    }
  });

  it("is run by CI, or the table is pinned to nothing", () => {
    const workflow = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
    expect(workflow).toContain("npm run evidence");
    const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(manifest.scripts["evidence"]).toBeDefined();
  });
});

describe("the README table against the gate", () => {
  const rows = readmeRows();

  it("has the header and one row per check", () => {
    expect(rows[0]).toBe("| Check | Result |");
    expect(rows[1]).toBe("| --- | --- |");
    expect(rows.length - 2).toBe(checks.length);
  });

  it("prints every check as the gate renders it, row for row", () => {
    // The whole rendered row, in order. Checking the figures alone would pass
    // a table whose numbers had been shuffled between rows — each would still
    // appear somewhere on the page — and a figure under the wrong claim is
    // worse than one that is merely out of date.
    expect(rows.join("\n")).toBe(renderTable(checks));
  });

  it("carries the label of every check", () => {
    for (const check of checks) expect(README).toContain(check.label);
  });

  it("quotes no figure the gate does not produce", () => {
    for (const [index, check] of checks.entries()) {
      const row = rows[index + 2] as string;
      for (const figure of row.matchAll(/\d+(?:[.,]\d+)*(?:e-?\d+)?/g)) {
        expect(`${check.label} ${check.result}`).toContain(figure[0]);
      }
    }
  });
});

describe("the prose around the table", () => {
  it("states the cost figures as counts rather than durations", () => {
    const section = README.slice(
      README.indexOf("## What is checked, and against what"),
      README.indexOf("## Installing it"),
    );
    // The point of the section is that the gated figures do not depend on the
    // machine. A millisecond inside it would contradict that in place.
    expect(section).not.toMatch(/\bms\b/);
    expect(section).toContain("counts, not durations");
  });

  it("quotes the isolated-edit sheet sizes the gate measured", () => {
    const row = checks.find((check) => check.label.includes("nothing downstream"));
    expect(row).toBeDefined();
    for (const size of ["2,000", "20,000", "100,000"]) {
      expect((row as Check).result).toContain(size);
      expect(README).toContain(size);
    }
  });

  it("still labels the timing table as one run on one machine", () => {
    // The millisecond measurements are kept — they answer a question the
    // counts do not — but they are not evidence, and the README has to go on
    // saying so.
    expect(README).toContain("from one run on an ordinary machine");
  });
});

describe("the floating-loan row's own machinery", () => {
  it("crosses both bounds on the curve the row uses", () => {
    const fixings = wanderingIndex(360);
    expect(fixings).toHaveLength(360);
    expect(fixings.some((fixing) => fixing < 0)).toBe(true);
    expect(fixings.some((fixing) => fixing + 0.0175 / 12 > 0.0425 / 12)).toBe(true);
    // Deterministic: the same seed is the same curve.
    expect(wanderingIndex(360)).toEqual(fixings);
    expect(wanderingIndex(360, 7)).not.toEqual(fixings);
  });

  it("walks to the library's balances on another seed and another interval", () => {
    const index: IndexedRate = {
      fixings: wanderingIndex(120, 99),
      margin: 0.02 / 12,
      every: 3,
      indexFloor: 0,
      rateCap: 0.05 / 12,
    };
    const schedule = indexedSchedule({ nper: 360, pv: 100_000, fv: 0, type: 0 }, index);
    const walked = walkFloatingLoan(100_000, 360, index, "index");
    schedule.periods.forEach((row, i) => {
      expect(Math.abs(row.closing - walked.closing[i]!)).toBeLessThan(1e-8);
    });
    expect(walked.interest).toBeCloseTo(-schedule.totalInterest, 6);
  });

  it("limits each move as the library does when there is an adjustment cap", () => {
    const index: IndexedRate = {
      fixings: wanderingIndex(360, 5),
      margin: 0.015 / 12,
      every: 6,
      indexFloor: 0,
      adjustmentCap: 0.001 / 12,
    };
    const schedule = indexedSchedule({ nper: 360, pv: 100_000, fv: 0, type: 0 }, index);
    const walked = walkFloatingLoan(100_000, 360, index, "index");
    const { adjustmentCap: _limit, ...uncapped } = index;
    const unlimited = walkFloatingLoan(100_000, 360, uncapped, "index");
    schedule.periods.forEach((row, i) => {
      expect(Math.abs(row.closing - walked.closing[i]!)).toBeLessThan(1e-8);
    });
    // And the cap binds on this curve, or the agreement would show nothing.
    expect(Math.abs(unlimited.interest - walked.interest)).toBeGreaterThan(1);
  });

  it("finds no difference between the two floor readings when the floor never binds", () => {
    // The contrast the row quotes comes from the curve crossing the floor; on
    // one that stays above it the two readings are the same loan.
    const index: IndexedRate = {
      fixings: new Array<number>(24).fill(0.03 / 12),
      margin: 0.01 / 12,
      every: 1,
      indexFloor: 0,
    };
    const onIndex = walkFloatingLoan(10_000, 24, index, "index");
    const onAllIn = walkFloatingLoan(10_000, 24, index, "all-in");
    expect(onAllIn).toEqual(onIndex);
  });
});
