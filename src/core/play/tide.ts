import type { Vec2 } from "../vec2";
import { smoothstep } from "./cover";

/**
 * The high tide: water that comes up over the foot of the board and goes out again. A dart that
 * arrives under water is dragged down on its way, further the deeper it goes in, so the player aims
 * higher there, stays with the numbers on top or waits for the ebb.
 *
 * Where the water stands follows from the leg's clock alone, and play, the renderer, the AI and the
 * simulator's bot all read it here. Heights are where the player sees them, in millimetres from where
 * the board's centre hangs at rest.
 */
export const TIDE = Object.freeze({
  /** Low water: under the board and its numbers. */
  ebbMm: -250,
  /** How far up a full tide comes from there: past the bull. */
  riseMm: 290,
  /** From one high water to the next. */
  roundMs: 11_000,
  /** How far down a full tide drags a dart that goes in deep. */
  dragMm: 34,
  /** How deep that is. Above it the drag is less, down to none at the surface. */
  deepMm: 70,
});

/** How high the water stands at `timeMs` of a leg with a tide this high, from 0 (none) to 1. */
export function waterLine(tide: number, timeMs: number): number {
  const { ebbMm, riseMm, roundMs } = TIDE;
  return ebbMm + riseMm * tide * 0.5 * (1 - Math.cos((2 * Math.PI * timeMs) / roundMs));
}

/** Where a dart headed for `point` lands when it arrives at `timeMs`. */
export function dragged(point: Vec2, tide: number, timeMs: number): Vec2 {
  if (tide <= 0) return point;
  const drag = dragAt(point.y, tide, timeMs);
  return drag === 0 ? point : { x: point.x, y: point.y - drag };
}

/** Where to send a dart that arrives at `timeMs` so that it lands at `point`: `dragged`, undone. */
export function againstDrag(point: Vec2, tide: number, timeMs: number): Vec2 {
  if (tide <= 0 || point.y >= waterLine(tide, timeMs)) return point;
  // The deeper a dart goes in, the further it is dragged, so where it lands rises with where it is sent.
  let low = point.y;
  let high = point.y + TIDE.dragMm * tide;
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (middle - dragAt(middle, tide, timeMs) < point.y) low = middle;
    else high = middle;
  }
  return { x: point.x, y: high };
}

function dragAt(y: number, tide: number, timeMs: number): number {
  return TIDE.dragMm * tide * smoothstep(0, TIDE.deepMm, waterLine(tide, timeMs) - y);
}
