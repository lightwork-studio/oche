import { NO_MARKS } from "../core/content/boss-rules";
import { createLesson, LESSON_STEPS, type Lesson } from "../core/lesson/lesson";
import {
  DEFAULT_PLAY_TIMING,
  endsOnDoubles,
  hazardLevel,
  type PlayEvent,
  type PlayState,
} from "../core/play/play";
import type { Seen, SettingsStore } from "../platform/settings";
import type { HudGuideInput } from "../ui/lesson-model";
import { createFirstTimes } from "./first-times";
import { watchPicture } from "./lost-picture";
import { type RunGame, type RunPage, SCREEN_GUARD_MS } from "./run-scene";

/**
 * What explains the game to a new player, laid over the run's game: the lesson (`core/lesson`), which the
 * title offers, and the hints of their first runs (`first-times.ts`).
 *
 * **The lesson is no run.** While it is on, the run's game stands at the title behind it. It isn't stepped,
 * told anything or saved, so the lesson can't touch the run, the profile, the unlocks or the achievements:
 * there is no way from here to them. The scene plays the lesson's legs as it plays any other.
 *
 * **It is offered once.** To somebody new it is the title's first button. Once they have done it or left
 * it, or have begun a run, it is a quiet one. That and the hints that were shown are in the settings
 * (`Settings.seen`), which need no new save, and where losing them costs nobody more than reading a line
 * again. Somebody with a run or a profile from before there was a lesson isn't new either. They are stored
 * at the next screen or pause, never while the player aims, since the file may keep the game waiting.
 *
 * What the run's game does without any of this is as it was: everything that isn't named here is its own.
 */
export interface GuideOptions {
  readonly settings: Pick<SettingsStore, "get" | "see" | "flush">;
  /** The page, whose losing the focus or the picture pauses the lesson, as it pauses a run. */
  readonly page?: RunPage | null;
  /** The lesson, for scenarios that open in the middle of one. */
  readonly lesson?: Lesson | null;
}

export function withGuide(game: RunGame, options: GuideOptions): RunGame {
  const { settings } = options;
  const page = options.page ?? null;
  const guardMs = DEFAULT_PLAY_TIMING.rematchGuardMs;
  const seen = (what: Seen): boolean => settings.get().seen.includes(what);
  /** Whether something was seen since the settings were last stored. */
  let unstored = false;
  const mark = (what: Seen): void => {
    if (seen(what)) return;
    settings.see(what);
    unstored = true;
  };
  /** Stores it, once: where that fails, the settings try again by themselves. */
  const store = (): void => {
    if (!unstored) return;
    unstored = false;
    settings.flush();
  };
  const hints = createFirstTimes({ seen, mark });

  let lesson: Lesson | null = options.lesson ?? null;
  let paused = false;
  /** Whether the lesson stands still for the settings, as a run does (`run-scene.ts`). */
  let held = false;
  /** How long throws are still held off, after a button put the player at the oche. */
  let heldMs = 0;
  /** How long the lesson's screen has been on show. */
  let screenMs = 0;

  const atTitle = (): boolean => game.hudRun()?.screen === "title";
  const terms = (): boolean => game.hudRun()?.stats.terms.hints !== false;
  /** Whether somebody plays for the first time: no lesson, no run saved, and none counted. */
  const isNew = (): boolean => {
    if (seen("lesson")) return false;
    const run = game.run();
    if (run === null || run.loaded.status !== "empty" || run.canContinue) return false;
    const { profile } = run;
    return profile === null || (profile.loaded.status === "empty" && profile.totals.runs === 0);
  };
  /** Whether they were as the title came up. It is asked on every frame, and a run's view isn't small. */
  let fresh: boolean | null = null;

  /** How long the title has been back since the lesson, up to its guard time (`startDaily`). */
  let backMs = SCREEN_GUARD_MS;

  /** Back to the title behind the lesson, which has been offered now. */
  const leave = (): void => {
    lesson = null;
    backMs = 0;
    paused = false;
    held = false;
    fresh = null;
    mark("lesson");
  };
  /** After a press that may have started a run. */
  const begun = (): void => {
    if (game.waiting) return;
    // Somebody who starts a run has said what they think of the lesson.
    hints.clear();
    mark("lesson");
    store();
  };
  const pause = (): void => {
    if (lesson === null) game.pause?.();
    else if (lesson.screen !== "end") paused = true;
    store();
  };
  const onVisibility = (): void => {
    if (page?.hidden() && lesson !== null) pause();
  };
  const onLost = (): void => {
    // The run's game listens for itself.
    if (lesson !== null) pause();
    else store();
  };
  page?.events.addEventListener("visibilitychange", onVisibility);
  page?.events.addEventListener("blur", onLost);
  page?.events.addEventListener("webglcontextlost", onLost, { capture: true });
  const picture = page === null ? null : watchPicture(page.events, page.reloads);
  const unseen = (): boolean => picture !== null && picture.lost() !== null;

  /** Back at the lesson's oche. */
  const goOn = (): void => {
    heldMs = guardMs;
    screenMs = 0;
  };

  const atEnd = (): boolean => lesson?.screen === "end";
  const stopped = (): boolean => paused || held;
  const ready = (): boolean => !stopped() && screenMs >= SCREEN_GUARD_MS;

  const watch = (events: readonly PlayEvent[], dtMs: number): void => {
    if (hints.hint === null && seen("hazard") && seen("bust")) return;
    const { state, config } = game;
    const levels = (config.hazards ?? []).map((h) => hazardLevel(state.inForce[h.id]));
    hints.step(dtMs, {
      hazard: levels.length > 0 && levels.every((level) => level > 0),
      // Where another bed ends the leg too, the hint would be wrong, so it keeps for the next bust.
      bust:
        events.some(
          (e) =>
            e.type === "landed" &&
            e.match.some((m) => m.type === "bust" && config.seats[m.player]?.kind === "human"),
        ) && endsOnDoubles(state, config),
      // What a new hazard does stands there until it acts, and so does what was just earned.
      taken: () =>
        state.phase === "leg-over" ||
        levels.includes(0) ||
        (game.hudRun()?.progress?.toasts.length ?? 0) > 0,
      on: terms,
    });
  };

  const guide: Pick<
    RunGame,
    | "config"
    | "state"
    | "venue"
    | "nextVenue"
    | "waiting"
    | "boss"
    | "shut"
    | "marks"
    | "shutDoubles"
    | "paused"
    | "held"
    | "step"
    | "idle"
    | "resultAction"
    | "hudRun"
    | "guide"
    | "startLesson"
    | "newRun"
    | "confirmNewRun"
    | "startDaily"
    | "continueDaily"
    | "chooseStyle"
    | "back"
    | "pause"
    | "resume"
    | "settingsOver"
    | "quitToMenu"
    | "shopAction"
    | "leaveShop"
    | "dispose"
  > = {
    get config() {
      return (lesson ?? game).config;
    },
    get state(): PlayState {
      return (lesson ?? game).state;
    },
    get venue() {
      return lesson === null ? game.venue : "back-room";
    },
    get nextVenue() {
      return lesson === null ? (game.nextVenue ?? null) : null;
    },
    get waiting() {
      return lesson === null ? game.waiting : stopped() || lesson.screen !== null;
    },
    get boss() {
      return lesson === null && game.boss === true;
    },
    get shut() {
      return lesson === null ? (game.shut ?? []) : [];
    },
    get marks() {
      return lesson === null ? (game.marks ?? NO_MARKS) : NO_MARKS;
    },
    get shutDoubles() {
      return lesson === null ? (game.shutDoubles ?? []) : [];
    },
    get paused() {
      return lesson === null ? game.paused === true : stopped();
    },
    get held() {
      return lesson === null ? game.held : held;
    },
    step(input, dtMs) {
      if (lesson === null) {
        const events = game.step(input, dtMs);
        watch(events, dtMs);
        return events;
      }
      if (unseen()) pause();
      if (stopped() || lesson.screen !== null) return [];
      heldMs = Math.max(0, heldMs - dtMs);
      const events = lesson.step({ ...input, throw: input.throw && heldMs === 0 }, dtMs);
      screenMs = 0;
      // It is done with the last step, whatever the player does with the card after it.
      if (atEnd()) mark("lesson");
      return events;
    },
    idle(dtMs) {
      store();
      if (lesson !== null) {
        if (unseen()) pause();
        if (!stopped()) screenMs += dtMs;
        return;
      }
      backMs = Math.min(SCREEN_GUARD_MS, backMs + dtMs);
      game.idle?.(dtMs);
      if (game.paused === true) return;
      hints.wait({ shop: () => game.hudRun()?.screen === "shop", on: terms });
    },
    resultAction() {
      if (lesson === null) game.resultAction();
    },
    hudRun() {
      return lesson === null ? game.hudRun() : null;
    },
    guide(): HudGuideInput {
      if (lesson !== null) {
        const { view, screen, shop } = lesson;
        return {
          title: null,
          hint: null,
          lesson: {
            ...view,
            number: LESSON_STEPS.indexOf(view.step) + 1,
            count: LESSON_STEPS.length,
            screen,
            paused: paused && !held,
            held,
            lostPicture: picture?.lost() ?? null,
            shop,
          },
        };
      }
      const title = atTitle();
      if (!title) fresh = null;
      else fresh ??= isNew();
      return { title: title ? (fresh ? "new" : "known") : null, hint: hints.hint, lesson: null };
    },
    startLesson() {
      if (lesson !== null || !atTitle()) return;
      hints.clear();
      lesson = createLesson();
      paused = false;
      goOn();
    },
    newRun(seed) {
      if (lesson !== null) {
        if (lesson.screen !== "end" || !ready()) return;
        leave();
      }
      game.newRun?.(seed);
      begun();
    },
    confirmNewRun() {
      if (lesson !== null) return;
      game.confirmNewRun?.();
      begun();
    },
    startDaily(day) {
      // The title is behind the lesson, and nothing starts from there. Nor just after it: the press was
      // meant for the lesson's last button.
      if (lesson !== null || backMs < SCREEN_GUARD_MS) return;
      game.startDaily?.(day);
      begun();
    },
    continueDaily() {
      if (lesson === null) game.continueDaily?.();
    },
    chooseStyle(style) {
      game.chooseStyle?.(style);
      begun();
    },
    back() {
      if (lesson === null) game.back?.();
      else if (lesson.screen === "end" && ready()) leave();
    },
    pause,
    resume() {
      if (lesson === null) {
        game.resume?.();
        return;
      }
      if (!paused || held || unseen()) return;
      paused = false;
      goOn();
    },
    settingsOver(open) {
      if (lesson === null) {
        game.settingsOver?.(open);
      } else if (open) {
        if (paused || lesson.screen !== null) return;
        held = true;
        store();
      } else if (held) {
        held = false;
        if (!paused) goOn();
      }
    },
    quitToMenu() {
      if (lesson !== null) leave();
      else game.quitToMenu?.();
    },
    shopAction(action) {
      if (lesson === null) return game.shopAction?.(action) ?? { ok: false, reason: "closed" };
      return ready() ? lesson.shopAction(action) : { ok: false, reason: "closed" };
    },
    leaveShop() {
      if (lesson === null) {
        game.leaveShop?.();
        return;
      }
      if (lesson.screen !== "shop" || !ready()) return;
      lesson.leaveShop();
      heldMs = guardMs;
    },
    dispose() {
      page?.events.removeEventListener("visibilitychange", onVisibility);
      page?.events.removeEventListener("blur", onLost);
      page?.events.removeEventListener("webglcontextlost", onLost, { capture: true });
      picture?.dispose();
      game.dispose?.();
    },
  };
  return Object.create(game, Object.getOwnPropertyDescriptors(guide)) as RunGame;
}
