import { describe, expect, it } from "vitest";
import { currentLeg } from "../../match/match";
import { conditionsOf, summarizePlay } from "../../play/play";
import { createRng } from "../../rng";
import { reticleAt } from "../../throw/thrower";
import { evenAttributes, STARTING_ATTRIBUTES } from "../player/attributes";
import { DIFFICULTIES, DIFFICULTY_TABLE, handOf } from "../player/hand";
import { playOn, SETUP, STEP_MS, simpleInput } from "./fixtures";
import {
  canWinLeg,
  dartInHand,
  type LegRecord,
  matchStats,
  momentOf,
  phaseOf,
  playConfig,
  playedLegsOf,
  pressureView,
  resultOf,
  rivalSpread,
  scoreAfter,
  startCareerMatch,
  stepCareerMatch,
  viewOf,
  waitsForDouble,
} from "./match";
import { legStarter, type Side } from "./score";
import { type MatchSetup, MOST_AVERAGE } from "./setup";
import { simulateLegs } from "./simulate";
import { statsOf } from "./tally";

const start = (setup: Partial<MatchSetup> = {}, legs: readonly LegRecord[] = [], seed = "m") =>
  startCareerMatch({ ...SETUP, ...setup }, createRng(seed), legs);

/** Legs won by these sides, as a simulated match hands them over. */
function legsOf(setup: MatchSetup, winners: readonly Side[]): readonly LegRecord[] {
  const tally = matchStats(startCareerMatch(setup, createRng("t")));
  expect(tally[0].darts).toBe(0);
  const some = simulateLegs(setup, { average: 80, checkoutRate: 0.3 }, createRng("s"));
  const template = some[0] as LegRecord;
  const legs: LegRecord[] = [];
  for (const winner of winners) {
    const score = scoreAfter(setup, legs);
    legs.push({ ...template, winner, set: score.sets.length - 1, starter: legStarter(score) });
  }
  return legs;
}

const loud = { crowd: 1, television: true, stake: 1 };

describe("a career match", () => {
  it("is played leg by leg to its end, with the start going back and forth", () => {
    const { match, events } = playOn(start({ length: { legs: 3 } }), createRng("a"));
    expect(phaseOf(match)).toBe("match-over");
    const won = events.filter((e) => e.type === "legWon");
    expect(won.map((e) => e.record)).toEqual(match.legs);
    expect(match.legs.map((l) => l.starter)).toEqual(match.legs.map((_, i) => i % 2));
    expect(match.legs.every((l) => l.played)).toBe(true);
    expect(events.filter((e) => e.type === "legStarted")).toHaveLength(match.legs.length - 1);
    expect(events.filter((e) => e.type === "matchWon")).toHaveLength(1);
    const result = resultOf(match);
    expect(Math.max(...result.score)).toBe(3);
    expect(result.legs).toEqual(result.score);
    expect(result.averages[0]).toBeCloseTo(statsOf(match.legs.map((l) => l.tallies[0])).average);
  });

  it("is played in sets, each with its own legs", () => {
    const { match, events } = playOn(start({ length: { legs: 2, sets: 2 } }), createRng("b"));
    const sets = events.filter((e) => e.type === "setWon");
    const result = resultOf(match);
    expect(sets).toHaveLength(result.score[0] + result.score[1]);
    expect(Math.max(...result.score)).toBe(2);
    expect(result.legs[0] + result.legs[1]).toBe(match.legs.length);
    expect(match.legs.at(-1)?.set).toBe(sets.length - 1);
  });

  it("waits between two legs until the player is ready, and keeps the finished one on show", () => {
    const setup = { length: { legs: 1, sets: 2 } };
    const rng = createRng("c");
    const { match } = playOn(start(setup), rng, (m) => phaseOf(m) === "leg-over");
    const idle = { aim: null, breathe: false, throw: true };
    const later = stepCareerMatch(match, idle, 5000, rng).match;
    expect(phaseOf(later)).toBe("leg-over");
    expect(currentLeg(later.play.match).winner).not.toBeNull();
    // The board still says how the set was won.
    expect(viewOf(later).legs.reduce((a, b) => a + b)).toBe(1);
    const next = stepCareerMatch(later, { ...idle, next: true }, STEP_MS, rng);
    expect(phaseOf(next.match)).toBe("leg");
    expect(next.events).toEqual([{ type: "legStarted", starter: 1 }]);
    expect(viewOf(next.match).legs).toEqual([0, 0]);
  });

  it("counts everything the player threw", () => {
    const { match, events } = playOn(start(), createRng("d"));
    const own = events.filter((e) => e.type === "released" && e.player === 0);
    const [stats, theirs] = matchStats(match);
    expect(stats.darts).toBe(own.length);
    expect(stats.legs).toBe(match.legs.length);
    const legs = resultOf(match).legs;
    expect([stats.doublesHit, theirs.doublesHit]).toEqual(legs);
    expect(stats.doubles).toBeGreaterThanOrEqual(stats.doublesHit);
  });

  it("repeats exactly with the same seed", () => {
    const play = () => playOn(start(), createRng("e")).match;
    expect(play()).toEqual(play());
  });

  it("can be played alone", () => {
    const { match } = playOn(start({ opponent: null, length: { legs: 2 } }), createRng("f"));
    expect(resultOf(match).legs).toEqual([2, 0]);
    expect(momentOf(match).decidingLeg).toBe(false);
    // The dart that ends it is only a dart to win a leg: there is nobody to win the match from.
    const alone = start({ opponent: null, length: { legs: 1 }, startScore: 40 });
    expect(momentOf(alone)).toMatchObject({ legDart: true, matchDart: false, mustHold: false });
  });

  it("can be played against the best opponent a match can start with, on every difficulty", () => {
    const profile = { average: MOST_AVERAGE, checkoutRate: 0.99 };
    const opponent = { name: "Nobody misses", profile, nerve: 100 };
    for (const difficulty of DIFFICULTIES) {
      const shape = { ...SETUP.shape, difficulty };
      const match = start({ shape, opponent, firstStarter: 1, stage: loud, length: { legs: 1 } });
      const { darts } = playOn(match, createRng("best"), (m) => dartInHand(m) === 0).match.play;
      expect(darts.length, difficulty).toBeGreaterThan(0);
    }
  });

  it("lets the opponent throw worse or better by the difficulty", () => {
    const seat = (difficulty: "amateur" | "world-class") =>
      playConfig(start({ shape: { ...SETUP.shape, difficulty } })).seats[1];
    const { opponents } = DIFFICULTY_TABLE.amateur;
    expect(opponents).toBeLessThan(0.9);
    expect(seat("amateur")).toMatchObject({
      profile: { average: 80 * opponents, checkoutRate: 0.35 * opponents },
    });
    expect(seat("world-class")).toMatchObject({ profile: { average: 80 * 1.03 } });
  });
});

describe("starting on a double", () => {
  const setup: MatchSetup = { ...SETUP, length: { legs: 2, doubleIn: true } };

  it("counts nothing before the opening double, and everything from it on", () => {
    let match = start(setup);
    const rng = createRng("g");
    let waited = 0;
    while (phaseOf(match) !== "match-over") {
      const waits = waitsForDouble(match);
      const side = dartInHand(match);
      const step = stepCareerMatch(match, simpleInput(match), STEP_MS, rng);
      for (const e of step.events) {
        if (e.type !== "landed" || side === null) continue;
        const { ring } = e.dart.hit;
        const opens = ring === "double" || ring === "bull";
        if (waits && !opens) {
          expect(e.dart.points).toBe(0);
          waited++;
        } else if (waits) expect(e.dart.points).toBeGreaterThan(0);
      }
      match = step.match;
    }
    expect(waited).toBeGreaterThan(0);
    const stats = match.legs.flatMap((l) => l.tallies);
    // The darts it took to start count for the average, but not as darts at a finish.
    expect(stats.reduce((n, t) => n + t.starts, 0)).toBeGreaterThan(waited);
    expect(stats.every((t) => t.starts > 0 || t.points === 0)).toBe(true);
  });

  it("sends the opponent to a double, as steady as at a finish", () => {
    const rng = createRng("h");
    let match = start({ ...setup, firstStarter: 1 });
    let aimed = 0;
    while (dartInHand(match) === 1 && phaseOf(match) === "leg" && aimed < 3) {
      const waits = waitsForDouble(match);
      const step = stepCareerMatch(match, simpleInput(match), STEP_MS, rng);
      const released = step.events.find((e) => e.type === "released");
      if (released?.type === "released" && waits) {
        expect(Math.hypot(released.dart.reticle.x, released.dart.reticle.y - 166)).toBeLessThan(1);
        aimed++;
      }
      match = step.match;
    }
    expect(aimed).toBeGreaterThan(0);
  });

  it("opens about as often as the opponent hits a double", () => {
    const profile = { average: 80, checkoutRate: 0.35 };
    const long: MatchSetup = {
      ...setup,
      shape: { ...SETUP.shape, difficulty: "professional" },
      length: { legs: 99, doubleIn: true },
    };
    const tallies = simulateLegs(long, profile, createRng("i")).flatMap((l) => l.tallies);
    const starts = tallies.reduce((n, t) => n + t.starts, 0);
    const opened = tallies.filter((t) => t.points > 0).length;
    expect(opened / starts).toBeGreaterThan(0.29);
    expect(opened / starts).toBeLessThan(0.41);
  });

  it("offers the checkout helper's way out once the leg is open, and none before", () => {
    const small = start({ ...setup, startScore: 100 });
    // From 100 a double and two more darts could finish: D20, T20 is no way out, D20 S20 D20 is.
    const route = summarizePlay(small.play, playConfig(small)).checkout?.map((d) => d.label);
    expect(route?.[0]).toMatch(/^D|Bull/);
    const plain = start({ startScore: 100 });
    const usual = summarizePlay(plain.play, playConfig(plain)).checkout?.map((d) => d.label);
    expect(usual).toEqual(["T20", "D20"]);
  });
});

describe("the legs a player threw", () => {
  it("come with what they were thrown under, and without the simulated ones", () => {
    const stage = { crowd: 1, television: true, stake: 1 };
    const setup: MatchSetup = { ...SETUP, stage, length: { legs: 2 } };
    const { match } = playOn(start(setup, legsOf(setup, [0, 1])), createRng("own"));
    const played = playedLegsOf(match);
    expect(match.legs).toHaveLength(3);
    expect(played).toHaveLength(1);
    expect(played[0]).toMatchObject({ leftAt: null, shape: SETUP.shape });
    expect(played[0]?.tally).toEqual(match.legs[2]?.tallies[0]);
    // The third leg decides the match, on the biggest stage there is.
    expect(played[0]?.pressure.scoring).toBeGreaterThan(0.6);
    expect(played[0]?.pressure.finishing).toBe(1);
    const first = playedLegsOf(
      playOn(start({ ...setup, stage: SETUP.stage }), createRng("own")).match,
    )[0];
    expect(first?.pressure.scoring).toBe(0);
  });
});

describe("the pressure of a match", () => {
  it("grows to the dart that wins the match, and shows in the hand", () => {
    const setup: MatchSetup = { ...SETUP, stage: loud, length: { legs: 2 } };
    const calm = start({ ...setup, stage: SETUP.stage });
    const decider = start(setup, legsOf(setup, [0, 1]));
    expect(momentOf(calm)).toMatchObject({ decidingLeg: false, matchDart: false });
    expect(momentOf(decider)).toMatchObject({ decidingLeg: true, mustHold: true });
    const { match } = playOn(decider, createRng("j"), (m) => dartInHand(m) === 0 && canWinLeg(m));
    expect(momentOf(match)).toMatchObject({ matchDart: true });
    expect(pressureView(match).pressure).toBe(1);
  });

  it("weighs on the one who loses the match with this leg", () => {
    const setup: MatchSetup = { ...SETUP, length: { legs: 2 } };
    // The opponent has a leg, so only the player must hold.
    const behind = start(setup, legsOf(setup, [1]));
    expect(dartInHand(behind)).toBe(1);
    expect(momentOf(behind).mustHold).toBe(false);
    const { match } = playOn(behind, createRng("hold"), (m) => dartInHand(m) === 0);
    expect(momentOf(match)).toMatchObject({ mustHold: true, decidingLeg: false });
  });

  it("widens the sway for a finish by the player's own Finishing, and never for the opponent's", () => {
    const widest = (finishing: number, firstStarter: Side, startScore: number): number => {
      const attributes = { ...SETUP.attributes, finishing };
      let match = start({ ...SETUP, attributes, startScore, firstStarter });
      const rng = createRng("tight");
      let wide = 0;
      // The opponent takes longer than this over a dart.
      for (let ms = 0; ms < 600; ms += 20) {
        expect(dartInHand(match)).toBe(firstStarter);
        const idle = { aim: null, breathe: false, throw: false };
        match = stepCareerMatch(match, idle, 20, rng).match;
        wide = Math.max(wide, playConfig(match).throw.sway.amplitudeMm);
      }
      return wide / handOf(attributes, SETUP.shape).throw.sway.amplitudeMm;
    };
    expect(widest(99, 0, 40)).toBeLessThan(1.35);
    expect(widest(0, 0, 40)).toBeGreaterThan(1.8 * widest(99, 0, 40));
    expect(widest(0, 0, 501)).toBeLessThan(1.35);
    expect(widest(0, 1, 40)).toBeLessThan(1.35);
  });

  it("widens a shaky hand's sway by a finish and a loud stage up to a limit, not without end", () => {
    // How far the sway goes at most on either axis: 110 mm, or 15 mm more than the hand has by itself.
    for (const [attributes, most] of [
      [STARTING_ATTRIBUTES, 110],
      [evenAttributes(0), 96.5 + 15],
    ] as const) {
      const shape = { ...SETUP.shape, difficulty: "professional" as const };
      const setup = { ...SETUP, shape, stage: loud, attributes, startScore: 40 };
      let match = start({ ...setup, length: { legs: 1 } });
      const rng = createRng("wild");
      const calm = playConfig(match).throw.sway.amplitudeMm;
      const aim = { x: 0, y: 103 };
      let [widest, farthest] = [0, 0];
      for (let ms = 0; ms < 12_000; ms += 20) {
        match = stepCareerMatch(match, { aim, breathe: false, throw: false }, 20, rng).match;
        const params = playConfig(match).throw;
        widest = Math.max(widest, params.sway.amplitudeMm);
        const { x, y } = reticleAt(match.play.thrower, params, aim);
        farthest = Math.max(farthest, Math.abs(x - aim.x), Math.abs(y - aim.y));
      }
      expect(widest).toBeGreaterThan(1.05 * calm);
      expect(widest).toBeLessThanOrEqual(most);
      expect(farthest).toBeGreaterThan(0.4 * most);
      expect(farthest).toBeLessThanOrEqual(most);
    }
  });

  it("moves the sway with every beat of the heart", () => {
    const setup = { ...SETUP, stage: loud, attributes: { ...SETUP.attributes, nerve: 0 } };
    let match = start({ ...setup, startScore: 501 });
    const rng = createRng("beat");
    const widths: number[] = [];
    for (let ms = 0; ms < 5000; ms += 20) {
      match = stepCareerMatch(match, { aim: null, breathe: false, throw: false }, 20, rng).match;
      if (ms > 4000) widths.push(playConfig(match).throw.sway.amplitudeMm);
    }
    expect(Math.max(...widths)).toBeGreaterThan(1.2 * Math.min(...widths));
  });

  it("makes the heart race and the sway pulse, less with nerve and with a held breath", () => {
    const setup: MatchSetup = { ...SETUP, stage: loud, startScore: 40, length: { legs: 1 } };
    const heartAt = (nerve: number, breathe: boolean): { level: number; widest: number } => {
      let match = start({ ...setup, attributes: { ...SETUP.attributes, nerve } });
      const rng = createRng("k");
      let widest = 0;
      for (let ms = 0; ms < 2000; ms += 20) {
        match = stepCareerMatch(match, { aim: null, breathe, throw: false }, 20, rng).match;
        if (ms > 1000) widest = Math.max(widest, playConfig(match).throw.sway.amplitudeMm);
      }
      return { level: match.heart.level, widest };
    };
    const weak = heartAt(10, false);
    const strong = heartAt(95, false);
    expect(weak.level).toBeGreaterThan(3 * strong.level);
    expect(weak.widest).toBeGreaterThan(1.3 * strong.widest);
    expect(heartAt(10, true).level).toBeLessThan(0.7 * weak.level);
  });

  it("works on an opponent by their nerve, and on nobody at 50", () => {
    const rival = (nerve: number, stage = loud): number => {
      const { opponent } = SETUP;
      if (opponent === null) throw new Error("no opponent");
      const setup = { ...SETUP, stage, firstStarter: 1 as const, opponent: { ...opponent, nerve } };
      const match = start(setup);
      const spread = rivalSpread(match);
      expect(conditionsOf(match.play, playConfig(match)).rivalScatter).toBeCloseTo(spread);
      return spread;
    };
    expect(rival(50)).toBe(1);
    expect(rival(0)).toBeGreaterThan(1.05);
    expect(rival(100)).toBeLessThan(0.95);
    expect(rival(0, SETUP.stage)).toBe(1);
  });
});
