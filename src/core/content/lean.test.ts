import { describe, expect, it } from "vitest";
import { drawChoice, drawFoe } from "../run/choice";
import { CAST, characterOf } from "./cast";
import { legOf, PLACEHOLDER_LADDER } from "./ladder";
import { LEANS, leaning } from "./lean";
import { TIERS, tierLadder } from "./tiers";

const LADDER = PLACEHOLDER_LADDER;

describe("a lean", () => {
  const leg = { average: 61, checkoutRate: 0.25 };

  it("moves strength from one stat to the other, and leaves everybody else as the leg has them", () => {
    const scorer = leaning(leg, "scorer");
    expect(scorer.average).toBeGreaterThan(leg.average);
    expect(scorer.checkoutRate).toBeLessThan(leg.checkoutRate);
    const finisher = leaning(leg, "finisher");
    expect(finisher.average).toBeLessThan(leg.average);
    expect(finisher.checkoutRate).toBeGreaterThan(leg.checkoutRate);
    expect(leaning(leg, undefined)).toEqual(leg);
  });

  it("is in the strength a leg deals, on a card and off one, for whoever has it", () => {
    const seen = new Set<string>();
    for (let n = 0; n < 200; n++) {
      for (let i = 0; i < LADDER.legs.length; i++) {
        const { strength, rival } = legOf(LADDER, i);
        const cards = drawChoice(LADDER, `lean-${n}`, i);
        const dealt = [
          [cards?.riskier, rival],
          [cards?.safer ?? drawFoe(LADDER, `lean-${n}`, i), strength],
        ] as const;
        for (const [who, at] of dealt) {
          if (who == null || at === undefined) continue;
          const { lean } = characterOf(who.opponent);
          if (lean !== undefined) seen.add(who.opponent);
          expect(who).toMatchObject(leaning(at, lean));
        }
      }
    }
    const leaners = [...CAST.values()].filter((c) => c.lean !== undefined).map((c) => c.id);
    expect(leaners.length).toBeGreaterThanOrEqual(10);
    expect([...seen].sort()).toEqual(leaners.sort());
  });

  it("keeps every leg of every night one the AI can play, and the riskier card the higher average", () => {
    for (const { id } of TIERS) {
      for (const { strength, rival } of tierLadder(LADDER, id).legs) {
        for (const lean of Object.keys(LEANS) as (keyof typeof LEANS)[]) {
          const own = leaning(rival ?? strength, lean);
          expect(own.average).toBeLessThan(180);
          expect(own.checkoutRate).toBeLessThan(1);
        }
        if (rival === undefined) continue;
        const [risky, safe] = [leaning(rival, "finisher"), leaning(strength, "scorer")];
        expect(risky.average, `${id}: ${rival.average}`).toBeGreaterThan(safe.average);
      }
    }
  });
});
