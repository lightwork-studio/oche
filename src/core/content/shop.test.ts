import { describe, expect, it } from "vitest";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { GAME_CONTENT } from "./game";
import { assertShopTable, SHOP, type ShopTable } from "./shop";
import { STAPLE_CONTENT, UPGRADE_CONTENT } from "./upgrades";

describe("the shop's table", () => {
  it("is sound against the game's content, with every staple an upgrade", () => {
    expect(() => assertShopTable(SHOP, GAME_CONTENT)).not.toThrow();
    expect(SHOP.staples.map((s) => s.id)).toEqual(STAPLE_CONTENT.map((d) => d.id));
    expect(Object.isFrozen(SHOP.prices)).toBe(true);
  });

  it("lists every number that is out of range", () => {
    const bad: ShopTable = {
      offers: 1.5,
      weights: { common: -1, uncommon: 0, rare: Number.NaN, legendary: 0 },
      ownedWeight: 0.5,
      setWeight: 0,
      prices: { common: 20.5, uncommon: -5, rare: 55, legendary: 90 },
      levelStep: -0.5,
      reroll: { base: -1, step: 0.5 },
      sellBack: 1.5,
      staples: [
        { id: "fresh-flights", price: 15 },
        { id: "fresh-flights", price: 15 },
        { id: "no-such-thing", price: 3.5 },
      ],
    };
    let message = "";
    try {
      assertShopTable(bad, GAME_CONTENT);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    for (const problem of [
      "offers must be a whole number",
      "weights.common must be from 0",
      "weights.rare must be a finite number",
      "at least one rarity must have a weight above 0",
      "ownedWeight must be from 1",
      "setWeight must be from 1",
      "prices.common must be a whole number",
      "prices.uncommon must be from 0",
      "levelStep must be from 0",
      "reroll.base must be from 0",
      "reroll.step must be a whole number",
      "sellBack must be from 0 to 1",
      "staples[1]: fresh-flights is listed twice",
      "staples[2]: no-such-thing is no upgrade",
      "staples[2].price must be a whole number",
    ]) {
      expect(message).toContain(problem);
    }
  });
});

describe("the shop's upgrades", () => {
  it("are all upgrades in the game's content: the staples, then the upgrades it rolls", () => {
    expect(GAME_CONTENT.ofKind("upgrade").map((d) => d.id)).toEqual([
      ...STAPLE_CONTENT.map((d) => d.id),
      ...UPGRADE_CONTENT.map((d) => d.id),
    ]);
    for (const def of STAPLE_CONTENT) expect(def.tags).toContain("staple");
    for (const def of UPGRADE_CONTENT) expect(def.tags).not.toContain("staple");
  });

  it("have staples that steady the hand and lengthen the breath by their numbers, and stack", () => {
    const sway = (...ids: string[]) =>
      ids
        .map((id, i) => GAME_CONTENT.createEffect(id, `${id}#${i}`))
        .reduce(
          (p, e) =>
            e.modifySway?.(p, {
              state: null,
              inForce: null,
              dart: null,
              canWin: () => false,
              crowd: 0,
            }) ?? p,
          DEFAULT_THROW_PARAMS,
        );
    const base = DEFAULT_THROW_PARAMS;
    expect(sway("fresh-flights").sway.amplitudeMm).toBeCloseTo(base.sway.amplitudeMm * 0.92, 9);
    expect(sway("fresh-flights", "fresh-flights").sway.amplitudeMm).toBeCloseTo(
      base.sway.amplitudeMm * 0.92 * 0.92,
      9,
    );
    expect(sway("bar-towel", "bar-towel").breathe.budgetMs).toBe(base.breathe.budgetMs + 500);
    // Neither touches anything else.
    expect(sway("fresh-flights").breathe).toEqual(base.breathe);
    expect(sway("bar-towel").sway).toEqual(base.sway);
  });
});
