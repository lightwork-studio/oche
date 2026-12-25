import { describe, expect, it } from "vitest";
import { currentLeg } from "../../match/match";
import { conditionsOf, summarizePlay } from "../../play/play";
import { createRng, createRngStream } from "../../rng";
import { playOn, SETUP, STEP_MS, simpleInput } from "./fixtures";
import {
  type CareerMatch,
  canWinLeg,
  dartInHand,
  type LegRecord,
  type MatchSetup,
  matchStats,
  momentOf,
  phaseOf,
  playConfig,
  pressureView,
  resultOf,
  rivalSpread,
  scoreAfter,
  startCareerMatch,
  stepCareerMatch,
  viewOf,
  waitsForDouble,
} from "./match";
import { readMatchSnapshot, restoreMatch, snapshotMatch } from "./save";
import { legStarter, type Side } from "./score";
import { drawLots, fromTheDecider, nearerTheBull, simulateLegs, simulateRest } from "./simulate";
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
  });

  it("lets the opponent throw worse or better by the difficulty", () => {
    const seat = (difficulty: "amateur" | "world-class") =>
      playConfig(start({ shape: { ...SETUP.shape, difficulty } })).seats[1];
    expect(seat("amateur")).toMatchObject({ profile: { average: 80 * 0.88 } });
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

describe("the pressure of a match", () => {
  const loud = { crowd: 1, television: true, stake: 1 };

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

describe("a saved match", () => {
  /** Both go on in step to the end. */
  const goesOn = (match: CareerMatch, rng: ReturnType<typeof createRngStream>): void => {
    const saved: unknown = JSON.parse(JSON.stringify(snapshotMatch(match, rng)));
    const back = restoreMatch(readMatchSnapshot(saved, "match"));
    expect(back.match).toEqual(match);
    expect(playOn(back.match, back.rng).match).toEqual(playOn(match, rng).match);
  };

  it("goes on exactly as it would have from every phase", () => {
    const setup: MatchSetup = {
      ...SETUP,
      length: { legs: 2, sets: 2, clear: 1, doubleIn: true },
      stage: { crowd: 0.7, television: true, stake: 0.5 },
    };
    const moments: Record<string, (m: CareerMatch) => boolean> = {
      "the middle of a visit": (m) =>
        m.legs.length === 1 &&
        m.play.phase === "aiming" &&
        m.play.phaseMs > 200 &&
        m.play.turn === 0 &&
        m.play.darts.length === 2,
      "a dart in the air": (m) => m.legs.length === 2 && m.play.phase === "flight",
      "a leg just won": (m) => m.legs.length === 1 && m.play.phase === "visit-over",
      "between two legs": (m) => m.legs.length === 2 && phaseOf(m) === "leg-over",
    };
    for (const [name, at] of Object.entries(moments)) {
      const rng = createRngStream(`save ${name}`);
      const { match } = playOn(startCareerMatch(setup, rng), rng, at);
      expect(phaseOf(match), name).not.toBe("match-over");
      goesOn(match, rng);
    }
  });

  it("is refused when its parts don't fit", () => {
    const rng = createRngStream("bad");
    const { match } = playOn(startCareerMatch(SETUP, rng), rng, (m) => m.legs.length === 1);
    const good = snapshotMatch(match, rng);
    const [leg] = good.legs;
    if (leg === undefined) throw new Error("no leg");
    const other = (1 - leg.winner) as Side;
    expect(() => restoreMatch({ ...good, legs: [{ ...leg, winner: other }] })).toThrow("on show");
    expect(() => restoreMatch({ ...good, legs: [{ ...leg, starter: 1 }] })).toThrow(RangeError);
    expect(() => restoreMatch({ ...good, legs: [leg, leg, leg] })).toThrow(RangeError);
    const read = (change: object) => () => readMatchSnapshot({ ...good, ...change }, "match");
    expect(read({ version: 2 })).toThrow("match.version");
    expect(read({ score: 1 })).toThrow("match.score");
    expect(read({ heart: { phase: 0, level: 2, closing: 0 } })).toThrow("match.heart.level");
  });
});

describe("legs nobody plays", () => {
  const profile = { average: 80, checkoutRate: 0.35 };

  it("take a match to the leg that decides it, for the player to join", () => {
    const setup: MatchSetup = { ...SETUP, length: { legs: 4 } };
    let joined = 0;
    for (let i = 0; i < 12; i++) {
      const legs = simulateLegs(setup, profile, createRng(`x${i}`), [], fromTheDecider(setup));
      if (scoreAfter(setup, legs).winner !== null) {
        expect(() => start(setup, legs)).toThrow("over");
        continue;
      }
      joined++;
      const match = start(setup, legs);
      expect(viewOf(match)).toMatchObject({ legs: [3, 3], decidingLeg: true });
      expect(match.legs.every((l) => !l.played)).toBe(true);
    }
    expect(joined).toBeGreaterThan(0);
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
});
