import { prepareOpponent } from "../core/ai/opponent";
import type { CareerApi } from "../core/career/api";
import {
  boardDone,
  countOf,
  type Drill,
  restoreDrill,
  resultOfDrill,
  snapshotDrill,
  stepDrill,
  wentIn,
} from "../core/career/drills/drill";
import { type CareerEvent, configFor, playConfig, pressureView } from "../core/career/match/match";
import { PLAYER } from "../core/career/match/score";
import type { Career, Gains } from "../core/career/types";
import { DEFAULT_PLAY_TIMING, type PlayConfig, type PlayState } from "../core/play/play";
import { onLeave } from "../platform/leaving";
import type { OpponentPace } from "../platform/settings";
import { heartShown } from "./career-cues";
import { PRESS_GUARD_MS, playEvents } from "./career-game";
import { drillCues } from "./drill-cues";
import { watchPicture } from "./lost-picture";
import { type RunPage, SCREEN_GUARD_MS } from "./run-scene";
import type { OcheGame, OcheInput } from "./throw-scene";

/**
 * A career's training drill at the board (`core/career/drills`), as the scene draws and plays it, on the
 * model of a match (`career-game.ts`).
 *
 * The drill is kept (`keep`) with the last dart of every visit, as it leaves the hand, or once a finish or a
 * bust has ended the visit before that, so three darts at most are thrown between two saves. And whenever the
 * player stops: on a pause, on the way out and when the page is hidden or closed. Its result goes to the
 * career in the step its last dart lands, before anything of it is shown, so nothing can be thrown again.
 * Another window may go on with the career while the drill stands still. Then the player leaves with that one.
 */
export interface DrillGameOptions {
  /** The career, with a drill at the board. */
  readonly career: Career;
  readonly api: Pick<CareerApi, "keepDrill" | "finishDrill" | "canBringLess">;
  /** As in `CareerGameOptions`. */
  keep(
    career: Career,
    leftMs?: () => number,
  ): { readonly note: string | null; readonly career?: Career };
  overtaken(): boolean;
  readonly unsaved: boolean;
  prove(): string | null;
  /** How fast a partner throws. */
  pace(): OpponentPace;
  /** The player has seen the result, stopped the drill, or left it for later. */
  onLeave(career: Career, note: string | null): void;
  /** The page, whose hiding pauses the drill. Null without one. */
  readonly page?: RunPage | null;
}

export interface DrillGame extends OcheGame {
  now(): DrillNow;
  /** On with it: the next darts, the end of a partner's visit, or away from the result. */
  goOn(): void;
  /** Leaves the drill for later. */
  leave(): void;
  /** Ends it here: it then brings what it brings by itself. */
  stop(): void;
}

/** What a finished drill brought. */
export interface DrillOver {
  readonly score: number;
  readonly newBest: boolean;
  readonly gains: Gains;
  /** How much more that is than by itself, from 1 to 1.5. */
  readonly factor: number;
  /** Whether other days of the week can still make it less. */
  readonly canBringLess: boolean;
}

/** The drill as it stands, for its HUD (`ui/career/drill-model.ts`). */
export interface DrillNow {
  readonly drill: Drill;
  /** The best before this one, or null for none. */
  readonly best: number | null;
  readonly over: DrillOver | null;
  /** Whether the result has only just come up, and takes no press yet. */
  readonly unread: boolean;
  /** How strongly the player's heart shows, from 0 to 1, and where it is in its beat. */
  readonly heart: { readonly strength: number; readonly beat: number };
  readonly canSkip: boolean;
  readonly paused: boolean;
  /** Whether it stands still for the settings, with no menu over it. */
  readonly held: boolean;
  /** Whether there is no picture to go on with. */
  readonly lost: boolean;
  /** What went wrong with keeping it, or null. */
  readonly problem: string | null;
}

const RESUME_GUARD_MS = DEFAULT_PLAY_TIMING.rematchGuardMs;
/** How long the last darts are looked at before the result comes over them. */
const OVER_LOOK_MS = 1000;
/** From when a press takes the result away. One before that was meant for the darts. */
const OVER_READ_MS = OVER_LOOK_MS + SCREEN_GUARD_MS;
const QUICK_STEPS = 3;
/** More steps than any visit takes. */
const MOST_STEPS = 20_000;

export function createDrillGame(options: DrillGameOptions): DrillGame {
  const { api, page = null } = options;
  let career = options.career;
  const at = career.drill;
  if (at === null) throw new Error("the career has no drill at the board");
  let { drill } = restoreDrill(at);
  const { rng } = restoreDrill(at);
  const best = career.bests.drills.find((b) => b.drill === at.drill)?.score ?? null;

  /** Whether something has happened since the career was last kept. */
  let dirty = options.unsaved;
  let done = false;
  let paused = false;
  let held = false;
  let problem: string | null = null;
  let over: DrillOver | null = null;
  let overMs = 0;
  /** How long presses still do nothing. */
  let holdMs = 0;
  let nextAsked = false;
  /** Whether the press of the last step brought the next darts, or ended a partner's visit. */
  let spent = false;
  let beatSounds = false;
  let shown: { readonly from: PlayState; readonly state: PlayState } | null = null;

  /** One config for as long as the board counts from the same score, with the hand of the moment. */
  const boardConfig = (): PlayConfig =>
    Object.defineProperty({ ...configFor(drill.match.setup, PLAYER, 1) }, "throw", {
      enumerable: true,
      get: () => playConfig(drill.match).throw,
    }) as PlayConfig;
  let config = boardConfig();
  let configOf = drill.match.setup;
  for (const seat of config.seats) {
    if (seat.kind === "ai") prepareOpponent(seat.profile, drill.match.play.geometry);
  }
  prove();

  const end = (): void => {
    done = true;
    dirty = false;
    paused = false;
    held = false;
  };
  /** Reads the last save back. The drill is tried again at the next chance if it can't be. */
  function prove(): void {
    const wrong = options.prove();
    if (wrong === null) return;
    problem = wrong;
    dirty = true;
  }
  const keep = (leftMs?: () => number): void => {
    const kept = options.keep(career, leftMs);
    problem = kept.note;
    if (kept.career === undefined) {
      dirty = problem !== null;
      return;
    }
    career = kept.career;
    end();
    options.onLeave(career, problem);
  };
  const keepNow = (leftMs?: () => number): void => {
    if (done || !dirty) return;
    dirty = false;
    // Over, it is in the career already, and only what couldn't be saved is tried again.
    if (over === null) career = api.keepDrill(career, snapshotDrill(drill, rng));
    keep(leftMs);
  };
  const finish = (): void => {
    const result = resultOfDrill(drill);
    career = api.finishDrill(career, result);
    const line = career.week.done.find((d) => d.slot === at.slot);
    over = {
      score: result.score,
      newBest: career.bests.drills.some((b) => b.drill === at.drill && b.score !== best),
      gains: line?.gains ?? {},
      factor: line?.factor ?? 1,
      canBringLess: options.api.canBringLess(career, at.slot),
    };
    keep();
  };

  const canPause = (): boolean => !done && over === null && !paused && !held;
  const pause = (): void => {
    if (!canPause()) return;
    paused = true;
    keepNow();
    prove();
  };
  /** The player goes back to the oche, unless another window has gone on with the career meanwhile. */
  const backToOche = (): void => {
    if (options.overtaken()) {
      dirty = true;
      keepNow();
      if (done) return;
    }
    paused = false;
    holdMs = RESUME_GUARD_MS;
  };
  const picture = page === null ? null : watchPicture(page.events, page.reloads);
  const onVisibility = (): void => {
    if (!page?.hidden()) return;
    keepNow();
    pause();
  };
  page?.events.addEventListener("visibilitychange", onVisibility);
  const stayed = page === null ? null : onLeave(page.events, "run", keepNow);
  page?.events.addEventListener("blur", pause);
  page?.events.addEventListener("webglcontextlost", pause, { capture: true });

  const theirVisit = (): boolean =>
    drill.match.play.turn !== PLAYER && drill.match.play.phase !== "visit-over";
  const looking = (): boolean => {
    const { phase } = drill.match.play;
    return phase === "visit-over" || (drill.kind !== "practice-match" && boardDone(drill));
  };
  const canSkip = (): boolean => over === null && (theirVisit() || looking());

  const advance = (input: OcheInput, dtMs: number, next: boolean): readonly CareerEvent[] => {
    const step = stepDrill(drill, { ...input, next }, dtMs, rng);
    if (step.drill === drill) return [];
    ({ drill } = step);
    dirty = true;
    if (drill.match.setup !== configOf) {
      configOf = drill.match.setup;
      config = boardConfig();
    }
    return step.events;
  };

  /** Whether the player's visit has just ended with a dart that wasn't its third: a finish, or a bust. */
  const endedEarly = (before: Drill): boolean => {
    const { play } = drill.match;
    const ended = (phase: PlayState["phase"]): boolean =>
      phase === "visit-over" || phase === "leg-over";
    return (
      play.turn === PLAYER &&
      drill.kind !== "long-breath" &&
      play.darts.length < 3 &&
      ended(play.phase) &&
      !ended(before.match.play.phase)
    );
  };

  /** Whether the dart that has just left the hand is the last before the darts come out. */
  const lastOfVisit = (events: readonly CareerEvent[]): boolean => {
    if (!events.some((e) => e.type === "released" && e.player === PLAYER)) return false;
    const { darts } = drill.match.play;
    return drill.kind === "long-breath" || darts.length >= 3;
  };

  return {
    get config() {
      return config;
    },
    get state() {
      const { play } = drill.match;
      // A breath is one dart of three, so play itself would aim on while the drill looks at it.
      if (play.phase !== "aiming" || !looking()) return play;
      if (shown?.from !== play) shown = { from: play, state: { ...play, phase: "visit-over" } };
      return shown.state;
    },
    venue: "back-room",
    get waiting() {
      return over !== null && overMs >= OVER_LOOK_MS;
    },
    get crowd() {
      return drill.match.setup.stage.crowd;
    },
    get paused() {
      return paused || held;
    },
    get pressSpent() {
      return spent;
    },
    step(input, dtMs) {
      beatSounds = false;
      spent = false;
      if (done) return [];
      if (over !== null) {
        overMs += dtMs;
        return [];
      }
      const guarded = holdMs > 0;
      holdMs = Math.max(0, holdMs - dtMs);
      if ((input.pressed === true || input.throw) && !guarded && canSkip()) nextAsked = true;
      const asked = nextAsked;
      nextAsked = false;
      spent = asked;
      if (asked) holdMs = PRESS_GUARD_MS;
      const none = { ...input, throw: false };
      const hands = guarded || asked || looking() ? none : input;
      const before = drill;
      const beat = drill.match.heart.phase;
      const events: CareerEvent[] = [];
      const pace = options.pace();
      const theirs = theirVisit();
      const rushed = drill.kind === "practice-match" && (asked || (theirs && pace === "instant"));
      if (rushed) {
        // On until the visit on show has ended, or its darts are out.
        const was = drill.match.play.phase === "visit-over";
        for (let i = 0; i < MOST_STEPS && !countOf(drill).over; i++) {
          const { phase } = drill.match.play;
          if (was ? phase !== "visit-over" : phase === "visit-over") break;
          events.push(...advance(none, dtMs, false));
        }
      } else {
        for (let i = theirs && pace === "quick" ? QUICK_STEPS : 1; i > 0; i--) {
          events.push(...advance(hands, dtMs, asked));
          if (!theirVisit()) break;
        }
      }
      beatSounds = drill.match.heart.phase < beat;
      if (countOf(drill).over) finish();
      else if (lastOfVisit(events) || endedEarly(before)) keepNow();
      else if (events.some((e) => e.type === "cleared")) prove();
      return playEvents(events);
    },
    // Once the result is up the scene only calls this, and it is what the time to read it is counted by.
    idle(dtMs) {
      if (!done && over !== null) overMs += dtMs;
    },
    cues: (cues, events, reducedMotion) =>
      drillCues(cues, events, {
        drill,
        good: wentIn(drill),
        heart: beatSounds && !reducedMotion ? heartOf().strength : 0,
      }),
    resultAction() {},
    hudRun: () => null,
    run: () => null,
    pause,
    resume() {
      if (!paused || held || (picture !== null && picture.lost() !== null)) return;
      backToOche();
    },
    settingsOver(open) {
      if (open) {
        if (!canPause()) return;
        held = true;
        keepNow();
        prove();
      } else if (held) {
        held = false;
        if (!paused) backToOche();
      }
    },
    goOn() {
      if (done || paused || held) return;
      if (over === null) nextAsked = holdMs <= 0 && canSkip();
      else if (overMs >= OVER_READ_MS) {
        // The last chance to save a result that couldn't be.
        keepNow();
        if (done) return;
        prove();
        end();
        options.onLeave(career, problem);
      }
    },
    leave() {
      if (done || over !== null) return;
      keepNow();
      if (done) return;
      prove();
      end();
      options.onLeave(career, problem);
    },
    stop() {
      if (done || over !== null) return;
      career = api.finishDrill(career, null);
      keep();
      if (done) return;
      prove();
      end();
      options.onLeave(career, problem);
    },
    now: () => ({
      drill,
      best,
      over: over !== null && overMs >= OVER_LOOK_MS ? over : null,
      unread: over !== null && overMs < OVER_READ_MS,
      heart: heartOf(),
      canSkip: canSkip(),
      paused,
      held,
      lost: picture !== null && picture.lost() !== null,
      problem,
    }),
    dispose() {
      page?.events.removeEventListener("visibilitychange", onVisibility);
      stayed?.();
      page?.events.removeEventListener("blur", pause);
      page?.events.removeEventListener("webglcontextlost", pause, { capture: true });
      picture?.dispose();
    },
  };

  /** The player's heart, while they have a dart to throw. */
  function heartOf(): DrillNow["heart"] {
    if (over !== null || drill.match.play.turn !== PLAYER || looking()) {
      return { strength: 0, beat: 0 };
    }
    const { level, beat } = pressureView(drill.match);
    return { strength: heartShown(level), beat };
  }
}
