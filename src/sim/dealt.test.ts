import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { maxLevel } from "../core/content/schema";
import { PLAIN_GEAR } from "../core/content/styles";
import { runTask } from "./batch";
import { type DealtLeg, dealtSeed, playDealt } from "./dealt";

const legs: readonly DealtLeg[] = Array.from({ length: 240 }, (_, i) =>
  playDealt(dealtSeed("dealt-test", 3, i), 3, { bot: "quick" }),
);

describe("a dealt leg", { timeout: 60_000 }, () => {
  it("plays the same for the same seed, alone or in a batch's task", () => {
    const seed = dealtSeed("dealt-test", 3, 7);
    expect(playDealt(seed, 3, { bot: "quick" })).toEqual(legs[7]);
    const task = { kind: "dealt", skill: 3, index: 0, legs: 25 } as const;
    expect(runTask(task, "dealt-test", { bot: "quick" })).toMatchObject({
      ok: true,
      log: legs.slice(0, 25),
    });
  });

  it("is dealt and thrown with the style it is told to, in a case with its slots", () => {
    const deal = (style?: string) =>
      Array.from({ length: 30 }, (_, i) =>
        playDealt(dealtSeed("dealt-style", 3, i), 3, {
          bot: "quick",
          ...(style === undefined ? {} : { style }),
        }),
      );
    const plain = deal();
    expect(deal("house-darts")).toEqual(plain);
    const small = deal("all-weathers");
    expect(Math.max(...plain.map((l) => l.upgrades.length))).toBe(4);
    expect(Math.max(...small.map((l) => l.upgrades.length))).toBe(3);
    expect(deal("handful")).not.toEqual(plain);
  });

  it("holds a case and a card the game could have, and hazards of its venue", () => {
    for (const leg of legs) {
      expect(leg.upgrades.length).toBeLessThanOrEqual(PLAIN_GEAR.slots);
      expect(new Set(leg.upgrades).size).toBe(leg.upgrades.length);
      for (const [id, level] of Object.entries(leg.levels)) {
        expect(leg.upgrades).toContain(id);
        expect(level).toBeGreaterThan(1);
        expect(level).toBeLessThanOrEqual(maxLevel(GAME_CONTENT.get(id)));
      }
      const venue = PLACEHOLDER_LADDER.venues.find(
        (v) => v.id === PLACEHOLDER_LADDER.legs[leg.leg]?.venue,
      );
      expect(leg.hazards.length).toBeLessThanOrEqual(venue?.hazards?.perLeg ?? 0);
      for (const id of leg.hazards) expect(venue?.hazards?.pool).toContain(id);
    }
  });

  it("deals every ladder leg, twist, habit, strength and house rule, and sets with and without their bonus", () => {
    expect(new Set(legs.map((l) => l.leg)).size).toBe(PLACEHOLDER_LADDER.legs.length);
    const twists = new Set(legs.map((l) => l.twist));
    for (const { id } of GAME_CONTENT.ofKind("twist")) expect(twists).toContain(id);
    expect(twists).toContain(null);
    const quirks = new Set(legs.map((l) => l.quirk));
    for (const kind of ["habit", "strength", "rule"] as const) {
      for (const { id } of GAME_CONTENT.ofKind(kind)) expect(quirks).toContain(id);
    }
    // As in the game, a house rule has no twist beside it, and a habit can.
    const rules: readonly (string | null)[] = GAME_CONTENT.ofKind("rule").map((d) => d.id);
    expect(legs.filter((l) => rules.includes(l.quirk) && l.twist !== null)).toEqual([]);
    expect(legs.some((l) => l.quirk !== null && l.twist !== null)).toBe(true);
    for (const on of [true, false]) {
      expect(legs.some((l) => l.bonuses === on && l.sets.length > 0)).toBe(true);
    }
  });

  it("is an even match, so what it holds can show", () => {
    const won = legs.filter((l) => l.won).length / legs.length;
    expect(won).toBeGreaterThan(0.3);
    expect(won).toBeLessThan(0.7);
  });
});
