import {
  createLesson,
  LESSON_STEPS,
  type Lesson,
  type LessonStep,
  leftIn,
} from "../core/lesson/lesson";
import { type PlayPhase, summarizePlay } from "../core/play/play";
import { createRng } from "../core/rng";
import type { Vec2 } from "../core/vec2";
import type { ControlsView, ThrowInput } from "../platform/controls";
import { type HudModel, hudModel } from "../ui/hud-model";
import { withGuideOn } from "../ui/lesson-model";

/**
 * Somebody who knows nothing about darts, for tests: they play the real lesson from its first step to its
 * last by what its lines tell them. They read each line first, then aim where it says and throw as the ring
 * comes by. A clumsy one does something else every so often: a dart anywhere, one without waiting, or
 * nothing until the clock has run out.
 */

const STEP_MS = 1000 / 60;
/** Letters read in a second, by somebody who takes their time. */
export const READS = 18;
/** How long they wait for the ring to come by before they throw anyway. */
const WAITS_MS = 4000;
const LONGEST_MS = 30 * 60_000;

/** What the player wants of their hands in one step. */
export interface Wants {
  /** Where they want the aim, in front of the board. */
  readonly aim: Vec2;
  readonly breathe: boolean;
  readonly throw: boolean;
}

export interface Hands {
  readonly view: ControlsView;
  step(wants: Wants): Pick<ThrowInput, "aim" | "breathe" | "throw"> & Partial<ThrowInput>;
}

/** Hands that do as they are told, for what isn't about the controls. */
export const PLAIN_HANDS: Hands = {
  view: { device: "mouse", pad: "xbox", scheme: "click", gripped: false, said: null },
  step: (wants) => wants,
};

/** What the lesson said, and how the leg really stood. */
export interface Told {
  readonly step: LessonStep;
  readonly text: string;
  readonly tone: string;
  /** Whether it is the word on a step that is done. */
  readonly done: boolean;
  readonly left: number;
  readonly dartsLeft: number;
  readonly phase: PlayPhase;
  readonly model: HudModel;
  readonly lesson: Lesson;
  readonly atMs: number;
}

export interface NewcomerOptions {
  /** How often they do something else than they are told, from 0 to 1. */
  readonly clumsy?: number;
  readonly hands?: Hands;
  /** What they do in the shop, before they go on. They buy the first offer, if left out. */
  readonly shop?: (lesson: Lesson) => void;
  /** The beds they throw at first in a step, whatever they are told: `D6`. */
  readonly instead?: Partial<Record<LessonStep, readonly string[]>>;
}

/** Plays the whole lesson. Says each line as it comes up, and again whenever the leg has changed under it. */
export function playNewcomer(
  seed: string,
  hear: (told: Told) => void,
  options: NewcomerOptions = {},
): { readonly ms: number; readonly lesson: Lesson } {
  const { clumsy = 0, hands = PLAIN_HANDS } = options;
  const shop = options.shop ?? ((l) => l.shopAction({ type: "buy", item: { offer: 0 } }));
  const instead = new Map<LessonStep, string[]>(
    LESSON_STEPS.map((step) => [step, [...(options.instead?.[step] ?? [])]]),
  );
  const rng = createRng(seed);
  const lesson = createLesson();
  let ms = 0;
  let text = "";
  let key = "";
  let model: HudModel | null = null;
  let readMs = 0;
  let waitedMs = 0;
  let plan: {
    readonly at: Vec2;
    readonly blunder: "wild" | "hasty" | "idle" | null;
    /** How near the ring has to come before they throw, in millimetres. */
    readonly nearMm: number;
  } | null = null;

  while (lesson.screen !== "end") {
    if (ms > LONGEST_MS) throw new Error(`${seed} never gets past ${lesson.view.step}: ${text}`);
    const { view, state, config } = lesson;
    const play = summarizePlay(state, config);
    const left = leftIn(state);
    // What a line goes by. The rest of the HUD moves on every frame, and nobody reads it here.
    const now = JSON.stringify([left, play.dartsLeft, state.phase, view, lesson.screen]);
    if (model === null || now !== key) {
      key = now;
      model = withGuideOn(hudModel(play), {
        title: null,
        hint: null,
        lesson: {
          ...view,
          number: LESSON_STEPS.indexOf(view.step) + 1,
          count: LESSON_STEPS.length,
          screen: lesson.screen,
          paused: false,
          shop: lesson.shop,
        },
      });
      const says = model.lesson?.text ?? (model.screen?.kind === "shop" ? model.screen.line : "");
      if (says !== text) {
        text = says;
        readMs = 0;
      }
      hear({
        ...{ step: view.step, text, tone: model.lesson?.tone ?? "", done: view.done, left },
        ...{ dartsLeft: play.dartsLeft, phase: state.phase, model, lesson, atMs: ms },
      });
    }
    ms += STEP_MS;
    readMs += STEP_MS;
    const read = readMs >= (text.length * 1000) / READS;
    if (lesson.screen === "shop") {
      if (!read) continue;
      shop(lesson);
      lesson.leaveShop();
      continue;
    }

    const aiming = state.phase === "aiming" && !view.done;
    if (!aiming) {
      plan = null;
      waitedMs = 0;
    } else if (plan === null && read) {
      const blunder = rng.next() < clumsy ? (["wild", "hasty", "idle"] as const) : null;
      const kind = blunder?.[Math.floor(rng.next() * blunder.length)] ?? null;
      const wild = { x: rng.gaussian(0, 90), y: rng.gaussian(0, 90) };
      const own = instead.get(view.step)?.shift();
      const there = own === undefined ? told(text, view.step, model) : bedOf(own);
      // What a test asks for has to land there, so they wait for the very middle of the bed.
      const nearMm = own === undefined ? 6 : 1.5;
      plan = { at: kind === "wild" ? wild : there, blunder: kind, nearMm };
    }
    // On a board that turns they watch the bed go round.
    const at = turned(plan?.at ?? { x: 0, y: 0 }, view.step === "turning" ? state.spinDeg : 0);
    const idle = plan?.blunder === "idle" && play.timer !== null && play.timer.totalMs < 60_000;
    if (plan !== null) waitedMs += STEP_MS;
    const holds = plan !== null && !idle && plan.blunder === null && view.step !== "sway";
    const breathe = holds && !["aim", "throw", "treble"].includes(view.step) && breathes(waitedMs);
    const off = Math.hypot(play.reticle.x - at.x, play.reticle.y - at.y);
    const settled = !breathe || play.breath.steadiness > 0.9;
    const ripe =
      plan?.blunder === "hasty" ||
      waitedMs > WAITS_MS ||
      (waitedMs > 400 &&
        settled &&
        (off < (plan?.nearMm ?? 0) || (breathe && play.breath.leftMs < 400)));
    const throws = plan !== null && !idle && view.step !== "aim" && ripe;
    const { x, y } = state.aim;
    // A hand takes the ring somewhere in a moment, not at once.
    const to = plan === null ? state.aim : { x: x + (at.x - x) * 0.2, y: y + (at.y - y) * 0.2 };
    const events = lesson.step(hands.step({ aim: to, breathe, throw: throws }), STEP_MS);
    // Nothing is thrown to begin with, so there they look again after a while.
    const lost = view.step === "aim" && waitedMs > WAITS_MS;
    if (lost || events.some((e) => e.type === "released")) {
      plan = null;
      waitedMs = 0;
    }
  }
  return { ms, lesson };
}

/** A breath at a time, with a moment to let go between two. */
const breathes = (waitedMs: number): boolean => waitedMs % 2200 < 1700;

const S20: Vec2 = { x: 0, y: 135 };
const OFF: Vec2 = { x: 0, y: 200 };
/** The numbers of the board, clockwise from the top. */
const AROUND = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

/** Where the line says to throw. */
function told(text: string, step: LessonStep, model: HudModel): Vec2 {
  if (step === "treble") return { x: 0, y: 103 };
  if (step === "turning") {
    return /ahead of it, clockwise/.test(text) ? turned(S20, 5) : S20;
  }
  if (step !== "double") return S20;
  if (/Throw it away/.test(text)) return OFF;
  const double = /double (\d+)/.exec(text)?.[1];
  return double === undefined ? bedOf(model.checkout?.[0] ?? "20") : bedOf(`D${double}`);
}

/** The middle of a bed by its name on the scoreboard. */
function bedOf(label: string): Vec2 {
  const number = Number(label.replace(/\D/g, ""));
  const r = label.startsWith("D") ? 166 : label.startsWith("T") ? 103 : 135;
  return turned({ x: 0, y: r }, AROUND.indexOf(number) * 18);
}

/** `at` turned clockwise round the middle of the board. */
function turned({ x, y }: Vec2, deg: number): Vec2 {
  const [sin, cos] = [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
  return { x: x * cos + y * sin, y: y * cos - x * sin };
}
