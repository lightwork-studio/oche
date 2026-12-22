import type { Vec2 } from "../core/vec2";

/**
 * The camera's moves at the big moments, as plain data and pure functions: a quick punch-in on the
 * dart that did it, and a slow push-in while the player stands on a finishing double.
 *
 * A move only zooms the picture, about one point of the board: the frame that is drawn is a part of
 * the resting view, enlarged. The camera itself never moves, so nothing that reads the game through
 * it can tell: the pointer's line of sight, the paths of the darts and what counts as a hit are the
 * same with a move as without one. See `Stage.zoom`.
 */

/** How the picture is zoomed: by how much, and which point of the board stays where it is. */
export interface Zoom {
  readonly by: number;
  /** In board millimetres. */
  readonly about: Vec2;
}

/** A zoom as the numbers it is blended in: moves between two zooms then run straight. */
interface Frame {
  readonly by: number;
  /** How far the picture is shifted, in board millimetres at the resting size: `(by - 1) * about`. */
  readonly x: number;
  readonly y: number;
}

export type CameraMoveKind = "punch" | "push" | "home";

export interface CameraState {
  /** The move under way or held, or null while the camera is at rest. */
  readonly move: {
    readonly kind: CameraMoveKind;
    readonly from: Frame;
    readonly to: Frame;
    readonly ageMs: number;
    /** How long the move takes, and how long it is held before it goes home by itself. */
    readonly ms: number;
    readonly holdMs: number;
    /** How long it then takes to go home. */
    readonly homeMs: number;
  } | null;
}

export const CAMERA_AT_REST: CameraState = Object.freeze({ move: null });

const REST: Frame = Object.freeze({ by: 1, x: 0, y: 0 });

export interface Punch {
  readonly by: number;
  readonly ms: number;
  readonly holdMs: number;
  readonly homeMs: number;
}

/** The slow push-in on a finishing double: how far, how slowly, and how it lets go. */
export const PUSH = Object.freeze({ by: 1.09, ms: 5000, homeMs: 420 });

/**
 * Window shapes (width / height) between which the push-in goes from nothing to all of it. The
 * enlarged picture takes the player's hand out towards the lower right corner. In a window squarer
 * than about 4:3 the hand is beside the settings button already, so there the camera stays put.
 */
const PUSH_ROOM = { none: 1.35, all: 1.5 } as const;

/** How far the push-in goes in a window of `aspect` (width / height). 1 is not at all. */
export function pushBy(aspect: number): number {
  const { none, all } = PUSH_ROOM;
  return 1 + (PUSH.by - 1) * Math.min(1, Math.max(0, (aspect - none) / (all - none)));
}

/** How fast the camera is home when the player plays on. */
export const SKIP_MS = 140;

export function punchIn(state: CameraState, about: Vec2, punch: Punch): CameraState {
  return start(state, "punch", frameOf({ by: punch.by, about }), punch);
}

/**
 * Starts the push-in, or turns the one under way to another point or size. A push-in that is there
 * already, or a punch-in, goes on as it is. One that goes nowhere (`by` 1) lets go.
 */
export function pushIn(state: CameraState, about: Vec2, by: number = PUSH.by): CameraState {
  const { ms, homeMs } = PUSH;
  if (by <= 1) return letGo(state);
  const to = frameOf({ by, about });
  const { move } = state;
  if (move?.kind === "punch") return state;
  const same = move !== null && move.to.by === to.by && move.to.x === to.x && move.to.y === to.y;
  if (move?.kind === "push" && same) return state;
  return start(state, "push", to, { ms, holdMs: Number.POSITIVE_INFINITY, homeMs });
}

/** Lets a push-in go. A punch-in goes home in its own time. */
export function letGo(state: CameraState): CameraState {
  return state.move?.kind === "push" ? home(state, state.move.homeMs) : state;
}

/** Sends a punch-in home at once, when the player plays on. A push-in stays. */
export function skip(state: CameraState): CameraState {
  const { move } = state;
  if (move === null || move.kind === "push") return state;
  return move.kind === "home" && move.ms - move.ageMs <= SKIP_MS ? state : home(state, SKIP_MS);
}

export function stepCamera(state: CameraState, dtMs: number): CameraState {
  const { move } = state;
  if (move === null) return state;
  const ageMs = move.ageMs + dtMs;
  const moved: CameraState = { move: { ...move, ageMs } };
  if (ageMs < move.ms + move.holdMs) return moved;
  return move.kind === "home" ? CAMERA_AT_REST : home(moved, move.homeMs);
}

/** How the picture is zoomed now, or null at rest. */
export function zoomOf(state: CameraState): Zoom | null {
  const { by, x, y } = frameNow(state);
  if (by - 1 < 1e-6) return null;
  return { by, about: { x: x / (by - 1), y: y / (by - 1) } };
}

function start(
  state: CameraState,
  kind: CameraMoveKind,
  to: Frame,
  { ms, holdMs, homeMs }: Omit<Punch, "by">,
): CameraState {
  return { move: { kind, from: frameNow(state), to, ageMs: 0, ms, holdMs, homeMs } };
}

function home(state: CameraState, ms: number): CameraState {
  return start(state, "home", REST, { ms, holdMs: 0, homeMs: 0 });
}

function frameOf({ by, about }: Zoom): Frame {
  return { by, x: (by - 1) * about.x, y: (by - 1) * about.y };
}

function frameNow({ move }: CameraState): Frame {
  if (move === null) return REST;
  const u = Math.min(1, Math.max(0, move.ageMs / move.ms));
  // A punch lands hard. Everything else starts and ends softly.
  const t = move.kind === "punch" ? 1 - (1 - u) ** 3 : u * u * (3 - 2 * u);
  const { from, to } = move;
  return {
    by: from.by + (to.by - from.by) * t,
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
  };
}
