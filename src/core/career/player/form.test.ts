import { describe, expect, it } from "vitest";
import { type OpponentProfile, opponentThrow } from "../../ai/opponent";
import { createBoardGeometry } from "../../board/geometry";
import { currentLeg, reduce, startMatch } from "../../match/match";
import { scoredHit } from "../../match/rules";
import { createRng, type Rng } from "../../rng";
import { type LegTally, statsOf, tallyOf } from "../match/tally";
import { type Attribute, evenAttributes, STARTING_ATTRIBUTES } from "./attributes";
import {
  COUNTED_LEGS,
  expectedOf,
  MOST_PLAYED_LEGS,
  nerveOf,
  type PlayedLeg,
  spreadOf,
  strengthIn,
  strengthOf,
  trimPlayedLegs,
} from "./form";
import { FRESH } from "./hand";

/** A leg of 501 in `darts` darts with `doubles` at the finish. */
const leg = (darts: number, doubles: number, level = 50): PlayedLeg => {
  const tally: LegTally = {
    darts,
    points: 501,
    firstDarts: 9,
    firstPoints: 180,
    doubles,
    doublesHit: 1,
    starts: 0,
    s180: 0,
    s140: 0,
    s100: 0,
    checkout: 40,
  };
  return {
    tally,
    leftAt: null,
    attributes: evenAttributes(level),
    shape: FRESH,
    pressure: { scoring: 0, finishing: 0 },
  };
};
const legs = (n: number, of: PlayedLeg) => Array.from({ length: n }, () => of);

const BOARD = createBoardGeometry();
/** Two people far from the average one with 60 in everything, thrown by the opponent AI. */
const WEAK: OpponentProfile = { average: 35, checkoutRate: 0.08 };
const STRONG: OpponentProfile = { average: 105, checkoutRate: 0.45 };

/** A leg by `profile` alone, to its end or until `stops` says that they leave it, or lose it. */
function throwLeg(
  profile: OpponentProfile,
  rng: Rng,
  leaves: (t: LegTally) => boolean = () => false,
  loses: (t: LegTally) => boolean = () => false,
): PlayedLeg {
  let { state } = startMatch({ startScore: 501, players: 1 });
  const rules = { startScore: 501, doubleIn: false };
  for (;;) {
    const { hit } = opponentThrow(state, BOARD, profile, rng);
    state = reduce(state, { type: "throw", hit, rules: scoredHit(hit) }).state;
    const tally = tallyOf(currentLeg(state), 0, rules);
    const over = state.winner !== null || loses(tally);
    if (!over && !leaves(tally)) continue;
    return { ...leg(1, 0, 60), tally, leftAt: over ? null : 501 - tally.points };
  }
}

/** Legs against somebody as good: each ends with the first of the two who is done. */
function matchLegs(profile: OpponentProfile, n: number): readonly PlayedLeg[] {
  const rng = createRng("match");
  return Array.from({ length: n }, (_, i) => {
    const theirs = throwLeg(profile, rng).tally.darts;
    const least = 3 * Math.ceil(theirs / 3) - (i % 2 === 0 ? 0 : 3);
    return throwLeg(profile, rng, undefined, (t) => t.darts >= Math.max(3, least));
  });
}

function leftLegs(profile: OpponentProfile, n: number, until: (t: LegTally) => boolean) {
  const rng = createRng("left");
  return Array.from({ length: n }, () => throwLeg(profile, rng, until));
}

describe("the player when they don't throw", () => {
  it("is a little worse than what they last threw, whoever they are", () => {
    for (const profile of [WEAK, STRONG]) {
      const played = matchLegs(profile, 200);
      const thrown = statsOf(played.map((l) => l.tally)).average;
      const last = played.slice(-COUNTED_LEGS);
      const { average, finishing } = strengthOf(evenAttributes(60), last);
      expect(average).toBeGreaterThan(0.88 * thrown);
      expect(average).toBeLessThan(1.02 * thrown);
      expect(finishing).toBeGreaterThan(0.6 * profile.checkoutRate);
      expect(finishing).toBeLessThan(1.4 * profile.checkoutRate);
    }
  });

  it("is the same whether they play on or leave, for weak and strong players", () => {
    const at = evenAttributes(60);
    const afterOne = (t: LegTally) => t.darts === 1;
    const atDouble = (t: LegTally) => t.doubles === 1;
    for (const [name, profile] of Object.entries({ WEAK, STRONG })) {
      const played = matchLegs(profile, COUNTED_LEGS);
      const honest = strengthOf(at, played);
      for (const until of [afterOne, atDouble]) {
        let kept = played;
        for (const leg of leftLegs(profile, 60, until)) kept = [...trimPlayedLegs([...kept, leg])];
        const left = strengthOf(at, kept);
        expect(left.average / honest.average, name).toBeGreaterThan(0.93);
        expect(left.average / honest.average, name).toBeLessThan(1.07);
        // Thirty legs have few hits, so this one moves more by chance.
        expect(left.finishing / profile.checkoutRate, name).toBeGreaterThan(0.65);
        expect(left.finishing / profile.checkoutRate, name).toBeLessThan(1.4);
      }
      // Nor does somebody who has never played a leg to its end turn into an average player.
      const never = strengthOf(at, leftLegs(profile, 40, atDouble));
      const thrown = statsOf(matchLegs(profile, 300).map((l) => l.tally)).average;
      expect(never.average / thrown, name).toBeGreaterThan(0.88);
      expect(never.average / thrown, name).toBeLessThan(1.1);
    }
  });

  it("gains nothing from leaving every leg that starts badly", () => {
    const at = evenAttributes(60);
    for (const profile of [WEAK, STRONG]) {
      const all = matchLegs(profile, 400);
      const usual = statsOf(all.map((l) => l.tally)).firstNine;
      const honest = strengthOf(at, all).average;
      const strengths: number[] = [];
      for (let i = 0; i < 12; i++) {
        const rng = createRng(`picky${i}`);
        let kept: readonly PlayedLeg[] = [];
        const whole = () => kept.filter((l) => l.leftAt === null).length;
        for (let n = 0; whole() < COUNTED_LEGS; n++) {
          if (n > 500) throw new Error("the whole legs don't stay");
          const bad = (t: LegTally) => t.darts === 3 && t.points < usual;
          kept = trimPlayedLegs([...kept, throwLeg(profile, rng, bad)]);
        }
        strengths.push(strengthOf(at, kept).average);
      }
      const mean = strengths.reduce((a, b) => a + b, 0) / strengths.length;
      expect(mean).toBeLessThan(1.04 * honest);
    }
  });

  it("keeps the last whole legs however many were left since, and never too many", () => {
    const [old, whole] = [legs(5, leg(60, 9)), legs(COUNTED_LEGS, leg(24, 3))];
    const cut = (darts: number): PlayedLeg => {
      const { tally } = leg(darts, 0);
      const points = 10 * darts;
      const left = { ...tally, points, doublesHit: 0, checkout: null };
      return { ...leg(darts, 0), leftAt: 501 - points, tally: left };
    };
    expect(trimPlayedLegs([...old, ...whole])).toEqual(whole);
    let kept: readonly PlayedLeg[] = [...old, ...whole];
    for (let i = 0; i < 300; i++) {
      kept = trimPlayedLegs([...kept, cut(i % 3 === 0 ? 20 : 1)]);
      expect(kept.length).toBeLessThanOrEqual(MOST_PLAYED_LEGS);
      expect(kept.slice(0, COUNTED_LEGS)).toEqual(whole);
    }
    expect(kept).toHaveLength(MOST_PLAYED_LEGS);
    // The long ones say more, so the short ones went first.
    expect(kept.slice(COUNTED_LEGS).every((l) => l.tally.darts === 20)).toBe(true);
    // Whole legs only go for newer ones, and the left ones before them go along.
    expect(trimPlayedLegs([...kept, ...whole])).toEqual(whole);
  });

  it("goes by the last legs only", () => {
    const old = legs(20, leg(60, 9));
    const now = legs(COUNTED_LEGS, leg(24, 3));
    const at = evenAttributes(50);
    expect(strengthOf(at, [...old, ...now])).toEqual(strengthOf(at, now));
    expect(strengthOf(at, [...now, ...old]).average).toBeLessThan(strengthOf(at, now).average);
  });

  it("follows training until the next played leg, both ways", () => {
    const played = legs(COUNTED_LEGS, leg(24, 3));
    const at = (level: number) => strengthOf(evenAttributes(level), played);
    let before = at(20);
    for (let level = 21; level <= 99; level++) {
      const now = at(level);
      expect(now.average).toBeGreaterThan(before.average);
      expect(now.finishing).toBeGreaterThanOrEqual(before.finishing);
      before = now;
    }
    const gain = at(60).average / at(50).average;
    const expected =
      expectedOf(evenAttributes(60)).average / expectedOf(evenAttributes(50)).average;
    // A little of the first guess always stays, so not to the last digit.
    expect(gain).toBeCloseTo(expected, 1);
  });

  it("gains by training about what that attribute gives a played leg", () => {
    // Legs thrown with 30 in one and 60 in the others, then trained to 90, and none played since.
    const gain = (a: Attribute, rate: "average" | "finishing" = "average"): number => {
      const before = { ...evenAttributes(60), [a]: 30 };
      const played = legs(COUNTED_LEGS, { ...leg(26, 5), attributes: before });
      const now = strengthOf({ ...before, [a]: 90 }, played)[rate];
      return now / strengthOf(before, played)[rate] - 1;
    };
    // The test bots of skill 3 gained these: 46, 35, 13, 6 and 5 % (`pnpm sim:career 12000 professional each`).
    const thrown = {
      steadiness: 0.46,
      breath: 0.35,
      grouping: 0.13,
      rhythm: 0.06,
      finishing: 0.05,
    };
    for (const [a, share] of Object.entries(thrown) as [Attribute, number][]) {
      expect(Math.abs(gain(a) - share), a).toBeLessThan(0.05);
    }
    // Nerve is for pressure, and this is without any.
    expect(Math.abs(gain("nerve"))).toBeLessThan(0.02);
    expect(gain("finishing", "finishing")).toBeGreaterThan(gain("rhythm", "finishing"));
  });

  it("starts from what the hand should throw, and lets the darts take over", () => {
    const none = strengthOf(STARTING_ATTRIBUTES);
    const expected = expectedOf(STARTING_ATTRIBUTES);
    // A match has legs they lose, without the darts at a double, so its average is a little higher.
    expect(none.average).toBeGreaterThan(0.97 * expected.average);
    expect(none.average).toBeLessThan(1.2 * expected.average);
    const some = strengthOf(
      STARTING_ATTRIBUTES,
      legs(5, { ...leg(24, 3), attributes: STARTING_ATTRIBUTES }),
    );
    expect(some.average).toBeGreaterThan(none.average);
    expect(some.average).toBeLessThan(0.97 * 1.1 * 62.6);
  });

  it("copes with legs that never got past the double they start on", () => {
    // Not one dart on the way down, so there is nothing to go by but the first guess.
    const { tally } = leg(30, 0);
    const lost = { ...tally, points: 0, firstPoints: 0, starts: 30, doublesHit: 0, checkout: null };
    const { average, finishing } = strengthOf(
      evenAttributes(50),
      legs(COUNTED_LEGS, { ...leg(30, 0), tally: lost }),
    );
    expect(average).toBeGreaterThan(20);
    expect(average).toBeLessThan(80);
    expect(finishing).toBeGreaterThan(0);
  });

  it("copes with legs without a dart at a double", () => {
    const lost = leg(24, 0);
    const played = legs(COUNTED_LEGS, { ...lost, tally: { ...lost.tally, doublesHit: 0 } });
    const { finishing } = strengthOf(evenAttributes(50), played);
    expect(finishing).toBeGreaterThan(0);
    expect(finishing).toBeLessThan(1);
  });

  it("is as good after a tired and nervous week as after a fresh one", () => {
    const at = evenAttributes(50);
    const shape = { ...FRESH, freshness: 0, form: -5 };
    const pressure = { scoring: 0.8, finishing: 1 };
    const cost = expectedOf(at, shape, pressure).average / expectedOf(at).average;
    expect(cost).toBeLessThan(0.95);
    // The same player throws those legs in more darts, and hits fewer doubles.
    const asExpected = (of: ReturnType<typeof expectedOf>) =>
      leg(1503 / of.average, 1 / of.finishing);
    const fresh = strengthOf(at, legs(COUNTED_LEGS, asExpected(expectedOf(at))));
    const hardLeg = { ...asExpected(expectedOf(at, shape, pressure)), shape, pressure };
    const hard = strengthOf(at, legs(COUNTED_LEGS, hardLeg));
    expect(Math.abs(hard.average / fresh.average - 1)).toBeLessThan(0.03);
    expect(Math.abs(hard.finishing / fresh.finishing - 1)).toBeLessThan(0.03);
    // And a leg thrown when tired says more than the same leg thrown fresh.
    const same = strengthOf(
      at,
      legs(COUNTED_LEGS, { ...asExpected(expectedOf(at)), shape, pressure }),
    );
    expect(same.average).toBeGreaterThan(fresh.average);
  });

  it("is lowered once by the shape for matches the tour only works out", () => {
    const at = evenAttributes(50);
    const fresh = strengthOf(at);
    expect(strengthIn(fresh, at, FRESH)).toEqual(fresh);
    const tired = strengthIn(fresh, at, { ...FRESH, freshness: 0 });
    expect(tired.average).toBeLessThan(fresh.average);
    expect(tired.finishing).toBeLessThan(fresh.finishing);
  });

  it("scatters wider when tired, out of form or nervous, and not at all when fresh and calm", () => {
    const at = evenAttributes(50);
    expect(spreadOf(at, FRESH, 0)).toBe(1);
    expect(spreadOf(at, { ...FRESH, difficulty: "amateur" }, 0)).toBe(1);
    expect(spreadOf(at, { ...FRESH, freshness: 0 }, 0)).toBeGreaterThan(1.05);
    expect(spreadOf(at, { ...FRESH, form: -5 }, 0)).toBeGreaterThan(1);
    expect(spreadOf(at, { ...FRESH, form: 5 }, 0)).toBeLessThan(1);
    const nervous = spreadOf({ ...at, nerve: 0 }, FRESH, 1);
    expect(nervous).toBeGreaterThan(1.05);
    expect(spreadOf({ ...at, nerve: 99 }, FRESH, 1)).toBeLessThan(1 + 0.3 * (nervous - 1));
  });

  it("has a nerve the tour can use", () => {
    expect(nerveOf(evenAttributes(40))).toBe(50);
    expect(nerveOf(evenAttributes(99))).toBeLessThan(100);
    expect(nerveOf(evenAttributes(0))).toBeGreaterThan(0);
  });
});
