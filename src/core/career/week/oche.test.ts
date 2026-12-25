import { describe, expect, it } from "vitest";
import { createRngStream } from "../../rng";
import { CAREER } from "../game";
import { playOn } from "../match/fixtures";
import { dartInHand, playConfig, startCareerMatch } from "../match/match";
import { restoreMatch, snapshotMatch } from "../match/save";
import { simulateLegs } from "../match/simulate";
import { statsOf } from "../match/tally";
import { COUNTED_LEGS, strengthOf } from "../player/form";
import { DIFFICULTIES, DIFFICULTY_TABLE } from "../player/hand";
import { newPlayer, practised } from "../testing/careers";
import { careerManager } from "../testing/manager";
import type { Career } from "../types";

const manager = careerManager(CAREER);

function untilDue(): Career {
  let career = CAREER.create(newPlayer("an opponent"));
  while (career.world.due === null) career = manager.step(career);
  return career;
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

describe("the player's record", () => {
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
