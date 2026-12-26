import { describe, expect, it } from "vitest";
import { evenAttributes } from "../../core/career/player/attributes";
import { type HonestCase, honesty, trained, wonLeaving } from "./honest";

const LOUD = { crowd: 1, television: true, stake: 1 };

/** On few darts, so with room for chance: about 2 points of average. */
const DARTS = 4000;

describe("a player who trained and hasn't played since", () => {
  it.each([3, 4, 5])(
    "is rated about as they then throw, by the legs from before: skill %i",
    (skill) => {
      const { thrown, rated } = trained(skill, [60, 90], 6000, "train");
      const [[same, better] = [], [, now] = []] = rated;
      const [before, after] = thrown;
      if (!before || !after || !same || !better || !now) throw new Error("nothing thrown");
      expect(better - after).toBeLessThan(4);
      expect(better - after).toBeGreaterThan(-8);
      // The legs of today's hand say it a little low, and the old ones come out close to them.
      expect(Math.abs(better - now)).toBeLessThan(5);
      expect(same - before).toBeLessThan(2);
      expect(same - before).toBeGreaterThan(-6);
    },
    120_000,
  );
});

describe("a match the player simulates", () => {
  it.each([1, 3, 5])(
    "is won about every other time against somebody as good, like one they play: skill %i",
    (skill) => {
      const given = { skill, attributes: evenAttributes(60), darts: 9000, seed: "even" };
      const { played, simulated } = honesty(given);
      for (const [name, won] of Object.entries({ played: played.won, simulated: simulated.won })) {
        expect(won, name).toBeGreaterThan(0.4);
        expect(won, name).toBeLessThan(0.62);
      }
    },
    120_000,
  );

  it.each([1, 5])(
    "is won no more often for leaving it to the simulation: skill %i",
    (skill) => {
      const given = { skill, attributes: evenAttributes(60), seed: "leaves" };
      const played = wonLeaving(given, "never", 80);
      for (const leaves of ["first dart", "first double"] as const) {
        const won = wonLeaving(given, leaves, 80);
        expect(won, leaves).toBeLessThan(played + 0.17);
        expect(won, leaves).toBeGreaterThan(played - 0.27);
      }
    },
    180_000,
  );

  it.each<Pick<HonestCase, "skill" | "attributes"> & Partial<HonestCase>>([
    { skill: 1, attributes: evenAttributes(60) },
    { skill: 5, attributes: evenAttributes(60) },
    { skill: 3, attributes: { ...evenAttributes(60), nerve: 0 }, decidersOn: LOUD },
    { skill: 3, attributes: evenAttributes(60), shape: { freshness: 0 } },
    { skill: 5, attributes: evenAttributes(90), shape: { difficulty: "world-class" } },
    { skill: 2, attributes: evenAttributes(60), shape: { difficulty: "amateur" } },
  ])(
    "goes about as well as one they play, and no better: %o",
    (given) => {
      const { played, simulated } = honesty({ darts: DARTS, seed: "honest", ...given });
      expect(simulated.average).toBeLessThan(played.average + 3);
      expect(simulated.average).toBeGreaterThan(played.average - 8);
    },
    120_000,
  );
});
