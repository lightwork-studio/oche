import type { BoardGeometry } from "../../core/board/geometry";
import { currentLeg } from "../../core/match/match";
import { type BoardPose, turnedShare } from "../../core/play/board-motion";
import { boardPose, type PlayConfig, type PlayState } from "../../core/play/play";

/**
 * What the board looks like as the turn changes. Each player throws at a board of their own
 * (`PlayState.boards`): the player's upgrades widen the rings on theirs only. When the darts are
 * pulled out the rings slide from the last thrower's widths to the next one's, over
 * `CHANGEOVER_MS`, so it is clear that the board changed and nothing jumps. With reduced motion the
 * next thrower's board is there at once.
 *
 * It is worked out from the state of play alone, so the same state always draws the same board. Play
 * scores on the next thrower's board from the start. The slide is over before the opponent throws,
 * and a player who throws within it sees the rest of it at once.
 */
export const CHANGEOVER_MS = 320;

export interface BoardOnShow {
  readonly from: BoardGeometry;
  readonly to: BoardGeometry;
  /** Whose board `from` is. `to` is the board of the player whose turn it is. */
  readonly fromPlayer: number;
  /** How far the rings have come from `from` to `to`, from 0 to 1. */
  readonly share: number;
}

export function boardOnShow(state: PlayState, reducedMotion: boolean): BoardOnShow {
  const to = state.geometry;
  const { visits } = currentLeg(state.match);
  const last = visits[visits.length - 1];
  const fromPlayer = last?.player ?? state.turn;
  const from = state.boards[fromPlayer]?.geometry;
  const changing =
    !reducedMotion &&
    state.phase === "aiming" &&
    state.darts.length === 0 &&
    state.phaseMs < CHANGEOVER_MS;
  if (from === undefined || from === to || !changing) {
    return { from: to, to, fromPlayer: state.turn, share: 1 };
  }
  const t = state.phaseMs / CHANGEOVER_MS;
  return { from, to, fromPlayer, share: t * t * (3 - 2 * t) };
}

/** How long a board that slips on its nail takes to get there, in milliseconds: the end of the pause. */
export const SLIP_MS = 520;

/**
 * Where the board hangs on screen. What a visit did to a crooked board (`oneNail`) holds from when the darts
 * are pulled out, so in the last `SLIP_MS` before that it turns there, with the darts still in it. Nobody can
 * throw then and nothing is in the air, so whoever aims or throws sees the board play scores on, at every
 * moment. With reduced motion it hangs in its new place once the darts are out.
 */
export function poseOnShow(
  state: PlayState,
  config: PlayConfig,
  reducedMotion: boolean,
): BoardPose {
  const pose = boardPose(state, config);
  if (reducedMotion || state.phase !== "visit-over" || state.match.winner !== null) return pose;
  const t = 1 - (config.visitPauseMs - state.phaseMs) / Math.min(SLIP_MS, config.visitPauseMs);
  if (!(t > 0)) return pose;
  const next = boardPose({ ...state, inForce: state.effects }, config);
  if (next.turnDeg === pose.turnDeg) return pose;
  const share = Math.min(1, t);
  return {
    turnDeg: turnedShare(pose.turnDeg, next.turnDeg, share * share * (3 - 2 * share)),
    shift: pose.shift,
  };
}

/** How far out the double of the widest of the players' boards reaches, in millimetres. */
export function widestRadius(state: PlayState): number {
  return Math.max(...state.boards.map((b) => b.geometry.radius));
}
