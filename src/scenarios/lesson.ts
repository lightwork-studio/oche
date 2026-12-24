import { createLesson, type Lesson, type LessonStep } from "../core/lesson/lesson";
import { hazardLevel, summarizePlay } from "../core/play/play";
import { autoplayInput } from "../core/run/autoplay";
import { PLAYER } from "../core/run/run";
import { encodeRunSave } from "../core/run/save";
import { DEFAULT_THROW_PARAMS } from "../core/throw/thrower";
import type { Vec2 } from "../core/vec2";
import { RUN_SLOT } from "../platform/run-save";
import { memorySaveStorage } from "../platform/save-slot";
import { withGuide } from "../render/guide";
import { FIXED_STEP_MS } from "../render/loop";
import { createRunGame, createRunScene } from "../render/run-scene";
import { ocheScene } from "../render/throw-scene";
import type { SceneFactory } from "../render/view";
import { bed } from "./legs";
import { fullShopRun, SCENARIO_NOW } from "./runs";
import { twistSession } from "./twists";

/** The lesson, the title as somebody new sees it, and a hint of their first runs. */

const IDLE = { aim: null, breathe: false, throw: false } as const;

/** Throws so that the ring is on `at` as the dart leaves, and lets it land. */
function dart(lesson: Lesson, at: Vec2, breathe: boolean): void {
  if (breathe) for (let i = 0; i < 60; i++) lesson.step({ ...IDLE, breathe }, FIXED_STEP_MS);
  const { reticle, aim } = summarizePlay(lesson.state, lesson.config);
  const to = { x: at.x - reticle.x + aim.x, y: at.y - reticle.y + aim.y };
  lesson.step({ aim: to, breathe, throw: true }, FIXED_STEP_MS);
  while (lesson.state.phase === "flight") lesson.step({ ...IDLE, breathe }, FIXED_STEP_MS);
}

const DARTS: Readonly<Partial<Record<LessonStep, readonly string[]>>> = {
  aim: ["S20"],
  sway: ["S20"],
  breath: ["S20"],
  visit: ["T20", "S20", "S5"],
  treble: ["S20", "T20", "S1"],
  bust: ["S20"],
  double: ["D20"],
  hazard: ["S20", "S1", "S20"],
};

/** The lesson of somebody who hits what they aim at, as it comes to `step`. */
export function lessonAt(step: LessonStep): Lesson {
  const lesson = createLesson({ ...DEFAULT_THROW_PARAMS, scatterMm: 0 });
  for (let steps = 0; lesson.view.step !== step; steps++) {
    if (steps > 100_000) throw new Error(`the lesson doesn't come to ${step}`);
    const { view } = lesson;
    if (view.step === "shop") {
      lesson.shopAction({ type: "buy", item: { offer: 0 } });
      lesson.leaveShop();
    } else if (view.done || lesson.state.phase !== "aiming") {
      lesson.step(IDLE, FIXED_STEP_MS);
    } else {
      const label = DARTS[view.step]?.[lesson.state.darts.length] ?? "S20";
      dart(lesson, bed(label).aim, view.step === "breath");
    }
  }
  return lesson;
}

/** The lesson from the start of `step`, over a new player's title. */
export function lessonFrom(step: LessonStep): SceneFactory {
  return (ctx) => {
    const run = createRunGame(ctx.seed, { storage: memorySaveStorage() });
    return ocheScene(ctx, withGuide(run, { settings: ctx.settings, lesson: lessonAt(step) }));
  };
}

/** The title as somebody new sees it, with the lesson first. */
export function newPlayer(): SceneFactory {
  return createRunScene({
    storage: memorySaveStorage(),
    start: "title",
    guide: true,
    now: SCENARIO_NOW,
  });
}

/** The player's first visit against two hazards that act, with the hint that explains them. */
export function firstHazard(): SceneFactory {
  const session = twistSession("head-start");
  const acting = (): boolean =>
    session.state.turn === PLAYER &&
    session.state.phase === "aiming" &&
    (session.config.hazards ?? []).every((h) => hazardLevel(session.state.inForce[h.id]) > 0);
  for (let steps = 0; !acting(); steps++) {
    if (steps > 40_000 || session.between) throw new Error("the hazards never act");
    session.step(autoplayInput(session), FIXED_STEP_MS);
  }
  const storage = memorySaveStorage({ [RUN_SLOT]: encodeRunSave(session.save()) });
  return createRunScene({ storage, start: "play", profile: false, guide: true });
}

/** The shop with every slot taken, as somebody sees it who was in none before. */
export function firstShop(): SceneFactory {
  const storage = memorySaveStorage({
    [RUN_SLOT]: encodeRunSave({ run: fullShopRun(), leg: null }),
  });
  return createRunScene({ storage, start: "play", profile: false, guide: true });
}

/** The card after the last step. */
export function lessonEnd(): SceneFactory {
  return (ctx) => {
    const lesson = lessonAt("turning");
    for (let steps = 0; lesson.screen === null; steps++) {
      if (steps > 100_000) throw new Error("the lesson never ends");
      if (lesson.view.done || lesson.state.phase !== "aiming") lesson.step(IDLE, FIXED_STEP_MS);
      else dart(lesson, bed("S20").aim, false);
    }
    const run = createRunGame(ctx.seed, { storage: memorySaveStorage() });
    return ocheScene(ctx, withGuide(run, { settings: ctx.settings, lesson }));
  };
}
