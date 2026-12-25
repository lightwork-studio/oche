import { findCheckout } from "../ai/checkout";
import { currentLeg, currentPlayer, dartsLeft } from "../match/match";
import { countHit, leadAim, type PlayInput } from "../play/play";
import type { Vec2 } from "../vec2";
import type { Risk } from "./choice";
import { awaitsChoice, PLAYER } from "./run";
import type { RunSession } from "./session";

/**
 * A simple player for tests: it aims down the checkout route when there is one and at the treble
 * 20 otherwise, or the double 20 while trebles count nothing (ahead of a turning board, as `leadAim` says), holds its breath, and throws once it
 * has aimed for `throwAfterMs`. Its input
 * depends only on the state of play, so two sessions in the same state get the same input.
 *
 * The balance simulator's bot (M2.T9) is the real one. This one only has to play legs to the end.
 */
export function autoplayInput(
  session: Pick<RunSession, "state" | "config">,
  throwAfterMs = 400,
): PlayInput {
  const { state } = session;
  const player = currentPlayer(state.match);
  if (state.phase !== "aiming" || player !== PLAYER) {
    return { aim: null, breathe: false, throw: false };
  }
  const remaining = currentLeg(state.match).scores[PLAYER] ?? 0;
  const route = findCheckout(remaining, dartsLeft(state.match), state.geometry);
  const open = route?.darts[0]?.aim ?? (treblesCount(session) ? TREBLE_20 : DOUBLE_20);
  const aim: Vec2 = leadAim(state, session.config, open);
  return { aim, breathe: state.phaseMs >= 100, throw: state.phaseMs >= throwAfterMs };
}

const TREBLE_20: Vec2 = Object.freeze({ x: 0, y: 103 });
const DOUBLE_20: Vec2 = Object.freeze({ x: 0, y: 166 });

/** Whether trebles count for the dart in hand. They don't in a leg that has to be opened on a double. */
function treblesCount({ state, config }: Pick<RunSession, "state" | "config">): boolean {
  return [20, 19].some((segment) => {
    const { step } = countHit(state, config, { ring: "treble", segment, score: segment * 3 });
    return step.events.some((e) => e.type === "dartThrown" && e.dart.hit.score > 0);
  });
}

/**
 * Plays `session` for up to `steps` fixed steps of `dtMs`, moving on to the next leg after each
 * won leg (leaving the shop without buying anything, then picking the `risk` card where the leg
 * offers a choice), and stops early once the run is over. Calls `onStep` after every step.
 */
export function autoplay(
  session: RunSession,
  steps: number,
  dtMs: number,
  onStep?: (step: ReturnType<RunSession["step"]>, index: number) => void,
  risk: Risk = "safer",
): void {
  for (let i = 0; i < steps; i++) {
    if (session.between) {
      if (session.run.status !== "playing") return;
      if (session.run.shop !== null) session.leaveShop();
      if (awaitsChoice(session.run)) session.choose(risk);
      session.nextLeg();
    }
    const step = session.step(autoplayInput(session), dtMs);
    onStep?.(step, i);
  }
}
