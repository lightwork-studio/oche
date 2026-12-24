import type { Vec2 } from "../core/vec2";

/**
 * The Flick controls: the dart is thrown with a quick push, up with the mouse while its button is held, or up
 * with the right stick. With the mouse the dart leaves as the button is let go, with the stick as it gets to
 * the top. The push decides where the dart goes from the reticle:
 *
 * - **Direction.** Straight up is straight. A push that leans past `CLEAN_LEAN` sends the dart to that
 *   side, further the more it leans.
 * - **Speed.** What counts is how long the push takes, not how far it goes. One that takes too long is
 *   soft and the dart drops. One that is over too soon is hard and the dart climbs.
 *
 * In between is a clean throw, which goes exactly where the reticle is. A push a hand makes without
 * thinking is one, so in the same hands Flick throws as well as a click does, and what is left to learn
 * is the same: when to let go. It has no randomness: the same push always does the same.
 *
 * **Fair on every setup.** Lengths only count against each other, so neither the mouse's speed nor the
 * window's size changes a throw, as long as the whole push is seen. The pointer is held for that
 * (`pointer-hold.ts`): the edge of the screen would cut a push off and make it look too fast. Where the
 * browser doesn't allow it, no push counts as hard (`neverHard`). Times come from the events themselves, not
 * from the frame they were seen in, and are read between the samples, so the frame rate changes nothing and
 * the mouse's report rate no more than a few millimetres.
 *
 * This is all outside the core. What comes out is a push in millimetres (`PlayInput.push`), and breath,
 * sway and hazards work on the dart as on any other.
 */

/** A moment of a push: where the hand is, +y up, in any unit, and when, in milliseconds. */
export interface Sample {
  readonly x: number;
  readonly y: number;
  readonly atMs: number;
}

/** A finished push. */
export interface Flick {
  /** How far it leans from straight up, in degrees, positive to the right. */
  readonly leanDeg: number;
  /** How long its middle takes, from a tenth to nine tenths of the way, in milliseconds. */
  readonly tookMs: number;
  /** When that middle begins, in the samples' time. */
  readonly fromMs: number;
}

/** A push may lean this far and still be straight, in degrees. A wrist's own arc stays inside. */
export const CLEAN_LEAN = 10;
/** The fastest and the slowest clean push, in milliseconds. */
export const CLEAN_MS = Object.freeze({ min: 25, max: 150 });
/** How far each degree past the clean lean sends the dart, in millimetres, and the most it can. */
const SIDE_MM = 2.2;
const SIDE_MAX = 90;
/** How far the dart drops for each millisecond a push is too slow, and the most it can. */
const DROP_MM = 0.32;
const DROP_MAX = 90;
/** How far the dart climbs for each millisecond a push is too fast. */
const CLIMB_MM = 1.2;

/** How a throw went, for the player to learn from. */
export interface FlickResult {
  /** Where it sends the dart from the reticle, in board millimetres. */
  readonly push: Vec2;
  readonly speed: "soft" | "clean" | "hard";
  readonly side: "left" | "clean" | "right";
}

/** What `flick` does to the dart. */
export function flickResult({ leanDeg, tookMs }: Pick<Flick, "leanDeg" | "tookMs">): FlickResult {
  const lean = Math.max(0, Math.abs(leanDeg) - CLEAN_LEAN) * Math.sign(leanDeg);
  const x = clamp(lean * SIDE_MM, -SIDE_MAX, SIDE_MAX);
  const slow = Math.max(0, tookMs - CLEAN_MS.max);
  const fast = Math.max(0, CLEAN_MS.min - tookMs);
  const y = fast > 0 ? fast * CLIMB_MM : slow > 0 ? -Math.min(DROP_MAX, slow * DROP_MM) : 0;
  return {
    push: { x, y },
    speed: slow > 0 ? "soft" : fast > 0 ? "hard" : "clean",
    side: x < 0 ? "left" : x > 0 ? "right" : "clean",
  };
}

/**
 * `result` of a push that can't have been too hard, whatever its time says: a stick goes all the way
 * however it is pushed, and a pointer may have been stopped by the edge of the screen.
 */
export function neverHard(result: FlickResult): FlickResult {
  return result.speed === "hard"
    ? { ...result, speed: "clean", push: { x: result.push.x, y: 0 } }
    : result;
}

/** Furthest a push may lean from straight up and still throw, in degrees. */
export const MAX_LEAN = 60;
/** How long the hand may stand still at the end of a push before that makes the push softer. */
export const HOLD_MS = 90;
/** The longest a hand that sends no samples counts as moving, in milliseconds. */
const STILL_MS = 17;

/**
 * The push in `samples`, which end as the dart is let go at `releasedMs`, or null when there is none to
 * throw with: it is shorter than `minLength`, leans too far, or has been drawn back again, which is how a
 * player changes their mind.
 *
 * The push is the last stretch upwards. Drawing back before it is up to the player. A hand that has
 * stopped before it lets go threw softer, so a push made in good time can't be kept for later.
 */
export function readFlick(
  samples: readonly Sample[],
  minLength: number,
  releasedMs: number,
): Flick | null {
  const slack = minLength / 4;
  const last = samples.length - 1;
  // Of tops as high as each other the first counts: at the screen's edge the pointer goes no higher.
  const top = turnBefore(samples, last, 1, slack);
  const bottom = turnBefore(samples, top, -1, slack);
  const end = samples[top];
  const start = samples[bottom];
  const now = samples[last];
  if (end === undefined || start === undefined || now === undefined) return null;
  const rise = end.y - start.y;
  if (rise <= 0 || Math.hypot(end.x - start.x, rise) < minLength) return null;
  if (end.y - now.y > rise / 2) return null;
  const leanDeg = (Math.atan2(end.x - start.x, rise) * 180) / Math.PI;
  if (Math.abs(leanDeg) > MAX_LEAN) return null;
  const push = samples.slice(bottom, top + 1);
  const at = (share: number): number => timeAt(push, start.y + rise * share);
  const held = Math.max(0, releasedMs - end.atMs - HOLD_MS);
  // The slow start and the slow end of a push are where hands and mice differ the most.
  const fromMs = at(0.1);
  return { leanDeg, tookMs: Math.max(0, at(0.9) - fromMs) + held, fromMs };
}

/**
 * Where the hand last turned before the sample `from`, going back in time: its highest point with `sign`
 * 1, its lowest with -1. A tremble smaller than `slack` is no turn.
 */
function turnBefore(samples: readonly Sample[], from: number, sign: 1 | -1, slack: number): number {
  let best = from;
  for (let i = from - 1; i >= 0; i--) {
    const above = ((samples[i]?.y ?? 0) - (samples[best]?.y ?? 0)) * sign;
    if (sign === 1 ? above >= 0 : above > 0) best = i;
    else if (above < -slack) break;
  }
  return best;
}

/** When a push went through the height `y`, between the last sample under it and the one after. */
function timeAt(push: readonly Sample[], y: number): number {
  let under = push[0];
  for (const sample of push) {
    if (sample.y > y && under !== undefined) {
      // A mouse says nothing while it stands still, so a long gap is mostly standing still.
      const from = Math.max(under.atMs, sample.atMs - STILL_MS);
      const share = (y - under.y) / (sample.y - under.y);
      return from + (sample.atMs - from) * clamp(share, 0, 1);
    }
    under = sample;
  }
  return under?.atMs ?? 0;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}
