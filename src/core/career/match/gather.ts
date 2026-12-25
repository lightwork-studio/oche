import { boardTargets } from "../../ai/targets";
import type { BoardGeometry } from "../../board/geometry";
import { type Effect, PRIORITY } from "../../effects/effect";
import type { Vec2 } from "../../vec2";

/**
 * Darts that find their bed: what a practised arm adds to a person's aim. A dart that comes down close
 * to a treble, a double or the bull lands a share of the way nearer to its middle (`Hand.gather`).
 *
 * The pull is strongest at the bed and gone `REACH_MM` away, which is less than half the way to any
 * other small bed and short of the middle of the big singles. So it helps a dart that was thrown at a
 * bed, never picks one, and leaves a dart alone that was thrown at a single. It never turns two darts
 * round: the one that was nearer stays nearer.
 *
 * Without it the attributes could only take the hand's own unrest away. A person's pointing stays as
 * inexact as it is, and holds an average player under about 70 however calm the hand gets.
 */
export const REACH_MM = 27;

/** Where a dart headed for `point` lands with this much `gather`, from 0 to 1. */
export function gathered(point: Vec2, gather: number, board: BoardGeometry): Vec2 {
  if (gather <= 0) return point;
  let near: Vec2 | null = null;
  let distance = REACH_MM;
  for (const bed of smallBeds(board)) {
    const d = Math.hypot(point.x - bed.x, point.y - bed.y);
    if (d < distance) [near, distance] = [bed, d];
  }
  if (near === null) return point;
  const left = 1 - gather * (1 - (distance / REACH_MM) ** 2) ** 2;
  return { x: near.x + (point.x - near.x) * left, y: near.y + (point.y - near.y) * left };
}

/** `gathered` as an effect on the player's own darts. */
export function gatherEffect(gather: number): Effect {
  return {
    id: "career-gather",
    priority: PRIORITY.add,
    scope: "player",
    initialState: null,
    slotless: true,
    modifyLanding: (point, { board }) => gathered(point, gather, board),
  };
}

const beds = new WeakMap<BoardGeometry, readonly Vec2[]>();

function smallBeds(board: BoardGeometry): readonly Vec2[] {
  let known = beds.get(board);
  if (known === undefined) {
    known = boardTargets(board)
      .filter(({ bed }) => bed === "treble" || bed === "double" || bed === "bull")
      .map(({ aim }) => aim);
    beds.set(board, known);
  }
  return known;
}
