import { describe, expect, it } from "vitest";

import { adjustCoord } from "../src/engine/structure.js";
import type { StructuralEdit } from "../src/engine/structure.js";
import { AxisMetrics } from "../web/src/core/metrics.js";

describe("AxisMetrics with no overrides", () => {
  const axis = new AxisMetrics(100, 24);

  it("reports the default size everywhere", () => {
    expect(axis.sizeOf(0)).toBe(24);
    expect(axis.sizeOf(99)).toBe(24);
    expect(axis.resizedCount).toBe(0);
  });

  it("offsets are a plain multiple", () => {
    expect(axis.offsetOf(0)).toBe(0);
    expect(axis.offsetOf(10)).toBe(240);
    expect(axis.totalSize).toBe(2400);
  });

  it("offsetOf accepts count itself as the trailing edge", () => {
    expect(axis.offsetOf(100)).toBe(2400);
    expect(axis.offsetOf(101)).toBe(2400);
  });

  it("negative offsets clamp to the start", () => {
    expect(axis.offsetOf(-5)).toBe(0);
  });
});

describe("AxisMetrics.indexAt", () => {
  const axis = new AxisMetrics(100, 24);

  const cases: [position: number, index: number][] = [
    [0, 0],
    [23, 0],
    [24, 1],
    [25, 1],
    [47, 1],
    [48, 2],
    [2399, 99],
  ];

  it.each(cases)("position %i lands on index %i", (position, index) => {
    expect(axis.indexAt(position)).toBe(index);
  });

  it("clamps outside the axis", () => {
    expect(axis.indexAt(-100)).toBe(0);
    expect(axis.indexAt(999_999)).toBe(99);
  });
});

describe("AxisMetrics with overrides", () => {
  function build(): AxisMetrics {
    const axis = new AxisMetrics(20, 100, 24);
    axis.resize(2, 300);
    axis.resize(5, 50);
    return axis;
  }

  it("keeps the overridden sizes and leaves the rest alone", () => {
    const axis = build();
    expect(axis.sizeOf(2)).toBe(300);
    expect(axis.sizeOf(5)).toBe(50);
    expect(axis.sizeOf(3)).toBe(100);
    expect(axis.resizedCount).toBe(2);
  });

  it("displaces every offset after an override", () => {
    const axis = build();
    expect(axis.offsetOf(0)).toBe(0);
    expect(axis.offsetOf(2)).toBe(200);
    // Index 3 starts after the widened index 2.
    expect(axis.offsetOf(3)).toBe(500);
    expect(axis.offsetOf(5)).toBe(700);
    // Index 6 starts after the narrowed index 5.
    expect(axis.offsetOf(6)).toBe(750);
  });

  it("totals the axis including both displacements", () => {
    const axis = build();
    expect(axis.totalSize).toBe(20 * 100 + 200 - 50);
  });

  it("offsets stay monotonic across every index", () => {
    const axis = build();
    for (let i = 1; i <= axis.count; i += 1) {
      expect(axis.offsetOf(i)).toBeGreaterThan(axis.offsetOf(i - 1));
    }
  });

  it("hit tests agree with the spans they came from", () => {
    const axis = build();
    for (let i = 0; i < axis.count; i += 1) {
      const span = axis.spanOf(i);
      expect(axis.indexAt(span.start)).toBe(i);
      expect(axis.indexAt(span.end - 1)).toBe(i);
      expect(span.end - span.start).toBe(axis.sizeOf(i));
    }
  });

  it("resizing back to the default drops the override entirely", () => {
    const axis = build();
    axis.resize(2, 100);
    expect(axis.resizedCount).toBe(1);
    expect(axis.offsetOf(3)).toBe(300);
  });

  it("reset returns one index to the default", () => {
    const axis = build();
    axis.reset(5);
    expect(axis.sizeOf(5)).toBe(100);
    expect(axis.resizedCount).toBe(1);
  });

  it("resetAll clears the axis", () => {
    const axis = build();
    axis.resetAll();
    expect(axis.resizedCount).toBe(0);
    expect(axis.totalSize).toBe(2000);
  });

  it("clamps a resize below the minimum instead of throwing", () => {
    const axis = build();
    axis.resize(7, 1);
    expect(axis.sizeOf(7)).toBe(24);
  });

  it("rejects an index outside the axis", () => {
    const axis = build();
    expect(() => axis.resize(20, 100)).toThrow(RangeError);
    expect(() => axis.resize(-1, 100)).toThrow(RangeError);
    expect(() => axis.resize(1.5, 100)).toThrow(RangeError);
  });

  it("repeated resizes of one index do not accumulate", () => {
    const axis = build();
    axis.resize(2, 400);
    axis.resize(2, 250);
    expect(axis.sizeOf(2)).toBe(250);
    expect(axis.totalSize).toBe(20 * 100 + 150 - 50);
  });
});

describe("AxisMetrics.rangeAt", () => {
  const axis = new AxisMetrics(100, 20);

  it("covers every index the interval touches", () => {
    expect(axis.rangeAt(0, 100)).toEqual({ start: 0, end: 5 });
    expect(axis.rangeAt(10, 30)).toEqual({ start: 0, end: 2 });
  });

  it("an interval ending exactly on a boundary excludes the next index", () => {
    expect(axis.rangeAt(0, 40)).toEqual({ start: 0, end: 2 });
  });

  it("an empty interval still yields the index under it", () => {
    expect(axis.rangeAt(45, 45)).toEqual({ start: 2, end: 3 });
  });
});

describe("AxisMetrics persistence", () => {
  it("round-trips explicit sizes", () => {
    const axis = new AxisMetrics(50, 80);
    axis.resize(1, 200);
    axis.resize(9, 40);
    const saved = axis.toJSON();

    const restored = new AxisMetrics(50, 80);
    restored.load(saved);

    expect(restored.toJSON()).toEqual(saved);
    expect(restored.totalSize).toBe(axis.totalSize);
    expect(restored.offsetOf(10)).toBe(axis.offsetOf(10));
  });

  it("discards sizes that fall outside the axis", () => {
    const axis = new AxisMetrics(10, 80);
    axis.load({ 2: 120, 99: 400, [-1]: 30 });
    expect(axis.resizedCount).toBe(1);
    expect(axis.sizeOf(2)).toBe(120);
  });
});

describe("AxisMetrics at spreadsheet scale", () => {
  it("answers offsets on a million-row axis without materialising it", () => {
    const rows = new AxisMetrics(1_048_576, 22);
    rows.resize(500_000, 60);

    expect(rows.offsetOf(499_999)).toBe(499_999 * 22);
    expect(rows.offsetOf(500_001)).toBe(500_001 * 22 + 38);
    expect(rows.totalSize).toBe(1_048_576 * 22 + 38);
    expect(rows.indexAt(rows.offsetOf(900_000))).toBe(900_000);
  });
});

describe("AxisMetrics through inserted and removed columns", () => {
  /** Ten columns, five of them resized, at sizes that name their index. */
  function axis(): AxisMetrics {
    const metrics = new AxisMetrics(10, 100, 20);
    for (const index of [0, 2, 3, 6, 9]) metrics.resize(index, 200 + index);
    return metrics;
  }

  /**
   * Where the engine moves a cell in column `index` through the edit, or
   * `null` when it is deleted or pushed off a ten-column sheet.
   */
  function engineMoves(index: number, edit: StructuralEdit): number | null {
    const moved = adjustCoord({ row: 0, col: index }, edit);
    return moved === null || moved.col >= 10 ? null : moved.col;
  }

  const edits: StructuralEdit[] = [];
  for (const operation of ["insert", "delete"] as const) {
    for (let at = 0; at < 10; at += 1) {
      for (const count of [1, 2, 4]) {
        if (operation === "delete" && at + count > 10) continue;
        edits.push({ axis: "column", operation, at, count });
      }
    }
  }

  it.each(edits)("moves every size where the engine moves its cells: %o", (edit) => {
    const metrics = axis();
    if (edit.operation === "insert") metrics.insert(edit.at, edit.count);
    else metrics.remove(edit.at, edit.count);

    const expected: Record<number, number> = {};
    for (const [index, size] of Object.entries(axis().toJSON())) {
      const target = engineMoves(Number(index), edit);
      if (target !== null) expected[target] = size;
    }
    expect(metrics.toJSON()).toEqual(expected);

    // And the positions follow the sizes, rather than being left as they were.
    let offset = 0;
    for (let index = 0; index < 10; index += 1) {
      expect(metrics.offsetOf(index)).toBe(offset);
      offset += metrics.sizeOf(index);
    }
  });

  it("opens inserted columns at the default size", () => {
    const metrics = axis();
    metrics.insert(2, 2);
    expect(metrics.sizeOf(2)).toBe(100);
    expect(metrics.sizeOf(3)).toBe(100);
    expect(metrics.sizeOf(4)).toBe(202);
  });

  it("refuses a span that does not start on the axis or has no length", () => {
    const metrics = axis();
    expect(() => metrics.insert(10, 1)).toThrow(RangeError);
    expect(() => metrics.insert(-1, 1)).toThrow(RangeError);
    expect(() => metrics.remove(0, 0)).toThrow(RangeError);
    expect(() => metrics.remove(0, 1.5)).toThrow(RangeError);
    expect(metrics.toJSON()).toEqual(axis().toJSON());
  });
});
