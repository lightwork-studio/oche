import { describe, expect, it } from "vitest";
import { type OpponentProfile, opponentScatter } from "../../ai/opponent";
import { currentLeg } from "../../match/match";
import { createRng } from "../../rng";
import { evenAttributes } from "../player/attributes";
import { COUNTED_LEGS, strengthOf } from "../player/form";
import { playOn, SETUP } from "./fixtures";
import {
  type LegRecord,
  matchStats,
  phaseOf,
  playedLegsOf,
  resultOf,
  scoreAfter,
  startCareerMatch,
  viewOf,
} from "./match";
import { type Side, scoreOf } from "./score";
import type { MatchSetup } from "./setup";
import {
  concede,
  drawLots,
  fromTheMatchLeg,
  nearerTheBull,
  simulateLegs,
  simulateRest,
} from "./simulate";
import { statsOf } from "./tally";

const start = (setup: Partial<MatchSetup> = {}, legs: readonly LegRecord[] = [], seed = "m") =>
  startCareerMatch({ ...SETUP, ...setup }, createRng(seed), legs);

/** Two equals on professional, with room for the player's hand to get better or worse. */
const LEVEL: MatchSetup = {
  ...SETUP,
  attributes: evenAttributes(50),
  shape: { ...SETUP.shape, difficulty: "professional" },
};

describe("legs nobody plays", () => {
  const profile = { average: 80, checkoutRate: 0.35 };

  it("take a match to the first leg that can win it for either, for the player to join", () => {
    const setup: MatchSetup = { ...LEVEL, length: { legs: 4 } };
    const scores = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const legs = simulateLegs(setup, profile, createRng(`x${i}`), [], fromTheMatchLeg(setup));
      const match = start(setup, legs);
      const [own, theirs] = viewOf(match).legs;
      // One has three of the four legs, and the other never had: so 3–3 is no place to join at.
      expect(Math.max(own, theirs)).toBe(3);
      expect(Math.min(own, theirs)).toBeLessThan(3);
      expect(match.legs.every((l) => !l.played)).toBe(true);
      scores.add(own > theirs ? "ahead" : "behind");
    }
    expect(scores.size).toBe(2);
  });

  /** Whether a match is joined after legs won by these sides: "0" the player's, "1" the opponent's. */
  const joinsAfter = (length: MatchSetup["length"], winners: string): boolean =>
    fromTheMatchLeg({ ...SETUP, length })(
      scoreOf(
        length,
        0,
        [...winners].map((w) => Number(w) as Side),
      ),
    );

  it("stop where the next leg can win the last set, not just any", () => {
    for (const length of [
      { legs: 3, sets: 2 },
      { legs: 3, sets: 2, doubleIn: true },
    ] as const) {
      expect(joinsAfter(length, "00")).toBe(false);
      expect(joinsAfter(length, "0101")).toBe(false);
      expect(joinsAfter(length, "000")).toBe(false);
      // A set up, two legs into the next one: the opponent's two win no more than a set.
      expect(joinsAfter(length, "000" + "11")).toBe(false);
      expect(joinsAfter(length, "000" + "00")).toBe(true);
      expect(joinsAfter(length, "000" + "111" + "11")).toBe(true);
    }
  });

  it("stop at a match leg before two clear legs are needed, in the last set too", () => {
    const length = { legs: 3, clear: 3 };
    expect(joinsAfter(length, "01")).toBe(false);
    expect(joinsAfter(length, "00")).toBe(true);
    expect(joinsAfter(length, "001")).toBe(true);
    const sets = { ...length, sets: 2 };
    expect(joinsAfter(sets, "000" + "111" + "01")).toBe(false);
    expect(joinsAfter(sets, "000" + "111" + "110")).toBe(true);
  });

  it("finish a match from the middle of a leg", () => {
    const rng = createRng("rest");
    const { match } = playOn(start(), rng, (m) => m.play.timeMs > 20_000);
    const before = currentLeg(match.play.match).visits.length;
    expect(before).toBeGreaterThan(0);
    const legs = simulateRest(match, profile, rng);
    const score = scoreAfter(SETUP, legs);
    expect(score.winner).not.toBeNull();
    const [own] = legs[0]?.tallies ?? [];
    expect(own?.darts).toBeGreaterThanOrEqual(before);
    expect(resultOf({ setup: SETUP, legs, score }).legs).toHaveLength(2);
  });

  it("are won about as often by either of two equals", () => {
    const setup: MatchSetup = {
      ...SETUP,
      length: { legs: 200 },
      shape: { ...SETUP.shape, difficulty: "professional" },
    };
    const long = { ...setup, length: { legs: 99 } };
    const won = simulateLegs(long, profile, createRng("even")).filter((l) => l.winner === 0);
    expect(won.length).toBeGreaterThan(75);
  });

  it("start after a throw at the bull or by lot", () => {
    expect(nearerTheBull({ x: 0, y: 3 }, { x: 0, y: 20 })).toBe(0);
    expect(nearerTheBull({ x: 0, y: 12 }, { x: 5, y: 0 })).toBe(1);
    expect(nearerTheBull({ x: 0, y: 3 }, { x: 5, y: 0 })).toBeNull();
    const rng = createRng("lots");
    const lots = Array.from({ length: 200 }, () => drawLots(rng));
    const first = lots.filter((s) => s === 0).length;
    expect(first).toBeGreaterThan(70);
    expect(first).toBeLessThan(130);
  });

  /** The player's average over many simulated legs. */
  const averageIn = (setup: Partial<MatchSetup>, legs = 90, side: 0 | 1 = 0): number =>
    statsOf(
      simulateLegs({ ...LEVEL, length: { legs }, ...setup }, profile, createRng("avg")).map(
        (l) => l.tallies[side],
      ),
    ).average;

  it("start back and forth like played ones", () => {
    const legs = simulateLegs({ ...LEVEL, length: { legs: 5 } }, profile, createRng("turns"));
    expect(legs.map((l) => l.starter)).toEqual(legs.map((_, i) => i % 2));
  });

  it("are thrown by each side with their own numbers", () => {
    const opponent = { name: "Weak", profile: { average: 40, checkoutRate: 0.1 }, nerve: 50 };
    expect(averageIn({ opponent })).toBeGreaterThan(averageIn({ opponent }, 90, 1) + 20);
  });

  it("are worse for a tired player, and for one out of form", () => {
    const shape = LEVEL.shape;
    const fresh = averageIn({});
    expect(averageIn({ shape: { ...shape, freshness: 0 } })).toBeLessThan(fresh - 3);
    expect(averageIn({ shape: { ...shape, form: -5 } })).toBeLessThan(fresh);
  });

  it("are worse under pressure for whoever has no nerve", () => {
    const stage = { crowd: 1, television: true, stake: 1 };
    const attributes = (nerve: number) => ({ ...LEVEL.attributes, nerve });
    const calm = averageIn({ stage, attributes: attributes(99) });
    expect(averageIn({ stage, attributes: attributes(0) })).toBeLessThan(calm - 3);
    const { opponent } = LEVEL;
    if (opponent === null) throw new Error("no opponent");
    const rival = (nerve: number) => averageIn({ stage, opponent: { ...opponent, nerve } }, 90, 1);
    expect(rival(0)).toBeLessThan(rival(100) - 3);
  });

  it("count a dart in the air before anything is simulated", () => {
    let seen = 0;
    for (let i = 0; i < 40 && seen < 5; i++) {
      const rng = createRng(`air${i}`);
      const setup = { startScore: 60, length: { legs: 1 } };
      const { match } = playOn(start(setup, [], `air${i}`), rng, (m) => m.play.phase === "flight");
      const dart = match.play.darts.at(-1);
      if (match.play.turn !== 0 || dart?.hit.score === undefined || dart.hit.score === 0) continue;
      seen++;
      const [leg] = simulateRest(match, profile, createRng("other"));
      expect(leg?.thrown).toMatchObject({ darts: 1 });
      const landed = playOn(match, rng, (m) => m.play.phase !== "flight").match;
      expect(leg?.thrown?.points).toBe(60 - (currentLeg(landed.play.match).scores[0] ?? 0));
    }
    expect(seen).toBe(5);
  });

  it("go on from the score the leg was left at", () => {
    const rng = createRng("left");
    const { match } = playOn(
      start(),
      rng,
      (m) => m.play.timeMs > 25_000 && m.play.phase !== "flight",
    );
    expect(phaseOf(match)).toBe("leg");
    const own = currentLeg(match.play.match)
      .visits.filter((v) => v.player === 0)
      .reduce(
        (n, v) => n + v.darts.length,
        currentLeg(match.play.match).current?.player === 0
          ? (currentLeg(match.play.match).current?.darts.length ?? 0)
          : 0,
      );
    const [leg] = simulateRest(match, profile, createRng("rest of it"));
    expect(own).toBeGreaterThan(3);
    expect(leg?.thrown?.darts).toBe(own);
    // Only what was left had to be scored: a whole leg on top would be far more darts.
    const points = leg?.thrown?.points ?? 0;
    expect(leg?.tallies[0].points).toBeGreaterThanOrEqual(points);
    expect(leg?.tallies[0].points).toBeLessThanOrEqual(501);
  });

  it("keep every dart of the leg that was thrown before", () => {
    for (let i = 0; i < 5; i++) {
      const { match } = playOn(start({}, [], `kept${i}`), createRng(`kept${i}`), (m) => {
        const [own, theirs] = matchStats(m);
        return own.darts >= 9 && theirs.darts >= 9 && m.play.phase !== "flight";
      });
      const before = matchStats(match);
      const [leg] = simulateRest(match, profile, createRng(`rest${i}`));
      if (leg === undefined) throw new Error("no leg");
      for (const side of [0, 1] as const) {
        const [then, now] = [before[side], leg.tallies[side]];
        // A leg thrown again from 501 would have another first nine.
        if (then.darts >= 9) expect((3 * now.firstPoints) / 9).toBeCloseTo(then.firstNine);
        expect(now.darts).toBeGreaterThanOrEqual(then.darts);
        expect(now.s180).toBeGreaterThanOrEqual(then.s180);
      }
      expect(before[0].darts).toBeGreaterThanOrEqual(9);
      expect(leg.thrown).toMatchObject({ darts: before[0].darts, points: leg.thrown?.points });
    }
  });

  it("weigh on whoever has a dart that can win the leg", () => {
    // Without a crowd nothing presses in a first leg but the dart at a double.
    const first = (own: number, theirs: number, side: 0 | 1): number => {
      let hit = 0;
      for (let i = 0; i < 1500; i++) {
        const { opponent } = LEVEL;
        if (opponent === null) throw new Error("no opponent");
        const setup: MatchSetup = {
          ...LEVEL,
          length: { legs: 50 },
          startScore: 40,
          firstStarter: side,
          attributes: { ...LEVEL.attributes, nerve: own },
          opponent: { ...opponent, nerve: theirs },
        };
        const rng = createRng(`double${i}`);
        const [leg] = simulateLegs(setup, profile, rng, [], (_, legs) => legs.length === 1);
        if (leg?.winner === side && leg.tallies[side].darts === 1) hit++;
      }
      return hit;
    };
    const [calm, nervous] = [first(99, 50, 0), first(0, 50, 0)];
    expect(nervous).toBeLessThan(calm);
    expect(first(50, 0, 1)).toBeLessThan(first(50, 100, 1));
  });

  it("keep a bad leg on record when the player leaves it", () => {
    const { match } = playOn(start(), createRng("bad"), (m) => m.play.timeMs > 25_000);
    const legs = simulateRest(match, profile, createRng("bad rest"));
    const [left] = playedLegsOf({ setup: SETUP, legs });
    expect(playedLegsOf({ setup: SETUP, legs })).toHaveLength(1);
    expect(left?.leftAt).toBe(501 - (left?.tally.points ?? 0));
    // Leaving the bad legs doesn't pay: they still pull the average down.
    if (left === undefined) throw new Error("no leg");
    const poor = { ...left, leftAt: 401, tally: { ...left.tally, darts: 24, points: 100 } };
    const whole = Array.from({ length: COUNTED_LEGS }, () => ({ ...left, leftAt: null }));
    const good = whole.map((l) => ({ ...l, tally: { ...l.tally, darts: 24, points: 501 } }));
    const honest = strengthOf(SETUP.attributes, good).average;
    const mixed = strengthOf(SETUP.attributes, [
      ...good.slice(0, 15),
      ...good.slice(0, 15).map(() => poor),
    ]);
    expect(mixed.average).toBeLessThan(0.9 * honest);
  });

  it("go to the opponent when the player gives up, with what was thrown of the one in play", () => {
    const { match } = playOn(start(), createRng("up"), (m) => m.play.timeMs > 25_000);
    const legs = concede(match, createRng("up rest"));
    expect(legs.map((l) => [l.winner, l.played])).toEqual([
      [1, false],
      [1, false],
    ]);
    const [left, none] = legs;
    expect(left?.thrown?.darts).toBeGreaterThan(3);
    expect(left?.tallies[0]).toEqual(left?.thrown);
    expect(left?.tallies[1].darts).toBeGreaterThan(0);
    expect(none).toMatchObject({ starter: 1, tallies: [{ darts: 0 }, { darts: 0 }] });
    expect(none).not.toHaveProperty("thrown");
    expect(scoreAfter(SETUP, legs).winner).toBe(1);
  });

  it("aren't given up any more once the dart that wins the match is in the air", () => {
    const setup = { startScore: 40, length: { legs: 1 } };
    for (let i = 0; i < 200; i++) {
      const rng = createRng(`last${i}`);
      const { match } = playOn(start(setup, [], `last${i}`), rng, (m) => m.play.phase === "flight");
      if (match.play.turn !== 0 || match.play.darts.at(-1)?.hit.score !== 40) continue;
      const legs = concede(match, rng);
      expect(legs).toHaveLength(1);
      expect(legs[0]).toMatchObject({ winner: 0, played: true });
      return;
    }
    throw new Error("nobody hits the double");
  });

  it("can be thrown by the worst player there is", () => {
    const lost = { darts: 60, points: 0, firstDarts: 9, firstPoints: 0, doubles: 0, doublesHit: 0 };
    const tally = { ...lost, starts: 0, s180: 0, s140: 0, s100: 0, checkout: null };
    const pressure = { scoring: 0, finishing: 0 };
    const { attributes, shape } = LEVEL;
    const leg = { tally, leftAt: null, attributes, shape, pressure };
    const missed = { ...leg, tally: { ...tally, points: 480, doubles: 20 } };
    for (const played of [leg, missed]) {
      const { average, finishing } = strengthOf(
        attributes,
        Array.from({ length: COUNTED_LEGS + 5 }, () => played),
      );
      expect(average).toBeGreaterThan(0);
      expect(finishing).toBeGreaterThan(0);
      const worst: OpponentProfile = { average, checkoutRate: finishing };
      expect(() => opponentScatter(worst)).not.toThrow();
      const setup: MatchSetup = { ...LEVEL, length: { legs: 1 } };
      expect(simulateLegs(setup, worst, createRng("worst"))).toHaveLength(1);
    }
  });
});
