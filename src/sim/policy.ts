/**
 * The balance bots' policy, as data: how a player of each skill aims, shops and picks a card, and how
 * the quick bot throws. The code that reads it is `bot.ts` (the quick bot's throw and both bots'
 * target choice) and `choices.ts` (the shop and the card). Tuning a bot changes numbers here, not
 * code. The human bot's throw has its own numbers, in `human.ts`.
 *
 * Skill runs from 1 (a first-timer) to 5 (a practised player). The bot plays through the same
 * throw model as a person: it sees the reticle sway, decides when to click, and its click lands a
 * reaction time later, so the reticle has moved on by then. Skill scales how well it times that
 * (sway control) and where it aims (target choice).
 *
 * **Sway control (the quick bot).** For each dart the bot waits until the reticle is within `toleranceMm` of its
 * target, then clicks. The click lands `reactionMs` later, give or take `reactionJitterMs` (drawn
 * per dart). A practised player reads the sway and clicks ahead of it: `anticipation` is the share
 * of the reaction time the bot looks ahead when it judges the distance (0 judges where the reticle
 * is, 1 where it will be when the click lands). The longer it waits, the less fussy it gets: the
 * tolerance grows by `relax` times itself every `patienceMs`, without end. It always clicks in time
 * for the visit timer: once only `TIMER_MARGIN_MS` a dart is left, it clicks whatever the reticle
 * shows.
 *
 * **Calibration (the quick bot).** The aim error dominates at low skill, the sway control at high skill. In the
 * first leg of a run (a few gentle hazards, no upgrades) the bot averages about 34, 44, 54, 68 and
 * 75 points a visit at skills 1 to 5: a first-timer to a strong pub player. `bot.test.ts` checks
 * that both its spread and its sway control alone tighten with every skill.
 *
 * **Breathe (the quick bot).** `never` doesn't use the breathe key; `always` holds it from the start of every dart
 * until the visit's breath runs out (so the later darts get none); `near` holds it only while the
 * reticle is within `breatheWithinMm` of the target, saving it for the moment that counts.
 *
 * **Target choice.**
 * - `naive`: aims at the treble 20 to score. When the leg's rules (its twist, but no upgrades) give
 *   a checkout route in the darts left, it follows that. It doesn't see what its upgrades do to
 *   scoring, and it never sets up a finish.
 * - `route`: like `naive`, but plans the checkout with the leg's real scoring, upgrades and all.
 * - `smart`: plays like the opponent AI (`chooseAim`): the checkout route with the real scoring,
 *   otherwise a set-up dart that leaves a finish, otherwise the bed that scores most on average for
 *   a spread of `aimSigmaMm`, avoiding a leave nobody can finish. While no finish is near it also
 *   weighs the bulls against the trebles, with everything its upgrades add.
 *
 * **The shop.** The bot rates each upgrade by `UPGRADE_VALUES` (a rough worth from 0 to 10), plus a
 * gaussian `shopNoise` drawn once per upgrade and visit, so weaker players buy less wisely and every
 * upgrade gets bought often enough to measure. On top, an upgrade is worth more with others of its
 * set traits: `SET_VALUES` for each trait, times the skill's `setSense`. The next level of an upgrade
 * it holds is rated `LEVEL_SHARE` of the upgrade itself. It then repeats, until nothing changes:
 * 1. With a slot free, buy the best-rated thing it can afford (an offer, a staple or a level) rated at
 *    least `minValue`.
 * 2. With every slot taken, and `sells` on, sell the worst-rated upgrade it holds for a new offer
 *    rated at least `sellMargin` higher that the refund makes affordable. Otherwise buy the
 *    best-rated level it can afford rated at least `minValue`, which needs no slot.
 * 3. Otherwise, when the counter has nothing to come back for, reroll if it keeps `rerollKeep` gold
 *    after paying: at most `maxRerolls` times a visit, and past that as long as one costs no more than
 *    `rerollShare` of the gold it holds. A player with hundreds of gold and nothing to buy looks at more
 *    counters than one with fifty. Worth coming back for is an offer rated at least `rerollBelow` that
 *    fits: a slot is free, or it is worth a swap. A level in the dart case is there at every visit.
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
  /** How much of a set's worth the bot sees, from 0 (none) to 1. */
  readonly setSense: number;
  readonly rerollBelow: number;
  readonly maxRerolls: number;
  readonly rerollKeep: number;
  readonly rerollShare: number;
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
    setSense: 0,
    rerollBelow: 0,
    maxRerolls: 0,
    rerollKeep: 0,
    rerollShare: 0,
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
    setSense: 0.3,
    rerollBelow: 3,
    maxRerolls: 1,
    rerollKeep: 20,
    rerollShare: 0.04,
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
    setSense: 0.6,
    rerollBelow: 4,
    maxRerolls: 1,
    rerollKeep: 20,
    rerollShare: 0.06,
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
    setSense: 1,
    rerollBelow: 5,
    maxRerolls: 2,
    rerollKeep: 20,
    rerollShare: 0.08,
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
    setSense: 1,
    rerollBelow: 5.5,
    maxRerolls: 3,
    rerollKeep: 20,
    rerollShare: 0.1,
    riskierChance: 0.6,
  },
]);

/**
 * What the bot thinks each upgrade is worth, from 0 to 10, before its `shopNoise`. An upgrade missing
 * here is rated `DEFAULT_VALUE`.
 *
 * Most are a rough player's guess, and the simulator measures the real worth (the pick lift). Only those
 * of "The whole visit" were set again after measuring: by hand, up to 1.5 points, going by the pick lift each
 * had in 1,600 league-night runs of skill 5 with the House Darts, and looked at once more in 1,800. That is
 * a direction and no formula. Few runs held All on Red (60 of the 1,600), so its rating is hardly more than
 * a guess, and so is the Bullseye Lens's. What wanting the two is worth is measured with `--wants`.
 */
export const UPGRADE_VALUES: Readonly<Record<string, number>> = Object.freeze({
  // Staples: small, but better than an empty slot.
  "fresh-flights": 2,
  "bar-towel": 1.5,
  // The rings and the board.
  "fat-wire": 5,
  "wide-lane": 5,
  "dinner-plate": 2.5,
  "bullseye-lens": 3,
  "chalk-line": 4,
  "plumb-bob": 3,
  "friendly-neighbour": 4.5,
  "old-faithful": 6.5,
  "lodestone-tips": 7,
  "needle-point": 5.5,
  // The sway and the breath.
  "chalked-fingers": 4.5,
  "firm-grip": 3.5,
  "first-of-the-night": 4.5,
  "closing-in": 4,
  "deep-lungs": 4.5,
  "slow-pulse": 5,
  "second-wind": 4,
  "hot-hand": 4.5,
  "sea-legs": 3.5,
  "ice-in-the-veins": 4,
  // The darts' count and value.
  "fast-start": 4.5,
  "day-shift": 4.5,
  "brass-barrels": 5.5,
  "house-rules": 3.5,
  "spare-flight": 4.5,
  "lucky-bounce": 4,
  cannonballs: 3,
  "top-shelf-only": 6.5,
  "wild-double": 6.5,
  // The whole visit: set after measuring, see above.
  "last-word": 4,
  "due-one": 4,
  "two-of-a-kind": 4.5,
  "answer-back": 4.5,
  "home-crowd": 4,
  "down-the-stairs": 4.5,
  "through-the-middle": 4,
  "follow-your-nose": 4.5,
  "go-on-then": 4,
  "last-gasp": 4.5,
  "all-on-red": 4,
  shanghai: 5.5,
  "top-me-up": 7,
  "seating-plan": 5,
  "one-for-the-road": 5,
  // The gold.
  "bed-and-breakfast": 2.5,
  "round-figures": 3,
  "danger-money": 3.5,
  "pint-money": 3,
  "bull-market": 2,
  "prize-cheque": 3,
  "gold-watch": 1.5,
  "tab-runner": 3.5,
  "silver-service": 3.5,
  "same-again": 3,
  "tip-jar": 3.5,
  "crowd-pleaser": 3.5,
  encore: 3,
  "golden-arrows": 4.5,
});

/**
 * What one more upgrade of a trait is worth on top, by how many the bot then holds: the second and
 * the fourth give a set bonus, and the third brings the fourth closer.
 */
export const SET_VALUES: Readonly<Record<number, number>> = Object.freeze({ 2: 1.5, 3: 0.5, 4: 2 });

/**
 * How the bot rates an upgrade its player has set their heart on (`--wants`), before noise and sets: above
 * everything else, so it buys one as soon as it can, keeps it, and raises it.
 */
export const WANTED_VALUE = 12;

/** What the next level of an upgrade is worth, as a share of the upgrade's own rating. */
export const LEVEL_SHARE = 0.6;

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
