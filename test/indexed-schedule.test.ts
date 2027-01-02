import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ScheduleError,
  amortisationSchedule,
  indexedSchedule,
  indexedSteps,
  steppedSchedule,
} from "../src/analysis/amortisation.js";
import type { IndexedRate, Schedule } from "../src/analysis/amortisation.js";
import type { LoanTerms } from "../src/functions/amortisation.js";

/**
 * Loans whose rate is an index plus a margin.
 *
 * The builder is a translation into rate steps followed by the stepped
 * builder, so most of what can go wrong is in the translation: which period a
 * fixing lands on, what a floor and a cap act on, and when a fixing is not a
 * change at all. The last group checks the result against a walk that knows
 * nothing about steps.
 */

const LOAN: Omit<LoanTerms, "rate"> = { nper: 360, pv: 200_000, fv: 0, type: 0 };
const COLUMNS = ["opening", "payment", "interest", "principal", "closing"] as const;

function widestGap(left: Schedule, right: Schedule): number {
  expect(left.periods.length).toBe(right.periods.length);
  let worst = 0;
  for (let i = 0; i < left.periods.length; i++) {
    for (const column of COLUMNS) {
      worst = Math.max(worst, Math.abs(left.periods[i]![column] - right.periods[i]![column]));
    }
  }
  return worst;
}

/** A small seeded generator, so a failing curve can be reproduced. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

/** An annual index wandering between roughly 0% and 8%, made monthly. */
function curve(seed: number, length: number): number[] {
  const next = generator(seed);
  const out: number[] = [];
  let level = 0.04;
  for (let i = 0; i < length; i++) {
    level = Math.min(0.08, Math.max(0, level + (next() - 0.5) * 0.01));
    out.push(level / 12);
  }
  return out;
}

describe("indexedSteps", () => {
  it("lands the k-th fixing on period 1 + k * every", () => {
    const { rate, steps } = indexedSteps(10, {
      fixings: [0.01, 0.02, 0.03],
      margin: 0.005,
      every: 4,
    });
    // Written as the sums the builder forms, since 0.03 + 0.005 is not 0.035.
    expect(rate).toBe(0.01 + 0.005);
    expect(steps).toEqual([
      { from: 5, rate: 0.02 + 0.005 },
      { from: 9, rate: 0.03 + 0.005 },
    ]);
  });

  it("does not step where the all-in rate does not move", () => {
    const { steps } = indexedSteps(9, {
      fixings: [0.01, 0.01, 0.02],
      margin: 0.001,
      every: 3,
    });
    expect(steps).toEqual([{ from: 7, rate: 0.02 + 0.001 }]);
  });

  it("floors the index before the margin, so the margin is earned on the floor", () => {
    const { rate, steps } = indexedSteps(3, {
      fixings: [-0.002, 0.001, 0.004],
      margin: 0.002,
      every: 1,
      indexFloor: 0,
    });
    expect(rate).toBe(0 + 0.002);
    expect(steps.map((step) => step.rate)).toEqual([0.001 + 0.002, 0.004 + 0.002]);
  });

  it("caps the all-in rate, not the index", () => {
    const { rate, steps } = indexedSteps(2, {
      fixings: [0.004, 0.009],
      margin: 0.002,
      every: 1,
      rateCap: 0.008,
    });
    expect(rate).toBe(0.004 + 0.002);
    expect(steps).toEqual([{ from: 2, rate: 0.008 }]);
  });

  it("reads two fixings both under the floor as no change", () => {
    const { steps } = indexedSteps(3, {
      fixings: [-0.001, -0.003, 0.002],
      margin: 0.001,
      every: 1,
      indexFloor: 0,
    });
    expect(steps).toEqual([{ from: 3, rate: 0.002 + 0.001 }]);
  });

  it("reads only the fixings the term reaches, and says how many", () => {
    const long = curve(7, 40);
    const result = indexedSteps(360, { fixings: long, margin: 0, every: 12 });
    expect(result.fixingsRead).toBe(30);
    const short = indexedSteps(360, { fixings: long.slice(0, 30), margin: 0, every: 12 });
    expect(result.steps).toEqual(short.steps);
  });

  it.each<[string, number, IndexedRate, RegExp]>([
    ["too few fixings", 360, { fixings: [0.01], margin: 0, every: 12 }, /needs 30 fixings and was given 1/],
    ["a fractional interval", 12, { fixings: [0.01], margin: 0, every: 1.5 }, /whole number of periods/],
    ["a zero interval", 12, { fixings: [0.01], margin: 0, every: 0 }, /whole number of periods/],
    ["a margin that is not a number", 1, { fixings: [0.01], margin: Number.NaN, every: 1 }, /margin/],
    ["an unusable floor", 1, { fixings: [0.01], margin: 0, every: 1, indexFloor: Infinity }, /index floor/],
    ["an unusable cap", 1, { fixings: [0.01], margin: 0, every: 1, rateCap: Number.NaN }, /rate cap/],
    [
      "a floor and margin above the cap",
      1,
      { fixings: [0.01], margin: 0.004, every: 1, indexFloor: 0.002, rateCap: 0.005 },
      /0\.006.*above the rate cap, 0\.005/,
    ],
    ["a fixing that is not a number", 3, { fixings: [0.01, Number.NaN, 0.01], margin: 0, every: 1 }, /fixing 2 /],
  ])("refuses %s", (_label, count, index, message) => {
    expect(() => indexedSteps(count, index)).toThrow(ScheduleError);
    expect(() => indexedSteps(count, index)).toThrow(message);
  });

  it("accepts a floor and margin exactly at the cap", () => {
    const result = indexedSteps(1, {
      fixings: [0.001],
      margin: 0.003,
      every: 1,
      indexFloor: 0.002,
      rateCap: 0.005,
    });
    expect(result.rate).toBe(0.005);
  });
});

describe("the adjustment cap", () => {
  it("measures each move from the rate charged, not from the index", () => {
    const { rate, steps } = indexedSteps(3, {
      fixings: [0.01, 0.05, 0],
      margin: 0,
      every: 1,
      adjustmentCap: 0.01,
    });
    expect(rate).toBe(0.01);
    // Up by the cap to 0.02, then down by the cap from 0.02 to 0.01. Applying
    // the cap to the series beforehand would measure the second move from the
    // uncapped 0.05 and charge 0.04, which is why it is not done that way.
    expect(steps).toEqual([
      { from: 2, rate: 0.01 + 0.01 },
      { from: 3, rate: 0.01 + 0.01 - 0.01 },
    ]);
  });

  it("closes a gap over successive resets", () => {
    const { steps } = indexedSteps(4, {
      fixings: [0.01, 0.05, 0.05, 0.05],
      margin: 0,
      every: 1,
      adjustmentCap: 0.01,
    });
    expect(steps.map((step) => step.rate)).toEqual([0.01 + 0.01, 0.01 + 0.01 + 0.01, 0.01 + 0.01 + 0.01 + 0.01]);
  });

  it("leaves a move inside the cap alone", () => {
    const capped = indexedSteps(3, { fixings: [0.01, 0.015, 0.012], margin: 0.002, every: 1, adjustmentCap: 0.01 });
    const bare = indexedSteps(3, { fixings: [0.01, 0.015, 0.012], margin: 0.002, every: 1 });
    expect(capped).toEqual(bare);
  });

  it("keeps every rate within the floor and the lifetime cap, over five curves", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const index: IndexedRate = {
        fixings: curve(seed, 30).map((rate) => rate * 3 - 0.02 / 12),
        margin: 0.01 / 12,
        every: 12,
        indexFloor: 0,
        rateCap: 0.07 / 12,
        adjustmentCap: 0.01 / 12,
      };
      const { rate, steps } = indexedSteps(360, index);
      let previous = rate;
      for (const charged of [rate, ...steps.map((step) => step.rate)]) {
        expect(charged).toBeGreaterThanOrEqual(0 + 0.01 / 12);
        expect(charged).toBeLessThanOrEqual(0.07 / 12);
        expect(Math.abs(charged - previous)).toBeLessThanOrEqual(0.01 / 12 + 1e-18);
        previous = charged;
      }
    }
  });

  it.each([0, -0.001, Number.NaN, Infinity])("refuses a cap of %s", (cap) => {
    expect(() =>
      indexedSteps(2, { fixings: [0.01, 0.02], margin: 0, every: 1, adjustmentCap: cap }),
    ).toThrow(/adjustment cap is a finite amount above zero/);
  });
});

describe("a hybrid loan", () => {
  it("without a first reset reads exactly the fixings and steps it always did", () => {
    // The old rule was one fixing every `every` periods from period 1. Over
    // every term to ten years and every interval to fifteen, the default first
    // reset gives that count, and naming it explicitly changes nothing.
    const fixings = curve(7, 120);
    for (let count = 1; count <= 120; count++) {
      for (let every = 1; every <= 15; every++) {
        const plain = indexedSteps(count, { fixings, margin: 0.001, every });
        expect(plain.fixingsRead).toBe(Math.ceil(count / every));
        const named = indexedSteps(count, { fixings, margin: 0.001, every, firstReset: 1 + every });
        expect(named).toEqual(plain);
      }
    }
  });

  it("holds the opening rate to the first reset, then resets every interval", () => {
    // A 5/1 paid monthly over thirty years: fixed for sixty periods, then yearly.
    const fixings = Array.from({ length: 30 }, (_, k) => (0.03 + 0.001 * k) / 12);
    const { rate, steps, fixingsRead } = indexedSteps(360, {
      fixings,
      margin: 0.0275 / 12,
      every: 12,
      firstReset: 61,
    });
    expect(rate).toBe(fixings[0]! + 0.0275 / 12);
    expect(fixingsRead).toBe(26);
    expect(steps.map((step) => step.from)).toEqual(
      Array.from({ length: 25 }, (_, k) => 61 + 12 * k),
    );
    expect(steps[0]!.rate).toBe(fixings[1]! + 0.0275 / 12);
  });

  it("reads one fixing when the first reset falls after the term", () => {
    const result = indexedSteps(60, { fixings: [0.01], margin: 0, every: 12, firstReset: 61 });
    expect(result).toEqual({ rate: 0.01, steps: [], fixingsRead: 1 });
  });

  it("caps the first reset by its own cap and the rest by the periodic one", () => {
    // 5/2/5 caps, as periodic amounts: the index jumps four points at the
    // first reset and stays there.
    const { steps } = indexedSteps(48, {
      fixings: [0.02, 0.06, 0.06, 0.06],
      margin: 0,
      every: 12,
      firstReset: 13,
      firstAdjustmentCap: 0.03,
      adjustmentCap: 0.005,
    });
    expect(steps).toEqual([
      { from: 13, rate: Math.min(0.02 + 0.03, Math.max(0.02 - 0.03, 0.06)) },
      { from: 25, rate: 0.02 + 0.03 + 0.005 },
      { from: 37, rate: 0.06 },
    ]);
  });

  it("with a first cap alone, caps only the first reset", () => {
    const { steps } = indexedSteps(36, {
      fixings: [0.02, 0.06, 0.09],
      margin: 0,
      every: 12,
      firstAdjustmentCap: 0.01,
    });
    expect(steps).toEqual([
      { from: 13, rate: 0.02 + 0.01 },
      { from: 25, rate: 0.09 },
    ]);
  });

  it("refuses a first reset that is not a whole period after the first", () => {
    for (const firstReset of [1, 0, -12, 2.5, Number.NaN]) {
      expect(() =>
        indexedSteps(12, { fixings: [0.01, 0.02], margin: 0, every: 12, firstReset }),
      ).toThrow(/the first reset is a whole period after the first, 2 or later/);
    }
  });

  it("refuses a first adjustment cap that is not above zero", () => {
    for (const firstAdjustmentCap of [0, -0.01, Number.POSITIVE_INFINITY]) {
      expect(() =>
        indexedSteps(24, { fixings: [0.01, 0.02], margin: 0, every: 12, firstAdjustmentCap }),
      ).toThrow(/a first adjustment cap is a finite amount above zero/);
    }
  });

  it("names the first reset when it says how many fixings a loan needs", () => {
    expect(() =>
      indexedSteps(360, { fixings: [0.01, 0.02], margin: 0, every: 12, firstReset: 61 }),
    ).toThrow(
      "a loan of 360 periods first resetting at period 61 and then every 12 needs 26 fixings and was given 2",
    );
  });
});

describe("indexedSchedule", () => {
  it("is the stepped schedule of the steps it implies, row for row", () => {
    const index: IndexedRate = { fixings: curve(11, 30), margin: 0.0225 / 12, every: 12 };
    const { rate, steps } = indexedSteps(360, index);
    expect(indexedSchedule(LOAN, index)).toEqual(steppedSchedule({ ...LOAN, rate }, steps));
  });

  it("on a flat curve is the single-rate schedule", () => {
    const fixings = new Array<number>(30).fill(0.04 / 12);
    const schedule = indexedSchedule(LOAN, { fixings, margin: 0.015 / 12, every: 12 });
    expect(schedule.segments).toHaveLength(1);
    const flat = amortisationSchedule({ ...LOAN, rate: 0.04 / 12 + 0.015 / 12 });
    expect(widestGap(schedule, flat)).toBeLessThan(1e-8);
  });

  it("has one segment per rate change and none for a repeated fixing", () => {
    const fixings = [0.03, 0.03, 0.04, 0.04, 0.05].map((r) => r / 12);
    const schedule = indexedSchedule({ ...LOAN, nper: 60 }, { fixings, margin: 0, every: 12 });
    expect(schedule.segments.map((segment) => segment.from)).toEqual([1, 25, 49]);
  });

  it("retires the loan, or leaves exactly the balloon", () => {
    const fixings = curve(3, 30);
    const repaid = indexedSchedule(LOAN, { fixings, margin: 0.002, every: 12 });
    expect(repaid.periods.at(-1)!.closing).toBe(0);
    expect(repaid.totalPrincipal).toBeCloseTo(-200_000, 6);
    const balloon = indexedSchedule({ ...LOAN, fv: -50_000 }, { fixings, margin: 0.002, every: 12 });
    expect(balloon.periods.at(-1)!.closing).toBe(50_000);
  });

  it("refuses payments in advance even when the curve is flat", () => {
    const fixings = new Array<number>(5).fill(0.004);
    expect(() =>
      indexedSchedule({ ...LOAN, nper: 5, type: 1 }, { fixings, margin: 0, every: 1 }),
    ).toThrow(/payments in advance/);
  });

  it.each([0, 2_001])("refuses a term of %i periods", (nper) => {
    expect(() =>
      indexedSchedule({ ...LOAN, nper }, { fixings: [0.01], margin: 0, every: 2_001 }),
    ).toThrow(ScheduleError);
  });
});

describe("against a walk that knows nothing about steps", () => {
  /**
   * Period by period: charge the period's rate on the balance, and at each
   * reset re-price the payment as the level annuity on what is owed over the
   * periods left. The walk chains, so it carries its own rounding; the bound
   * below is for that, not for the schedule.
   */
  function walk(pv: number, nper: number, index: IndexedRate): number[] {
    const closing: number[] = [];
    let balance = pv;
    let payment = 0;
    let charged = Number.NaN;
    let rate = Number.NaN;
    const first = index.firstReset ?? 1 + index.every;
    let reset = -1;
    for (let period = 1; period <= nper; period++) {
      // Period 1 opens the loan; after it, resets fall on the first reset
      // and every `every` periods from there.
      const resets =
        period === 1 || (period >= first && (period - first) % index.every === 0);
      if (resets) {
        reset++;
        let target = index.fixings[reset]!;
        if (index.indexFloor !== undefined) target = Math.max(target, index.indexFloor);
        target += index.margin;
        if (index.rateCap !== undefined) target = Math.min(target, index.rateCap);
        const cap =
          reset === 1 && index.firstAdjustmentCap !== undefined
            ? index.firstAdjustmentCap
            : index.adjustmentCap;
        rate =
          reset === 0 || cap === undefined
            ? target
            : target > charged + cap
              ? charged + cap
              : target < charged - cap
                ? charged - cap
                : target;
        charged = rate;
        const left = nper - period + 1;
        payment = rate === 0 ? balance / left : (balance * rate) / (1 - (1 + rate) ** -left);
      }
      balance = balance * (1 + rate) - payment;
      closing.push(balance);
    }
    return closing;
  }

  it.each([1, 2, 3, 4, 5])("agrees on every closing balance, seed %i", (seed) => {
    const index: IndexedRate = {
      fixings: curve(seed, 360),
      margin: 0.0175 / 12,
      every: seed,
      indexFloor: 0.005 / 12,
      rateCap: 0.085 / 12,
      // Every other seed limits each adjustment, so both paths are walked.
      ...(seed % 2 === 0 ? {} : { adjustmentCap: 0.001 / 12 }),
    };
    const schedule = indexedSchedule(LOAN, index);
    const walked = walk(LOAN.pv, LOAN.nper, index);
    let worst = 0;
    schedule.periods.forEach((row, i) => {
      worst = Math.max(worst, Math.abs(row.closing - walked[i]!));
    });
    // A millionth of a unit of currency on 200,000 over 360 chained rows.
    expect(worst).toBeLessThan(1e-6);
    expect(worst).toBeGreaterThan(0);
  });

  it.each([1, 2, 3, 4, 5])(
    "agrees on a hybrid loan with a first cap apart from the rest, seed %i",
    (seed) => {
      const index: IndexedRate = {
        fixings: curve(seed + 10, 360),
        margin: 0.0225 / 12,
        every: 12,
        firstReset: 1 + 12 * seed,
        rateCap: 0.1 / 12,
        // The first cap wider than the rest, as 5/2/5 caps are, on every seed;
        // the periodic cap on alternate ones, so an uncapped tail is walked too.
        firstAdjustmentCap: 0.002 / 12,
        ...(seed % 2 === 0 ? {} : { adjustmentCap: 0.0005 / 12 }),
      };
      const schedule = indexedSchedule(LOAN, index);
      const walked = walk(LOAN.pv, LOAN.nper, index);
      let worst = 0;
      schedule.periods.forEach((row, i) => {
        worst = Math.max(worst, Math.abs(row.closing - walked[i]!));
      });
      expect(schedule.segments.length).toBeGreaterThan(1);
      expect(worst).toBeLessThan(1e-6);
      expect(worst).toBeGreaterThan(0);
    },
  );

  it("charges more interest on every fixing raised, for five curves", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const fixings = curve(seed, 30);
      const base = indexedSchedule(LOAN, { fixings, margin: 0, every: 12 });
      const raised = indexedSchedule(LOAN, {
        fixings: fixings.map((rate) => rate + 0.0025 / 12),
        margin: 0,
        every: 12,
      });
      // Interest is negative in the sign convention, so more is lower.
      expect(raised.totalInterest).toBeLessThan(base.totalInterest);
    }
  });
});

describe("the README's indexed-loan figures", () => {
  /** The README collapsed to single spaces, since its prose wraps anywhere. */
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8").replace(/\s+/g, " ");
  const loan = { nper: 60, pv: 500_000, fv: 0, type: 0 } as const;
  const fixings = [0.053, 0.044, 0.039, 0.036, 0.035].map((r) => r / 12);
  const margin = 0.0225 / 12;
  const money = (n: number): string => n.toFixed(2);

  it("prints the segments and the interest the example computes", () => {
    const schedule = indexedSchedule(loan, { fixings, margin, every: 12 });
    const pairs = schedule.segments.map((s) => `[${s.from}, ${money(s.payment)}]`).join(", ");
    expect(readme).toContain(`// [${pairs}]`);
    expect(readme).toContain(`schedule.totalInterest; // ${money(schedule.totalInterest)}`);
  });

  it("states what the curve raised by a point costs", () => {
    const base = indexedSchedule(loan, { fixings, margin, every: 12 });
    const raised = indexedSchedule(loan, {
      fixings: fixings.map((r) => r + 0.01 / 12),
      margin,
      every: 12,
    });
    const extra = (base.totalInterest - raised.totalInterest).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    expect(readme).toContain(`raised by one point costs ${extra} more interest`);
  });

  it("counts the floored loan's segments, and its rate, as the prose does", () => {
    const falling = [0.053, 0.044, 0.009, -0.001, 0.002].map((r) => r / 12);
    const floored = indexedSchedule(loan, { fixings: falling, margin, every: 12, indexFloor: 0.005 / 12 });
    const bare = indexedSchedule(loan, { fixings: falling, margin, every: 12 });
    const words = ["zero", "one", "two", "three", "four", "five"];
    expect(readme).toContain(
      `the loan has ${words[floored.segments.length]} segments rather than ${words[bare.segments.length]}`,
    );
    const last = floored.segments.at(-1)!;
    expect(last.from).toBe(37);
    expect(`${(last.rate * 1200).toFixed(2)}%`).toBe("2.75%");
    expect(readme).toContain("is 2.75% in both years");
  });
});

describe("the README's adjustment-cap figures", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8").replace(/\s+/g, " ");
  const loan = { nper: 60, pv: 500_000, fv: 0, type: 0 } as const;
  const fixings = [0.053, 0.044, 0.039, 0.036, 0.035].map((r) => r / 12);
  const margin = 0.0225 / 12;
  const percent = (periodic: number): string => `${(periodic * 1200).toFixed(2)}%`;

  it("lists the rates charged and the extra interest", () => {
    const limited = indexedSchedule(loan, { fixings, margin, every: 12, adjustmentCap: 0.005 / 12 });
    const unlimited = indexedSchedule(loan, { fixings, margin, every: 12 });
    const rates = limited.segments.map((segment) => percent(segment.rate));
    expect(rates).toHaveLength(5);
    expect(readme).toContain(
      `is charged ${rates.slice(0, -1).join(", ")} and ${rates.at(-1)} and pays ` +
        `${(unlimited.totalInterest - limited.totalInterest).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} more interest`,
    );
  });

  it("states what measuring from the uncapped rate would have charged", () => {
    // The reading the builder does not take, written out: each move limited
    // against where the previous reset's uncapped rate was.
    const cap = 0.005 / 12;
    const targets = fixings.map((fixing) => fixing + margin);
    const misread = targets.map((target, k) =>
      k === 0 ? target : Math.min(targets[k - 1]! + cap, Math.max(targets[k - 1]! - cap, target)),
    );
    const limited = indexedSchedule(loan, { fixings, margin, every: 12, adjustmentCap: cap });
    const charged = limited.segments.map((segment) => segment.rate);
    const drop = ((charged[1]! - misread[2]!) * 1200).toFixed(2);
    expect(readme).toContain(
      `would have charged ${percent(misread[2]!)} in the third year, ${drop} points below the ${percent(charged[1]!)} charged in the second`,
    );
    // And that drop is past the cap, which is the point of the sentence.
    expect(charged[1]! - misread[2]!).toBeGreaterThan(cap);
  });
});

describe("the README's hybrid-loan figures", () => {
  // The paragraph alone, so a figure quoted elsewhere on the page cannot
  // satisfy a check meant for this one.
  const page = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const start = page.indexOf("A hybrid loan holds its opening rate longer");
  const paragraph = page.slice(start, page.indexOf("\n\n", start)).replace(/\s+/g, " ");
  const loan = { nper: 60, pv: 500_000, fv: 0, type: 0 } as const;
  const fixings = [0.053, 0.044, 0.039, 0.036, 0.035].map((r) => r / 12);
  const margin = 0.0225 / 12;
  const percent = (periodic: number): string => `${(periodic * 1200).toFixed(2)}%`;
  const money = (amount: number): string =>
    amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const hybrid: IndexedRate = {
    fixings,
    margin,
    every: 12,
    firstReset: 25,
    firstAdjustmentCap: 0.01 / 12,
    adjustmentCap: 0.0025 / 12,
  };

  it("is found", () => {
    expect(start).toBeGreaterThan(0);
    expect(paragraph.length).toBeGreaterThan(400);
  });

  it("says which fixings the two-year hybrid reads", () => {
    expect(indexedSteps(60, hybrid).fixingsRead).toBe(4);
    const opening = indexedSchedule(loan, hybrid).segments[0]!;
    expect(paragraph).toContain(
      `\`firstReset: 25\` holds ${percent(opening.rate)} for two years and reads the second fixing ` +
        "at the first reset, so the fifth is never reached.",
    );
  });

  it("lists the rates the caps allow", () => {
    const segments = indexedSchedule(loan, hybrid).segments;
    expect(segments.map((segment) => segment.from)).toEqual([1, 25, 37, 49]);
    const [opening, first, second, third] = segments.map((segment) => segment.rate);
    const fall = ((opening! - first!) * 1200).toFixed(2);
    expect(paragraph).toContain(
      `the first reset falls the whole ${fall} points to ${percent(first!)}, and each after ` +
        `that a quarter of a point, to ${percent(second!)} and ${percent(third!)}.`,
    );
    // "The whole" fall: inside the first cap, which is the point of the clause.
    expect(opening! - first!).toBeLessThan(0.01 / 12);
  });

  it("states the interest, against yearly resets and against no caps", () => {
    const capped = indexedSchedule(loan, hybrid);
    const yearly = indexedSchedule(loan, { fixings, margin, every: 12 });
    const { firstAdjustmentCap: _first, adjustmentCap: _rest, ...uncapped } = hybrid;
    const free = indexedSchedule(loan, uncapped);
    expect(paragraph).toContain(
      `The loan pays ${money(-capped.totalInterest)} of interest, ` +
        `${money(yearly.totalInterest - capped.totalInterest)} more than the one that resets every ` +
        `year, and ${money(free.totalInterest - capped.totalInterest)} of that is the caps.`,
    );
  });
});
