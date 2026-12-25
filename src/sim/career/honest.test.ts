import { describe, expect, it } from "vitest";
import { evenAttributes } from "../../core/career/player/attributes";
import { type HonestCase, honesty, wonLeaving } from "./honest";

const LOUD = { crowd: 1, television: true, stake: 1 };

/** On few darts, so with room for chance: about 2 points of average. */
const DARTS = 4000;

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
