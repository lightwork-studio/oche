import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { simulateRun } from "./run";

describe("a simulated run", { timeout: 60_000 }, () => {
  it("is played leg after leg to its end, through the shop and the card picks", () => {
    const log = simulateRun("sim-run", 5);
    expect(["won", "lost"]).toContain(log.status);
    expect(log.legs.map((l) => l.leg)).toEqual(log.legs.map((_, i) => i));
    // Every leg but the last was won; the last decides the run.
    expect(log.legs.slice(0, -1).every((l) => l.won)).toBe(true);
    expect(log.legs.at(-1)?.won).toBe(log.status === "won");
    // A shop before every leg after the first.
    expect(log.shops.map((s) => s.leg)).toEqual(log.legs.slice(1).map((l) => l.leg));
    // From the second venue on, every leg was played against a picked card.
    for (const leg of log.legs) {
      const offers = PLACEHOLDER_LADDER.legs[leg.leg]?.rival !== undefined;
      expect(leg.risk !== null).toBe(offers);
      expect(leg.twist !== null).toBe(offers);
    }
    // The gold carries from leg to leg: what a leg ends with, less the shop, starts the next.
    log.legs.slice(1).forEach((leg, i) => {
      const before = log.legs[i];
      const shop = log.shops[i];
      expect(leg.goldStart).toBe((before?.goldEnd ?? 0) - (shop?.spent ?? 0));
    });
    for (const id of log.bought) expect(GAME_CONTENT.get(id).kind).toBe("upgrade");
    // The bot throws at a person's pace, so the clock takes a dart now and then, but not often.
    const lost = log.legs.reduce((n, l) => n + l.timedOut, 0);
    const darts = log.legs.reduce((n, l) => n + l.darts[0], 0);
    expect(lost).toBeLessThan(0.05 * darts);
  });

  it("is played by the quick bot when asked, which never meets the clock", () => {
    const quick = simulateRun("sim-run", 5, { bot: "quick" });
    expect(quick.legs.every((l) => l.timedOut === 0)).toBe(true);
    expect(quick).not.toEqual(simulateRun("sim-run", 5));
  });

  it("plays the same for the same seed and skill, and differently for another seed", () => {
    const same = simulateRun("same", 3);
    expect(simulateRun("same", 3)).toEqual(same);
    expect(simulateRun("other", 3)).not.toEqual(same);
  });

  it("is a try at a day's daily run, with a throw of its own for each seed", () => {
    const daily = "2026-12-24";
    const one = simulateRun("one", 5, { daily });
    // Whatever else the options say, since the run is the same for everybody.
    const more = { style: "old-pair", tier: "monday", unlocked: [] };
    expect(simulateRun("one", 5, { ...more, daily })).toEqual(one);
    const two = simulateRun("two", 5, { daily });
    const first = (log: typeof one): unknown => {
      const { opponent, hazards } = log.legs[0] ?? {};
      return { opponent, hazards };
    };
    expect(first(two)).toEqual(first(one));
    expect(two.legs[0]).not.toEqual(one.legs[0]);
    expect(simulateRun("one", 5, { daily: "2026-12-25" })).not.toEqual(one);
  });

  it("is played with the starting style it is told to", () => {
    const plain = simulateRun("styled", 4);
    expect(simulateRun("styled", 4, { style: "house-darts" })).toEqual(plain);
    const four = simulateRun("styled", 4, { style: "handful" });
    const two = simulateRun("styled", 4, { style: "old-pair" });
    expect(four).not.toEqual(plain);
    // The first leg is the same one, thrown with four darts a visit, with two, or with three.
    const perVisit = (log: typeof plain): number => log.legs[0]?.darts[0] ?? 0;
    expect(new Set([four, two, plain].map(perVisit)).size).toBeGreaterThan(1);
    expect(simulateRun("styled", 4, { style: "handful" })).toEqual(four);
    // One slot less than the others have.
    const small = simulateRun("styled", 5, { style: "all-weathers" });
    expect(small.legs.every((l) => l.upgrades.length <= 3)).toBe(true);
  });

  it("plays a lost leg again on a tier with spare legs, and stops at the first loss without", () => {
    const plain = simulateRun("sim-tier", 2);
    expect([plain.status, plain.spares]).toEqual(["lost", 0]);
    const log = simulateRun("sim-tier", 2, { tier: "tuesday" });
    expect(log.status).toBe("lost");
    // Two spares, then the loss that ends it.
    expect(log.spares).toBe(2);
    expect(log.legs.filter((l) => !l.won)).toHaveLength(3);
    log.legs.slice(1).forEach((leg, i) => {
      const before = log.legs[i];
      // Lost: the same leg again, with the gold it began with. Won: the next one, after a shop.
      expect(leg.leg).toBe((before?.leg ?? 0) + (before?.won ? 1 : 0));
      if (before?.won === false) {
        expect(leg.goldStart).toBe(before.goldStart);
        expect([leg.opponent, leg.twist, leg.upgrades]).toEqual([
          before.opponent,
          before.twist,
          before.upgrades,
        ]);
        expect(leg.scored).not.toEqual(before.scored);
      }
    });
    expect(log.shops.map((s) => s.leg)).toEqual(
      log.legs.filter((l) => l.won).map((l) => l.leg + 1),
    );
    expect(log.total).toBe(log.score);
  });

  it("goes further up the ladder the higher the skill", () => {
    const legsWon = (skill: number): number =>
      Array.from({ length: 3 }, (_, i) => simulateRun(`ladder-${i}`, skill)).reduce(
        (n, log) => n + log.legs.filter((l) => l.won).length,
        0,
      );
    expect(legsWon(5)).toBeGreaterThan(legsWon(1));
  });
});
