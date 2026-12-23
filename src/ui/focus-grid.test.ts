import { describe, expect, it } from "vitest";
import { type Box, type Direction, nextInGrid, reading } from "./focus-grid";

const box = (left: number, top: number, width = 100, height = 40): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});
/** Where a walk from `from` goes, one step after another. */
const walk = (boxes: readonly Box[], from: number, ...steps: Direction[]): number[] => {
  let at = from;
  return steps.map((to) => {
    at = nextInGrid(boxes, at, to);
    return at;
  });
};

describe("moving the focus between controls", () => {
  // 0 1 2
  // 3 4
  const grid = [box(0, 0), box(120, 0), box(240, 0), box(0, 60), box(120, 60)];

  it("goes along a row, on to the next at its end, and round from the last to the first", () => {
    expect(walk(grid, 0, "right", "right", "right", "right", "right")).toEqual([1, 2, 3, 4, 0]);
    expect(walk(grid, 0, "left", "left", "left")).toEqual([4, 3, 2]);
  });

  it("goes up and down to the row next to it, to the nearest one across, and round at the ends", () => {
    expect(walk(grid, 1, "down", "down", "up", "up")).toEqual([4, 1, 4, 1]);
    // There is nothing right under the last one of the first row.
    expect(walk(grid, 2, "down")).toEqual([4]);
  });

  it("goes down a column of controls of different widths, without leaving one out", () => {
    // Sliders in the middle, switches at the right edge, a wide button under them.
    const column = [box(80, 0, 100), box(80, 30, 100), box(230, 60, 36), box(230, 90, 36)];
    const settings = [...column, box(0, 140, 270)];
    expect(walk(settings, 0, "down", "down", "down", "down", "down")).toEqual([1, 2, 3, 4, 0]);
    expect(walk(settings, 0, "up", "up")).toEqual([4, 3]);
  });

  it("reaches every control from every other, however they lie", () => {
    // The shop: cards, a row of staples, rows to sell, and two buttons at the side.
    const shop = [
      ...[0, 1, 2].map((i) => box(i * 150, 100)),
      ...[0, 1].map((i) => box(i * 220, 260, 200)),
      ...[0, 1, 2].map((i) => box(380, 330 + i * 40, 60, 30)),
      box(500, 420, 90),
      box(610, 420, 90),
    ];
    for (let from = 0; from < shop.length; from++) {
      const seen = new Set([from]);
      for (let grew = true; grew; ) {
        grew = false;
        for (const at of [...seen]) {
          for (const to of ["up", "down", "left", "right"] as const) {
            const next = nextInGrid(shop, at, to);
            if (!seen.has(next)) {
              seen.add(next);
              grew = true;
            }
          }
        }
      }
      expect(seen.size, `from ${from}`).toBe(shop.length);
    }
  });

  it("stays where it is with nowhere to go", () => {
    expect(walk([box(0, 0)], 0, "up", "down", "left", "right")).toEqual([0, 0, 0, 0]);
    expect(walk([box(0, 0), box(120, 0)], 0, "down")).toEqual([0]);
    expect(nextInGrid([], 0, "down")).toBe(0);
  });

  it("reads rows from the top and each from the left, also when they aren't quite level", () => {
    expect(reading([box(240, 4), box(0, 60), box(0, 0), box(120, 8)])).toEqual([2, 3, 0, 1]);
  });
});
