import { describe, expect, it } from "vitest";
import { createRngStream } from "../../rng";
import { CAREER } from "../game";
import { playOn } from "../match/fixtures";
import { dartInHand, playConfig, startCareerMatch } from "../match/match";
import { restoreMatch, snapshotMatch } from "../match/save";
import { simulateLegs } from "../match/simulate";
import { statsOf } from "../match/tally";
import { evenAttributes } from "../player/attributes";
import { COUNTED_LEGS, MOST_PLAYED_LEGS, type PlayedLeg, strengthOf } from "../player/form";
import { DIFFICULTIES, DIFFICULTY_TABLE } from "../player/hand";
import { decodeCareer, encodeCareer } from "../save/save";
import { newPlayer, practised } from "../testing/careers";
import { careerManager } from "../testing/manager";
import type { Career } from "../types";

const manager = careerManager(CAREER);

function untilDue(): Career {
  let career = CAREER.create(newPlayer("an opponent"));
  while (career.world.due === null) career = manager.step(career);
  return career;
}

function never(): never {
  throw new Error("no match is at the board");
}

describe("the opponent", () => {
  it("is the same whether the match is played or simulated, on every difficulty", () => {
    const due = untilDue();
    const plain = CAREER.due(due)?.setup.opponent?.profile;
    if (plain === undefined) throw new Error("no match is due");
    const averages = DIFFICULTIES.map((difficulty) => {
      const career = CAREER.setOptions(due, { difficulty });
      const setup = CAREER.due(career)?.setup;
      const played = CAREER.takeOn(career, "play").match;
      if (setup === undefined || played === null) throw new Error("no match is due");
      // The career says how strong they are, and the match alone what the difficulty makes of it.
      expect(setup.opponent?.profile).toEqual(plain);
      const { match, rng } = restoreMatch(played.snapshot);
      expect(match.setup).toEqual(setup);
      const { opponents } = DIFFICULTY_TABLE[difficulty];
      const seat = playConfig(match).seats[1];
      expect(seat).toMatchObject({ kind: "ai", profile: { average: opponents * plain.average } });
      expect(playConfig(startCareerMatch(setup, rng)).seats).toEqual(playConfig(match).seats);
      // What is simulated throws like that, too.
      const long = { ...setup, length: { legs: 99, sets: 1 } };
      const legs = simulateLegs(long, plain, createRngStream("many legs"));
      return statsOf(legs.map((l) => l.tallies[1])).average;
    });
    const asTheyAre = averages[DIFFICULTIES.indexOf("professional")] ?? 0;
    DIFFICULTIES.forEach((difficulty, i) => {
      const { opponents } = DIFFICULTY_TABLE[difficulty];
      expect(Math.abs((averages[i] ?? 0) / asTheyAre - opponents), difficulty).toBeLessThan(0.05);
    });
  }, 30_000);
});

describe("another difficulty in the middle of a career", () => {
  // About skill 1 and skill 4.
  it.each([
    ["a weak", 0.6],
    ["a strong", 1],
  ])(
    "keeps what %s player has shown, and the next match goes by it",
    (_, share) => {
      const due = untilDue();
      const rated = (career: Career): number => CAREER.strength(career).average;
      for (const level of [60, 85]) {
        for (const from of DIFFICULTIES) {
          const begun = CAREER.setOptions(due, { difficulty: from });
          const shown = practised({ ...begun, attributes: evenAttributes(level) }, share);
          const leadOn = DIFFICULTIES.map((difficulty) => {
            const career = CAREER.setOptions(shown, { difficulty });
            expect(career.playedLegs).toEqual(shown.playedLegs);
            return rated(career) / rated({ ...career, playedLegs: [] });
          });
          // Against an average player with the same hand they are as good or as bad as before.
          const before = leadOn[DIFFICULTIES.indexOf(from)] ?? 0;
          leadOn.forEach((lead, i) => {
            const what = `${level}, ${from} to ${DIFFICULTIES[i]}`;
            expect(Math.abs(lead / before - 1), what).toBeLessThan(0.1);
          });
          for (const difficulty of DIFFICULTIES) {
            const career = CAREER.setOptions(shown, { difficulty });
            const after = CAREER.takeOn(career, "simulate");
            expect(after.matches).toHaveLength(career.matches.length + 1);
            const reloaded = decodeCareer(encodeCareer(career));
            expect(CAREER.takeOn(reloaded, "simulate")).toEqual(after);
          }
        }
      }
    },
    60_000,
  );
});

describe("the player's record", () => {
  it("never grows past what a save holds", () => {
    const due = untilDue();
    const whole = practised(due).playedLegs;
    const [leg] = whole;
    if (leg === undefined) throw new Error("nothing was played");
    const { tally } = leg;
    // Left after their first dart, as many as fit beside the whole ones.
    const one = { darts: 1, points: 20, firstDarts: 1, firstPoints: 20, doubles: 0, doublesHit: 0 };
    const left: PlayedLeg = { ...leg, tally: { ...tally, ...one, checkout: null }, leftAt: 481 };
    const kept = [
      ...whole,
      ...Array.from({ length: MOST_PLAYED_LEGS - whole.length }, () => ({ ...left })),
    ];
    let career = CAREER.takeOn({ ...due, playedLegs: kept }, "play");
    expect(decodeCareer(encodeCareer(career))).toEqual(career);
    const { match, rng } = restoreMatch(career.match?.snapshot ?? never());
    const thrown = playOn(match, rng, (m) => m.legs.length > 0);
    career = CAREER.keepMatch(career, snapshotMatch(thrown.match, rng));
    career = CAREER.takeOn(career, "simulate");
    expect(career.matches).toHaveLength(due.matches.length + 1);
    // The leg that was thrown is in, so something else had to go.
    expect(career.playedLegs).toHaveLength(MOST_PLAYED_LEGS);
    expect(career.playedLegs).not.toEqual(kept);
    expect(decodeCareer(encodeCareer(career))).toEqual(career);
  }, 30_000);

  it("isn't lost by leaving matches after one dart", () => {
    let left = 0;
    const leaving = careerManager(CAREER, {
      matches: () => "play",
      play(career) {
        if (career.match === null) return career;
        const { match, rng } = restoreMatch(career.match.snapshot);
        const thrown = playOn(match, rng, (m) => m.play.phase === "flight" && dartInHand(m) === 0);
        left++;
        const kept = CAREER.keepMatch(career, snapshotMatch(thrown.match, rng));
        return CAREER.takeOn(kept, "simulate");
      },
    });
    let career = practised(CAREER.create(newPlayer("leaves early")));
    const shown = career.playedLegs;
    while (left < COUNTED_LEGS) career = leaving.step(career);

    const legs = career.playedLegs;
    expect(legs.slice(0, COUNTED_LEGS)).toEqual(shown);
    const since = legs.slice(COUNTED_LEGS);
    expect(since).toHaveLength(COUNTED_LEGS);
    expect(since.every((l) => l.leftAt !== null && l.tally.darts === 1)).toBe(true);
    // Whoever throws better than an average player with their hand still does.
    const now = CAREER.playingAttributes(career);
    const before = strengthOf(now, shown).average;
    expect(Math.abs(strengthOf(now, legs).average / before - 1)).toBeLessThan(0.05);
    expect(before).toBeGreaterThan(1.1 * strengthOf(now).average);
  }, 60_000);
});
