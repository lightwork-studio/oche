import type { Ring } from "../core/board/hit-test";
import type { PlayEvent } from "../core/play/play";
import type { Vec2 } from "../core/vec2";

/**
 * What a dart does to the board as it lands: a short mark around its point, in chalk and brass,
 * with a shape of its own for each ring, so it reads without telling colours apart.
 * - **Single:** a puff of sisal, a few specks.
 * - **Double:** two rings.
 * - **Treble:** three rings and a burst of strokes.
 * - **Outer bull:** a dashed ring that turns.
 * - **Bull:** a flash, a ring and a full sunburst.
 * - **Miss:** a chalked cross and dust falling off the wall.
 *
 * With reduced motion nothing spreads, turns or falls: the mark stands still and fades.
 *
 * This file is plain data and pure functions. `drawLanding` says what to draw to a `Brush`, and
 * `throw-vfx.ts` turns that into triangles. The marks step with the game's fixed steps and their
 * scatter comes from the dart's number, so a seed replays the same picture.
 */

/** A mark on the board. */
export interface Landing {
  /** Counts the darts that landed, from 1. */
  readonly id: number;
  readonly ring: Ring;
  /** Where the dart landed, in front of the board, in board millimetres. */
  readonly at: Vec2;
  /** How far the board had turned then, in degrees. */
  readonly turnDeg: number;
  /** How far it had swung then, if it did (`ThrownDart.shift`). */
  readonly shift?: Vec2;
  readonly ageMs: number;
}

export interface LandingState {
  /** The marks on show, oldest first. */
  readonly marks: readonly Landing[];
  /** Darts landed so far. */
  readonly count: number;
}

export const LANDING_START: LandingState = Object.freeze({ marks: Object.freeze([]), count: 0 });

/** How long each ring's mark shows, in milliseconds. */
export const LANDING_MS: Readonly<Record<Ring, number>> = Object.freeze({
  miss: 520,
  single: 360,
  double: 480,
  treble: 560,
  "outer-bull": 560,
  bull: 720,
});

/** Moves the marks on by `dtMs` and drops the ones that are done. */
export function stepLandings(state: LandingState, dtMs: number): LandingState {
  if (state.marks.length === 0) return state;
  const marks = state.marks
    .map((m) => ({ ...m, ageMs: m.ageMs + dtMs }))
    .filter((m) => m.ageMs < LANDING_MS[m.ring]);
  return { ...state, marks };
}

/** Adds a mark for each dart that landed in a step. A dart the timer took never lands. */
export function addLandings(state: LandingState, events: readonly PlayEvent[]): LandingState {
  let next = state;
  for (const event of events) {
    if (event.type !== "landed") continue;
    const { hit, landing, turnDeg, shift } = event.dart;
    const id = next.count + 1;
    const swung = shift === undefined ? {} : { shift };
    const mark: Landing = { id, ring: hit.ring, at: landing, turnDeg, ...swung, ageMs: 0 };
    next = { marks: [...next.marks, mark], count: id };
  }
  return next;
}

/** The inks of the marks, from the palette in `docs/art-direction.md`. */
export type Ink = "chalk" | "brass" | "glint" | "claret" | "good" | "dust" | "shade";

/** What a mark is drawn with, around the dart's point: millimetres, and radians from +x. */
export interface Brush {
  /** A filled disc of light around the point. */
  flash(radius: number, ink: Ink, alpha: number): void;
  /** An arc of a ring, `width` wide, from angle `from` over `sweep`. */
  arc(radius: number, width: number, from: number, sweep: number, ink: Ink, alpha: number): void;
  /** A tapered stroke from (x0, y0), `width` wide, to a point at (x1, y1). */
  stroke(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    width: number,
    ink: Ink,
    alpha: number,
  ): void;
  /** A square speck turned by `angle`. */
  speck(x: number, y: number, size: number, angle: number, ink: Ink, alpha: number): void;
}

const TURN = 2 * Math.PI;

/** Draws `mark` as it is now. */
export function drawLanding(mark: Landing, brush: Brush, reducedMotion: boolean): void {
  const t = Math.min(1, mark.ageMs / LANDING_MS[mark.ring]);
  // How far the mark has spread: fast at first. Standing still, it is spread from the start.
  const spread = reducedMotion ? 0.75 : 1 - (1 - t) ** 3;
  const fade = 1 - t * t;
  /** Falls and turns go with the time itself. */
  const moved = reducedMotion ? 0 : t;
  // Neighbouring darts get their strokes at different angles.
  const lean = mark.id * 2.4;
  const ring = (radius: number, width: number, ink: Ink, alpha: number): void =>
    brush.arc(radius, width, 0, TURN, ink, alpha * fade);
  const rays = (n: number, from: number, to: number, width: number, ink: Ink): void => {
    for (let i = 0; i < n; i++) {
      const angle = lean + (i / n) * TURN;
      const long = i % 2 === 0 ? 1 : 0.68;
      const near = from + (to - from) * spread * 0.55;
      const far = from + (to - from) * spread * long;
      if (far <= near) continue;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      brush.stroke(c * near, s * near, c * far, s * far, width, ink, fade);
    }
  };

  switch (mark.ring) {
    case "single":
      for (let i = 0; i < 11; i++) {
        const angle = lean + i * 2.4;
        const reach = 14 + (22 + ((i * 7) % 5) * 5) * spread;
        const x = Math.cos(angle) * reach;
        const y = Math.sin(angle) * reach - 14 * moved * moved;
        brush.speck(x, y, 5 - (i % 3), angle, "chalk", 0.95 * fade);
      }
      return;
    case "double":
      ring(14 + 24 * spread, 4.5, "brass", 1);
      ring(14 + 40 * spread, 3, "brass", 0.8);
      return;
    case "treble":
      ring(12 + 16 * spread, 4.5, "glint", 1);
      ring(12 + 31 * spread, 3.6, "brass", 0.95);
      ring(12 + 46 * spread, 2.6, "brass", 0.8);
      rays(12, 30, 116, 7, "glint");
      return;
    case "outer-bull":
      for (let i = 0; i < 8; i++) {
        const from = lean + (i / 8) * TURN + 1.1 * moved;
        brush.arc(16 + 36 * spread, 7, from, TURN / 13, "good", fade);
      }
      ring(12 + 18 * spread, 3, "chalk", 0.85);
      return;
    case "bull":
      // A disc of light that is gone in a third of the time.
      brush.flash(48, "glint", 0.6 * Math.max(0, 1 - t * 3));
      ring(16 + 40 * spread, 6, "claret", 1);
      ring(16 + 54 * spread, 2.6, "glint", 0.9);
      rays(18, 40, 160, 10, "glint");
      return;
    case "miss": {
      const arm = 24 + 5 * spread;
      brush.stroke(-arm, -arm, arm, arm, 7, "chalk", 0.9 * fade);
      brush.stroke(arm, -arm, -arm, arm, 7, "chalk", 0.9 * fade);
      for (let i = 0; i < 9; i++) {
        const x = (i - 4) * 9 + Math.cos(lean + i) * 5;
        const y = 8 * Math.sin(lean * 2 + i * 1.7) - (70 + (i % 3) * 25) * moved * moved;
        brush.speck(x, y, 5.5 - (i % 2) * 1.5, lean + i, "dust", 0.95 * fade);
      }
      return;
    }
  }
}
