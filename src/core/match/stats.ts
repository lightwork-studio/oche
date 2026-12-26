import { currentLeg, type MatchState } from "./match";
import { checkoutScore } from "./plain-score";

/** How one player did in a leg. */
export interface LegStats {
  /** Darts thrown, including darts a visit timer counted as misses. */
  readonly darts: number;
  /** Points the player's darts took off, whatever a rule of the leg put back on. */
  readonly scored: number;
  /** Points per visit of three darts: `scored / darts × 3`, or 0 before the first dart. */
  readonly average: number;
  /** The score the player checked out from (`checkoutScore`), or null when they didn't win the leg. */
  readonly checkout: number | null;
}

/**
 * Each player's numbers for the leg in play (or the last leg, once the match is over), counting
 * the visit being thrown as well as the finished ones.
 */
export function legStats(match: MatchState): readonly LegStats[] {
  const leg = currentLeg(match);
  return leg.scores.map((remaining, player) => {
    const visits = leg.visits.filter((v) => v.player === player);
    const current = leg.current?.player === player ? leg.current.darts.length : 0;
    const darts = visits.reduce((n, v) => n + v.darts.length, current);
    const open = leg.current?.player === player ? leg.current.scoreBefore - remaining : 0;
    const scored = visits.reduce((points, v) => points + v.scored, open);
    const last = visits[visits.length - 1];
    return {
      darts,
      scored,
      average: darts === 0 ? 0 : (scored / darts) * 3,
      checkout: leg.winner === player && last?.checkout ? checkoutScore(last) : null,
    };
  });
}
