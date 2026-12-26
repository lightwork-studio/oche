import { boardTargets, type Target } from "../core/ai/targets";
import { currentLeg } from "../core/match/match";
import type { PlayConfig, PlayState } from "../core/play/play";
import type { InHand } from "./bot";

/**
 * What the human bot does with the upgrades that ask for a dart somebody wouldn't throw without them. It
 * goes by the card, as in `answers.ts`. Most need nothing here: a bot that counts what each bed is worth
 * now (`chooseTarget`) follows a treble 20 with a treble 19 by itself when that pays more. These two are
 * worth a dart now for what the next one does.
 *
 * - **Shanghai**: once the visit has a treble, its double is next: a dart that drops into the single
 *   still leaves the double.
 * - **Through the Middle**: a visit opens in the bull, so the next dart scores more.
 *
 * Neither comes before a finish: with `FAR` or less to go the bot plays that.
 */
const FAR = 230;

export function upgradeAim(state: PlayState, config: PlayConfig, hand: InHand): Target | null {
  const owns = (id: string): boolean => config.effects?.effects.some((e) => e.id === id) === true;
  if (hand.remaining <= FAR || hand.dartsLeft < 2) return null;
  const darts = currentLeg(state.match).current?.darts ?? [];
  const last = darts.at(-1)?.hit;
  const bed = (label: string): Target | null =>
    boardTargets(state.geometry).find((t) => t.label === label) ?? null;
  if (owns("shanghai") && last?.ring === "treble") return bed(`D${last.segment}`);
  if (owns("through-the-middle") && darts.length === 0) {
    return boardTargets(state.geometry).find((t) => t.bed === "bull") ?? null;
  }
  return null;
}
