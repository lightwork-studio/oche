import { type CrowdReaction, REACTION_SOUND_MS } from "../audio/cues";
import {
  dartPoint,
  type PlayConfig,
  type PlayEvent,
  type PlayState,
  type PlaySummary,
  summarizePlay,
} from "../core/play/play";
import type { Vec2 } from "../core/vec2";
import {
  CAMERA_AT_REST,
  type CameraMoveKind,
  type CameraState,
  letGo,
  type Punch,
  punchIn,
  pushBy,
  pushIn,
  skip,
  stepCamera,
  type Zoom,
  zoomOf,
} from "./camera-move";
import {
  CROWD_START,
  type CrowdMood,
  react,
  reactionOf,
  settle,
  stepCrowd,
} from "./crowd/crowd-motion";
import type { CrowdMoment } from "./crowd/crowd-view";
import { FANFARES, type FanfareAt, type FanfareKind } from "./crowd/fanfare";
import type { Cues } from "./juice";
import { crowdLevel } from "./sound-cues";

/**
 * The big moments: what the camera, the crowd and the air in the room do about a 180, a checkout, a
 * bust, a beaten boss, a won run, and a finish that is on. It only watches the game. It draws
 * nothing at random and moves in the game's fixed steps, so a moment always looks the same.
 *
 * The crowd's reactions come from the juice's `Cues.crowd`, the ones the sound plays, so what is
 * seen and what is heard agree.
 */
export interface Moments {
  /**
   * Moves everything on by one step, also through a hit-stop and behind a screen. `playsOn` says
   * that the player clicked, which sends a punch-in home.
   */
  step(dtMs: number, playsOn: boolean): void;
  /** Reacts to a step of the game. */
  watch(step: WatchedPlay): void;
  /**
   * Starts a fanfare: the light on the crowd swells, and things fly. Different kinds overlap. One
   * of a kind that is still under way finishes instead, so nothing in the air vanishes.
   */
  celebrate(kind: FanfareKind): void;
  /** Lets a finish go behind a screen. What the crowd is up to plays on. */
  wait(): void;
  /**
   * Has the crowd let go of what it is reacting to and settle, because time stops or the leg is
   * over. Says whether it can still be heard: then its sound has to stop too (`AudioOut.hush`). It
   * is heard for a little longer than it is seen.
   */
  hush(): boolean;
  /** Starts afresh with a new leg: the last one's moments are over. The crowd isn't cut off. */
  reset(): void;
  /** How the picture is zoomed now, or null: always null with reduced motion. */
  zoom(reducedMotion: boolean): Zoom | null;
  readonly crowd: CrowdMoment;
  summary(reducedMotion: boolean): MomentsSummary;
}

export interface WatchedPlay {
  readonly state: PlayState;
  readonly config: PlayConfig;
  readonly events: readonly PlayEvent[];
  readonly cues: Cues;
  /** Whether the player's visit is on, rather than the opponent's. */
  readonly yours: boolean;
  /** Whether this step won the player the run. */
  readonly runWon: boolean;
  /** Whether it won them a boss's leg with the run still going on. */
  readonly bossBeaten?: boolean;
  /** The window's shape, width / height. */
  readonly aspect: number;
  /** How lively the crowd is by itself, from 0 to 1. Their meter in the league when left out. */
  readonly energy?: number;
}

/** The moments, for the test hook. */
export interface MomentsSummary {
  /** What the camera is doing, or null at rest and with reduced motion. */
  readonly camera: (Zoom & { readonly kind: CameraMoveKind }) | null;
  readonly crowd: {
    /** The reaction under way, or null, also while they let go of one before its time. */
    readonly reaction: CrowdReaction["kind"] | null;
    readonly lean: number;
    readonly energy: number;
  };
  readonly fanfares: readonly FanfareKind[];
}

/**
 * The punch-ins, for the player's moments and, smaller, the opponent's. They are home again before
 * the darts are pulled out (`visitPauseMs`), so nobody ever aims through one.
 */
export const PUNCHES: Readonly<
  Record<"maximum" | "checkout", { readonly you: Punch; readonly them: Punch }>
> = Object.freeze({
  maximum: {
    you: { by: 1.32, ms: 130, holdMs: 480, homeMs: 480 },
    them: { by: 1.14, ms: 160, holdMs: 380, homeMs: 480 },
  },
  checkout: {
    you: { by: 1.45, ms: 150, holdMs: 500, homeMs: 480 },
    them: { by: 1.2, ms: 180, holdMs: 420, homeMs: 480 },
  },
});

/** The camera pushes in once a finish takes one dart and the player has this many left, or fewer. */
export const PUSH_DARTS = 2;

/** How tense a finish makes the crowd: some, while it takes more than one dart, and all at one. */
const TENSION = { route: 0.4, dart: 1 } as const;

export function createMoments(): Moments {
  let camera: CameraState = CAMERA_AT_REST;
  let mood: CrowdMood = CROWD_START;
  let drift = { tension: 0, energy: CROWD_START.energy };
  /** How much longer the crowd's reactions are heard, in milliseconds. */
  let heardMs = 0;
  let fanfares: readonly FanfareAt[] = [];
  /** The last look at whether a finish is on, and the state it was taken of. */
  let seen: { state: PlayState; finish: Finish | null } | null = null;

  const finishOf = (state: PlayState, config: PlayConfig): Finish | null => {
    // The route only changes with the match, the phase and the board, so it isn't asked every step.
    const same =
      seen !== null &&
      seen.state.match === state.match &&
      seen.state.phase === state.phase &&
      seen.state.geometry === state.geometry;
    if (seen === null || !same) seen = { state, finish: finishIn(summarizePlay(state, config)) };
    return seen.finish;
  };

  const moments: Moments = {
    step(dtMs, playsOn) {
      camera = stepCamera(playsOn ? skip(camera) : camera, dtMs);
      mood = stepCrowd(mood, drift, dtMs);
      heardMs = Math.max(0, heardMs - dtMs);
      if (fanfares.length > 0) {
        fanfares = fanfares
          .map((f) => ({ ...f, ageMs: f.ageMs + dtMs }))
          .filter((f) => f.ageMs < FANFARES[f.kind].ms);
      }
    },
    watch({ state, config, cues, yours, runWon, bossBeaten, aspect, energy }) {
      const finish = finishOf(state, config);
      const tension = finish === null ? 0 : finish.darts === 1 ? TENSION.dart : TENSION.route;
      drift = { tension, energy: energy ?? crowdLevel(state, config) };
      if (cues.crowd !== null) {
        mood = react(mood, cues.crowd);
        heardMs = Math.max(heardMs, REACTION_SOUND_MS[cues.crowd.kind]);
      }

      if (runWon) moments.celebrate("run");
      else if (bossBeaten === true) moments.celebrate("boss");

      const { callout } = cues;
      if (callout?.tone === "maximum" || callout?.tone === "checkout") {
        const punch = PUNCHES[callout.tone][callout.you ? "you" : "them"];
        const dart = cues.madeBy === null ? undefined : state.darts[cues.madeBy];
        const at = dart === undefined ? { x: 0, y: 0 } : dartPoint(state, config, dart);
        camera = punchIn(camera, at, punch);
        // It is the player's crowd: nobody throws anything for the opponent.
        if (callout.you) moments.celebrate(callout.tone);
      } else if (yours && finish !== null && finish.darts === 1 && finish.left <= PUSH_DARTS) {
        camera = pushIn(camera, finish.at, pushBy(aspect));
      } else {
        camera = letGo(camera);
      }
    },
    celebrate(kind) {
      if (fanfares.some((f) => f.kind === kind)) return;
      fanfares = [...fanfares, { kind, ageMs: 0 }];
    },
    wait() {
      camera = letGo(skip(camera));
      drift = { ...drift, tension: 0 };
    },
    hush() {
      const heard = heardMs > 0;
      heardMs = 0;
      if (reactionOf(mood) !== null) mood = settle(mood);
      return heard;
    },
    reset() {
      camera = CAMERA_AT_REST;
      fanfares = [];
    },
    zoom: (reducedMotion) => (reducedMotion ? null : zoomOf(camera)),
    get crowd() {
      return { mood, fanfares };
    },
    summary(reducedMotion) {
      const zoom = moments.zoom(reducedMotion);
      const kind = camera.move?.kind;
      return {
        camera: zoom === null || kind === undefined ? null : { ...zoom, kind },
        crowd: { reaction: reactionOf(mood), lean: mood.lean, energy: mood.energy },
        fanfares: fanfares.map((f) => f.kind),
      };
    },
  };
  return moments;
}

/** A finish that is on: how many darts it takes, how many are left, and where the next one goes. */
interface Finish {
  readonly darts: number;
  readonly left: number;
  readonly at: Vec2;
}

function finishIn(play: PlaySummary): Finish | null {
  const next = play.checkout?.[0];
  if (play.checkout === null || next === undefined) return null;
  // On a turning or swinging board the double doesn't stay put, so the camera goes for the middle.
  const { spinDegPerS, swellMm } = play.conditions;
  const at = spinDegPerS === 0 && swellMm === 0 ? next.aim : { x: 0, y: 0 };
  return { darts: play.checkout.length, left: play.dartsLeft, at };
}
