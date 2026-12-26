import { boardTargets, type Target } from "../core/ai/targets";
import type { BoardGeometry } from "../core/board/geometry";
import { GAME_CONTENT } from "../core/content/game";
import type { WindState } from "../core/content/habits";
import { BRACED, type CopycatState, type PutOffState, WISE } from "../core/content/quirks";
import { currentLeg } from "../core/match/match";
import type { HitScorer } from "../core/match/rules";
import type { PlayConfig, PlayState } from "../core/play/play";
import { PLAYER } from "../core/run/run";
import { BOSS_ANSWERS } from "./boss-answers";
import { bestPaying, chooseTarget, dartInHand, type InHand, targetNow } from "./bot";
import type { SkillPolicy } from "./policy";
import { upgradeAim } from "./upgrade-answers";

/**
 * What the human bot does about the opponent's habit or a boss's house rule. It goes by what the card
 * and the HUD say, as somebody would who has read them, and knows nothing else: neither the state a
 * quirk keeps nor when a rule is due.
 *
 * - **Copycat**: the last dart of a visit goes to a poor number among poor ones, and they follow it.
 *   While the HUD says they are wise to it, it doesn't.
 * - **Unlucky Number**: one dart a visit in it, until one is.
 * - **Same Old Double**: the same with their double, once they are close to a finish (`CLOSE`), but
 *   not while the HUD says they are braced.
 * - **Second Helpings**: no second dart at a number this visit has hit already. Under **Any Other
 *   Business** the same from the start, whichever rules come back, and the question first when that does.
 * - **Quiet, Please**: the last dart of a visit goes at the bull.
 * - **Ill Wind**: darts at the bull until one is in, once the HUD says the wind is worth it (`WINDY`).
 * - **Seen It Before**: no second dart at a number this visit has hit already.
 * - **Shuts Up Shop**, **Closed for Inspection**: nothing here. No bot aims for points at a number that
 *   is shut (`chooseTarget`), and the shut ones are dark on the board.
 * - **Double Booked**: nothing here. The bot plans its finish with the doubles that do finish.
 * - **The other bosses' rules**: in `boss-answers.ts`.
 * - **Last Orders**: nothing here either. The bot feels the shorter clock (`human.ts`), and goes for
 *   trebles as it is.
 *
 * None of them comes before the bot's own finish. With `FINISH` or less to go it plays that, but for a
 * dart that keeps the opponent from theirs.
 */
export type AimChoice = (
  policy: Pick<SkillPolicy, "planning" | "aimSigmaMm">,
  state: PlayState,
  config: PlayConfig,
) => Target;

/** The highest score three darts can finish. */
const FINISH = 170;
/**
 * With this or less the opponent is close to a finish, and it is time to put them off. From further away
 * they often have a visit to go before it, and brace for the next one.
 */
const CLOSE = 60;
/** With this or less one dart can finish. */
const ONE_DART = 40;
/** With more than this left a dart at the bull still leaves a finish. */
const SOON = 90;
/** The level of the wind from which it costs more than a dart at the bull. */
const WINDY = 1;

export interface Situation extends InHand {
  readonly state: PlayState;
  /** What the opponent has left. */
  readonly theirs: number;
  /** The numbers this visit has hit so far. */
  readonly hit: readonly number[];
  readonly bed: (label: string) => Target | null;
  /** The bot's best bed for points among the numbers this visit hasn't hit. */
  readonly spread: () => Target;
  /** The treble or bull that pays most on average, for somebody who looks at the board as it is. */
  readonly richest: () => Target;
}

/** Where to aim against a quirk, or null to play on as ever. */
export type Answer = (at: Situation) => Target | null;

/** The number a habit is about, as its card says it. */
const segmentOf = (id: string): number => GAME_CONTENT.get(id).effect.numbers.segment ?? 0;

export const ANSWERS: Readonly<Record<string, Answer>> = Object.freeze({
  copycat: ({ state, dartsLeft, remaining, theirs, bed }) => {
    const { last } = state.effects.copycat as CopycatState;
    if (last === WISE) return null;
    return dartsLeft === 1 && remaining > FINISH && theirs > FINISH ? bed("T6") : null;
  },
  "unlucky-number": ({ hit, remaining, bed }) => {
    const unlucky = segmentOf("unlucky-number");
    return remaining > FINISH && !hit.includes(unlucky) ? bed(`T${unlucky}`) : null;
  },
  "same-old-double": ({ state, hit, remaining, dartsLeft, theirs, bed }) => {
    const double = segmentOf("same-old-double");
    const { on } = state.effects["same-old-double"] as PutOffState;
    if (theirs > CLOSE || hit.includes(double) || on === BRACED) return null;
    const finishing = remaining <= ONE_DART && dartsLeft === 1;
    return finishing || remaining < 3 * double + 12 ? null : bed(`T${double}`);
  },
  "quiet-please": ({ dartsLeft, remaining, bed }) =>
    dartsLeft === 1 && remaining > SOON ? bed("Bull") : null,
  "ill-wind": ({ state, remaining, bed }) => {
    // At the bull the state goes calm at once, and the wind drops with the visit.
    const { level } = state.effects["ill-wind"] as WindState;
    return level >= WINDY && remaining > FINISH ? bed("Bull") : null;
  },
  "seen-it-before": ({ remaining, spread }) => (remaining > FINISH ? spread() : null),
  "second-helpings": ({ remaining, spread }) => (remaining > FINISH ? spread() : null),
  // Whichever rules come back, darts in three numbers neither feed anyone, bury anything nor go to waste.
  "any-other-business": (at) =>
    (at.state.effects["quiz-night"] === undefined ? null : BOSS_ANSWERS["quiz-night"]?.(at)) ??
    (at.remaining > FINISH ? at.spread() : null),
  ...BOSS_ANSWERS,
});

/** Where a bot that has read the card aims the dart in its hand. The player's visit must be in play. */
export const answering: AimChoice = (policy, state, config) => {
  const id = config.effects?.effects.find((e) => Object.hasOwn(ANSWERS, e.id))?.id;
  const answer = id === undefined ? undefined : ANSWERS[id];
  const { geometry } = state;
  const hand = dartInHand(state, config);
  const own = (): Target =>
    (policy.planning === "naive" ? null : upgradeAim(state, config, hand)) ??
    targetNow(policy, state, config);
  if (answer === undefined) return own();
  const leg = currentLeg(state.match);
  const hit = (leg.current?.darts ?? []).flatMap((d) => d.hit.segment ?? []);
  const without =
    (scorer: HitScorer): HitScorer =>
    (h) => {
      const scored = scorer(h);
      const again = h.segment !== null && hit.includes(h.segment);
      return again ? { ...scored, hit: { ...scored.hit, score: 0 } } : scored;
    };
  const at: Situation = {
    ...hand,
    state,
    theirs: leg.scores[1 - PLAYER] ?? 0,
    hit,
    bed: (label) => openBed(geometry, label, hand.scorer),
    richest: () => bestPaying(geometry, policy.aimSigmaMm, hand.scorer, hand.house),
    spread: () =>
      chooseTarget(
        policy,
        hand.remaining,
        hand.dartsLeft,
        geometry,
        without(hand.scorer),
        without(hand.house),
        hand.plan,
      ),
  };
  return answer(at) ?? own();
};

/** The bed `label`, or null when the board hasn't it or a dart in it scores nothing. */
function openBed(geometry: BoardGeometry, label: string, scorer: HitScorer): Target | null {
  const bed = boardTargets(geometry).find((t) => t.label === label);
  return bed !== undefined && scorer(bed.hit).hit.score > 0 ? bed : null;
}
