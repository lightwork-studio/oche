import type { BoardGeometry } from "../../core/board/geometry";
import { currentLeg } from "../../core/match/match";
import type { PlayState } from "../../core/play/play";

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

/** How far out the double of the widest of the players' boards reaches, in millimetres. */
export function widestRadius(state: PlayState): number {
  return Math.max(...state.boards.map((b) => b.geometry.radius));
}
