import { describe, expect, it } from "vitest";
import type { CareerEvent } from "../core/career/match/match";
import type { Visit } from "../core/match/match";
import type { PlayEvent } from "../core/play/play";
import { careerCues, HEART_FROM, heartShown } from "./career-cues";
import { type Cues, NO_CUES } from "./juice";

const HALL = { crowd: 1, bull: false, heart: 0 };

function ended(visit: Partial<Visit>): readonly PlayEvent[] {
  const whole: Visit = {
    player: 0,
    scoreBefore: 501,
    dartsAllowed: 3,
    darts: [],
    scoreAfter: 501,
    scored: 0,
    bust: null,
    checkout: false,
    ...visit,
  };
  const match = [{ type: "visitEnded", leg: 0, visit: whole }] as const;
  return [{ type: "timedOut", player: whole.player, misses: 3, match, rewards: [] }];
}

const called = (
  visit: Partial<Visit>,
  match: readonly CareerEvent[] = [],
  cues: Cues = NO_CUES,
): Cues => careerCues(cues, ended(visit), match, HALL);

describe("the caller", () => {
  it("calls every visit, and what a last dart has won", () => {
    expect(called({ scored: 45 }).callout?.text).toBe("FORTY-FIVE");
    expect(called({ scored: 0 }).callout?.text).toBe("NO SCORE");
    expect(called({ scored: 180 }).callout).toMatchObject({ tone: "maximum", you: true });
    expect(called({ bust: "one-left", player: 1 }).callout).toMatchObject({
      text: "BUST",
      you: false,
    });
    const won = { checkout: true, scored: 40 };
    const set: CareerEvent = { type: "setWon", set: 0, winner: 0 };
    const score = { firstStarter: 0, sets: [[0, 1]], setsWon: [0, 1], winner: 0 } as const;
    const end: CareerEvent = { type: "matchWon", winner: 0, score };
    expect(called(won).callout?.text).toBe("GAME SHOT");
    expect(called(won, [set]).callout?.text).toBe("GAME SHOT AND THE SET");
    expect(called(won, [set, end]).callout?.text).toBe("GAME SHOT AND THE MATCH");
  });

  it("says nothing about a single dart, or at the throw for the start", () => {
    const treble: Cues = {
      ...NO_CUES,
      callout: { text: "TREBLE 20", tone: "treble", you: true },
      hitStopMs: 50,
    };
    expect(careerCues(treble, [], [], HALL)).toMatchObject({ callout: null, hitStopMs: 0 });
    const bull = careerCues(NO_CUES, ended({ scored: 50 }), [], { ...HALL, bull: true });
    expect(bull.callout).toBeNull();
    expect(bull.crowd).toBeNull();
  });
});

describe("the house", () => {
  it("claps for a hundred and more, louder the fuller it is", () => {
    const size = (scored: number, crowd: number): number =>
      careerCues(NO_CUES, ended({ scored }), [], { ...HALL, crowd }).crowd?.size ?? 0;
    expect(size(99, 1)).toBe(0);
    expect(size(100, 1)).toBeGreaterThan(size(100, 0));
    expect(size(140, 1)).toBeGreaterThan(size(100, 1));
  });
});

describe("the heart", () => {
  it("is nothing at rest, and sounds as hard as it goes", () => {
    expect(heartShown(HEART_FROM)).toBe(0);
    expect(heartShown(0.45)).toBeGreaterThan(0);
    expect(heartShown(1)).toBe(1);
    expect(careerCues(NO_CUES, [], [], HALL).sounds).toEqual([]);
    expect(careerCues(NO_CUES, [], [], { ...HALL, heart: 0.6 }).sounds).toEqual([
      { name: "heartbeat", level: 0.6 },
    ]);
  });
});
