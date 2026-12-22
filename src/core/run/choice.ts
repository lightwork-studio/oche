import { type Ladder, legOf, MAX_CARD_GOLD, type OpponentDef } from "../content/ladder";
import { ID_PATTERN } from "../content/schema";
import { DataError, readChoice, readNullable, readNumber, readObject, readString } from "../plain";
import { createRng, type Rng } from "../rng";

/**
 * The opponent choice: on a leg with a rival (`LadderLeg.rival`), the player picks one of two
 * opponent cards before the leg starts.
 *
 * - **The riskier card** is the rival, stronger than the leg's own opponent, with a twist from the
 *   card table's riskier pool and its bigger reward.
 * - **The safer card** is the leg's own opponent, with a twist from the safer pool and its smaller
 *   reward.
 *
 * Each card carries one rule twist (`content/twists.ts`), active for that leg only, and a reward:
 * gold paid into the run when the player wins the leg, on top of what their darts earned. Neither
 * the crowd, the hot streak nor any reward hook changes it.
 *
 * **Seeded.** The cards are drawn when the run reaches the leg, from a stream of their own
 * (`<seed>/leg-<index>/opponents`), so they take nothing from the leg's stream or the hazards', and
 * the same seed always offers the same cards. The run keeps them (`RunState.choice`) with the
 * player's pick, so a save holds the cards offered, the card chosen and so the twist in force, and
 * the reader checks the cards are the leg's own draw.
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

export interface OpponentCard {
  readonly opponent: OpponentDef;
  readonly twist: TwistPick;
  /** Gold paid into the run when the player wins the leg. */
  readonly gold: number;
}

/** The two cards of a leg with a rival, and the one the player picked, if any yet. */
export interface OpponentChoice {
  readonly riskier: OpponentCard;
  readonly safer: OpponentCard;
  /** The card the player picked, or null until they do. The leg starts only once they have. */
  readonly picked: Risk | null;
}

/**
 * The cards of leg `index` (from 0) of a run with `seed`, unpicked, or null for a leg without a
 * rival. The riskier card draws its twist first, then rolls that twist's numbers, then the safer
 * card does the same, all from the leg's own card stream.
 */
export function drawChoice(ladder: Ladder, seed: string, index: number): OpponentChoice | null {
  const leg = legOf(ladder, index);
  const cards = ladder.cards;
  if (leg.rival === undefined || cards === undefined) return null;
  const rng = createRng(`${seed}/leg-${index}/opponents`);
  const card = (opponent: OpponentDef, risk: Risk): OpponentCard => {
    const tier = cards[risk];
    const id = tier.twists[rng.int(0, tier.twists.length - 1)] ?? "";
    return { opponent, twist: { id, numbers: rolled(ladder, id, rng) }, gold: tier.gold };
  };
  const riskier = card(leg.rival, "riskier");
  const safer = card(leg.opponent, "safer");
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
 * ranges. Whether the cards are the leg's own draw is `readRunState`'s check.
 */
export function readOpponentChoice(value: unknown, path: string): OpponentChoice {
  const c = readObject(value, path, ["riskier", "safer", "picked"]);
  return {
    riskier: readCard(c.riskier, `${path}.riskier`),
    safer: readCard(c.safer, `${path}.safer`),
    picked: readNullable(c.picked, `${path}.picked`, (v, p) => readChoice(v, p, RISKS)),
  };
}

function readCard(value: unknown, path: string): OpponentCard {
  const c = readObject(value, path, ["opponent", "twist", "gold"]);
  const o = readObject(c.opponent, `${path}.opponent`, ["name", "profile"]);
  const profile = readObject(o.profile, `${path}.opponent.profile`, ["average", "checkoutRate"]);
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
    opponent: {
      name: readString(o.name, `${path}.opponent.name`, { maxLength: 100 }),
      profile: {
        average: readNumber(profile.average, `${path}.opponent.profile.average`, {
          min: 0,
          max: 180,
        }),
        checkoutRate: readNumber(profile.checkoutRate, `${path}.opponent.profile.checkoutRate`, {
          min: 0,
          max: 1,
        }),
      },
    },
    twist: { id: readString(t.id, `${path}.twist.id`, { pattern: ID_PATTERN }), numbers },
    gold: readNumber(c.gold, `${path}.gold`, { min: 0, max: MAX_CARD_GOLD, integer: true }),
  };
}

/** A twist number's name: a word in camel case, as factories name their numbers. */
const ID_NUMBER = /^[a-z][A-Za-z0-9]*$/;
