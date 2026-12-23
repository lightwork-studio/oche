import { type Hit, hitTest, plainScore } from "../board/hit-test";
import type { Effect } from "../effects/effect";
import { type BoardPose, onBoard } from "./board-motion";
import { countHit, type PlayConfig, type PlayState } from "./play";

/** What a dart on the aimed field would take off the player's score now. */
export interface AimedPoints {
  /** The points the match would count, 0 for a field that is shut or a bust that is forgiven. */
  readonly points: number;
  /** What the field scores on a regulation board without effects. */
  readonly plain: number;
  /** Whether the dart would bust, so that it takes nothing off. */
  readonly bust: boolean;
}

const changesPoints = (effect: Effect): boolean => effect.changesPoints === true;

/**
 * Whether the aimed field's points are on show: while the player can throw, and only with an effect
 * that can change what their darts score. It stays on while that effect has nothing to change, so the
 * number doesn't come and go within a leg.
 */
function onShow(state: PlayState, config: PlayConfig): boolean {
  return (
    state.phase === "aiming" &&
    state.guardMs <= 0 &&
    config.seats[state.turn]?.kind === "human" &&
    config.effects?.effects.some(changesPoints) === true
  );
}

/**
 * What a dart that lands in `hit` would score for the player now, or null when that isn't on show or
 * `hit` is off the board. Play counts it with the same function as a thrown dart (`countHit`), and
 * nothing changes: no state, no charge, no random number. Where the dart would land isn't part of it.
 */
export function aimedPoints(state: PlayState, config: PlayConfig, hit: Hit): AimedPoints | null {
  if (hit.ring === "miss" || !onShow(state, config)) return null;
  const { points, outcome } = countHit(state, config, hit);
  return { points, plain: plainScore(hit), bust: outcome === "bust" };
}

/**
 * `aimedPoints` for the field under the player's aim, on the board as it hangs in `pose`, for a caller
 * that asks every frame. It goes by the aim point, not the swaying reticle, so it is steady while the
 * mouse is. It works the points out again only when the field or the score changes, and gives the same
 * object until then.
 */
export function createAimedPoints(): (
  state: PlayState,
  config: PlayConfig,
  pose: BoardPose,
) => AimedPoints | null {
  let last: {
    readonly match: PlayState["match"];
    readonly effects: PlayState["effects"];
    readonly geometry: PlayState["geometry"];
    readonly config: PlayConfig;
    readonly hit: Hit;
    readonly points: AimedPoints | null;
  } | null = null;
  const at = { x: Number.NaN, y: Number.NaN, turnDeg: 0, shiftX: 0, shiftY: 0 };
  return (state, config, pose) => {
    if (!onShow(state, config)) return null;
    const { match, effects, geometry, aim } = state;
    const { turnDeg, shift } = pose;
    const sameScore =
      last !== null &&
      last.match === match &&
      last.effects === effects &&
      last.geometry === geometry &&
      last.config === config;
    const samePoint =
      at.x === aim.x &&
      at.y === aim.y &&
      at.turnDeg === turnDeg &&
      at.shiftX === shift.x &&
      at.shiftY === shift.y;
    if (last !== null && sameScore && samePoint) return last.points;
    at.x = aim.x;
    at.y = aim.y;
    at.turnDeg = turnDeg;
    at.shiftX = shift.x;
    at.shiftY = shift.y;
    const hit = hitTest(onBoard(aim, pose), geometry);
    const sameField = last?.hit.ring === hit.ring && last.hit.segment === hit.segment;
    if (last !== null && sameScore && sameField) return last.points;
    last = { match, effects, geometry, config, hit, points: aimedPoints(state, config, hit) };
    return last.points;
  };
}
