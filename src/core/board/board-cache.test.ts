import { describe, expect, it } from "vitest";
import { createBoardCache } from "./board-cache";
import { createBoardGeometry, NO_MODIFIERS, scaleRing } from "./geometry";

const board = (bull: number) => createBoardGeometry(scaleRing(NO_MODIFIERS, "bull", bull));

describe("the board cache", () => {
  it("finds a board's value by what the board is, not by the object", () => {
    const cache = createBoardCache<{ n: number }>();
    let made = 0;
    const make = () => ({ n: made++ });
    const first = cache.get(board(0.5), make);
    expect(cache.get(board(0.5), make)).toBe(first);
    expect(cache.get(board(0.6), make)).not.toBe(first);
    expect(made).toBe(2);
  });

  it("keeps the boards used most recently, up to its capacity", () => {
    const cache = createBoardCache<number>(2);
    let made = 0;
    const make = () => made++;
    cache.get(board(0.1), make);
    cache.get(board(0.2), make);
    cache.get(board(0.1), make); // used again, so 0.2 is now the oldest
    cache.get(board(0.3), make);
    expect(cache.size).toBe(2);
    expect(made).toBe(3);
    cache.get(board(0.1), make);
    expect(made).toBe(3);
    cache.get(board(0.2), make);
    expect(made).toBe(4);
  });
});
