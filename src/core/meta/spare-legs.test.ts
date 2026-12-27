import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import type { NewRun, RunState } from "../run/run";
import type { LegRecord } from "../run/tally";
import { legLost, legWon, runWith } from "./fixtures";
import { continuesProfile } from "./merge";
import {
  countLeft,
  countRun,
  NEW_PROFILE,
  type Profile,
  readProfile,
  withLegInPlay,
} from "./profile";
import { decodeProfile, encodeProfile } from "./profile-save";

/** What the profile makes of legs that were lost and played again, and of two copies of such a run. */

const count = (profile: Profile, run: RunState): Profile => countRun(profile, run, GAME_CONTENT);

/** A run on Tuesday Night, which has two spare legs. */
const tuesday = (results: readonly LegRecord[], start: NewRun = {}): RunState =>
  runWith(results, { tier: "tuesday", ...start });

const W = legWon();
/** A leg lost with a spare left pays nothing (`finishLeg`). */
const L = legLost({ gold: 0, basePay: 0 });

/** The counts that say how the legs and the runs went. */
const told = ({ totals }: Profile) => {
  const { runs, runsWon, runsLost, legsWon, legsLost, darts } = totals;
  return { runs, runsWon, runsLost, legsWon, legsLost, darts };
};

describe("counting legs played again", () => {
  it("counts each time a leg was lost, and the win, but no lost run", () => {
    const run = tuesday([W, L, L, W]);
    expect(run.status).toBe("playing");
    const profile = count(NEW_PROFILE, run);
    expect(told(profile)).toEqual({
      runs: 1,
      runsWon: 0,
      runsLost: 0,
      legsWon: 2,
      legsLost: 2,
      darts: 15 + 18 + 18 + 15,
    });
    expect(profile.opponents).toEqual({ regular: { won: 2, lost: 2 } });
    expect(profile.bests.run).toBe(2);
    // Only what the player kept: two won legs.
    expect(profile.totals.gold).toBe(120);
    expect(profile.counted.runs).toEqual([
      { run: 1, id: "1 profile", legs: 2, over: null, lostOn: null, left: null, losses: [] },
    ]);
  });

  it("comes to the same however often and in whatever pieces it is counted", () => {
    const legs = [L, W, L, W, W, L];
    const whole = count(NEW_PROFILE, tuesday(legs));
    let pieces = NEW_PROFILE;
    for (let n = 0; n <= legs.length; n++) {
      const run = tuesday(legs.slice(0, n));
      pieces = count(count(pieces, run), run);
      expect(decodeProfile(encodeProfile(pieces))).toEqual(pieces);
    }
    expect(pieces).toEqual(whole);
    expect(told(whole)).toMatchObject({ runsLost: 1, legsWon: 3, legsLost: 3 });
    expect(whole.counted.runs[0]).toMatchObject({ legs: 3, over: "lost", lostOn: 3 });
  });

  it("counts a run won with a spare leg used as a win, on its tier", () => {
    const all = PLACEHOLDER_LADDER.legs.map(() => W);
    const won = count(NEW_PROFILE, tuesday([L, ...all]));
    expect(told(won)).toMatchObject({ runsWon: 1, runsLost: 0, legsWon: 13, legsLost: 1 });
    expect(won.tiers).toEqual({ tuesday: { won: 1, lost: 0 } });
    expect(won.bests.run).toBe(13);
  });

  it("goes on counting a leg that was lost once, whatever of it was counted", () => {
    const run = tuesday([W, L]);
    const one = count(NEW_PROFILE, run);
    expect(one.counted.runs[0]).toMatchObject({
      legs: 1,
      losses: ["regular"],
      left: { darts: 18 },
    });
    // Six darts into the leg played again.
    const six = legLost({ gold: 6, basePay: 6, tons: 0 });
    const inPlay = { ...six, darts: 6, scored: 80 };
    expect(withLegInPlay(one, run, inPlay).totals).toMatchObject({
      darts: 15 + 18 + 6,
      legsLost: 1,
    });
    const left = countLeft(one, run, inPlay);
    expect(left.totals.darts).toBe(15 + 18 + 6);
    expect(countLeft(left, run, inPlay)).toEqual(left);
    expect(count(left, run)).toEqual(left);
    // Should it come back, only the rest of the leg is new.
    const won = count(left, tuesday([W, L, W]));
    expect(told(won)).toMatchObject({ legsWon: 2, legsLost: 1, darts: 15 + 18 + 15 });
  });

  it("counts no gold of a leg left with a spare left, since losing it would pay nothing", () => {
    const at = legLost({ gold: 50, basePay: 40 });
    const gold = ({ totals }: Profile) => [totals.gold, totals.basePay];
    const start = tuesday([W]);
    const before = count(NEW_PROFILE, start);
    const left = countLeft(before, start, at);
    expect(left.totals.darts).toBe(15 + 18);
    expect(gold(left)).toEqual(gold(before));
    // It comes back and is lost: the same as if it had never been left.
    const lost = tuesday([W, L]);
    expect(count(left, lost)).toEqual(count(before, lost));
    // With one spare left it is the same as with two.
    const one = tuesday([W, L]);
    const counted = count(NEW_PROFILE, one);
    expect(gold(countLeft(counted, one, at))).toEqual(gold(counted));
    // The last go of all pays what it earned, lost or won, and so it does when it is left.
    const last = tuesday([W, L, L]);
    const over = countLeft(count(NEW_PROFILE, last), last, at);
    expect(over.totals.gold - before.totals.gold).toBe(50);
    expect(over.totals.basePay - before.totals.basePay).toBe(40);
  });

  it("remembers the tier and the hints of the last run started, and the runs of each tier", () => {
    const first = count(NEW_PROFILE, runWith([legLost()], { tier: "saturday", hints: false }));
    expect(first).toMatchObject({ tier: "saturday", hints: false });
    expect(first.tiers).toEqual({ saturday: { won: 0, lost: 1 } });
    const next = count(first, runWith([], { number: 2, tier: "thursday" }));
    expect(next).toMatchObject({ tier: "thursday", hints: true, tiers: first.tiers });
    // The run before, counted once more, isn't the last one started.
    const old = runWith([legLost()], { tier: "saturday", hints: false });
    expect(count(next, old)).toEqual(next);
  });

  it("takes the best run score with the run's factors", () => {
    const run = { ...runWith([W], { tier: "saturday", hints: false }), score: 1000 };
    expect(count(NEW_PROFILE, run).bests.score).toBe(3125);
  });
});

describe("two copies of one run with a leg played again", () => {
  it("counts the leg once, whichever copy is played on and in whatever order", () => {
    const copies = [
      [W],
      [W, L],
      [W, W],
      [W, L, W],
      [W, L, L],
      [W, L, L, W],
      [W, L, L, L],
      [W, W, W],
    ].map((legs) => tuesday(legs));
    for (const a of copies) {
      for (const b of copies) {
        for (const c of copies) {
          const what = [a, b, c]
            .map((r) => r.results.map((l) => (l.won ? "W" : "L")).join(""))
            .join();
          const profile = [a, b, c].reduce(count, NEW_PROFILE);
          const { runs, runsLost, legsWon, legsLost, darts } = profile.totals;
          expect(runs, what).toBe(1);
          // What was won stays won, and no leg is won twice.
          const won = [a, b, c].map((r) => r.results.filter((l) => l.won).length);
          expect(legsWon, what).toBe(Math.max(...won));
          // Never more losses than one copy had.
          const lost = [a, b, c].map((r) => r.results.filter((l) => !l.won).length);
          expect(legsLost, what).toBeLessThanOrEqual(Math.max(...lost));
          expect(runsLost, what).toBeLessThanOrEqual(1);
          expect(profile.opponents.regular, what).toEqual({ won: legsWon, lost: legsLost });
          // Never fewer darts than one copy threw in legs it is known by, nor more than all of them.
          const thrown = [a, b, c].map((r) => r.results.reduce((n, l) => n + l.darts, 0));
          expect(darts, what).toBeLessThanOrEqual(thrown.reduce((n, d) => n + d, 0));
          expect(darts, what).toBeGreaterThanOrEqual(thrown[0] ?? 0);
          // Counting any of them again changes nothing more than the first time did.
          expect(count(profile, c), what).toEqual(profile);
          expect(readProfile(JSON.parse(JSON.stringify(profile)), "profile"), what).toEqual(
            profile,
          );
        }
      }
    }
  });

  it("takes back a loss the other copy never had once that wins the leg", () => {
    const lost = count(NEW_PROFILE, tuesday([W, L]));
    expect(told(lost)).toMatchObject({ legsLost: 1 });
    // The older copy is in the leg, for the first time: nothing is decided yet.
    expect(count(lost, tuesday([W]))).toEqual(lost);
    const won = count(lost, tuesday([W, W]));
    // The darts stay the most that were thrown in the leg either way.
    expect(told(won)).toMatchObject({ legsWon: 2, legsLost: 0, darts: 15 + 18 });
    expect(won.opponents).toEqual({ regular: { won: 2, lost: 0 } });
    expect(continuesProfile(lost, won)).toBe(true);
    // And the copy that lost it, played on, changes no leg that was won.
    const both = count(won, tuesday([W, L, W, W]));
    expect(told(both)).toMatchObject({ legsWon: 3, legsLost: 0 });
  });

  it("takes back a lost run once its last leg is won in the other copy, with that one's losses", () => {
    const lost = count(NEW_PROFILE, tuesday([W, L, L, L]));
    expect(told(lost)).toMatchObject({ runsLost: 1, legsLost: 3 });
    expect(lost.tiers).toEqual({ tuesday: { won: 0, lost: 1 } });
    // Losing it again on the way changes nothing.
    expect(count(lost, tuesday([W, L]))).toEqual(lost);
    const won = count(lost, tuesday([W, L, W]));
    expect(told(won)).toMatchObject({ runsLost: 0, legsWon: 2, legsLost: 1 });
    expect(won.tiers).toEqual({ tuesday: { won: 0, lost: 0 } });
    expect(won.counted.runs[0]).toMatchObject({ legs: 2, over: null, lostOn: null, losses: [] });
  });

  it("takes a loss back from whoever it was to, when the copies picked different cards", () => {
    const rival = legLost({ opponent: "net-mender", risk: "riskier", gold: 0, basePay: 0 });
    const lost = count(NEW_PROFILE, tuesday([W, rival]));
    expect(lost.opponents["net-mender"]).toEqual({ won: 0, lost: 1 });
    const other = legLost({ opponent: "deckhand", risk: "safer", gold: 0, basePay: 0 });
    const won = count(lost, tuesday([W, other, legWon({}, { opponent: "deckhand" })]));
    expect(won.opponents).toEqual({
      regular: { won: 1, lost: 0 },
      "net-mender": { won: 0, lost: 0 },
      deckhand: { won: 1, lost: 1 },
    });
    expect(won.totals.legsLost).toBe(1);
  });

  it("knows on which leg a run was lost that had been further, and takes it back there", () => {
    const far = count(NEW_PROFILE, tuesday([W, W, W, W]));
    const lost = count(far, tuesday([W, L, L, L]));
    expect(told(lost)).toMatchObject({ runsLost: 1, legsWon: 4, legsLost: 0 });
    expect(lost.counted.runs[0]).toMatchObject({ legs: 4, over: "lost", lostOn: 1 });
    const back = count(lost, tuesday([W, W, W, W, W]));
    expect(told(back)).toMatchObject({ runsLost: 0, legsWon: 5 });
  });
});
