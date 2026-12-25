import type { OpponentProfile } from "../ai/opponent";
import { characterOf } from "../content/cast";
import {
  areApart,
  drawHazards,
  isStrength,
  type Ladder,
  legOf,
  MAX_CARD_GOLD,
  peopleAt,
} from "../content/ladder";
import { leaning } from "../content/lean";
import { ID_PATTERN } from "../content/schema";
import { DataError, readChoice, readNullable, readNumber, readObject, readString } from "../plain";
import { createRng, type Rng } from "../rng";

/**
 * Who a leg is against. A leg without a rival has one opponent (`drawFoe`), whom the run draws from
 * the venue's regulars, or who always waits there: a boss. Beating them pays the leg's purse.
 *
 * The opponent choice: on a leg with a rival (`LadderLeg.rival`), the player picks one of two
 * opponent cards before the leg starts.
 *
 * How somebody leans (`content/lean.ts`) shifts the leg's strength a little between their average and
 * their checkout rate.
 *
 * - **The riskier card** is somebody at the rival's strength, above the leg's own, with a twist from
 *   the card table's riskier pool and its bigger reward, plus what the table adds for a harsh twist.
 * - **The safer card** is somebody at the leg's own strength, with a twist from the safer pool,
 *   never the one the riskier card has, and its smaller reward.
 *
 * Each card carries one rule twist (`content/twists.ts`), active for that leg only, and a reward:
 * gold paid into the run when the player wins the leg, on top of what their darts earned. Neither
 * the crowd, the hot streak nor any reward hook changes it. A card's opponent may have a habit
 * (`content/quirks.ts`), which the card says.
 *
 * **Seeded.** The cards are drawn when the run reaches the leg, from a stream of their own
 * (`<seed>/leg-<index>/opponents`), so they take nothing from the leg's stream or the hazards', and
 * the same seed always offers the same cards. Who is on them comes from the run's draw of people
 * (`peopleAt`). The run keeps them (`RunState.choice`) with the
 * player's pick, so a save holds the cards offered, the card chosen and so the twist in force
 * (`deal.ts` says how a saved leg's cards are checked).
 */
export type Risk = "riskier" | "safer";

export const RISKS: readonly Risk[] = Object.freeze(["riskier", "safer"]);

/** The rule twist a card carries. */
export interface TwistPick {
  /** The twist's content ID, also its effect's ID in the leg. */
  readonly id: string;
  /** The twist's numbers the card rolled (`CardTable.rolls`), in place of the content's. */
  readonly numbers: Readonly<Record<string, number>>;
}

/** Who a leg is played against, as it was dealt: somebody of the cast, how strong, and their quirk. */
export interface DealtOpponent extends OpponentProfile {
  /** The opponent's ID in the cast, not their name, so a save outlives a new one. */
  readonly opponent: string;
  /** The content ID of their habit or house rule (`content/quirks.ts`), or null for none. */
  readonly quirk: string | null;
  /** Gold paid into the run when the player wins the leg. */
  readonly gold: number;
}

export interface OpponentCard extends DealtOpponent {
  readonly twist: TwistPick;
}

/** The two cards of a leg with a rival, and the one the player picked, if any yet. */
export interface OpponentChoice {
  readonly riskier: OpponentCard;
  readonly safer: OpponentCard;
  /** The card the player picked, or null until they do. The leg starts only once they have. */
  readonly picked: Risk | null;
}

/** `id` at a leg's strength, as they lean (`content/lean.ts`). */
function dealt(id: string, strength: OpponentProfile, gold: number): DealtOpponent {
  const { lean, quirk } = characterOf(id);
  const { average, checkoutRate } = leaning(strength, lean);
  return { opponent: id, average, checkoutRate, quirk: quirk ?? null, gold };
}

/**
 * The one opponent of leg `index` (from 0) of a run with `seed`, which has `met` those people before
 * (`peopleAt`), or null for a leg with cards.
 */
export function drawFoe(
  ladder: Ladder,
  seed: string,
  index: number,
  met: readonly string[] = [],
): DealtOpponent | null {
  const leg = legOf(ladder, index);
  if (leg.rival !== undefined) return null;
  return dealt(peopleAt(ladder, seed, index, met).own, leg.strength, leg.purse ?? 0);
}

/**
 * The cards of leg `index` (from 0) of a run with `seed`, which has `met` those people before
 * (`peopleAt`), unpicked, or null for a leg without a rival. The riskier card draws its twist first, then
 * rolls that twist's numbers, then the safer card does the same, all from the leg's own card stream. A
 * card's twist goes with the leg's hazards and its opponent's habit (`Ladder.apart`).
 */
export function drawChoice(
  ladder: Ladder,
  seed: string,
  index: number,
  met: readonly string[] = [],
): OpponentChoice | null {
  const leg = legOf(ladder, index);
  const cards = ladder.cards;
  if (leg.rival === undefined || cards === undefined) return null;
  const rng = createRng(`${seed}/leg-${index}/opponents`);
  const hazards = drawHazards(ladder, seed, index);
  const card = (
    who: string,
    profile: OpponentProfile,
    risk: Risk,
    taken?: string,
  ): OpponentCard => {
    const tier = cards[risk];
    const { quirk } = characterOf(who);
    const there = quirk === undefined ? hazards : [...hazards, quirk];
    const pool = tier.twists.filter(
      (id) => id !== taken && !there.some((other) => areApart(ladder, id, other)),
    );
    const id = pool[rng.int(0, pool.length - 1)] ?? "";
    const gold = tier.gold + (tier.extra?.[id] ?? 0);
    return { ...dealt(who, profile, gold), twist: { id, numbers: rolled(ladder, id, rng) } };
  };
  const people = peopleAt(ladder, seed, index, met);
  const riskier = card(people.rival ?? "", leg.rival, "riskier");
  const safer = card(people.own, leg.strength, "safer", riskier.twist.id);
  return { riskier, safer, picked: null };
}

function rolled(ladder: Ladder, id: string, rng: Rng): Readonly<Record<string, number>> {
  const rolls = ladder.cards?.rolls ?? {};
  const numbers: Record<string, number> = {};
  if (!Object.hasOwn(rolls, id)) return numbers;
  for (const [name, roll] of Object.entries(rolls[id] ?? {})) {
    numbers[name] = rng.int(roll.min, roll.max);
  }
  return numbers;
}

/** The card the player picked, or null when the leg has no choice or they haven't picked yet. */
export function pickedCard(choice: OpponentChoice | null): OpponentCard | null {
  return choice?.picked == null ? null : choice[choice.picked];
}

/** What a run says about who its leg is against. One of the two is null. */
export interface Against {
  /** The opponent of a leg without cards. */
  readonly foe: DealtOpponent | null;
  readonly choice: OpponentChoice | null;
}

/** Who the leg is against, or null until the player has picked a card. */
export function facing({ foe, choice }: Against): DealtOpponent | null {
  return foe ?? pickedCard(choice);
}

/** `choice` with `risk` picked. Throws if there is no choice or it was already made. */
export function pick(choice: OpponentChoice | null, risk: Risk): OpponentChoice {
  if (choice === null) throw new Error("this leg offers no choice of opponent");
  if (choice.picked !== null) throw new Error(`the ${choice.picked} card is already picked`);
  if (!RISKS.includes(risk)) throw new RangeError(`no card ${String(risk)}`);
  return { ...choice, picked: risk };
}

/** The most rolled numbers a card's twist holds in a save. */
const MAX_ROLLED = 16;

/**
 * Reads an `OpponentChoice` from data of unknown shape, such as a parsed save: its shape and
 * ranges. Whether the leg was dealt them is `assertDeal`'s check (`deal.ts`).
 */
export function readOpponentChoice(value: unknown, path: string): OpponentChoice {
  const c = readObject(value, path, ["riskier", "safer", "picked"]);
  return {
    riskier: readCard(c.riskier, `${path}.riskier`),
    safer: readCard(c.safer, `${path}.safer`),
    picked: readNullable(c.picked, `${path}.picked`, (v, p) => readChoice(v, p, RISKS)),
  };
}

const FOE_FIELDS = ["opponent", "average", "checkoutRate", "quirk", "gold"] as const;

/** Reads a `DealtOpponent` from data of unknown shape: its shape and ranges, as with the cards. */
export function readFoe(value: unknown, path: string): DealtOpponent {
  return foeOf(readObject(value, path, FOE_FIELDS), path);
}

function foeOf(c: Readonly<Record<string, unknown>>, path: string): DealtOpponent {
  const foe = {
    opponent: readString(c.opponent, `${path}.opponent`, { pattern: ID_PATTERN }),
    average: readNumber(c.average, `${path}.average`, { min: 1, max: 180 }),
    checkoutRate: readNumber(c.checkoutRate, `${path}.checkoutRate`, { min: 0, max: 1 }),
    quirk: readNullable(c.quirk, `${path}.quirk`, (v, p) =>
      readString(v, p, { pattern: ID_PATTERN }),
    ),
    gold: readNumber(c.gold, `${path}.gold`, { min: 0, max: MAX_CARD_GOLD, integer: true }),
  };
  if (!isStrength(foe)) throw new DataError(`${path} has a strength nobody can play at`);
  return foe;
}

function readCard(value: unknown, path: string): OpponentCard {
  const c = readObject(value, path, [...FOE_FIELDS, "twist"]);
  const t = readObject(c.twist, `${path}.twist`, ["id", "numbers"]);
  if (typeof t.numbers !== "object" || t.numbers === null || Array.isArray(t.numbers)) {
    throw new DataError(`${path}.twist.numbers must be an object`);
  }
  const keys = Object.keys(t.numbers);
  if (keys.length > MAX_ROLLED) {
    throw new DataError(`${path}.twist.numbers has more than ${MAX_ROLLED} numbers`);
  }
  const n = readObject(t.numbers, `${path}.twist.numbers`, keys);
  const numbers: Record<string, number> = {};
  for (const key of keys) {
    if (!ID_NUMBER.test(key)) throw new DataError(`${path}.twist.numbers has a bad name`);
    numbers[key] = readNumber(n[key], `${path}.twist.numbers.${key}`, {
      min: -1_000_000,
      max: 1_000_000,
    });
  }
  return {
    ...foeOf(c, path),
    twist: { id: readString(t.id, `${path}.twist.id`, { pattern: ID_PATTERN }), numbers },
  };
}

/** A twist number's name: a word in camel case, as factories name their numbers. */
const ID_NUMBER = /^[a-z][A-Za-z0-9]*$/;
