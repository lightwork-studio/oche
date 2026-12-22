import { GAME_CONTENT } from "../core/content/game";
import { drawHazards, PLACEHOLDER_LADDER } from "../core/content/ladder";
import { SHOP } from "../core/content/shop";
import { createRng } from "../core/rng";
import { drawChoice, type OpponentChoice, type Risk } from "../core/run/choice";
import { type RunState, startRun } from "../core/run/run";
import { resumeRunSession } from "../core/run/session";
import { createThrowBot } from "./bot";
import { skillPolicy } from "./policy";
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

export const PROBES: readonly Probe[] = Object.freeze([
  {
    id: "short-leg",
    question:
      "Is the riskier card's Short Leg (the rival at 301) about as easy as the safer card's 501, while it pays 40 against 10?",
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
    id: "top-shelf",
    question: "Does Top Shelf Only leave the player on scores it can't finish (3 and 5)?",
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
    question: "The ring upgrades widen the shared board: how much do they help the opponent?",
    leg: 3,
    gold: 0,
    variants: [{ id: "none", upgrades: [] }, ...RINGS.map((id) => ({ id, upgrades: [id] }))],
    compare: RINGS.map((id): ProbeComparison => [id, "none"]),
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
 * upgrades and card, the probe's gold, and the leg's own hazards.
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
  const start = startRun(seed, ladder, options.pipeline);
  const run: RunState = {
    ...start,
    leg: probe.leg,
    hazards: drawHazards(ladder, seed, probe.leg),
    upgrades: [...variant.upgrades],
    gold: probe.gold,
    choice: choiceFor(variant, seed, probe.leg, ladder),
  };
  const session = resumeRunSession(
    { run, leg: null },
    { ...options, ladder, content, shop: table },
  );
  const bot = createThrowBot(skillPolicy(skill), createRng(`${seed}/bot/throw`));
  return playLeg(session, bot);
}

function choiceFor(
  variant: ProbeVariant,
  seed: string,
  leg: number,
  ladder: NonNullable<SimOptions["ladder"]>,
): OpponentChoice | null {
  const { card } = variant;
  if (card === undefined) return null;
  const drawn = drawChoice(ladder, seed, leg);
  if (drawn === null) throw new RangeError(`leg ${leg + 1} offers no choice of opponent`);
  return {
    ...drawn,
    [card.risk]: { ...drawn[card.risk], twist: { id: card.twist, numbers: {} } },
    picked: card.risk,
  };
}
