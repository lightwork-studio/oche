import { FIXED_STEP_MS } from "../render/loop";
import { type RunGame, SCREEN_GUARD_MS } from "../render/run-scene";

/**
 * Picks a starting style for a new run once the game asks for it, as the last press before it starts:
 * `style`, or the one it offers first. On `tier`, by itself the one without spare legs, where a run is over
 * at its first lost leg; null leaves the one the screen offers. For tests that play a run game without a
 * browser.
 */
export function pickStyle(game: RunGame, style?: string, tier: string | null = "saturday"): void {
  for (let t = 0; t < SCREEN_GUARD_MS; t += FIXED_STEP_MS) game.idle?.(FIXED_STEP_MS);
  const styles = game.hudRun()?.styles;
  if (styles == null) throw new Error("the game isn't asking for a style");
  if (tier !== null) game.chooseTier?.(tier);
  game.chooseStyle?.(style ?? styles.last);
}
