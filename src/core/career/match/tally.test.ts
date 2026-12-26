import { describe, expect, it } from "vitest";
import { checkoutSolver } from "../../ai/checkout";
import { createBoardGeometry } from "../../board/geometry";
import type { Hit } from "../../board/hit-test";
import { currentLeg, replay } from "../../match/match";
import { createRng } from "../../rng";
import { playOn, SETUP } from "./fixtures";
import { type LegRecord, startCareerMatch } from "./match";
import type { MatchSetup } from "./setup";
import { simulateLegs, simulateRest } from "./simulate";
import { type LegTally, readTally, statsOf, tallyOf } from "./tally";

const solver = checkoutSolver(createBoardGeometry());

/** Darts in the usual notation, separated by spaces. A `|` only shows where a visit ends. */
function darts(codes: string): Hit[] {
  return codes
    .split(/\s+/)
    .filter((c) => c !== "|")
    .map((code) => {
      const target = solver.targets.find((t) => t.label === code);
      if (target === undefined) throw new Error(`no bed ${code}`);
      return target.hit;
    });
}

/** What the only player of a leg from `startScore` has thrown after these darts. */
function thrown(codes: string, startScore = 501): LegTally {
  const { state } = replay({ startScore, players: 1 }, darts(codes));
  return tallyOf(currentLeg(state), 0, { startScore, doubleIn: false });
}

describe("a leg's tally", () => {
  it("counts points a dart, times three, with the visit in play in it", () => {
    const tally = thrown("T20 T20 T20 | S20 S20 S20 | T20 S20");
    expect(tally).toMatchObject({ darts: 8, points: 320, s180: 1, s100: 0 });
    // 320 points in 8 darts are 120 a visit. In visits it would be 106.7 or 160.
    expect(statsOf([tally]).average).toBeCloseTo(120);
  });

  it("gives back everything a bust visit scored", () => {
    // 180 and 180 leave 141. The third treble 20 leaves 1, and the whole visit is off.
    const tally = thrown("T20 T20 T20 | T20 T20 T20 | T20 T20 S20", 501);
    expect(tally).toMatchObject({ darts: 9, points: 360, firstDarts: 9, firstPoints: 360 });
    expect(statsOf([tally]).firstNine).toBeCloseTo(120);
  });

  it("gives back a bust visit that goes past the ninth dart", () => {
    // The first bust takes one dart, so the last visit starts with the eighth: 56, 36, 16, and over.
    const tally = thrown("S1 S1 S1 | T20 | S1 S1 S1 | S20 S20 T20", 62);
    expect(tally).toMatchObject({ darts: 10, points: 6, firstDarts: 9, firstPoints: 6 });
  });

  it("stops the first nine at nine darts", () => {
    const tally = thrown("S20 S20 S20 | S20 S20 S20 | S20 S20 S20 | T20 T20 T20");
    expect(tally).toMatchObject({ darts: 12, firstDarts: 9, firstPoints: 180, s180: 1 });
    expect(statsOf([tally]).firstNine).toBeCloseTo(60);
  });

  it("counts a dart at a double when that was the way out with the darts left", () => {
    // 60 with three darts is a single and a double, so the first dart isn't at one. 40 then is.
    expect(thrown("S20 S1 S1", 60)).toMatchObject({ doubles: 1, doublesHit: 0 });
    // 50 with three darts goes over a single, and with the last dart it is the bull.
    expect(thrown("S1 S1 S1", 52)).toMatchObject({ doubles: 1 });
    expect(thrown("S1 S1 S1", 53)).toMatchObject({ doubles: 0 });
  });

  it("counts the dart that won as one at a double, however else it could have gone", () => {
    // With two darts left the usual way out of 50 is a single and a double.
    const tally = thrown("T20 Bull", 110);
    expect(tally).toMatchObject({ doubles: 1, doublesHit: 1, checkout: 110 });
    expect(statsOf([tally]).finishing).toBe(1);
  });
});

describe("a saved tally", () => {
  const good = thrown("T20 T20 T20 | T20 T20 T20 | T20 T19 D12");

  it("comes back as it was", () => {
    expect(good.checkout).toBe(141);
    expect(readTally({ ...good }, "t")).toEqual(good);
  });

  it("comes back when the winning visit was a big one of two darts", () => {
    const eleven = thrown("T20 T20 S20 | T20 T20 S20 | T20 T20 S1 | T20 D20");
    expect(eleven).toMatchObject({ darts: 11, s140: 2, s100: 2, checkout: 100 });
    expect(readTally({ ...eleven }, "t")).toEqual(eleven);
    // But three darts it takes for any other.
    expect(() => readTally({ ...eleven, s100: 3 }, "t")).toThrow(RangeError);
  });

  it("is refused with three big visits in eight darts, unless the last won with 100 or more", () => {
    const nine = thrown("T20 T20 T20 | T20 T20 T20 | S20 S20 T20");
    expect(nine).toMatchObject({ darts: 9, points: 460, s180: 2, s100: 1, checkout: null });
    expect(readTally({ ...nine }, "t")).toEqual(nine);
    const eight = { ...nine, darts: 8, firstDarts: 8 };
    expect(() => readTally(eight, "t")).toThrow(RangeError);
    const won = { ...eight, doubles: 1, doublesHit: 1 };
    expect(() => readTally({ ...won, checkout: 99 }, "t")).toThrow(RangeError);
    expect(readTally({ ...won, checkout: 100 }, "t").checkout).toBe(100);
  });

  it("comes back whatever was thrown, by the best too", () => {
    let big = 0;
    const comesBack = (legs: readonly LegRecord[]): void => {
      for (const t of legs.flatMap((l) => [...l.tallies, ...(l.thrown ? [l.thrown] : [])])) {
        expect(readTally(JSON.parse(JSON.stringify(t)), "t")).toEqual(t);
        if (t.checkout !== null && 3 * (t.s180 + t.s140 + t.s100) > t.darts) big++;
      }
    };
    for (const average of [15, 100, 140]) {
      const profile = { average, checkoutRate: average / 180 };
      const opponent = { name: "As good", profile, nerve: 50 };
      for (const doubleIn of [undefined, true] as const) {
        const length = { legs: 60, ...(doubleIn === undefined ? {} : { doubleIn }) };
        const setup: MatchSetup = { ...SETUP, length, opponent };
        comesBack(simulateLegs(setup, profile, createRng(`all${average}`)));
        // From here a 180 leaves 100, which the best often take out with two darts.
        const near = { ...setup, startScore: 280 };
        comesBack(simulateLegs(near, profile, createRng(`near${average}`)));
        // Joined late, played, left with the player throwing, and simulated to the end.
        const short: MatchSetup = { ...setup, length: { ...length, legs: 3 } };
        const rng = createRng(`joined${average}`);
        const one = simulateLegs(short, profile, rng, [], (_, legs) => legs.length === 1);
        const joined = startCareerMatch(short, rng, one);
        const { match } = playOn(joined, rng, (m) => m.play.timeMs > 35_000);
        comesBack(match.score.winner === null ? simulateRest(match, profile, rng) : match.legs);
      }
    }
    expect(big).toBeGreaterThan(0);
  }, 120_000);

  it.each<Partial<LegTally>>([
    { darts: 1 },
    { points: 1_000_000 },
    { firstDarts: 8 },
    { firstPoints: 541 },
    { doubles: 0 },
    { doubles: 40 },
    { doublesHit: 0 },
    { checkout: null },
    { s180: 4 },
    { s140: 3 },
    { starts: 30 },
  ])("is refused when nobody can have thrown it: %o", (change) => {
    expect(() => readTally({ ...good, ...change }, "t")).toThrow(RangeError);
  });
});
