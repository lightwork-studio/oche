import { describe, expect, it } from "vitest";
import type { RngStream } from "../../rng";
import { evenAttributes, STARTING_ATTRIBUTES } from "../player/attributes";
import { FRESH } from "../player/hand";
import { type DrillPlayer, hopeless, playDrill, STEP_MS, steady } from "../testing/drilling";
import { DRILLS, type DrillKind } from "../types";
import { DRILL_LENGTH } from "./count";
import {
  boardDone,
  countOf,
  type Drill,
  goesOn,
  pressureOn,
  restoreDrill,
  resultOfDrill,
  snapshotDrill,
  startDrill,
  stepDrill,
} from "./drill";
import { DRILL_GOALS, GOAL_HANDS, goalFor, qualityOf } from "./goals";

const partner = { name: "Pat Ner", profile: { average: 45, checkoutRate: 0.15 }, nerve: 50 };
const open = (kind: DrillKind, seed = "drill"): { drill: Drill; rng: RngStream } =>
  startDrill({
    kind,
    seed,
    attributes: evenAttributes(60),
    shape: FRESH,
    ...(kind === "practice-match" ? { partner } : {}),
  });

/** Off the bull and back, so that a breath isn't held in it all the time. */
const wandering: DrillPlayer = (drill) => {
  const hands = steady(drill);
  const { timeMs } = drill.match.play;
  return { ...hands, throw: timeMs > 700, swayLeft: 1, breathe: timeMs % 900 > 200 };
};

describe("every drill", () => {
  it.each(DRILLS)("%s: is over in the end, with a result", (kind) => {
    const { drill, rng } = open(kind);
    expect(() => resultOfDrill(drill)).toThrow("isn't over");
    const good = playDrill(drill, rng);
    const bad = playDrill(open(kind).drill, open(kind).rng, hopeless);
    expect(resultOfDrill(good).quality).toBeGreaterThan(resultOfDrill(bad).quality);
    expect(resultOfDrill(bad).quality).toBe(0);
    // Nothing more happens to it.
    expect(stepDrill(good, steady(good), 5000, rng)).toEqual({ drill: good, events: [] });
  });

  it.each(DRILLS)("%s: goes on to the dart wherever it is saved, chance included", (kind) => {
    const whole = open(kind);
    const end = playDrill(whole.drill, whole.rng, wandering);
    let { drill, rng } = open(kind);
    // Saved, written, read and picked up again at some 100 odd moments, in the air and between boards too.
    for (let i = 0; !countOf(drill).over; i++) {
      drill = playDrill(drill, rng, wandering, (_, n) => n >= 37 + (i % 11));
      if (countOf(drill).over) break;
      const kept = JSON.parse(JSON.stringify(snapshotDrill(drill, rng)));
      const done = kind !== "practice-match" && boardDone(drill);
      const back = restoreDrill({ drill: kind, seed: "drill", ...kept });
      expect(countOf(back.drill)).toEqual(countOf(drill));
      if (!done) ({ drill, rng } = back);
      else while (boardDone(drill)) ({ drill } = stepDrill(drill, wandering(drill), STEP_MS, rng));
    }
    expect(resultOfDrill(drill)).toEqual(resultOfDrill(end));
    expect(drill.notes).toEqual(end.notes);
  });

  it("asks for the same with the same seed, and for something else in another week", () => {
    const asked = (seed: string) => {
      const { drill, rng } = open("pressure", seed);
      return playDrill(drill, rng).notes;
    };
    expect(asked("a")).toEqual(asked("a"));
    expect(asked("a")).not.toEqual(asked("b"));
  });
});

describe("one board after the other", () => {
  it("shows the darts for a moment, and goes on at once when asked", () => {
    const { drill, rng } = open("clock");
    const shown = playDrill(drill, rng, steady, boardDone);
    const next = stepDrill(shown, { ...steady(shown), next: true }, STEP_MS, rng);
    expect(next.events).toEqual([{ type: "cleared" }]);
    expect(next.drill.notes).toHaveLength(3);
    expect(next.drill.match.play.darts).toEqual([]);
    const waits = stepDrill(shown, steady(shown), STEP_MS, rng);
    expect(waits.drill.match.play.darts).toHaveLength(3);
  });

  it("goes for one more after a finished 121, and for the same again after three visits", () => {
    const { drill, rng } = open("one-two-one");
    const second = playDrill(drill, rng, steady, (d) => d.notes.length === 1);
    expect(second.notes[0]).toBeGreaterThan(0);
    expect(second.match.setup.startScore).toBe(122);
    const missed = playDrill(drill, open("one-two-one").rng, hopeless, (d) => d.notes.length === 1);
    expect(missed.notes).toEqual([0]);
    expect(missed.match.setup.startScore).toBe(121);
  });

  it("lets the dart go by itself when the breath is out, and not before", () => {
    const { drill, rng } = open("long-breath");
    const budget = drill.match.play.thrower.breath.leftMs;
    // No breath, no dart, whatever is pressed.
    const waits = playDrill(
      drill,
      rng,
      (d) => ({ ...steady(d), breathe: false }),
      (_, n) => n > 200,
    );
    expect(waits.match.play.phase).toBe("aiming");
    const thrown = playDrill(waits, rng, steady, (d) => d.match.play.darts.length > 0);
    expect(thrown.match.play.thrower.breath.leftMs).toBe(0);
    // All of it in the bull counts twice.
    expect(thrown.held).toBeCloseTo(2 * budget, 0);
    const { score } = countOf(thrown);
    expect(score).toBe(Math.floor((2 * budget) / 100));
  });

  it("puts more pressure on every dart of Pressure Practice, and none on any other drill", () => {
    const { drill, rng } = open("pressure");
    const levels: number[] = [];
    playDrill(drill, rng, steady, (d) => {
      const now = pressureOn(d);
      if (now !== levels.at(-1)) levels.push(now);
      return false;
    });
    expect(levels).toHaveLength(DRILL_LENGTH.pressureDarts);
    expect([...levels].sort((a, b) => a - b)).toEqual(levels);
    for (const kind of DRILLS) {
      if (kind !== "pressure") expect(pressureOn(open(kind).drill)).toBe(0);
    }
  });

  it("tightens the hand at a double as a leg does", () => {
    const closing = (kind: DrillKind): number => {
      const { drill, rng } = open(kind);
      const still: DrillPlayer = () => ({ aim: null, breathe: false, throw: false });
      return playDrill(drill, rng, still, (_, n) => n > 120).match.heart.closing;
    };
    expect(closing("doubles-ladder")).toBeGreaterThan(0.9);
    expect(closing("pressure")).toBeGreaterThan(0.9);
    expect(closing("clock")).toBe(0);
  });
});

describe("a kept drill", () => {
  const halfway = (kind: DrillKind) => {
    const { drill, rng } = open(kind);
    const now = playDrill(drill, rng, wandering, (_, n) => n > 700);
    return { drill: kind, seed: "drill", ...snapshotDrill(now, rng) };
  };

  it("is refused when it can't have been played", () => {
    const clock = halfway("clock");
    const { board } = clock;
    const refused = [
      { ...clock, notes: [1, 2] },
      { ...clock, notes: [1, 2, 63] },
      { ...clock, notes: [1, 2, 0.5] },
      { ...clock, notes: Array(45).fill(1) },
      { ...clock, seed: "another" },
      { ...clock, board: { ...board, setup: { ...board.setup, startScore: 121 } } },
      { ...clock, board: { ...board, setup: { ...board.setup, opponent: partner } } },
      { ...clock, drill: "practice-match" as const },
      { ...halfway("practice-match"), notes: [1, 2, 3] },
      { ...halfway("one-two-one"), notes: [10] },
      { ...halfway("one-two-one"), notes: [9, 9, 9, 9] },
      { ...halfway("long-breath"), notes: [-1] },
      { ...halfway("long-breath"), notes: [1e9] },
    ];
    for (const at of refused)
      expect(() => restoreDrill(at), JSON.stringify(at.notes)).toThrow(RangeError);
    expect(() => restoreDrill(clock)).not.toThrow();
  });

  it("only ever goes on from what was kept before", () => {
    for (const kind of DRILLS) {
      const { drill, rng } = open(kind);
      const start = snapshotDrill(drill, rng);
      const later = snapshotDrill(
        playDrill(drill, rng, wandering, (_, n) => n > 250),
        rng,
      );
      expect(goesOn(start, later, kind), kind).toBe(true);
      expect(goesOn(later, later, kind), kind).toBe(true);
      expect(goesOn(later, start, kind), kind).toBe(false);
      if (kind === "practice-match") continue;
      // What a finished board brought stays as it was.
      const [first = 0, ...rest] = later.notes;
      expect(goesOn(later, { ...later, notes: [first + 1, ...rest, 0] }, kind), kind).toBe(false);
    }
  });
});

describe("the goals", () => {
  it("never ask a better hand for less, and stay within what can be scored", () => {
    const better = (kind: DrillKind, a: number, b: number): boolean =>
      kind === "clock" ? a < b : a > b;
    for (const kind of DRILLS) {
      const [start, middle, best] = DRILL_GOALS[kind];
      for (const { par, full } of [start, middle, best]) {
        expect(better(kind, full, par), kind).toBe(true);
        expect(qualityOf(kind, par, evenAttributes(0))).toBeLessThanOrEqual(1);
      }
      for (const [hand, next] of [
        [start, middle],
        [middle, best],
      ] as const) {
        expect(better(kind, hand.par, next.par) || better(kind, hand.full, next.full), kind).toBe(
          false,
        );
      }
      expect(goalFor(kind, STARTING_ATTRIBUTES)).toEqual(start);
      expect(goalFor(kind, evenAttributes(GOAL_HANDS[1]))).toEqual(middle);
      expect(goalFor(kind, evenAttributes(99))).toEqual(best);
      expect(qualityOf(kind, start.full, STARTING_ATTRIBUTES)).toBe(1);
      expect(qualityOf(kind, start.par, STARTING_ATTRIBUTES)).toBe(0);
    }
    expect(DRILL_GOALS.clock[2].full).toBeGreaterThanOrEqual(20);
    expect(DRILL_GOALS["one-two-one"][2].full).toBeLessThanOrEqual(121 + DRILL_LENGTH.goes);
  });
});
