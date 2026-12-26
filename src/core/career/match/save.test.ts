import { describe, expect, it } from "vitest";
import { createRng, createRngStream } from "../../rng";
import { NewerSaveError } from "../../save-file";
import { playOn, SETUP } from "./fixtures";
import { assertLength, mostLegsOf } from "./format";
import { type CareerMatch, type LegRecord, phaseOf, scoreAfter, startCareerMatch } from "./match";
import { type MatchSnapshot, readMatchSnapshot, restoreMatch, snapshotMatch } from "./save";
import { legStarter, legsWon, type Side, winLeg } from "./score";
import type { MatchSetup } from "./setup";
import type { LegTally } from "./tally";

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
    expect(read({ version: 0 })).toThrow("match.version");
    expect(read({ score: 1 })).toThrow("match.score");
    expect(read({ heart: { phase: 0, level: 2, closing: 0 } })).toThrow("match.heart.level");
  });

  /** A match saved with its first leg just won and on show. */
  const saved = (): { snapshot: MatchSnapshot; leg: LegRecord } => {
    const rng = createRngStream("shown");
    const { match } = playOn(startCareerMatch(SETUP, rng), rng, (m) => m.legs.length === 1);
    const snapshot = snapshotMatch(match, rng);
    return { snapshot, leg: snapshot.legs[0] as LegRecord };
  };

  it("is refused when the wrong player starts, or when it is over", () => {
    const rng = createRngStream("starts");
    const fresh = snapshotMatch(startCareerMatch(SETUP, rng), rng);
    // Nobody has thrown yet, so the leg itself is fine whoever starts it.
    const theirs = snapshotMatch(startCareerMatch({ ...SETUP, firstStarter: 1 }, rng), rng);
    expect(() => restoreMatch({ ...fresh, play: theirs.play })).toThrow("doesn't start this leg");
    const { leg } = saved();
    // Won in two legs, and still a leg in play.
    const second = { ...leg, starter: 1 as const };
    expect(() => restoreMatch({ ...fresh, legs: [leg, second] })).toThrow("over already");
  });

  it("is refused with a RangeError when more was thrown after the leg was won", () => {
    const { snapshot } = saved();
    const { play } = snapshot;
    const more = { ...play, actions: [...play.actions, ...play.actions.slice(0, 1)] };
    expect(() => restoreMatch({ ...snapshot, play: more })).toThrow(RangeError);
  });

  it("is refused with statistics nobody threw", () => {
    const { snapshot, leg } = saved();
    const winner = leg.tallies[leg.winner];
    const loser = leg.tallies[1 - leg.winner] as LegTally;
    const withTally = (change: Partial<LegTally>, of = winner): MatchSnapshot => {
      const tallies = leg.tallies.map((t) => (t === of ? { ...t, ...change } : t));
      return { ...snapshot, legs: [{ ...leg, tallies: [tallies[0], tallies[1]] as never }] };
    };
    const load = (s: MatchSnapshot) => () =>
      restoreMatch(readMatchSnapshot(JSON.parse(JSON.stringify(s)), "match"));
    expect(load(withTally({}))).not.toThrow();
    expect(load(withTally({ darts: 1, points: 1_000_000 }))).toThrow(RangeError);
    // Possible in some leg, but not in the one on show, nor in one that was won.
    expect(load(withTally({ darts: winner.darts + 1 }))).toThrow("other darts");
    expect(load(withTally({ points: loser.points + 1 }, loser))).toThrow("other darts");
    const checkout = winner.checkout === 40 ? 38 : 40;
    expect(load(withTally({ checkout }))).toThrow("other darts");
    expect(load(withTally({ points: winner.points - 1 }))).toThrow("wasn't won");
    expect(load({ ...snapshot, legs: [{ ...leg, thrown: leg.tallies[0] }] })).toThrow(RangeError);
    // Another way of counting the same darts is no reason to lose a match.
    expect(load(withTally({ doubles: winner.doubles + 1, s100: 0 }))).not.toThrow();
  });

  it("is refused when somebody who isn't there has won a leg", () => {
    const rng = createRngStream("alone");
    const alone = { ...SETUP, opponent: null, length: { legs: 3 } };
    const { match } = playOn(startCareerMatch(alone, rng), rng, (m) => m.legs.length === 2);
    const snapshot = snapshotMatch(match, rng);
    expect(() => restoreMatch(snapshot)).not.toThrow();
    const [first, second] = snapshot.legs;
    if (first === undefined || second === undefined) throw new Error("no legs");
    const forged = { ...first, winner: 1 as const, tallies: [...first.tallies].reverse() as never };
    expect(() => restoreMatch({ ...snapshot, legs: [forged, second] })).toThrow("isn't there");
  });

  it("holds the longest match there can be", () => {
    const { leg } = saved();
    const [a, b] = leg.tallies;
    const tallies = (winner: Side) =>
      winner === leg.winner ? ([a, b] as const) : ([b, a] as const);
    // First to 6 sets of 45 legs, and 5 more: every set goes to its last leg.
    const length = { legs: 45, sets: 6, clear: 5 };
    const setup = { ...SETUP, length };
    const legs: LegRecord[] = [];
    let score = scoreAfter(setup, legs);
    while (score.winner === null) {
      const [own, theirs] = legsWon(score);
      const winner = (own > theirs ? 1 : own < theirs ? 0 : score.sets.length % 2) as Side;
      const set = score.sets.length - 1;
      const starter = legStarter(score);
      legs.push({ ...leg, set, starter, winner, tallies: tallies(winner), played: false });
      score = winLeg(length, score, winner);
    }
    expect(legs).toHaveLength(mostLegsOf(length));
    expect(legs.length).toBeGreaterThan(980);
    const rng = createRngStream("long");
    const match = startCareerMatch(setup, rng, legs.slice(0, -1));
    const file = JSON.parse(JSON.stringify(snapshotMatch(match, rng)));
    expect(restoreMatch(readMatchSnapshot(file, "match")).match.legs).toHaveLength(legs.length - 1);
    for (const long of [
      { legs: 45, sets: 7 },
      { legs: 99, sets: 99 },
    ]) {
      expect(() => startCareerMatch({ ...SETUP, length: long }, rng)).toThrow(RangeError);
      expect(() => assertLength(long)).toThrow(RangeError);
    }
  });

  it("is told from a damaged one when it comes from a newer game, whatever is in it", () => {
    const { snapshot } = saved();
    const newer = { ...snapshot, version: 3, walkOn: "loud" };
    expect(() => readMatchSnapshot(newer, "match")).toThrow(NewerSaveError);
  });

  it("has a version of its own once a throw at the bull has settled the start", () => {
    const rng = createRngStream("settled");
    const match = startCareerMatch(SETUP, rng);
    const [plain, settled] = [snapshotMatch(match, rng), snapshotMatch(match, rng, true)];
    expect(plain).toMatchObject({ version: 1 });
    expect(plain).not.toHaveProperty("settled");
    // So a game that doesn't know the mark says it is newer, and leaves it alone.
    expect(settled).toMatchObject({ version: 2, settled: true });
    for (const s of [plain, settled]) expect(readMatchSnapshot(s, "match")).toEqual(s);
    // As the first builds with the mark wrote it.
    expect(readMatchSnapshot({ ...settled, version: 1 }, "match")).toEqual(settled);
    for (const wrong of [false, null, 1, "yes"]) {
      const read = () => readMatchSnapshot({ ...settled, settled: wrong }, "match");
      expect(read).toThrow("match.settled");
    }
    expect(() => readMatchSnapshot({ ...plain, version: 2 }, "match")).toThrow("match.settled");
    expect(() => readMatchSnapshot({ ...plain, version: 0 }, "match")).toThrow("match.version");
  });

  it("can be made of every match that starts, and leaves out what it doesn't know", () => {
    const { opponent } = SETUP;
    if (opponent === null) throw new Error("no opponent");
    const starts = (setup: Partial<MatchSetup>) => () =>
      startCareerMatch({ ...SETUP, ...setup }, createRng("limits"));
    expect(starts({ stage: { ...SETUP.stage, crowd: 1.2 } })).toThrow("setup.stage.crowd");
    expect(
      starts({ opponent: { ...opponent, profile: { average: 176, checkoutRate: 0.3 } } }),
    ).toThrow("setup.opponent.profile.average");
    expect(starts({ opponent: { ...opponent, nerve: 101 } })).toThrow("setup.opponent.nerve");
    expect(starts({ opponent: null, firstStarter: 1 })).toThrow("throws first");

    const person = { ...opponent, id: "p12" };
    const rng = createRngStream("person");
    const match = startCareerMatch({ ...SETUP, opponent: person }, rng);
    const loaded = readMatchSnapshot(
      JSON.parse(JSON.stringify(snapshotMatch(match, rng))),
      "match",
    );
    expect(restoreMatch(loaded).match.setup.opponent).toEqual(opponent);
  });
});
