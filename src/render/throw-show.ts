import type * as THREE from "three";
import type { BoardPose } from "../core/play/board-motion";
import type { PlayEvent, PlayPhase } from "../core/play/play";
import type { Vec2 } from "../core/vec2";
import type { FlightPath } from "./dart";
import { HAND_START, type HandClip, handPose, stepHand } from "./hand/hand-motion";
import { createHandView } from "./hand/hand-view";
import { addLandings, LANDING_START, stepLandings } from "./landing";
import type { Reflections } from "./reflections";
import { createThrowVfx, type Trail } from "./throw-vfx";

/**
 * What a throw looks like beyond the darts themselves: the player's hand, the trail behind the dart
 * in the air and the mark each dart leaves as it lands. It follows the game's state and events, and
 * the game never waits for it.
 */
export interface ThrowShow {
  /** What the show adds to the scene of the board. */
  readonly object: THREE.Object3D;
  /** Moves the marks on by one step. They go on through a hit-stop, as the camera shake does. */
  stepMarks(dtMs: number): void;
  /** Drops the marks on show and the end of the last trail, for a leg that starts afresh. */
  clearMarks(): void;
  /** Moves the hand on by one step, after the game's own, and marks the darts that landed. */
  step(cue: ShowCue, events: readonly PlayEvent[], dtMs: number): void;
  /** Sets up the frame that is about to be drawn. */
  pose(view: ShowView): void;
  /** Has the graphics driver start on the hand's shaders (`HandView.compile`). */
  compile(renderer: THREE.WebGLRenderer): void;
  /** Draws the hand over the frame `eye` has drawn. */
  renderHand(renderer: THREE.WebGLRenderer, eye: THREE.PerspectiveCamera): void;
  setLight(level: number): void;
  resize(aspect: number, fovDeg: number): void;
  summary(): ShowSummary;
  /**
   * Draws the hand holding a dart, the open hand, a trail and a mark once, whatever is on show, so
   * that the GPU has every shader and buffer of a throw before the first one. `draw` draws the
   * board's scene.
   */
  warmUp(renderer: THREE.WebGLRenderer, path: FlightPath, draw: () => void): void;
  dispose(): void;
}

export interface ShowCue {
  /** Whether the player's own visit is on, with no screen waiting. */
  readonly yours: boolean;
  readonly phase: PlayPhase;
  /** Darts left in the visit, with the one in the air. */
  readonly dartsLeft: number;
}

export interface ShowView {
  /** Where the reticle is, for the hand to follow. */
  readonly reticle: Vec2;
  /** Darts thrown this visit. */
  readonly thrown: number;
  /** Where the board hangs now. */
  readonly board: BoardPose;
  /** The path of the visit's last dart, and how far along it the dart is, or null for none. */
  readonly flight: Trail | null;
  /** How long a dart flies, in milliseconds. */
  readonly flightMs: number;
  readonly reducedMotion: boolean;
  readonly eye: THREE.Vector3;
}

/** The hand and the marks, for the test hook. */
export interface ShowSummary {
  readonly hand: HandClip;
  /** Whether the hand holds a dart in view. */
  readonly dartInHand: boolean;
  /** Where the hand, its sleeve and its dart are on screen (`HandView.footprint`). */
  footprint(): { readonly x: number; readonly y: number }[];
  /** The marks on the board, oldest first. */
  readonly landings: readonly { readonly ring: string; readonly ageMs: number }[];
}

export interface ThrowShowOptions {
  readonly reflections: Reflections;
  /** The board's centre in the world. */
  readonly centre: THREE.Vector3;
  /** The z of what a dart hits at a point in front of the board, in metres from the centre. */
  readonly surfaceZ: (x: number, y: number) => number;
  /** The board's outer edge now, in metres. */
  readonly bodyRadius: () => number;
  /** How far out the surround swings with the board, in metres (`Stage.swingRadius`). 0 left out. */
  readonly swingRadius?: () => number;
}

export function createThrowShow(options: ThrowShowOptions): ThrowShow {
  const hand = createHandView({ reflections: options.reflections });
  const vfx = createThrowVfx(options);
  let motion = HAND_START;
  let landings = LANDING_START;
  /** Time since the last dart stuck, for the end of its trail to run into it. */
  let sinceLandedMs = Number.POSITIVE_INFINITY;
  let reduced = false;

  return {
    object: vfx.object,
    stepMarks(dtMs) {
      landings = stepLandings(landings, dtMs);
      sinceLandedMs += dtMs;
    },
    clearMarks() {
      landings = { ...landings, marks: [] };
      sinceLandedMs = Number.POSITIVE_INFINITY;
    },
    step({ yours, phase, dartsLeft }, events, dtMs) {
      const released = yours && events.some((e) => e.type === "released");
      motion = stepHand(motion, { yours, phase, released, more: dartsLeft > 1 }, dtMs);
      if (events.some((e) => e.type === "landed")) sinceLandedMs = 0;
      landings = addLandings(landings, events);
    },
    pose(view) {
      reduced = view.reducedMotion;
      hand.show(handPose(motion, reduced), view.reticle, view.thrown);
      const { flight } = view;
      const past = flight === null || flight.progress < 1 ? 0 : sinceLandedMs / view.flightMs;
      vfx.draw({
        trail: flight === null ? null : { ...flight, progress: flight.progress + past },
        marks: landings.marks,
        board: view.board,
        reducedMotion: reduced,
        eye: view.eye,
      });
    },
    compile: (renderer) => hand.compile(renderer),
    renderHand: (renderer, eye) => hand.render(renderer, eye),
    setLight: (level) => hand.setLight(level),
    resize: (aspect, fovDeg) => hand.resize(aspect, fovDeg),
    summary() {
      const pose = handPose(motion, reduced);
      return {
        hand: motion.clip,
        dartInHand: pose.holding && pose.retreat < 1,
        footprint: () => hand.footprint(),
        landings: landings.marks.map(({ ring, ageMs }) => ({ ring, ageMs })),
      };
    },
    warmUp(renderer, path, draw) {
      const rest = { back: 0, flick: 0, retreat: 0 };
      const centre = { x: 0, y: 0 };
      vfx.draw({
        trail: { path, progress: 0.6, sizeAt: () => 1 },
        marks: [{ id: 1, ring: "bull", at: centre, turnDeg: 0, ageMs: 100 }],
        board: { turnDeg: 0, shift: centre },
        reducedMotion: false,
        eye: options.centre,
      });
      draw();
      for (const holding of [true, false]) {
        hand.show({ ...rest, holding }, centre, 0);
        hand.render(renderer);
      }
      hand.show({ ...rest, retreat: 1, holding: false }, centre, 0);
    },
    dispose() {
      hand.dispose();
      vfx.dispose();
    },
  };
}
