import type { PlayPhase } from "../../core/play/play";

/**
 * How the player's hand moves: it brings a dart up, draws it back a little, lets go, follows
 * through and drops out of view for the next dart. Plain data and pure functions, stepped with the
 * game's fixed steps, so a seed replays the same hand.
 *
 * The hand only follows the game. A throw starts from wherever the hand is, on the very step the
 * dart leaves, and the hand catches up with it over the next few frames. A player who clicks while
 * the hand is still fetching a dart throws just as fast as one who waits.
 */

/** Where the hand is, relative to holding a dart ready at the release point. */
export interface HandPose {
  /** How far the hand is drawn back from the release point along the dart, in millimetres. */
  readonly back: number;
  /** How far the wrist has snapped forward, in radians. */
  readonly flick: number;
  /** How far the hand has dropped away along the arm: 0 in place, 1 out of view. */
  readonly retreat: number;
  /** Whether the fingers hold a dart. Otherwise the hand is open. */
  readonly holding: boolean;
}

/**
 * - `away`: out of view, or on its way there. It isn't the player's throw.
 * - `ready`: bringing a dart up, then holding it, drawn back.
 * - `throw`: letting go and following through.
 */
export type HandClip = "away" | "ready" | "throw";

export interface HandState {
  readonly clip: HandClip;
  /** Time in the clip, in milliseconds. */
  readonly ageMs: number;
  /** The pose the clip started from. */
  readonly from: HandPose;
}

/** What the hand follows. */
export interface HandCue {
  /** Whether the player's visit is on, with no screen waiting. */
  readonly yours: boolean;
  readonly phase: PlayPhase;
  /** Whether a dart left the player's hand in this step. */
  readonly released: boolean;
  /** Whether the visit has another dart after the one in the air. */
  readonly more: boolean;
}

const OUT: HandPose = Object.freeze({ back: 0, flick: 0, retreat: 1, holding: false });

export const HAND_START: HandState = Object.freeze({ clip: "away", ageMs: 0, from: OUT });

/** The moments of the hand's clips, in milliseconds from their start. */
export const HAND_MS = Object.freeze({
  /** Letting go: from where the hand was to the end of the follow-through. */
  snap: 60,
  /** The follow-through is held until here, then the hand goes for the next dart. */
  follow: 130,
  /** Dropping out of view, when the hand was in view. */
  drop: 110,
  /** Bringing the next dart up. */
  raise: 170,
  /** A beat with the dart held still, before the hand draws back. */
  rest: 160,
  /** Drawing the dart back. */
  draw: 320,
});

/** How far the hand draws the dart back, and how far it follows through, in millimetres. */
export const DRAW_BACK_MM = 48;
export const FOLLOW_THROUGH_MM = 34;
/** How far the wrist cocks as it draws back, and snaps forward as it lets go, in radians. */
const COCK_RAD = -0.16;
const FLICK_RAD = 0.5;

/** Moves the hand on by `dtMs`, after the game's own step. */
export function stepHand(state: HandState, cue: HandCue, dtMs: number): HandState {
  const start = (clip: HandClip): HandState => ({ clip, ageMs: 0, from: handPose(state) });
  if (cue.released) return start("throw");
  const aged: HandState = { ...state, ageMs: state.ageMs + dtMs };
  if (state.clip === "throw" && aged.ageMs < HAND_MS.follow) return aged;
  const wanted = cue.yours && (cue.phase === "aiming" || (cue.phase === "flight" && cue.more));
  const clip: HandClip = wanted ? "ready" : "away";
  if (state.clip === clip) return aged;
  // The follow-through ends in the pose it held, not where this step would take it.
  return start(clip);
}

/**
 * The hand's pose now. With `reducedMotion` it doesn't travel: it is in place or gone, opens as the
 * dart leaves, and has the next dart once it would have fetched it.
 */
export function handPose(state: HandState, reducedMotion = false): HandPose {
  const { clip, ageMs, from } = state;
  switch (clip) {
    case "away": {
      if (reducedMotion) return OUT;
      const t = easeIn(ageMs / HAND_MS.drop);
      return { ...mix(from, OUT, t), flick: from.flick, holding: from.holding };
    }
    case "ready": {
      const up = pickUpMs(from);
      if (reducedMotion) {
        // Fetching a dart after a throw takes a moment. A visit's first dart is simply there.
        const has = up === 0 || ageMs >= up;
        return { back: 0, flick: 0, retreat: 0, holding: has };
      }
      if (ageMs < up) {
        return {
          ...mix(from, OUT, easeIn(ageMs / HAND_MS.drop)),
          flick: from.flick,
          holding: from.holding,
        };
      }
      // A hand that still holds a dart comes back from where it is.
      const base = from.holding ? from : OUT;
      const low = 1 - easeOut((ageMs - up) / HAND_MS.raise);
      const drawn = easeInOut((ageMs - up - HAND_MS.raise - HAND_MS.rest) / HAND_MS.draw);
      return {
        back: base.back * low + DRAW_BACK_MM * drawn,
        flick: base.flick * low + COCK_RAD * drawn,
        retreat: base.retreat * low,
        holding: true,
      };
    }
    case "throw": {
      if (reducedMotion) return { back: 0, flick: 0, retreat: 0, holding: false };
      const t = easeOut(ageMs / HAND_MS.snap);
      const through = { back: -FOLLOW_THROUGH_MM, flick: FLICK_RAD, retreat: 0, holding: false };
      return { ...mix(from, through, t), holding: false };
    }
  }
}

/** How long the hand takes to drop out of view before it comes up with a dart. */
function pickUpMs(from: HandPose): number {
  return from.retreat >= 1 || from.holding ? 0 : HAND_MS.drop;
}

function mix(a: HandPose, b: HandPose, t: number): Omit<HandPose, "holding"> {
  return {
    back: a.back + (b.back - a.back) * t,
    flick: a.flick + (b.flick - a.flick) * t,
    retreat: a.retreat + (b.retreat - a.retreat) * t,
  };
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function easeIn(x: number): number {
  return clamp01(x) ** 2;
}

function easeOut(x: number): number {
  return 1 - (1 - clamp01(x)) ** 3;
}

function easeInOut(x: number): number {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}
