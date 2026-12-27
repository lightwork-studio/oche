import { CAST } from "../../core/content/cast";
import { GAME_CONTENT } from "../../core/content/game";
import { type Ladder, PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { maxLevel } from "../../core/content/schema";
import { SHOP } from "../../core/content/shop";
import { STYLES } from "../../core/content/styles";
import { TIERS } from "../../core/content/tiers";
import { NEW_PROFILE } from "../../core/meta/profile";
import { openUpgrades } from "../../core/meta/unlocks";
import { createRng, type Rng } from "../../core/rng";
import type { DealtOpponent, OpponentCard } from "../../core/run/choice";
import { type NewRun, PLAYER, type RunState, starterOf, startRun } from "../../core/run/run";
import { isStaple } from "../../core/run/shop";
import type { LegRecord } from "../../core/run/tally";
import { sparesLeft } from "../../core/run/terms";
import { HANDS, type HandStyle } from "./hand";

/**
 * Legs with any mix of the game's content, for the twin test: whatever a leg can be played with, in
 * mixes the ladder may never deal. Everything comes from the registries, so new content is in the
 * test as soon as it is in the game.
 */

/** What a leg is played with, before it is made into a run. */
export interface LegPlan {
  /** What the run starts with, as `startRun` takes it. */
  readonly start: NewRun;
  readonly starter: "player" | "rival";
  readonly hand: HandStyle;
  /** Whether the hand throws with the Flick controls. */
  readonly flick: boolean;
  /** How often the leg was lost before, as far as the night has spare legs for it. */
  readonly lost: number;
  readonly rival: Pick<DealtOpponent, "average" | "checkoutRate">;
  readonly upgrades: readonly string[];
  readonly levels: Readonly<Record<string, number>>;
  readonly hazards: readonly string[];
  readonly twist: string | null;
  readonly quirk: string | null;
  /** The bosses the run has met, whose rules the last one brings back. None for a run that doesn't say. */
  readonly met: readonly string[];
}

/** Something a leg can be played with in more than one way. */
export interface Dimension {
  readonly name: string;
  readonly values: readonly string[];
  /** How many of the values a leg has at once. */
  readonly atOnce: number;
  /** The leg with `value`. */
  put(leg: LegPlan, value: string): LegPlan;
}

/** The upgrades a leg has: as many as fit into the case of every starting style. */
const UPGRADES_AT_ONCE = 3;

/** The most spare legs a night has, and so the most times a leg can be lost and played again. */
const MOST_SPARES = Math.max(...TIERS.map((t) => t.spares));

/** The value for a leg without any. */
const NONE = "none";

/** The bosses a run can have met by the last one, one of each earlier venue: every way there. */
export const WAYS_TO_THE_LAST: readonly string[] = PLACEHOLDER_LADDER.legs
  .flatMap(({ waiting }) => (waiting === undefined ? [] : [waiting]))
  .slice(0, -1)
  .reduce<readonly string[][]>(
    (ways, waiting) => ways.flatMap((met) => waiting.map((id) => [...met, id])),
    [[]],
  )
  .map((met) => met.join("+"));

const RIVALS: Readonly<Record<string, LegPlan["rival"]>> = Object.freeze({
  weak: { average: 45, checkoutRate: 0.1 },
  strong: { average: 95, checkoutRate: 0.4 },
  // Scores fast and then stays there, so the leg goes on with the player on a finish.
  "slow-to-finish": { average: 120, checkoutRate: 0.03 },
});

const EVERY_UPGRADE = idsOf("upgrade");
const OPEN_AT_FIRST = openUpgrades(NEW_PROFILE, GAME_CONTENT);

/** What a run takes from the player's profile. The first has the least open and no number of its own. */
export const PROFILES: Readonly<Record<string, NewRun>> = Object.freeze({
  "not-read-yet": { number: 7, provisional: true, unlocked: OPEN_AT_FIRST },
  "new-player": { number: 1, unlocked: OPEN_AT_FIRST },
  "with-most-open": { number: 214, unlocked: EVERY_UPGRADE.slice(0, -2) },
  "with-all-open": { number: 1000, unlocked: EVERY_UPGRADE },
});

/**
 * Everything a leg can differ in. The twin test plays every value of each. To add something new that
 * a leg or a run can be played with, such as another choice at the start of a run, add its line
 * here: its name, its values from where the game lists them, and how a leg gets one.
 */
export const DIMENSIONS: readonly Dimension[] = Object.freeze([
  dimension("profile", Object.keys(PROFILES), (leg, v) => ({
    ...leg,
    start: { ...leg.start, ...PROFILES[v] },
  })),
  dimension(
    "style",
    STYLES.map((s) => s.id),
    (leg, style) => ({ ...leg, start: { ...leg.start, style } }),
  ),
  dimension(
    "night",
    TIERS.map((t) => t.id),
    (leg, tier) => ({ ...leg, start: { ...leg.start, tier } }),
  ),
  dimension("hints", ["on", "off"], (leg, v) => ({
    ...leg,
    start: { ...leg.start, hints: v === "on" },
  })),
  dimension(
    "lost before",
    Array.from({ length: MOST_SPARES + 1 }, (_, times) => String(times)),
    (leg, times) => ({ ...leg, lost: Number(times) }),
  ),
  dimension("controls", ["click", "flick"], (leg, v) => ({ ...leg, flick: v === "flick" })),
  dimension("starter", ["player", "rival"], (leg, starter) => ({ ...leg, starter })),
  dimension("hand", HANDS, (leg, hand) => ({ ...leg, hand })),
  dimension("rival", Object.keys(RIVALS), (leg, v) => ({ ...leg, rival: RIVALS[v] ?? leg.rival })),
  dimension("upgrade", upgradesAtEveryLevel(), withUpgrade, UPGRADES_AT_ONCE),
  dimension("hazard", idsOf("hazard"), (leg, v) => ({ ...leg, hazards: [...leg.hazards, v] }), 2),
  dimension("twist", [...idsOf("twist"), NONE], (leg, v) => ({
    ...leg,
    twist: v === NONE ? null : v,
  })),
  dimension("quirk", [...idsOf("habit"), ...idsOf("strength"), ...idsOf("rule")], (leg, quirk) => ({
    ...leg,
    quirk,
  })),
  dimension("bosses met", [...WAYS_TO_THE_LAST, NONE], (leg, v) => ({
    ...leg,
    met: v === NONE ? [] : v.split("+"),
  })),
]);

function dimension<const T extends string>(
  name: string,
  values: readonly T[],
  put: (leg: LegPlan, value: T) => LegPlan,
  atOnce = 1,
): Dimension {
  // Only its own values are ever put.
  return { name, values, atOnce, put: put as Dimension["put"] };
}

function idsOf(kind: Parameters<typeof GAME_CONTENT.ofKind>[0]): string[] {
  return GAME_CONTENT.ofKind(kind).map((d) => d.id);
}

/** Every upgrade once for each of its levels: `<id>@<level>`. */
function upgradesAtEveryLevel(): string[] {
  return GAME_CONTENT.ofKind("upgrade").flatMap((def) =>
    Array.from(
      { length: isStaple(SHOP, def.id) ? 1 : maxLevel(def) },
      (_, i) => `${def.id}@${i + 1}`,
    ),
  );
}

function withUpgrade(leg: LegPlan, value: string): LegPlan {
  const [id = "", level = "1"] = value.split("@");
  return {
    ...leg,
    upgrades: [...leg.upgrades, id],
    levels: level === "1" ? leg.levels : { ...leg.levels, [id]: Number(level) },
  };
}

/** What a leg is played with, as names and values: `["twist", "long-night"]`. */
export type Picks = readonly (readonly [dimension: string, value: string])[];

export interface LegCase {
  /** The seed of the run the leg is in, and of the hand that plays it. */
  readonly seed: string;
  readonly picks: Picks;
}

/**
 * The first `count` legs of the test, always the same ones. Every dimension deals its values like a
 * pack of cards, shuffled again each time it runs out, so every value comes up before any comes up
 * twice, and which ones meet changes from pack to pack.
 */
export function legCases(count: number): LegCase[] {
  const packs = DIMENSIONS.map((d): Pack => ({ ...d, rng: createRng(`legs/${d.name}`), left: [] }));
  return Array.from({ length: count }, (_, i) => ({
    seed: `leg-${i + 1}`,
    picks: packs.flatMap((pack) =>
      dealFrom(pack, pack.atOnce).map((value) => [pack.name, value] as const),
    ),
  }));
}

/** How many legs it takes until every dimension has dealt each of its values. */
export function legsToCoverAll(): number {
  return Math.max(...DIMENSIONS.map((d) => Math.ceil(d.values.length / d.atOnce))) + 1;
}

/** A dimension's values, shuffled, and what is left of them to deal. */
interface Pack extends Dimension {
  readonly rng: Rng;
  readonly left: string[];
}

/** Takes `count` values from the pack that go together: never two levels of one upgrade. */
function dealFrom(pack: Pack, count: number): string[] {
  const dealt: string[] = [];
  const idOf = (value: string): string => value.split("@")[0] ?? value;
  while (dealt.length < count) {
    let at = pack.left.findIndex((v) => !dealt.some((d) => idOf(d) === idOf(v)));
    if (at === -1) {
      pack.left.push(...shuffled(pack.values, pack.rng));
      at = pack.left.findIndex((v) => !dealt.some((d) => idOf(d) === idOf(v)));
    }
    dealt.push(...pack.left.splice(at, 1));
  }
  return dealt;
}

function shuffled(values: readonly string[], rng: Rng): string[] {
  return values
    .map((value) => ({ value, at: rng.next() }))
    .sort((a, b) => a.at - b.at)
    .map(({ value }) => value);
}

/** The leg of `picks`. A dimension that isn't in it stays as in a plain leg. */
export function planOf(picks: Picks): LegPlan {
  const plain: LegPlan = {
    start: {},
    starter: "player",
    hand: "plain",
    flick: false,
    lost: 0,
    rival: { average: 60, checkoutRate: 0.2 },
    upgrades: [],
    levels: {},
    hazards: [],
    twist: null,
    quirk: null,
    met: [],
  };
  return picks.reduce((leg, [name, value]) => {
    const found = DIMENSIONS.find((d) => d.name === name);
    if (found === undefined) throw new Error(`the legs have no dimension ${name}`);
    return found.put(leg, value);
  }, plain);
}

const WON: Omit<LegRecord, "leg"> = Object.freeze({
  won: true,
  darts: 15,
  scored: 501,
  bestVisit: 140,
  checkout: 40,
  tally: null,
});
const LOST: Omit<LegRecord, "leg"> = Object.freeze({
  won: false,
  darts: 18,
  scored: 340,
  bestVisit: 100,
  checkout: null,
  tally: null,
});

/** What the run knows of a leg against `boss`, or of one from before runs said whom they were against. */
function tallyOf(boss: string | undefined): LegRecord["tally"] {
  if (boss === undefined) return null;
  return {
    venue: PLACEHOLDER_LADDER.legs.find((l) => l.waiting?.includes(boss))?.venue ?? "",
    opponent: boss,
    risk: null,
    ...{ bestVisit: 140, tons: 1, maximums: 0, trebles: 4, doubles: 1, bulls: 0, misses: 0 },
    ...{ busts: 0, finish: "D20", gold: 5, basePay: 5 },
  };
}

/**
 * A run about to play the leg: past the shop, with its opponent picked. No tables are named as the
 * ones that dealt it (`RunState.deal`), so any content may be in it.
 */
export function runWithLeg(seed: string, plan: LegPlan): RunState {
  // Far enough up the ladder that a leg can have cards.
  const leg = starterOf(4) === (plan.starter === "player" ? PLAYER : PLAYER + 1) ? 4 : 5;
  const [opponent = "", other = ""] = [...CAST.keys()];
  const foe: DealtOpponent = { opponent, ...plan.rival, quirk: plan.quirk, gold: 5 };
  const rng = createRng(`${seed}/twist`);
  const card = (who: DealtOpponent, twist: string): OpponentCard => ({
    ...who,
    twist: { id: twist, numbers: rolledNumbers(twist, rng) },
  });
  const against =
    plan.twist === null
      ? { foe, choice: null }
      : {
          foe: null,
          choice: {
            riskier: card(foe, plan.twist),
            safer: card(
              { ...foe, opponent: other },
              idsOf("twist").find((id) => id !== plan.twist) ?? "",
            ),
            picked: "riskier" as const,
          },
        };
  // A run only owns what was open to it.
  const open = plan.start.unlocked;
  const start =
    open === undefined ? plan.start : { ...plan.start, unlocked: [...open, ...plan.upgrades] };
  const run = startRun(seed, PLACEHOLDER_LADDER, undefined, GAME_CONTENT, start);
  const lost = Math.min(plan.lost, sparesLeft(run));
  return {
    ...run,
    leg,
    results: [
      ...Array.from({ length: leg }, (_, i) => ({ leg: i, ...WON, tally: tallyOf(plan.met[i]) })),
      ...Array.from({ length: lost }, () => ({ leg, ...LOST })),
    ],
    upgrades: plan.upgrades,
    levels: plan.levels,
    gold: 10,
    score: 5,
    hazards: plan.hazards,
    ...against,
    deal: null,
  };
}

/** The numbers a card rolls for the twist, as the ladder's card table has them. */
function rolledNumbers(twist: string, rng: Rng): Record<string, number> {
  const rolls = Object.entries(PLACEHOLDER_LADDER.cards?.rolls?.[twist] ?? {});
  return Object.fromEntries(rolls.map(([name, { min, max }]) => [name, rng.int(min, max)]));
}

/** The game's ladder with rivals the hand can beat, so that a run gets to see all of it. */
export const EASY_LADDER: Ladder = Object.freeze({
  ...PLACEHOLDER_LADDER,
  legs: PLACEHOLDER_LADDER.legs.map((leg) => ({
    ...leg,
    strength: { average: 30, checkoutRate: 0.03 },
    ...(leg.rival === undefined ? {} : { rival: { average: 32, checkoutRate: 0.03 } }),
  })),
});
