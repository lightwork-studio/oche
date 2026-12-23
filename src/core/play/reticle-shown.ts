import { currentLeg, currentPlayer } from "../match/match";
import type { PlayConfig, PlayState } from "./play";

/** How long the reticle takes to fade out before the darts are pulled out, and to come back after. */
export const RETICLE_FADE_MS = 160;

/**
 * How much of the reticle shows, from 0 to 1. Every visit has a sway of its own, so when the same
 * player throws again (Winner Stays On, or a leg without a rival) the reticle would jump as their
 * darts come out. It fades out just before and back in after, and is gone at the moment it moves.
 *
 * It is always drawn where a dart would go, also while it fades, and nothing in play waits for it:
 * the sway, and where a dart thrown meanwhile lands, are what they would be without it. When the turn
 * passes, the reticle leaves or comes with the turn, and this stays at 1.
 */
export function reticleShown(state: PlayState, config: Pick<PlayConfig, "visitPauseMs">): number {
  const { match, phase, phaseMs, turn, darts } = state;
  const share = (ms: number): number => Math.min(1, Math.max(0, ms / RETICLE_FADE_MS));
  if (phase === "visit-over") {
    return currentPlayer(match) === turn ? share(config.visitPauseMs - phaseMs) : 1;
  }
  if (phase === "aiming" && darts.length === 0) {
    return currentLeg(match).visits.at(-1)?.player === turn ? share(phaseMs) : 1;
  }
  return 1;
}
