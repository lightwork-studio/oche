import { afterEach, describe, expect, it } from "vitest";
import {
  ANSWER,
  COUNTER,
  createLesson,
  LESSON_STEPS,
  type LessonStep,
} from "../core/lesson/lesson";
import { type PlaySummary, summarizePlay } from "../core/play/play";
import { PAD, useBindings } from "../platform/bindings";
import type { ControlsView } from "../platform/controls";
import { NO_CHANGES, rebind, tableOf } from "../platform/remap";
import { lessonAt } from "../scenarios/lesson";
import { everyLessonLine } from "../testing/lesson-lines";
import { doingOf } from "./controls-model";
import { type HudModel, hudModel } from "./hud-model";
import { type HudLessonInput, withControls, withGuideOn } from "./lesson-model";

const { state, config } = createLesson();
const play = (changes: Partial<PlaySummary> = {}): PlaySummary => ({
  ...summarizePlay(state, config),
  scores: [501],
  ...changes,
});
const model = (changes: Partial<PlaySummary> = {}): HudModel => hudModel(play(changes));

const lesson = (changes: Partial<HudLessonInput> = {}): HudLessonInput => ({
  step: "aim",
  done: false,
  trouble: null,
  tries: 0,
  treble: false,
  over: false,
  answered: false,
  number: 1,
  count: LESSON_STEPS.length,
  screen: null,
  paused: false,
  shop: null,
  ...changes,
});
const shown = (input: Partial<HudLessonInput>, changes: Partial<PlaySummary> = {}): HudModel =>
  withGuideOn(model(changes), { title: null, hint: null, lesson: lesson(input) });

const route = (...labels: string[]) => labels.map((label) => ({ label, aim: { x: 0, y: 0 } }));

const view = (changed: Partial<ControlsView> = {}): ControlsView => ({
  device: "mouse",
  pad: "xbox",
  scheme: "click",
  gripped: false,
  said: null,
  ...changed,
});

afterEach(() => useBindings(tableOf(NO_CHANGES)));

describe("the lesson's strip", () => {
  it("says something short at every step, however it goes", () => {
    const lines = everyLessonLine();
    expect(lines.length).toBeGreaterThan(30);
    for (const line of lines) {
      // Three short sentences at most, and never a wall of text.
      expect(line.split(/[.?!:](?:\s|$)/).filter((s) => s !== "").length, line).toBeLessThan(5);
      expect(line.length, line).toBeLessThan(125);
      expect(line, line).toMatch(/[.?!]$/);
      expect(line, line).not.toMatch(/undefined|null|NaN/);
    }
  });

  it("teaches what the roadmap asks for, each in its own step", () => {
    const task = (step: LessonStep, changes: Partial<PlaySummary> = {}) =>
      shown({ step }, changes).lesson?.text;
    expect(task("visit")).toMatch(/501.*exactly 0.*[Tt]hree darts.*clock/);
    expect(task("treble")).toContain("Treble: the thin inner ring, counts three times");
    expect(task("bust", { scores: [12] })).toMatch(/12 left.*bust.*counts for nothing/);
    expect(task("double", { scores: [40] })).toMatch(/end on a double/);
    expect(task("hazard")).toMatch(/hazard.*announced on the right/);
    expect(shown({ step: "bust", done: true }, { scores: [12] }).lesson?.text).toMatch(
      /1 is a bust/,
    );
    expect(shown({ step: "double", done: true }).lesson?.text).toMatch(/bull.*gold/);
  });

  it("follows what is left on the way to a double", () => {
    const out = (left: number, ...labels: string[]) =>
      shown(
        { step: "double" },
        { scores: [left], checkout: labels.length === 0 ? null : route(...labels) },
      ).lesson?.text;
    expect(out(40, "D20")).toContain("hit the double 20");
    expect(out(20, "D10")).toBe("20 left now, so the double 10 wins it.");
    expect(out(35, "3", "D16")).toContain("chalked up on the left");
    expect(out(35)).toContain("one dart won't end it");
  });

  it("promises a steadier hand only while there is one to give", () => {
    for (const step of ["sway", "double"] as const) {
      const missed = (tries: number) =>
        shown({ step, trouble: "missed", tries }, { scores: [40] }).lesson?.text ?? "";
      expect(missed(1)).toContain("steadier");
      expect(missed(4)).not.toContain("steadier");
    }
  });

  it("says that the clock ran out only until the darts are out of the board", () => {
    for (const step of ["visit", "treble", "bust", "double", "hazard", "turning"] as const) {
      const scores = [step === "double" ? 40 : 12];
      const late = (over: boolean) =>
        shown({ step, trouble: "time", tries: 1, over }, { scores }).lesson?.text;
      expect(late(true)).toMatch(/^Out of time/);
      expect(late(false)).toBe(shown({ step }, { scores }).lesson?.text);
    }
  });

  it("gives no advice on a visit that is over", () => {
    const word = (step: LessonStep, left: number) =>
      shown({ step, trouble: "missed", tries: 1, over: true }, { scores: [left] }).lesson?.text;
    expect(word("double", 20)).toBe("No double this time. You get another go, from 40.");
    expect(word("bust", 9)).toMatch(/^No bust: you still have 9 left/);
    expect(word("bust", 0)).toMatch(/^Nothing left, on a double: that wins a leg/);
  });

  it("names the player's own controls, on the device they use", () => {
    const say = (step: LessonStep, changed: Partial<ControlsView> = {}) =>
      withControls(shown({ step }).lesson?.text ?? "", doingOf(view(changed)));
    expect(say("aim")).toMatch(/^Move the mouse until/);
    expect(say("throw")).toMatch(/^Click to throw/);
    expect(say("throw", { scheme: "flick" })).toMatch(
      /^Hold the button, push up and let go to throw/,
    );
    expect(say("breath")).toMatch(/^Hold Space to steady/);
    const pad = { device: "gamepad" } as const;
    expect(say("aim", pad)).toMatch(/^Push the left stick until/);
    expect(say("throw", pad)).toMatch(/^Press RT to throw/);
    expect(say("throw", { ...pad, pad: "playstation" })).toMatch(/^Press R2 to throw/);
    expect(say("throw", { ...pad, scheme: "flick" })).toMatch(/^Flick the right stick up to throw/);
    expect(say("breath", pad)).toMatch(/^Hold LT to steady/);

    const rebound = rebind(NO_CHANGES, "throw", "hand", "KeyF");
    const both = rebound.ok ? rebind(rebound.changes, "breathe", "hand", "Mouse2") : rebound;
    if (!both.ok) throw new Error(both.why);
    useBindings(tableOf(both.changes));
    expect(say("throw")).toMatch(/^Press F to throw/);
    expect(say("breath")).toMatch(/^Hold the right button to steady/);
  });

  it("names a throw on another mouse button or gamepad button as the settings do", () => {
    const right = rebind(NO_CHANGES, "throw", "hand", "Mouse2");
    if (!right.ok) throw new Error(right.why);
    const both = rebind(right.changes, "breathe", "pad", PAD.leftBumper);
    if (!both.ok) throw new Error(both.why);
    useBindings(tableOf(both.changes));
    const say = (step: LessonStep, changed: Partial<ControlsView> = {}) =>
      withControls(shown({ step }).lesson?.text ?? "", doingOf(view(changed)));
    expect(say("throw")).toMatch(/^Right click to throw/);
    expect(say("throw", { scheme: "flick" })).toMatch(/^Hold the right button, push up/);
    expect(say("breath", { device: "gamepad" })).toMatch(/^Hold LB to steady/);
  });
});

describe("the HUD in the lesson", () => {
  it("comes up as it is taught", () => {
    const before = shown({ step: "sway" });
    expect(before).toMatchObject({ turn: null, timer: null, economy: null, checkout: null });
    expect(before.lesson).toMatchObject({ label: "Lesson 1 of 11", shows: { score: false } });
    const visit = shown({ step: "visit" });
    expect(visit.timer).not.toBeNull();
    expect(visit.turn).not.toBeNull();
    expect(visit).toMatchObject({ economy: null, lesson: { shows: { score: true, gold: false } } });
    expect(shown({ step: "bust" }, { checkout: route("D6") }).checkout).toBeNull();
    const double = shown({ step: "double" }, { checkout: route("D20") });
    expect(double.checkout).toEqual(["D20"]);
    expect(double.economy).not.toBeNull();
  });

  it("has a pause menu that leaves the lesson", () => {
    expect(shown({}).pausable).toBe(true);
    const paused = shown({ paused: true, number: 4 });
    expect(paused.pausable).toBe(false);
    expect(paused.pause).toMatchObject({ seed: null, quit: "Leave the lesson" });
    expect(paused.pause?.line).toContain("4 of 11");
  });

  it("puts what a shop is for on the shop itself", () => {
    const sold = {
      gold: 60,
      slots: { used: 0, total: 5 },
      offers: COUNTER.map(() => null),
      staples: [],
      owned: [],
      sets: [],
      reroll: { cost: 5, blocked: null },
    };
    const shop = shown({ step: "shop", screen: "shop", shop: sold });
    expect(shop).toMatchObject({ lesson: null, turn: null, timer: null });
    expect(shop.screen).toMatchObject({ kind: "shop", lesson: true, gold: 60 });
  });

  it("names the answer to the hazard only while it is there to buy", () => {
    const real = lessonAt("shop");
    const line = () => {
      const { screen } = shown({ step: "shop", screen: "shop", shop: real.shop });
      return screen?.kind === "shop" ? screen.line : "";
    };
    expect(line()).toMatch(/gold is for.*Sea Legs will come in handy/);
    const there = () => real.shop?.offers.find((o) => o?.id === ANSWER)?.blocked === null;
    let gone = 0;
    while (real.shopAction({ type: "reroll" }).ok) {
      if (!there()) gone++;
      expect(line().includes("Sea Legs")).toBe(there());
    }
    expect(gone).toBeGreaterThan(0);
    // Whatever is left of the gold, it says nothing of buying where nothing can be bought.
    const { offers = [], staples = [] } = real.shop ?? {};
    const buys = [...offers, ...staples].some((o) => o?.blocked === null);
    expect(line()).toMatch(buys ? /Buy something that sounds useful/ : /buys nothing here/);
  });

  it("says what was bought stays, until it is sold again", () => {
    const real = lessonAt("shop");
    const line = () => {
      const { screen } = shown({ step: "shop", screen: "shop", shop: real.shop });
      return screen?.kind === "shop" ? screen.line : "";
    };
    real.shopAction({ type: "buy", item: { offer: 0 } });
    expect(line()).toMatch(/^Yours until the end of the run/);
    expect(real.shopAction({ type: "sell", slot: 0 }).ok).toBe(true);
    expect(line()).not.toMatch(/^Yours/);
  });

  it("ends on a card that tells of the opponent", () => {
    const end = shown({ step: "turning", done: true, screen: "end" });
    expect(end).toMatchObject({ lesson: null, pausable: false, screen: { kind: "lesson-end" } });
    expect(end.screen?.kind === "lesson-end" && end.screen.line).toMatch(/turns with an opponent/);
  });
});

describe("the hints", () => {
  const hinted = (hint: "shop" | "hazard" | "bust", on: HudModel) =>
    withGuideOn(on, { title: null, lesson: null, hint });

  it("stand beside the board, and make way for a result and for what was earned", () => {
    expect(hinted("bust", model()).tip).toMatchObject({ id: "bust" });
    expect(hinted("hazard", model()).tip).toMatchObject({ id: "hazard" });
    const earned = [{ key: 1, kind: "unlock", id: "x", tag: "", name: "", detail: "" }] as const;
    expect(hinted("bust", { ...model(), earned }).tip).toBeNull();
    const over = model({ phase: "leg-over", result: { winner: 0, stats: [] } });
    expect(hinted("bust", over).tip).toBeNull();
    expect(hinted("shop", model())).toEqual(model());
  });

  it("are nothing without a guide", () => {
    const plain = model();
    expect(withGuideOn(plain, null)).toBe(plain);
    expect(plain).toMatchObject({ lesson: null, tip: null });
  });
});
