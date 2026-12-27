import { boardTargets, type Target } from "../../ai/targets";
import type { BoardGeometry } from "../../board/geometry";
import { type Effect, PRIORITY } from "../../effects/effect";
import { isFinishingRing, scoreDart } from "../../match/rules";
import type { Vec2 } from "../../vec2";
import { needsDouble } from "./double-in";

/**
 * Darts that find their bed: what a practised arm adds. A dart that comes down close to the treble,
 * the double or the bull it was thrown at lands a share of the way nearer to its middle
 * (`Hand.gather`), so a near miss at the wire goes in a little more often.
 *
 * It helps the throw and never makes it:
 * - Only the bed the player went for counts: the one whose middle the reticle was nearest to when the
 *   dart left the hand. If that is a single, nothing happens.
 * - Only a near miss is helped. The pull is whole up to the bed's edge and gone `REACH_MM` past it.
 * - It never pulls a dart into a bed that would bust, or that scores nothing yet (`double-in.ts`).
 *
 * How strong it is hangs on Grouping and on the difficulty: the harder the game, the less of it.
 */
export const REACH_MM = 8;

/** Where a dart headed for `point` lands, thrown at `reticle` by a hand with this much `gather`. */
export function gathered(
  point: Vec2,
  reticle: Vec2,
  gather: number,
  board: BoardGeometry,
  helps: (bed: Target) => boolean = () => true,
): Vec2 {
  if (gather <= 0) return point;
  const bed = nearestBed(reticle, board);
  if (bed.bed === "single" || bed.bed === "outer-bull" || !helps(bed)) return point;
  const past = distanceTo(bed, point, board) / REACH_MM;
  if (past >= 1) return point;
  const left = 1 - gather * (1 - past ** 2) ** 2;
  const { aim } = bed;
  return { x: aim.x + (point.x - aim.x) * left, y: aim.y + (point.y - aim.y) * left };
}

/** `gathered` as an effect on the player's own darts, in a leg from `startScore`. */
export function gatherEffect(gather: number, startScore: number, doubleIn: boolean): Effect {
  return {
    id: "career-gather",
    priority: PRIORITY.add,
    scope: "player",
    initialState: null,
    slotless: true,
    modifyLanding: (point, { board, dart: { remaining }, reticle = point }) =>
      gathered(point, reticle, gather, board, ({ hit }) =>
        doubleIn && needsDouble(remaining, startScore)
          ? isFinishingRing(hit.ring)
          : scoreDart(remaining, hit).kind !== "bust",
      ),
  };
}

/** The bed whose middle is nearest to `point`. */
function nearestBed(point: Vec2, board: BoardGeometry): Target {
  let near: Target | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const bed of bedsOf(board)) {
    const d = Math.hypot(point.x - bed.aim.x, point.y - bed.aim.y);
    if (d < distance) [near, distance] = [bed, d];
  }
  if (near === null) throw new Error("the board has no beds");
  return near;
}

/** How far `point` is outside a treble, a double or the bull, in millimetres. 0 inside. */
function distanceTo({ bed, segment }: Target, point: Vec2, board: BoardGeometry): number {
  const { rings, segments } = board;
  const r = Math.hypot(point.x, point.y);
  if (bed === "bull") return Math.max(0, r - rings.bull.outer);
  const { inner, outer } = bed === "treble" ? rings.treble : rings.double;
  const across = Math.max(0, inner - r, r - outer);
  const wedge = segments.find((s) => s.segment === segment);
  if (wedge === undefined) return Number.POSITIVE_INFINITY;
  const deg = (Math.atan2(point.x, point.y) * 180) / Math.PI;
  const off = Math.abs(((((deg - wedge.centreDeg) % 360) + 540) % 360) - 180);
  const half = (wedge.endDeg - wedge.startDeg) / 2;
  return Math.hypot(across, (Math.max(0, off - half) * Math.PI * r) / 180);
}

const beds = new WeakMap<BoardGeometry, readonly Target[]>();

function bedsOf(board: BoardGeometry): readonly Target[] {
  let known = beds.get(board);
  if (known === undefined) {
    known = boardTargets(board);
    beds.set(board, known);
  }
  return known;
}
