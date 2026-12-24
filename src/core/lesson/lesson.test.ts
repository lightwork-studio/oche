import { describe, expect, it } from "vitest";
import { checkoutSolver } from "../ai/checkout";
import { createBoardGeometry } from "../board/geometry";
import { HUMAN_SEAT, leadAim, type PlayEvent, summarizePlay } from "../play/play";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import {
  ANSWER,
  COUNTER,
  createLesson,
  EASE_MS,
  EXPLAIN_MS,
  HAZARD,
  HELP,
  LESSON_STEPS,
  type Lesson,
  type LessonStep,
  leftIn,
} from "./lesson";

const STEP_MS = 1000 / 120;
const BEDS = checkoutSolver(createBoardGeometry()).targets;
const OFF: Vec2 = { x: 0, y: 300 };

function bed(label: string): Vec2 {
  const found = BEDS.find((t) => t.label === label);
  if (found === undefined) throw new Error(`no bed ${label}`);
  return found.aim;
}

/** A player of the lesson who hits what they aim at. */
function player(lesson: Lesson = createLesson({ ...DEFAULT_THROW_PARAMS, scatterMm: 0 })) {
  const run = (ms: number, breathe = false): PlayEvent[] => {
    const events: PlayEvent[] = [];
    for (let t = 0; t < ms; t += STEP_MS) {
      events.push(...lesson.step({ aim: null, breathe, throw: false }, STEP_MS));
    }
    return events;
  };
  return {
    lesson,
    run,
    /** Throws at `at`, moved by what the sway adds, so that the dart leaves from right there. */
    dart(at: Vec2, breathe = false): PlayEvent[] {
      if (breathe) run(500, true);
      const { state, config } = lesson;
      const to = leadAim(state, config, at);
      const { offset } = swayOf(lesson);
      const aim = { x: to.x - offset.x, y: to.y - offset.y };
      const events = [...lesson.step({ aim, breathe, throw: true }, STEP_MS)];
      expect(events.map((e) => e.type)).toContain("released");
      for (let i = 0; i < 60 && !events.some((e) => e.type === "landed"); i++) {
        events.push(...lesson.step({ aim: null, breathe, throw: false }, STEP_MS));
      }
      return events;
    },
    /** Waits for the darts to come out, or the next step. */
    rest(): void {
      const { step } = lesson.view;
      const before = lesson.state.darts.length;
      for (let i = 0; i < 1200; i++) {
        if (lesson.view.step !== step || lesson.screen !== null) return;
        if (!lesson.view.done && before > 0 && lesson.state.darts.length === 0) return;
        lesson.step({ aim: null, breathe: false, throw: false }, STEP_MS);
      }
      throw new Error(`nothing came after ${step}`);
    },
  };
}

/** How far the ring is off the aim right now. */
function swayOf(lesson: Lesson): { offset: Vec2 } {
  const copy = lesson.state;
  const ring = reticle(lesson);
  return { offset: { x: ring.x - copy.aim.x, y: ring.y - copy.aim.y } };
}

function reticle(lesson: Lesson): Vec2 {
  return summarizePlay(lesson.state, lesson.config).reticle;
}

/** Plays up to the start of `step`, as somebody who gets everything right. */
function upTo(step: LessonStep): ReturnType<typeof player> {
  const p = player();
  const { lesson } = p;
  const visit = (...beds: string[]): void => {
    for (const label of beds) p.dart(bed(label));
    p.rest();
  };
  const doing: Record<LessonStep, () => void> = {
    aim() {
      lesson.step({ aim: OFF, breathe: false, throw: false }, STEP_MS);
      lesson.step({ aim: bed("S20"), breathe: false, throw: false }, STEP_MS);
      p.run(500);
      p.rest();
    },
    throw: () => visit("S20"),
    sway: () => visit("S20"),
    breath() {
      p.dart(bed("S20"), true);
      p.rest();
    },
    visit: () => visit("S20", "S5", "S1"),
    treble: () => visit("T20", "S20", "S1"),
    bust: () => visit("S20"),
    double: () => visit("D20"),
    shop() {
      expect(lesson.shopAction({ type: "buy", item: { offer: 0 } }).ok).toBe(true);
      lesson.leaveShop();
    },
    hazard: () => visit("S20", "S20", "S20"),
    turning: () => visit("S20"),
  };
  for (const s of LESSON_STEPS) {
    expect(lesson.view).toMatchObject({ step: s, done: false, tries: 0, trouble: null });
    if (s === step) return p;
    doing[s]();
  }
  throw new Error(`no step ${step}`);
}

describe("the lesson", () => {
  it("teaches one thing at a time, and ends after the last", () => {
    const p = upTo("turning");
    p.dart(bed("S20"));
    expect(p.lesson.view.done).toBe(true);
    p.rest();
    expect(p.lesson.screen).toBe("end");
    expect(p.lesson.step({ aim: null, breathe: false, throw: true }, STEP_MS)).toEqual([]);
  });

  it("wants the ring moved onto the 20, not found there", () => {
    const { lesson, run } = player();
    const to = (at: Vec2) => lesson.step({ aim: at, breathe: false, throw: false }, STEP_MS);
    // Where the mouse was as it pressed the button.
    to(bed("S20"));
    run(3000);
    expect(lesson.view.done).toBe(false);
    to(bed("S6"));
    to(bed("S20"));
    run(500);
    expect(lesson.view.done).toBe(true);
  });

  it("waits for each step to be done, however long that takes", () => {
    for (const step of LESSON_STEPS.filter((s) => s !== "shop")) {
      const p = upTo(step);
      p.lesson.step({ aim: OFF, breathe: false, throw: false }, STEP_MS);
      p.run(3000);
      expect(p.lesson.view.step).toBe(step);
      expect(p.lesson.view.done).toBe(false);
    }
  });

  it("has nobody in the other seat", () => {
    expect(upTo("visit").lesson.config.seats).toEqual([HUMAN_SEAT]);
  });

  it("keeps the leg's config through a step, so the scene sees one leg", () => {
    const p = upTo("sway");
    const { config } = p.lesson;
    p.dart(OFF);
    expect(p.lesson.view.tries).toBe(1);
    expect(p.lesson.config).toBe(config);
  });
});

describe("aim and throw", () => {
  it("wants the ring to rest on the 20 for a moment", () => {
    const p = player();
    p.lesson.step({ aim: bed("S20"), breathe: false, throw: false }, STEP_MS);
    p.run(200);
    expect(p.lesson.view.done).toBe(false);
    p.lesson.step({ aim: bed("S3"), breathe: false, throw: false }, STEP_MS);
    p.run(1000);
    expect(p.lesson.view.done).toBe(false);
    p.lesson.step({ aim: bed("T20"), breathe: false, throw: false }, STEP_MS);
    p.run(500);
    expect(p.lesson.view).toMatchObject({ step: "aim", done: true });
  });

  it("takes a throw for having found the ring", () => {
    const p = player();
    p.dart(bed("S20"));
    expect(p.lesson.view).toMatchObject({ step: "throw", done: true });
  });

  it("holds the hand still until the sway's own step", () => {
    const p = upTo("throw");
    p.run(700);
    expect(reticle(p.lesson)).toEqual(p.lesson.state.aim);
    const swaying = upTo("sway");
    swaying.run(700);
    expect(reticle(swaying.lesson)).not.toEqual(swaying.lesson.state.aim);
  });

  it("lets the sway come up by itself, so the ring never jumps", () => {
    const p = upTo("throw");
    p.dart(bed("S20"));
    let before = reticle(p.lesson);
    let most = 0;
    for (let i = 0; i < 600; i++) {
      p.run(STEP_MS / 2);
      const now = reticle(p.lesson);
      most = Math.max(most, Math.hypot(now.x - before.x, now.y - before.y));
      before = now;
    }
    expect(p.lesson.view).toMatchObject({ step: "sway", done: false });
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThan(1.5);
  });

  it("keeps the ring where the hand has it as a visit, a step or a leg gives way to the next", () => {
    const visits: readonly (readonly [LessonStep, LessonStep, readonly string[]])[] = [
      ["throw", "throw", ["S5", "S5", "S5"]],
      ["sway", "sway", ["S5", "S5"]],
      ["sway", "breath", ["S20"]],
      ["breath", "breath", ["S5"]],
      ["visit", "treble", ["S20", "S20", "S20"]],
      ["treble", "bust", ["S20", "S20", "S20"]],
      ["bust", "bust", ["S1", "S1", "S1"]],
      ["bust", "bust", ["D6"]],
      ["bust", "double", ["S20"]],
      ["double", "double", ["T20"]],
      ["double", "double", ["S1", "S1", "S1"]],
      ["hazard", "turning", ["S20", "S20", "S20"]],
      ["turning", "turning", ["S5", "S5", "S5"]],
    ];
    for (const [from, to, beds] of visits) {
      const p = upTo(from);
      const { lesson } = p;
      for (const label of beds) p.dart(bed(label));
      expect(lesson.state.darts.length).toBeGreaterThan(0);
      let before = reticle(lesson);
      for (let ms = 0; ms < 7000; ms += STEP_MS) {
        p.run(STEP_MS / 2);
        const now = reticle(lesson);
        const far = Math.hypot(now.x - before.x, now.y - before.y);
        expect(far, `${from} to ${to}, after ${beds.join(" ")}`).toBeLessThan(1.5);
        before = now;
      }
      expect(lesson.view).toMatchObject({ step: to, done: false });
      expect(lesson.state).toMatchObject({ phase: "aiming", darts: [] });
      expect(lesson.state.thrower.breath.leftMs).toBe(lesson.config.throw.breathe.budgetMs);
    }
  });

  it("lets a miss be, and leaves a steadier hand each time", () => {
    const p = upTo("sway");
    const usual = DEFAULT_THROW_PARAMS.sway.amplitudeMm;
    for (let i = 1; i <= 5; i++) {
      p.dart(OFF);
      expect(p.lesson.view).toMatchObject({
        step: "sway",
        done: false,
        trouble: "missed",
        tries: i,
      });
      const share = HELP[Math.min(i, HELP.length - 1)] ?? 0;
      p.run(EASE_MS);
      expect(p.lesson.config.throw.sway.amplitudeMm).toBeCloseTo(usual * share);
      if (p.lesson.state.phase === "visit-over") p.rest();
    }
    p.dart(bed("S20"));
    expect(p.lesson.view.done).toBe(true);
  });
});

describe("the breath", () => {
  it("comes back as the key is let go, so nobody is out of it before they have read the line", () => {
    const p = upTo("breath");
    const { budgetMs } = p.lesson.config.throw.breathe;
    p.run(budgetMs + 500, true);
    expect(p.lesson.state.thrower.breath).toMatchObject({ leftMs: 0, steadiness: 0 });
    p.run(STEP_MS);
    expect(p.lesson.state.thrower.breath.leftMs).toBe(budgetMs);
    p.dart(bed("S20"), true);
    expect(p.lesson.view.done).toBe(true);
    // From the next step on it is one a visit, as in any leg.
    p.rest();
    p.run(budgetMs + 500, true);
    p.run(100);
    expect(p.lesson.state.thrower.breath.leftMs).toBe(0);
  });

  it("counts only a dart thrown on a held breath", () => {
    const p = upTo("breath");
    p.dart(bed("S20"));
    expect(p.lesson.view).toMatchObject({ done: false, trouble: "no-breath", tries: 0 });
    p.rest();
    p.dart(OFF, true);
    expect(p.lesson.view).toMatchObject({ done: false, trouble: "missed", tries: 1 });
    p.rest();
    p.dart(bed("S20"), true);
    expect(p.lesson.view).toMatchObject({ done: true, trouble: null });
  });

  it("gives every dart a whole breath", () => {
    const p = upTo("breath");
    const { budgetMs } = p.lesson.config.throw.breathe;
    p.dart(OFF, true);
    expect(p.lesson.state.thrower.breath.leftMs).toBeLessThan(budgetMs);
    p.rest();
    expect(p.lesson.state.thrower.breath.leftMs).toBe(budgetMs);
  });
});

describe("the visits", () => {
  it("count down from 501, whatever the darts hit", () => {
    const p = upTo("visit");
    expect(leftIn(p.lesson.state)).toBe(501);
    p.dart(bed("S20"));
    p.dart(OFF);
    expect(p.lesson.view.done).toBe(false);
    p.dart(bed("S1"));
    expect(p.lesson.view.done).toBe(true);
    expect(leftIn(p.lesson.state)).toBe(480);
  });

  it("start over when the clock runs out", () => {
    const p = upTo("visit");
    p.lesson.step({ aim: OFF, breathe: false, throw: false }, STEP_MS);
    const events = p.run(p.lesson.config.visitTimeMs);
    expect(events.some((e) => e.type === "timedOut")).toBe(true);
    expect(p.lesson.view).toMatchObject({ step: "visit", done: false, trouble: "time" });
    p.rest();
    expect(p.lesson.state.phase).toBe("aiming");
  });

  it("say whether a treble was among the darts, and ask for none", () => {
    const p = upTo("treble");
    p.dart(bed("S20"));
    expect(p.lesson.view.treble).toBe(false);
    p.dart(bed("T19"));
    expect(p.lesson.view.treble).toBe(true);
    p.dart(bed("S20"));
    expect(p.lesson.view).toMatchObject({ done: true, treble: true });
    const plain = upTo("treble");
    for (let i = 0; i < 3; i++) plain.dart(bed("S20"));
    expect(plain.lesson.view).toMatchObject({ done: true, treble: false });
  });

  it("leave their darts in the board for the last word, which a throw cuts short", () => {
    const p = upTo("treble");
    for (let i = 0; i < 3; i++) p.dart(bed("S20"));
    p.run(1800);
    expect(p.lesson.state.darts).toHaveLength(3);
    const events = p.lesson.step({ aim: null, breathe: false, throw: true }, STEP_MS);
    expect(events).toEqual([{ type: "cleared" }]);
    expect(p.lesson.view.step).toBe("bust");
    expect(p.lesson.state.darts).toEqual([]);
  });
});

describe("the last word", () => {
  it("on a bust and on a won leg stays long enough to be read, whatever is clicked", () => {
    for (const [step, label] of [
      ["bust", "S20"],
      ["double", "D20"],
    ] as const) {
      const p = upTo(step);
      p.dart(bed(label));
      expect(p.lesson.view.done).toBe(true);
      const click = () => p.lesson.step({ aim: null, breathe: false, throw: true }, STEP_MS);
      p.run(EXPLAIN_MS - 100);
      click();
      expect(p.lesson.view).toMatchObject({ step, done: true });
      p.run(100);
      click();
      expect(p.lesson.view.step).not.toBe(step);
    }
  });
});

describe("the bust", () => {
  it("is a real one, and puts the score back", () => {
    const p = upTo("bust");
    expect(leftIn(p.lesson.state)).toBe(12);
    const events = p.dart(bed("S20"));
    expect(events.flatMap((e) => (e.type === "landed" ? e.match : []))).toContainEqual(
      expect.objectContaining({ type: "bust", score: 12 }),
    );
    expect(p.lesson.view.done).toBe(true);
    expect(leftIn(p.lesson.state)).toBe(12);
  });

  it("starts again from 12 after a visit that didn't bust, or that won the leg", () => {
    const p = upTo("bust");
    for (let i = 0; i < 3; i++) p.dart(bed("S1"));
    expect(p.lesson.view).toMatchObject({ done: false, trouble: "missed", tries: 1 });
    p.rest();
    expect(leftIn(p.lesson.state)).toBe(12);
    p.dart(bed("D6"));
    expect(p.lesson.view).toMatchObject({ done: false, trouble: "missed", tries: 2 });
    p.rest();
    expect(p.lesson.state).toMatchObject({ phase: "aiming", darts: [] });
    expect(leftIn(p.lesson.state)).toBe(12);
  });
});

describe("the double", () => {
  it("wins the leg and pays gold", () => {
    const p = upTo("double");
    expect(leftIn(p.lesson.state)).toBe(40);
    const before = p.lesson.state.economy.gold;
    p.dart(bed("S20"));
    expect(leftIn(p.lesson.state)).toBe(20);
    expect(p.lesson.view.done).toBe(false);
    p.dart(bed("D10"));
    expect(p.lesson.view.done).toBe(true);
    expect(p.lesson.state.economy.gold).toBeGreaterThan(before + 10);
  });

  it("starts again from 40 after a bust or a visit without one, and never loses the leg", () => {
    const p = upTo("double");
    p.dart(bed("T20"));
    expect(p.lesson.view).toMatchObject({ done: false, trouble: "bust", tries: 1 });
    p.rest();
    expect(leftIn(p.lesson.state)).toBe(40);
    for (let i = 0; i < 3; i++) p.dart(OFF);
    expect(p.lesson.view).toMatchObject({ done: false, trouble: "missed", tries: 2 });
    p.rest();
    p.dart(bed("D20"));
    expect(p.lesson.view.done).toBe(true);
  });
});

describe("the shop", () => {
  it("sells the answer to the hazard for the gold the double left", () => {
    const { lesson } = upTo("shop");
    expect(lesson.screen).toBe("shop");
    expect(lesson.shop?.offers.map((o) => o?.id)).toEqual([...COUNTER]);
    expect(lesson.shop?.offers[0]).toMatchObject({ id: ANSWER, blocked: null });
    expect(lesson.shop?.gold).toBe(lesson.state.economy.gold);
    lesson.shopAction({ type: "buy", item: { offer: 0 } });
    expect(lesson.view).toMatchObject({ answered: true });
    expect(lesson.step({ aim: null, breathe: false, throw: true }, STEP_MS)).toEqual([]);
  });

  it("can be left without buying, and is closed then", () => {
    const { lesson } = upTo("shop");
    lesson.leaveShop();
    expect(lesson.screen).toBeNull();
    expect(lesson.view).toMatchObject({ step: "hazard", answered: false });
    expect(lesson.shop).toBeNull();
    expect(lesson.shopAction({ type: "reroll" })).toEqual({ ok: false, reason: "closed" });
  });
});

describe("the hazard", () => {
  it("is announced a visit before it acts, and what was bought eases it", () => {
    const spin = (buy: boolean): number => {
      const p = upTo("shop");
      if (buy) p.lesson.shopAction({ type: "buy", item: { offer: 0 } });
      p.lesson.leaveShop();
      const level = (): unknown => p.lesson.state.inForce[HAZARD];
      expect(p.lesson.config.hazards).toMatchObject([{ id: HAZARD, cap: 1 }]);
      expect(level()).toMatchObject({ level: 0 });
      for (let i = 0; i < 3; i++) p.dart(bed("S20"));
      p.rest();
      p.run(1500);
      expect(p.lesson.view.step).toBe("turning");
      expect(level()).toMatchObject({ level: 1 });
      return summarizePlay(p.lesson.state, p.lesson.config).conditions.spinDegPerS;
    };
    const plain = spin(false);
    expect(plain).toBeGreaterThan(0);
    expect(spin(true)).toBeCloseTo(plain * 0.4);
  });

  it("isn't met by a visit that ran out of time", () => {
    const p = upTo("hazard");
    p.lesson.step({ aim: OFF, breathe: false, throw: false }, STEP_MS);
    p.run(p.lesson.config.visitTimeMs);
    expect(p.lesson.view).toMatchObject({ step: "hazard", done: false, trouble: "time" });
    p.rest();
    expect(p.lesson.state.inForce[HAZARD]).toMatchObject({ level: 0 });
  });
});
