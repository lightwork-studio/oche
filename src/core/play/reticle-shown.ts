import { currentLeg, currentPlayer } from "../match/match";
import type { PlayConfig, PlayState } from "./play";

/** How long the reticle takes to fade out before the darts are pulled out, and to come back after. */
export const RETICLE_FADE_MS = 160;

/**
 * How much of the reticle shows, from 0 to 1. Every visit has a sway of its own, so when the same
 * player throws again (Winner Stays On, or a leg without a rival) the reticle would jump as their
 * darts come out. It fades out just before and back in after, and is gone at the moment it moves.
 *
 * Nothing in play waits for it. The next visit is open as soon as the darts are out, so a dart can be
 * thrown while the reticle still comes back: it goes where the reticle is, and the fade runs on as the
 * dart flies. When the turn passes, the reticle leaves or comes with the turn, and this stays at 1.
 */
export function reticleShown(state: PlayState, config: Pick<PlayConfig, "visitPauseMs">): number {
  const { match, phase, phaseMs, visitClockMs, turn, darts } = state;
  const share = (ms: number): number => Math.min(1, Math.max(0, ms / RETICLE_FADE_MS));
  if (phase === "visit-over") {
    return currentPlayer(match) === turn ? share(config.visitPauseMs - phaseMs) : 1;
  }
  // Up to the landing of the visit's first dart, whose flight has a clock of its own.
  const opening =
    phase === "aiming" ? darts.length === 0 : phase === "flight" && darts.length === 1;
  if (!opening || currentLeg(match).visits.at(-1)?.player !== turn) return 1;
  return share(phase === "flight" ? visitClockMs + phaseMs : phaseMs);
}
