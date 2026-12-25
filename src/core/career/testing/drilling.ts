import { findCheckout } from "../../ai/checkout";
import { boardTargets } from "../../ai/targets";
import type { BoardGeometry } from "../../board/geometry";
import { currentLeg } from "../../match/match";
import type { RngStream } from "../../rng";
import type { Vec2 } from "../../vec2";
import type { CareerApi } from "../api";
import type { Asked } from "../drills/count";
import {
  countOf,
  type Drill,
  type DrillInput,
  restoreDrill,
  resultOfDrill,
  snapshotDrill,
  stepDrill,
} from "../drills/drill";
import type { Career } from "../types";

/** Drills played without a hand to speak of: somebody who points at what is asked and presses. For tests. */
export const STEP_MS = 1000 / 60;

/** The middle of the bed the next dart is for. */
export function pointAt(drill: Drill): Vec2 {
  const { play } = drill.match;
  const { asked } = countOf(drill);
  if (asked !== null) return middleOf(asked, play.geometry);
  const { current, scores } = currentLeg(play.match);
  const darts = current === null ? 3 : current.dartsAllowed - current.darts.length;
  const way = findCheckout(scores[0] ?? 0, darts, play.geometry);
  return way?.darts[0]?.aim ?? middleOf({ ring: "treble", segment: 20 }, play.geometry);
}

export function middleOf({ ring, segment }: Asked, board: BoardGeometry): Vec2 {
  const bed = ring === "any" ? "single" : ring;
  const target = boardTargets(board).find((t) => t.bed === bed && t.segment === segment);
  if (target === undefined) throw new Error(`the board has no ${ring} ${segment}`);
  return target.aim;
}

/** What somebody does in a step. */
export type DrillPlayer = (drill: Drill) => DrillInput;

/** Points right at it, with a hand that doesn't sway. */
export const steady: DrillPlayer = (drill) => ({
  aim: pointAt(drill),
  breathe: drill.kind === "long-breath",
  throw: true,
  swayLeft: 0,
});

/** Throws every dart past the board, and holds the breath there. */
export const hopeless: DrillPlayer = () => ({
  aim: { x: 300, y: 0 },
  breathe: true,
  throw: true,
  swayLeft: 0,
});

/** Plays on until `until`, or to the end. */
export function playDrill(
  from: Drill,
  rng: RngStream,
  player: DrillPlayer = steady,
  until: (drill: Drill, steps: number) => boolean = () => false,
): Drill {
  let drill = from;
  for (let steps = 0; !countOf(drill).over && !until(drill, steps); steps++) {
    if (steps > 200_000) throw new Error("the drill never ends");
    ({ drill } = stepDrill(drill, player(drill), STEP_MS, rng));
  }
  return drill;
}

/** The career with its drill played on for `steps`, kept there, or handed in if it is over by then. */
export function drillOn(
  api: CareerApi,
  career: Career,
  steps = Number.POSITIVE_INFINITY,
  player: DrillPlayer = steady,
): Career {
  if (career.drill === null) throw new Error("no drill is at the board");
  const { drill, rng } = restoreDrill(career.drill);
  const now = playDrill(drill, rng, player, (_, n) => n >= steps);
  return countOf(now).over
    ? api.finishDrill(career, resultOfDrill(now))
    : api.keepDrill(career, snapshotDrill(now, rng));
}
