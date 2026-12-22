/**
 * The balance bot's policy, as data: how a player of each skill throws, shops and picks a card.
 * The code that reads it is `bot.ts` (the throw) and `choices.ts` (the shop and the card). Tuning
 * the bot changes numbers here, not code.
 *
 * Skill runs from 1 (a first-timer) to 5 (a practised player). The bot plays through the same
 * throw model as a person: it sees the reticle sway, decides when to click, and its click lands a
 * reaction time later, so the reticle has moved on by then. Skill scales how well it times that
 * (sway control) and where it aims (target choice).
 *
 * **Sway control.** For each dart the bot waits until the reticle is within `toleranceMm` of its
 * target, then clicks. The click lands `reactionMs` later, give or take `reactionJitterMs` (drawn
 * per dart). A practised player reads the sway and clicks ahead of it: `anticipation` is the share
 * of the reaction time the bot looks ahead when it judges the distance (0 judges where the reticle
 * is, 1 where it will be when the click lands). The longer it waits, the less fussy it gets: the
 * tolerance grows by `relax` times itself every `patienceMs`, without end. It always clicks in time
 * for the visit timer: once only `TIMER_MARGIN_MS` a dart is left, it clicks whatever the reticle
 * shows.
 *
 * **Calibration.** The aim error dominates at low skill, the sway control at high skill. In the
 * first leg of a run (a few gentle hazards, no upgrades) the bot averages about 34, 44, 54, 68 and
 * 75 points a visit at skills 1 to 5: a first-timer to a strong pub player. `bot.test.ts` checks
 * that both its spread and its sway control alone tighten with every skill.
 *
 * **Breathe.** `never` doesn't use the breathe key; `always` holds it from the start of every dart
 * until the visit's breath runs out (so the later darts get none); `near` holds it only while the
 * reticle is within `breatheWithinMm` of the target, saving it for the moment that counts.
 *
 * **Target choice.**
 * - `naive`: aims at the treble 20 to score. When the plain rules (no upgrades) give a checkout
 *   route in the darts left, it follows that. It doesn't see what its upgrades do to scoring, and
 *   it never sets up a finish.
 * - `route`: like `naive`, but plans the checkout with the leg's real scoring, upgrades and all.
 * - `smart`: plays like the opponent AI (`chooseAim`): the checkout route with the real scoring,
 *   otherwise a set-up dart that leaves a finish, otherwise the bed that scores most on average for
 *   a spread of `aimSigmaMm`, avoiding a leave nobody can finish.
 *
 * **The shop.** The bot rates each upgrade by `UPGRADE_VALUES` (a rough worth from 0 to 10), plus a
 * gaussian `shopNoise` drawn once per upgrade and visit, so weaker players buy less wisely and every
 * upgrade gets bought often enough to measure. It then repeats, until nothing changes:
 * 1. With a slot free, buy the best-rated thing it can afford (an offer or a staple) rated at least
 *    `minValue`.
 * 2. With every slot taken, and `sells` on, sell the worst-rated upgrade it holds for an offer
 *    rated at least `sellMargin` higher that the refund makes affordable.
 * 3. Otherwise, when no offer on the counter is rated at least `rerollBelow`, reroll, at most
 *    `maxRerolls` times a visit, and only if it keeps `rerollKeep` gold after paying.
 *
 * **The card.** On a leg with two opponent cards, the bot picks the riskier card with
 * `riskierChance`, drawn from its own stream. It is random on purpose, so both cards are played
 * often enough to compare their win rates at every leg and skill.
 */
export type Breathe = "never" | "always" | "near";
export type Planning = "naive" | "route" | "smart";

export interface SkillPolicy {
  readonly skill: number;
  /**
   * Sway control. `aimErrorMm` is how far off the bed's middle the bot points, drawn per dart on
   * each axis: a person's hand on the mouse and eye on the board aren't exact either. The bot
   * doesn't know its error, and times its release against the point it actually aims at.
   */
  readonly aimErrorMm: number;
  readonly toleranceMm: number;
  readonly anticipation: number;
  readonly reactionMs: number;
  readonly reactionJitterMs: number;
  readonly patienceMs: number;
  readonly relax: number;
  readonly breathe: Breathe;
  readonly breatheWithinMm: number;
  /** Target choice. */
  readonly planning: Planning;
  readonly aimSigmaMm: number;
  /** The shop. */
  readonly shopNoise: number;
  readonly minValue: number;
  readonly sells: boolean;
  readonly sellMargin: number;
  readonly rerollBelow: number;
  readonly maxRerolls: number;
  readonly rerollKeep: number;
  /** The card. */
  readonly riskierChance: number;
}

export const MIN_SKILL = 1;
export const MAX_SKILL = 5;

/** The bot at each skill, from 1 to 5. */
export const SKILLS: readonly SkillPolicy[] = deepFreeze([
  {
    skill: 1,
    aimErrorMm: 30,
    toleranceMm: 16,
    anticipation: 0,
    reactionMs: 200,
    reactionJitterMs: 80,
    patienceMs: 1400,
    relax: 1,
    breathe: "never",
    breatheWithinMm: 0,
    planning: "naive",
    aimSigmaMm: 30,
    shopNoise: 3,
    minValue: 1,
    sells: false,
    sellMargin: 99,
    rerollBelow: 0,
    maxRerolls: 0,
    rerollKeep: 0,
    riskierChance: 0.35,
  },
  {
    skill: 2,
    aimErrorMm: 19,
    toleranceMm: 12,
    anticipation: 0.15,
    reactionMs: 180,
    reactionJitterMs: 80,
    patienceMs: 2000,
    relax: 1,
    breathe: "always",
    breatheWithinMm: 0,
    planning: "naive",
    aimSigmaMm: 24,
    shopNoise: 2.5,
    minValue: 1.5,
    sells: false,
    sellMargin: 99,
    rerollBelow: 3,
    maxRerolls: 1,
    rerollKeep: 20,
    riskierChance: 0.4,
  },
  {
    skill: 3,
    aimErrorMm: 14,
    toleranceMm: 9,
    anticipation: 0.5,
    reactionMs: 160,
    reactionJitterMs: 60,
    patienceMs: 2600,
    relax: 0.8,
    breathe: "near",
    breatheWithinMm: 24,
    planning: "route",
    aimSigmaMm: 18,
    shopNoise: 2,
    minValue: 1.5,
    sells: true,
    sellMargin: 3,
    rerollBelow: 4,
    maxRerolls: 1,
    rerollKeep: 20,
    riskierChance: 0.5,
  },
  {
    skill: 4,
    aimErrorMm: 10.5,
    toleranceMm: 5,
    anticipation: 0.8,
    reactionMs: 150,
    reactionJitterMs: 38,
    patienceMs: 3000,
    relax: 0.7,
    breathe: "near",
    breatheWithinMm: 18,
    planning: "smart",
    aimSigmaMm: 14,
    shopNoise: 1.5,
    minValue: 2,
    sells: true,
    sellMargin: 2,
    rerollBelow: 5,
    maxRerolls: 2,
    rerollKeep: 20,
    riskierChance: 0.55,
  },
  {
    skill: 5,
    aimErrorMm: 9,
    toleranceMm: 4,
    anticipation: 0.95,
    reactionMs: 140,
    reactionJitterMs: 28,
    patienceMs: 3400,
    relax: 0.6,
    breathe: "near",
    breatheWithinMm: 14,
    planning: "smart",
    aimSigmaMm: 10,
    shopNoise: 1,
    minValue: 2,
    sells: true,
    sellMargin: 1.5,
    rerollBelow: 5.5,
    maxRerolls: 3,
    rerollKeep: 20,
    riskierChance: 0.6,
  },
]);

/**
 * What the bot thinks each upgrade is worth, from 0 to 10, before its `shopNoise`. A rough
 * player's rating, not a measured one: the simulator measures the real worth (pick-to-win). An
 * upgrade missing here is rated `DEFAULT_VALUE`.
 */
export const UPGRADE_VALUES: Readonly<Record<string, number>> = Object.freeze({
  // Staples: small, but better than an empty slot.
  "fresh-flights": 2,
  "bar-towel": 1.5,
  // The rings and the board.
  "fat-wire": 5,
  "wide-lane": 5,
  "bullseye-lens": 3,
  "old-faithful": 6.5,
  "lodestone-tips": 6.5,
  // The sway and the breath.
  "chalked-fingers": 6,
  "deep-lungs": 4.5,
  "slow-pulse": 6,
  "ice-in-the-veins": 7,
  // The darts' count and value.
  "brass-barrels": 5.5,
  "spare-flight": 4.5,
  "top-shelf-only": 6.5,
  // The gold.
  "pint-money": 3,
  "tab-runner": 3.5,
  "tip-jar": 3.5,
});

export const DEFAULT_VALUE = 3;

/** How close to the visit timer the bot cuts it: it throws once this much time is left per dart. */
export const TIMER_MARGIN_MS = 700;

/** The bot's policy for `skill`. Throws a `RangeError` for a skill outside 1 to 5. */
export function skillPolicy(skill: number): SkillPolicy {
  const found = SKILLS.find((s) => s.skill === skill);
  if (found === undefined) {
    throw new RangeError(
      `skill must be a whole number from ${MIN_SKILL} to ${MAX_SKILL}: ${skill}`,
    );
  }
  return found;
}

/** The value the bot gives the upgrade `id`, before noise. */
export function upgradeValue(id: string): number {
  return Object.hasOwn(UPGRADE_VALUES, id) ? (UPGRADE_VALUES[id] ?? DEFAULT_VALUE) : DEFAULT_VALUE;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}
