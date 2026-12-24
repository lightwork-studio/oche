import { describe, expect, it } from "vitest";
import { dealKey } from "../run/deal";
import { startRun } from "../run/run";
import { GAME_CONTENT } from "./game";
import { assertLadder, assertLadderContent, PLACEHOLDER_LADDER, venueOf } from "./ladder";
import {
  FIRST_TIER,
  hasTier,
  LEVEL_TIER,
  TIERS,
  type TierDef,
  tierLadder,
  tierLines,
  tierOf,
} from "./tiers";

const LADDER = PLACEHOLDER_LADDER;

describe("the difficulty tiers", () => {
  it("get harder and pay more from one night to the next, with fewer spare legs", () => {
    expect(TIERS.map((t) => t.name)).toEqual(["Tuesday Night", "Thursday Night", "Saturday Night"]);
    expect(TIERS.map((t) => t.spares)).toEqual([2, 1, 0]);
    const rising = (of: (t: TierDef) => number) =>
      TIERS.every((t, i) => i === 0 || of(t) > of(TIERS[i - 1] as TierDef));
    expect(rising((t) => t.opponents.average)).toBe(true);
    expect(rising((t) => t.opponents.checkoutRate)).toBe(true);
    expect(rising((t) => t.hazards)).toBe(true);
    expect(rising((t) => t.score)).toBe(true);
    // No tier changes the wage before a run pays one.
    expect(TIERS.map((t) => t.wage)).toEqual([1, 1, 1]);
    expect(tierOf(FIRST_TIER)).toBe(TIERS[0]);
  });

  it("are found by ID, and only those there are", () => {
    expect(hasTier("saturday")).toBe(true);
    expect(hasTier("constructor")).toBe(false);
    expect(() => tierOf("sunday")).toThrow(/no tier sunday/);
  });

  it("bend the ladder's strengths and hazard caps, and nothing else", () => {
    expect(tierLadder(LADDER, LEVEL_TIER)).toBe(LADDER);
    for (const { id, opponents, hazards } of TIERS.filter((t) => t.id !== LEVEL_TIER)) {
      const bent = tierLadder(LADDER, id);
      // A run can climb it, whatever the tier's numbers are.
      expect(() => assertLadder(bent)).not.toThrow();
      expect(() => assertLadderContent(bent, GAME_CONTENT)).not.toThrow();
      expect(tierLadder(LADDER, id)).toBe(bent);
      expect(bent.id).toBe(LADDER.id);
      expect(bent.cards).toBe(LADDER.cards);
      bent.legs.forEach((leg, i) => {
        const own = LADDER.legs[i];
        const { strength, rival, ...rest } = leg;
        expect(
          Math.abs(strength.average - (own?.strength.average ?? 0) * opponents.average),
        ).toBeLessThan(0.51);
        expect(strength.checkoutRate).toBeCloseTo(
          (own?.strength.checkoutRate ?? 0) * opponents.checkoutRate,
          2,
        );
        expect(rival === undefined).toBe(own?.rival === undefined);
        const { strength: _, rival: __, ...same } = own ?? { strength: null, rival: null };
        expect(rest).toEqual(same);
        const cap = venueOf(LADDER, i).hazards?.maxLevel ?? 0;
        expect(venueOf(bent, i).hazards?.maxLevel).toBe(cap + hazards);
      });
    }
  });

  it("each deal under a key of their own, and the same people and cards from a seed", () => {
    const keys = TIERS.map((t) => dealKey(tierLadder(LADDER, t.id), GAME_CONTENT));
    expect(new Set(keys).size).toBe(TIERS.length);
    const runs = TIERS.map((t) =>
      startRun("same", LADDER, undefined, GAME_CONTENT, { tier: t.id }),
    );
    expect(new Set(runs.map((r) => r.foe?.opponent)).size).toBe(1);
    expect(new Set(runs.map((r) => r.hazards.join())).size).toBe(1);
    expect(runs.map((r) => r.deal)).toEqual(keys);
    const averages = runs.map((r) => r.foe?.average ?? 0);
    expect(averages).toEqual([...averages].sort((a, b) => a - b));
    expect(new Set(averages).size).toBe(TIERS.length);
  });

  it("say what they do in numbers", () => {
    expect(TIERS.map(tierLines)).toEqual([
      ["Opponents score 24% less", "Hazards build up 1 level less", "2 spare legs", "Run score ×1"],
      [
        "Opponents at full strength",
        "Hazards as each venue has them",
        "1 spare leg",
        "Run score ×1.5",
      ],
      [
        "Opponents score 4% more",
        "Hazards build up 1 level more",
        "No spare legs",
        "Run score ×2.5",
      ],
    ]);
  });
});
