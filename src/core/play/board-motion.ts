import { normalizeDeg, turnPoint } from "../board/geometry";
import type { Vec2 } from "../vec2";

/**
 * Where the board hangs: how a board that turns and swings maps onto the board at rest.
 *
 * A moving board is the same board somewhere else, never a new one. Its pose is a turn about its
 * own centre and then a shift of that centre, and everything that has to agree on it goes through
 * the two functions here: the aim that leads it, the hit test, the darts stuck in it and the drawn
 * board (`BoardMesh.pose`). So a dart scores the bed it is drawn in, however the board moves.
 */
export interface BoardPose {
  /** How far the board has turned about its centre, clockwise, in degrees. */
  readonly turnDeg: number;
  /** How far its centre is from where it hangs at rest, in millimetres. */
  readonly shift: Vec2;
}

/** A board whose centre is where it hangs at rest. */
export const NO_SHIFT: Vec2 = Object.freeze({ x: 0, y: 0 });

/** Where `point` of the board at rest is in front of the player, on the board in `pose`. */
export function inFront(point: Vec2, pose: BoardPose): Vec2 {
  const { x, y } = pose.shift;
  const turned = turnPoint(point, pose.turnDeg);
  return x === 0 && y === 0 ? turned : { x: turned.x + x, y: turned.y + y };
}

/** The point of the board at rest that is at `point` in front of the player, in `pose`. */
export function onBoard(point: Vec2, pose: BoardPose): Vec2 {
  const { x, y } = pose.shift;
  const from = x === 0 && y === 0 ? point : { x: point.x - x, y: point.y - y };
  return turnPoint(from, -pose.turnDeg);
}

/** The angle `share` of the way from `from` to `to`, in degrees, the shorter way round. */
export function turnedShare(from: number, to: number, share: number): number {
  const way = normalizeDeg(to - from);
  return normalizeDeg(from + (way > 180 ? way - 360 : way) * share);
}

/**
 * The heavy swell: two rolls of the sea across, one long and one shorter, and a gentler heave up and
 * down. Their periods don't divide each other, so the swing doesn't settle into one beat, and all
 * are several seconds long: the board can be followed by eye, never faster than about 1.2 times
 * its reach a second.
 */
const ROLL = Object.freeze({ long: 0.72, longMs: 6200, short: 0.28, shortMs: 3700 });
/** How far a swell heaves the board up and down, as a share of how far it swings across. */
export const HEAVE_SHARE = 0.3;
const HEAVE_MS = 4900;

/**
 * How far a board that swings by up to `swellMm` to either side has swung at `timeMs` of the leg.
 * It is smooth in time and depends on nothing but the leg's clock, so a saved leg goes on with the
 * same waves. Never more than `swellMm` across, and `HEAVE_SHARE` of it up and down.
 */
export function swellShift(swellMm: number, timeMs: number): Vec2 {
  if (swellMm === 0) return NO_SHIFT;
  const wave = (ms: number): number => Math.sin((2 * Math.PI * timeMs) / ms);
  return {
    x: swellMm * (ROLL.long * wave(ROLL.longMs) + ROLL.short * wave(ROLL.shortMs)),
    y: swellMm * HEAVE_SHARE * wave(HEAVE_MS),
  };
}

/** How long a board that hangs on one nail takes to rock there and back, in milliseconds. */
export const ROCK_MS = 3900;

/** How far a board that rocks by up to `rockDeg` to either side has at `timeMs` of the leg, in degrees. */
export function rockAt(rockDeg: number, timeMs: number): number {
  return rockDeg === 0 ? 0 : rockDeg * Math.sin((2 * Math.PI * timeMs) / ROCK_MS);
}
