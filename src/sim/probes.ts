import { GAME_CONTENT } from "../core/content/game";
import { drawHazards, PLACEHOLDER_LADDER } from "../core/content/ladder";
import { SHOP } from "../core/content/shop";
import { FIRST_STYLE } from "../core/content/styles";
import { createRng } from "../core/rng";
import { type Against, drawChoice, drawFoe, type Risk } from "../core/run/choice";
import { type RunState, startRun } from "../core/run/run";
import { resumeRunSession } from "../core/run/session";
import { createBot, DEFAULT_BOT } from "./bots";
import { type LegLog, playLeg, type SimOptions } from "./run";

/**
 * Probes: paired experiments on one leg, for questions a whole run answers only slowly.
 *
 * A probe plays the same leg many times, once per variant for each seed: the same hazards, the
 * same streams and the same bot, and only what the variant sets (the card picked and its twist, the
 * upgrades held) is different. So two variants differ by what they set, not by luck. Upgrades and
 * twists that change only gold (the economy upgrades, happy hour, a bounty) don't change a single
 * dart, so for those the paired difference in gold is exactly what they add.
 *
 * The probes below measure the balance notes from earlier reviews. They are data: a new question is
 * a new entry.
 */
export interface ProbeVariant {
  readonly id: string;
  /**
   * The card picked, with the twist it carries (by content ID, with the content's numbers), in place
   * of the card the seed drew. Left out, the leg is played against its own opponent with no twist.
   */
  readonly card?: { readonly risk: Risk; readonly twist: string };
  /** The upgrades held, by content ID. */
  readonly upgrades: readonly string[];
  /** Their levels, where above the first. */
  readonly levels?: Readonly<Record<string, number>>;
  /** The run's starting style, by ID: the first when left out. */
  readonly style?: string;
}

/** A difference worth reading: `variant` against `baseline`. */
export type ProbeComparison = readonly [variant: string, baseline: string];

/** One comparison's gold difference over another's, such as happy hour's against a plain leg's. */
export interface ProbeRatio {
  readonly label: string;
  readonly numerator: ProbeComparison;
  readonly denominator: ProbeComparison;
}

export interface Probe {
  readonly id: string;
  /** The question it answers, as the report prints it. */
  readonly question: string;
  /** The ladder index of the leg it plays, from 0. */
  readonly leg: number;
  /** Gold held when the leg starts. */
  readonly gold: number;
  readonly variants: readonly ProbeVariant[];
  readonly compare: readonly ProbeComparison[];
  readonly ratios?: readonly ProbeRatio[];
}

const ECONOMY = ["pint-money", "tab-runner", "tip-jar"] as const;
const RINGS = ["fat-wire", "wide-lane", "bullseye-lens", "old-faithful"] as const;
/** The upgrades with levels whose every level changes the darts (Pint Money only pays gold). */
const LEVELLED = [
  "fat-wire",
  "wide-lane",
  "chalked-fingers",
  "deep-lungs",
  "spare-flight",
] as const;
/** A full set of each trait that changes the darts, from commons and uncommons. */
const FULL_SETS = {
  treble: ["fat-wire", "friendly-neighbour", "fast-start", "brass-barrels"],
  double: ["wide-lane", "chalk-line", "closing-in", "house-rules"],
  bull: ["dinner-plate", "bullseye-lens", "plumb-bob", "house-rules"],
  nerves: ["chalked-fingers", "deep-lungs", "slow-pulse", "firm-grip"],
} as const;

/** The twists that change more than gold. */
const TWISTS = [
  "short-leg",
  "long-night",
  "closing-time",
  "head-start",
  "stay-on",
  "quiet-night",
  "any-way-home",
  "rowdy-house",
] as const;

export const PROBES: readonly Probe[] = Object.freeze([
  {
    id: "short-leg",
    question:
      "Is the riskier card's Short Leg (the rival at 301) about as easy as the safer card's 501, while it pays 65 against 10?",
    leg: 3,
    gold: 0,
    variants: [
      { id: "safer-501", card: { risk: "safer", twist: "bounty-segment" }, upgrades: [] },
      { id: "riskier-301", card: { risk: "riskier", twist: "short-leg" }, upgrades: [] },
      { id: "riskier-701", card: { risk: "riskier", twist: "long-night" }, upgrades: [] },
    ],
    compare: [
      ["riskier-301", "safer-501"],
      ["riskier-701", "safer-501"],
    ],
  },
  {
    id: "twists",
    question:
      "How much does each rule twist help or cost the player, against the leg's own opponent? (The baseline is a side bet, which changes no dart.)",
    leg: 4,
    gold: 0,
    variants: [
      { id: "plain", card: { risk: "safer", twist: "bounty-segment" }, upgrades: [] },
      ...TWISTS.map((id) => ({ id, card: { risk: "safer", twist: id } as const, upgrades: [] })),
    ],
    compare: TWISTS.map((id): ProbeComparison => [id, "plain"]),
  },
  {
    id: "top-shelf",
    question: "Is Top Shelf Only's trade worth it: trebles up and singles down above 170?",
    leg: 2,
    gold: 0,
    variants: [
      { id: "none", upgrades: [] },
      { id: "top-shelf-only", upgrades: ["top-shelf-only"] },
      { id: "brass-barrels", upgrades: ["brass-barrels"] },
    ],
    compare: [
      ["top-shelf-only", "none"],
      ["brass-barrels", "none"],
    ],
  },
  {
    id: "happy-hour-economy",
    question:
      "Does Happy Hour double what the economy upgrades add (they add at priority 100, it scales at 200)?",
    leg: 3,
    gold: 100,
    variants: [
      { id: "plain", upgrades: [] },
      ...ECONOMY.map((id) => ({ id: `plain+${id}`, upgrades: [id] })),
      { id: "happy-hour", card: { risk: "safer", twist: "happy-hour" }, upgrades: [] },
      ...ECONOMY.map((id) => ({
        id: `happy-hour+${id}`,
        card: { risk: "safer", twist: "happy-hour" } as const,
        upgrades: [id],
      })),
    ],
    compare: [
      ["happy-hour", "plain"],
      ...ECONOMY.flatMap((id): ProbeComparison[] => [
        [`plain+${id}`, "plain"],
        [`happy-hour+${id}`, "happy-hour"],
      ]),
    ],
    ratios: ECONOMY.map((id) => ({
      label: `${id}: gold it adds in happy hour over what it adds without`,
      numerator: [`happy-hour+${id}`, "happy-hour"] as const,
      denominator: [`plain+${id}`, "plain"] as const,
    })),
  },
  {
    id: "ring-upgrades",
    question:
      "The ring upgrades widen the player's board only: how much do they help the player, and does the opponent score the same?",
    leg: 3,
    gold: 0,
    variants: [{ id: "none", upgrades: [] }, ...RINGS.map((id) => ({ id, upgrades: [id] }))],
    compare: RINGS.map((id): ProbeComparison => [id, "none"]),
  },
  {
    id: "levels",
    question: "How much more does an upgrade with levels do at its top level than at its first?",
    leg: 4,
    gold: 0,
    variants: [
      { id: "none", upgrades: [] },
      ...LEVELLED.flatMap((id): ProbeVariant[] => [
        { id: `${id}-1`, upgrades: [id] },
        { id: `${id}-3`, upgrades: [id], levels: { [id]: 3 } },
      ]),
    ],
    compare: LEVELLED.flatMap((id): ProbeComparison[] => [
      [`${id}-1`, "none"],
      [`${id}-3`, `${id}-1`],
    ]),
  },
  {
    id: "full-sets",
    question:
      "How strong is a full set of each trait that changes the darts, with both its bonuses?",
    leg: 5,
    gold: 0,
    variants: [
      { id: "none", upgrades: [] },
      ...Object.entries(FULL_SETS).map(([id, upgrades]) => ({ id, upgrades })),
    ],
    compare: Object.keys(FULL_SETS).map((id): ProbeComparison => [id, "none"]),
  },
] satisfies Probe[]);

/** The probe `id`. Throws a `RangeError` for one there isn't. */
export function probeOf(id: string, probes: readonly Probe[] = PROBES): Probe {
  const probe = probes.find((p) => p.id === id);
  if (probe === undefined) throw new RangeError(`no probe ${id}`);
  return probe;
}

/** The seed of a probe's `index`th leg: the same for every variant and skill, so they pair up. */
export function probeSeed(base: string, probe: Probe, index: number): string {
  return `${base}/probe-${probe.id}/${index}`;
}

/**
 * Plays the probe's leg once for `variant`, with the run of `seed` set at that leg: the variant's
 * upgrades and card, the probe's gold, and the leg's own hazards. The opponent has the leg's strength
 * and no quirk, so a probe measures what it asks about alone.
 */
export function playProbe(
  probe: Probe,
  variant: ProbeVariant,
  seed: string,
  skill: number,
  options: SimOptions = {},
): LegLog {
  const ladder = options.ladder ?? PLACEHOLDER_LADDER;
  const content = options.content ?? GAME_CONTENT;
  const table = options.shop ?? SHOP;
  const { style = FIRST_STYLE } = variant;
  const start = startRun(seed, ladder, options.pipeline, content, { style });
  const run: RunState = {
    ...start,
    leg: probe.leg,
    hazards: drawHazards(ladder, seed, probe.leg),
    upgrades: [...variant.upgrades],
    levels: { ...variant.levels },
    gold: probe.gold,
    ...against(variant, seed, probe.leg, ladder),
  };
  const session = resumeRunSession(
    { run, leg: null },
    { ...options, ladder, content, shop: table },
  );
  const bot = createBot(
    options.bot ?? DEFAULT_BOT,
    skill,
    createRng(`${seed}/bot/throw`),
    options.hurry,
  );
  return playLeg(session, bot);
}

function against(
  variant: ProbeVariant,
  seed: string,
  leg: number,
  ladder: NonNullable<SimOptions["ladder"]>,
): Against {
  const { card } = variant;
  const drawn = drawChoice(ladder, seed, leg);
  if (card === undefined) {
    const own = drawFoe(ladder, seed, leg) ?? drawn?.safer;
    if (own === undefined) throw new RangeError(`leg ${leg + 1} has no opponent`);
    const { opponent, average, checkoutRate } = own;
    return { foe: { opponent, average, checkoutRate, quirk: null, gold: 0 }, choice: null };
  }
  if (drawn === null) throw new RangeError(`leg ${leg + 1} offers no choice of opponent`);
  const twist = { id: card.twist, numbers: {} };
  const choice = {
    ...drawn,
    [card.risk]: { ...drawn[card.risk], quirk: null, twist },
    picked: card.risk,
  };
  return { foe: null, choice };
}
