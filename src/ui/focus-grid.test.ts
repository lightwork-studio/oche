import { describe, expect, it } from "vitest";
import { type Box, type Direction, nextInGrid, type Place, reading } from "./focus-grid";

const box = (left: number, top: number, width = 100, height = 40): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});
/** Where a walk from `from` goes, one step after another. */
const walk = (boxes: readonly Place[], from: number, ...steps: Direction[]): number[] => {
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

  // A list with four rows of two, of which three are on show, and two buttons under it.
  const scrolled = (by: number): Place[] => {
    const list = box(0, 0, 220, 170);
    const rows = [0, 1, 2, 3].flatMap((row) => [0, 120].map((x) => box(x, row * 60 - by)));
    return [...rows.map((one) => ({ ...one, list })), box(0, 180), box(120, 180)];
  };

  it("goes between the buttons under a list, whatever the list has behind them", () => {
    for (const by of [0, 20, 40, 70]) {
      expect(walk(scrolled(by), 9, "left", "right"), `scrolled by ${by}`).toEqual([8, 9]);
    }
  });

  it("reads all of a list before what is under it, and goes round from there", () => {
    for (const by of [0, 20, 40, 70]) {
      expect(reading(scrolled(by)), `scrolled by ${by}`).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }
    expect(walk(scrolled(0), 9, "right", "left")).toEqual([0, 9]);
    expect(walk(scrolled(0), 5, "right", "right", "right")).toEqual([6, 7, 8]);
  });

  it("goes down through all of a list, whatever stands nearer under it", () => {
    // The next row is out of sight and to the side, so the button under the list is nearer.
    const list = box(0, 0, 220, 100);
    const both = [
      { ...box(0, 60, 40, 30), list },
      { ...box(180, 110, 40, 30), list },
      box(0, 118, 100, 30),
    ];
    expect(walk(both, 0, "down", "down")).toEqual([1, 2]);
    expect(walk(both, 1, "up")).toEqual([0]);
  });

  it("goes from a control in a list to one beside the list", () => {
    const list = box(0, 0, 100, 100);
    const both = [
      { ...box(0, 0), list },
      { ...box(0, 60), list },
      { ...box(0, 120), list },
    ];
    expect(walk([...both, box(150, 60)], 3, "left", "right")).toEqual([1, 3]);
    // Beside the row that is out of sight there is nothing.
    expect(walk([...both, box(150, 120)], 2, "right")).toEqual([3]);
    expect(walk([...both, box(150, 120)], 3, "left")).toEqual([2]);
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
