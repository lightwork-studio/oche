import type { BoardGeometry } from "../../core/board/geometry";
import { currentLeg, currentPlayer, dartsLeft } from "../../core/match/match";
import type { PlayInput } from "../../core/play/play";
import { createRng } from "../../core/rng";
import type { RunSession } from "../../core/run/session";
import type { Vec2 } from "../../core/vec2";

/**
 * A player for the save tests. It needs no steadiness, only variety: it scores and checks out like
 * anybody, and it also throws past the board, runs out of time, goes bust and leaves itself on 1.
 *
 * What it does follows from its seed and the state of play alone, so a leg can be played again.
 *
 * With `flick` its throws go off the reticle now and then, as the Flick controls send them
 * (`PlayInput.push`). Versions before 13 take no notice of that.
 *
 * It plans with plain arithmetic and not with the game's checkout solver, because the recorded ends of
 * the old saves (`record.ts`) must not move when the solver learns something. They do move when
 * `plain` throws differently. `record.ts` also runs it on the code of older versions, so it uses only
 * what those have.
 */
export interface Hand {
  /** What the player does in this step. */
  input(session: Pick<RunSession, "state">): PlayInput;
  /** To be called after every step that landed a dart or ended a visit: it thinks of the next one. */
  next(): void;
}

/**
 * How a hand plays its darts:
 * - `plain` scores on the treble 20 and checks out;
 * - `wild` throws every third dart or so somewhere else;
 * - `slow` stops throwing before one dart in twelve, so the visit runs out;
 * - `greedy` goes on for the treble 20 until it is bust;
 * - `one-left` leaves itself on 1 once it can, with two darts in the single 1 before, so the 1 is what
 *   a rival who shuts numbers has shut.
 */
export const HANDS = ["plain", "wild", "slow", "greedy", "one-left"] as const;
export type HandStyle = (typeof HANDS)[number];

type Ring = "single" | "treble" | "double" | "bull";
const NEVER = Number.POSITIVE_INFINITY;
const PLAYER = 0;
/** A clean flick, and how far off the reticle one that isn't sends the dart at most, each way. */
const STRAIGHT: Vec2 = Object.freeze({ x: 0, y: 0 });
const FLICK_OFF_MM = 40;
const PAST_THE_BOARD: Vec2 = Object.freeze({ x: 0, y: 300 });

export function createHand(seed: string, style: HandStyle, flick = false): Hand {
  const rng = createRng(`${seed}/hand`);
  // A stream of its own, so the hand does the rest as it would with a click.
  const wrist = createRng(`${seed}/flick`);
  let push: Vec2 = STRAIGHT;
  let after = 300;
  let stray: Vec2 | null = null;
  return {
    input({ state }) {
      if (state.phase !== "aiming" || currentPlayer(state.match) !== PLAYER) {
        return { aim: null, breathe: false, throw: false };
      }
      const left = currentLeg(state.match).scores[PLAYER] ?? 0;
      const [number, ring] = target(left, dartsLeft(state.match), style);
      return {
        aim: stray ?? bedAt(state.geometry, number, ring),
        breathe: state.phaseMs >= 100,
        throw: state.phaseMs >= after,
        ...(flick ? { push } : {}),
      };
    },
    next() {
      after = 120 + rng.next() * 500;
      stray = null;
      const off = (): number => (wrist.next() - 0.5) * 2 * FLICK_OFF_MM;
      push = wrist.next() < 0.5 ? STRAIGHT : { x: off(), y: off() };
      const luck = rng.next();
      const angle = rng.next() * 2 * Math.PI;
      if (style === "slow" && luck < 1 / 12) after = NEVER;
      if (luck < (style === "wild" ? 0.35 : 0.04)) {
        const radius = 60 + rng.next() * 110;
        stray =
          luck < 0.02
            ? PAST_THE_BOARD
            : { x: Math.sin(angle) * radius, y: Math.cos(angle) * radius };
      }
    },
  };
}

/** The bed to throw at with `left` to score and `darts` left in the visit. */
function target(left: number, darts: number, style: HandStyle): readonly [number, Ring] {
  if (left === 1) return [1, "single"];
  if (style === "greedy" && left <= 60) return [20, "treble"];
  if (style === "one-left" && left <= 60) {
    const last = left - darts;
    if (last >= 1 && last <= 20) return darts === 1 ? [last, "single"] : [1, "single"];
    if (left <= 21) return [left - 1, "single"];
    return [Math.min(20, left - 4), "single"];
  }
  if (left > 60) return [20, "treble"];
  if (left === 50) return [25, "bull"];
  if (left > 40) return [Math.min(20, left - 32), "single"];
  if (left % 2 === 0) return [left / 2, "double"];
  return [left > 32 ? left - 32 : left > 16 ? left - 16 : 1, "single"];
}

/** The middle of a bed, on a board at rest. */
function bedAt({ rings, segments }: BoardGeometry, number: number, ring: Ring): Vec2 {
  if (ring === "bull") return { x: 0, y: 0 };
  const band = ring === "single" ? rings.outerSingle : rings[ring];
  const at = segments.find((s) => s.segment === number)?.centreDeg ?? 0;
  const angle = (at * Math.PI) / 180;
  const radius = (band.inner + band.outer) / 2;
  return { x: Math.sin(angle) * radius, y: Math.cos(angle) * radius };
}
