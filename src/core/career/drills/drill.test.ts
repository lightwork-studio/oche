import { describe, expect, it } from "vitest";
import { currentLeg } from "../../match/match";
import { createRng, type RngStream } from "../../rng";
import { ATTRIBUTES, attributesOf, evenAttributes } from "../player/attributes";
import { DIFFICULTIES, FRESH, type Shape } from "../player/hand";
import {
  type DrillPlayer,
  hopeless,
  playDrill,
  pointAt,
  STEP_MS,
  steady,
} from "../testing/drilling";
import { DRILLS, type DrillKind } from "../types";
import { DRILL_LENGTH, FIRST_FINISH, LADDER } from "./count";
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
import { DRILL_ASKS, DRILL_GOALS, GOAL_LEVELS, goalFor, mostHeld, qualityOf } from "./goals";

const partner = { name: "Pat Ner", profile: { average: 45, checkoutRate: 0.15 }, nerve: 50 };
const open = (
  kind: DrillKind,
  seed = "drill",
  attributes = evenAttributes(60),
): { drill: Drill; rng: RngStream } =>
  startDrill({
    kind,
    seed,
    attributes,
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

  it.each(DRILLS.filter((k) => k !== "practice-match"))(
    "%s: comes out the same when it is left during a look at finished darts",
    (kind) => {
      const swaying: DrillPlayer = (drill) => {
        const { timeMs } = drill.match.play;
        return { aim: pointAt(drill), breathe: timeMs % 900 > 200, throw: timeMs > 500 };
      };
      const whole = open(kind);
      const end = playDrill(whole.drill, whole.rng, swaying);
      let { drill, rng } = open(kind);
      // Each look is left at another moment of it, up to the last.
      for (let look = 0; !countOf(drill).over; look++) {
        const since = drill.notes.length;
        drill = playDrill(
          drill,
          rng,
          swaying,
          (d) => boardDone(d) && d.match.play.phaseMs >= (look * 230) % 850,
        );
        if (countOf(drill).over) break;
        expect(boardDone(drill)).toBe(true);
        const kept = JSON.parse(JSON.stringify(snapshotDrill(drill, rng)));
        ({ drill, rng } = restoreDrill({ drill: kind, seed: "drill", ...kept }));
        expect(drill.notes.length).toBeGreaterThan(since);
      }
      expect(drill.notes).toEqual(end.notes);
      expect(resultOfDrill(drill)).toEqual(resultOfDrill(end));
      expect(drill.match.heart).toEqual(end.match.heart);
    },
  );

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

  it("counts a breath held in the ring round the bull half as much", () => {
    const { drill, rng } = open("long-breath");
    const budget = drill.match.play.thrower.breath.leftMs;
    const beside: DrillPlayer = (d) => ({ ...steady(d), aim: { x: 12, y: 0 } });
    const thrown = playDrill(drill, rng, beside, (d) => d.match.play.darts.length > 0);
    expect(thrown.held).toBeCloseTo(budget, 0);
  });

  it("takes the heart along from one board to the next", () => {
    const { drill, rng } = open("pressure");
    const shown = playDrill(drill, rng, steady, boardDone);
    expect(shown.match.heart.level).toBeGreaterThan(0.05);
    const { drill: next } = stepDrill(shown, { ...steady(shown), next: true }, STEP_MS, rng);
    expect(next.match.heart).toEqual(shown.match.heart);
  });

  it("lets the pressure through to the heart as far as the player's nerve does", () => {
    const level = (nerve: number): number => {
      const { drill, rng } = open("pressure", "drill", { ...evenAttributes(60), nerve });
      const still: DrillPlayer = () => ({ aim: null, breathe: false, throw: false });
      return playDrill(drill, rng, still, (_, n) => n > 200).match.heart.level;
    };
    expect(level(10)).toBeGreaterThan(3 * level(90));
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
    // At 121 only with a dart that can finish it.
    const { drill, rng } = open("one-two-one");
    expect(closing("one-two-one")).toBe(0);
    const left = (d: Drill): number => currentLeg(d.match.play.match).scores[0] ?? 0;
    const close = playDrill(drill, rng, steady, (d) => left(d) <= 40);
    const waits: DrillPlayer = () => ({ aim: null, breathe: false, throw: false });
    const ready = playDrill(
      close,
      rng,
      waits,
      (d) => d.match.play.phase === "aiming" && d.match.play.phaseMs > 1500,
    );
    expect(left(ready)).toBeGreaterThan(1);
    expect(ready.match.heart.closing).toBeGreaterThan(0.9);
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
  const even = (level: number, shape: Partial<Shape> = {}) => ({
    attributes: evenAttributes(level),
    shape: { ...FRESH, ...shape },
  });
  const better = (kind: DrillKind, a: number, b: number): boolean =>
    kind === "clock" ? a < b : a > b;
  /** The most, or round the clock the fewest, that can be scored at all. */
  const LIMIT: Readonly<Record<Exclude<DrillKind, "long-breath">, number>> = {
    clock: 20,
    "hundred-at-twenty": 60 * DRILL_LENGTH.twentyDarts,
    "doubles-ladder": LADDER.start + LADDER.hit * DRILL_LENGTH.ladderDarts,
    "one-two-one": FIRST_FINISH + DRILL_LENGTH.goes,
    pressure: 120,
    "practice-match": 167,
  };

  it.each(DRILLS)(
    "%s: are what the table says at its levels, and never less further up",
    (kind) => {
      const goals = GOAL_LEVELS.map((level) => goalFor(kind, even(level)));
      DRILL_GOALS[kind].forEach(([par, full], i) => {
        const unit = kind === "long-breath" ? mostHeld(even(GOAL_LEVELS[i] ?? 0)) / 100 : 1;
        expect(goals[i]?.par).toBeCloseTo(par * unit, 0);
        expect(goals[i]?.full).toBeCloseTo(full * unit, 0);
      });
      for (const [i, { par, full }] of goals.entries()) {
        const before = goals[i - 1];
        if (before === undefined) continue;
        expect(better(kind, before.par, par)).toBe(false);
        expect(better(kind, before.full, full)).toBe(false);
      }
    },
  );

  it.each(DRILLS)("%s: can be reached with any hand, in any shape", (kind) => {
    const rng = createRng(`hands/${kind}`);
    for (let i = 0; i < 400; i++) {
      const thrower = {
        attributes: attributesOf(() => rng.int(0, 99)),
        shape: {
          form: rng.int(-5, 5),
          freshness: rng.int(0, 100),
          age: rng.int(16, 70),
          difficulty: DIFFICULTIES[i % DIFFICULTIES.length] ?? "professional",
        },
      };
      const { par, full } = goalFor(kind, thrower);
      const what = JSON.stringify(thrower);
      expect(better(kind, full, par), what).toBe(true);
      const most = kind === "long-breath" ? mostHeld(thrower) : LIMIT[kind];
      expect(better(kind, full, most), what).toBe(false);
      expect(qualityOf(kind, most, thrower), what).toBe(1);
      expect(qualityOf(kind, par, thrower), what).toBe(0);
    }
  });

  it("follow what a drill needs, and nothing else", () => {
    for (const kind of DRILLS) {
      for (const a of ATTRIBUTES) {
        const { attributes, shape } = even(50);
        const now = goalFor(kind, { attributes: { ...attributes, [a]: 80 }, shape });
        const asks = (DRILL_ASKS[kind][a] ?? 0) > 0;
        if (asks) expect(now, `${kind}, ${a}`).not.toEqual(goalFor(kind, even(50)));
        else expect(now, `${kind}, ${a}`).toEqual(goalFor(kind, even(50)));
      }
      const sum = ATTRIBUTES.reduce((n, a) => n + (DRILL_ASKS[kind][a] ?? 0), 0);
      expect(sum, kind).toBeCloseTo(1);
    }
  });

  it("ask less of a tired hand, and of a breath that has got shorter with age", () => {
    const fresh = goalFor("long-breath", even(60)).full;
    expect(goalFor("long-breath", even(60, { freshness: 5 })).full).toBeLessThan(fresh);
    expect(goalFor("long-breath", even(60, { age: 60 })).full).toBeLessThan(fresh);
    expect(goalFor("hundred-at-twenty", even(60, { freshness: 5 })).full).toBeLessThan(
      goalFor("hundred-at-twenty", even(60)).full,
    );
  });
});
