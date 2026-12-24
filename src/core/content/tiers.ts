import type { OpponentProfile } from "../ai/opponent";
import { type Ladder, MAX_HAZARD_LEVEL } from "./ladder";
import { ID_PATTERN } from "./schema";

/**
 * The difficulty tiers: the night of the week a run is played on. All of a tier is data, one row a
 * tier: how strong its opponents play, how far the hazards build up, how many spare legs the player
 * has, and what it does to the run score.
 *
 * - **The ladder.** A tier bends the ladder's strengths and the venues' hazard caps (`tierLadder`), and
 *   nothing else: the same seed meets the same people, cards, twists and hazards on every tier. The
 *   middle tier plays the ladder as it is written.
 * - **Spare legs.** A leg lost with a spare left is played again (`run/run.ts`).
 * - **The score.** The run score is multiplied once, as the run is told (`run/terms.ts`).
 *
 * **Changing them.** A run keeps its own copy of the spare legs and the factors (`RunState.terms`), and
 * a leg that was dealt keeps the strengths and caps it was dealt with (`run/deal.ts`), so all numbers
 * here can change under a saved run. IDs are stable: a run and a profile keep them, so taking a tier
 * out needs a new save version with a migration.
 */
export interface TierDef {
  readonly id: string;
  readonly name: string;
  /** A line about it, in the league's voice. What it does in numbers is `tierLines`. */
  readonly about: string;
  /** The opponents' strength, times the ladder's: their average, and how often they hit a double. */
  readonly opponents: { readonly average: number; readonly checkoutRate: number };
  /** Added to the level each venue caps its hazards at. */
  readonly hazards: number;
  /** Legs the player can lose without losing the run. */
  readonly spares: number;
  /** What the run score is multiplied by. */
  readonly score: number;
  /** What the wage is multiplied by, once a run pays one. 1 on every tier until then. */
  readonly wage: number;
}

const tier = (def: TierDef): TierDef =>
  Object.freeze({ ...def, opponents: Object.freeze({ ...def.opponents }) });

/** The tier that plays the ladder as it is written, and that every run was played on before tiers. */
export const LEVEL_TIER = "thursday";

/** The tier a new player is offered first. */
export const FIRST_TIER = "tuesday";

/** Every tier, from the gentlest. */
export const TIERS: readonly TierDef[] = Object.freeze([
  tier({
    id: FIRST_TIER,
    name: "Tuesday Night",
    about: "Practice night. Half the league is at home and the other half forgot its glasses.",
    opponents: { average: 0.76, checkoutRate: 0.75 },
    hazards: -1,
    spares: 2,
    score: 1,
    wage: 1,
  }),
  tier({
    id: LEVEL_TIER,
    name: "Thursday Night",
    about: "League night. Everybody came, and somebody brought sandwiches.",
    opponents: { average: 1, checkoutRate: 1 },
    hazards: 0,
    spares: 1,
    score: 1.5,
    wage: 1,
  }),
  tier({
    id: "saturday",
    name: "Saturday Night",
    about: "Standing room only. They have all been practising, and nobody gets a second go.",
    opponents: { average: 1.04, checkoutRate: 1.05 },
    hazards: 1,
    spares: 0,
    score: 2.5,
    wage: 1,
  }),
]);

/** Whether the game has the tier `id`. */
export function hasTier(id: string): boolean {
  return TIERS.some((t) => t.id === id);
}

/** The tier `id`. Throws a `RangeError` for one there isn't. */
export function tierOf(id: string): TierDef {
  const found = TIERS.find((t) => t.id === id);
  if (found === undefined) throw new RangeError(`no tier ${id}`);
  return found;
}

const ladders = new WeakMap<Ladder, Map<string, Ladder>>();

/**
 * `ladder` as it is played on the tier `id`: the same legs, people and cards, with the opponents'
 * strengths and the hazards' caps bent by the tier. The same ladder and tier always give the same
 * object, and the tier that bends nothing gives `ladder` itself, so what is worked out once per ladder
 * (`dealKey`) stays so. Pass the game's ladder, never one this made.
 */
export function tierLadder(ladder: Ladder, id: string): Ladder {
  const { opponents, hazards } = tierOf(id);
  if (opponents.average === 1 && opponents.checkoutRate === 1 && hazards === 0) return ladder;
  const known = ladders.get(ladder) ?? new Map<string, Ladder>();
  ladders.set(ladder, known);
  let bent = known.get(id);
  if (bent === undefined) {
    const strength = (own: OpponentProfile): OpponentProfile =>
      Object.freeze({
        average: clamp(round(own.average * opponents.average, 1), 2, 179),
        checkoutRate: clamp(round(own.checkoutRate * opponents.checkoutRate, 1000), 0.001, 0.999),
      });
    bent = Object.freeze({
      ...ladder,
      venues: Object.freeze(
        ladder.venues.map((venue) => {
          if (venue.hazards === undefined || venue.hazards.maxLevel === 0) return venue;
          const maxLevel = clamp(venue.hazards.maxLevel + hazards, 1, MAX_HAZARD_LEVEL);
          return Object.freeze({
            ...venue,
            hazards: Object.freeze({ ...venue.hazards, maxLevel }),
          });
        }),
      ),
      legs: Object.freeze(
        ladder.legs.map((leg) =>
          Object.freeze({
            ...leg,
            strength: strength(leg.strength),
            ...(leg.rival === undefined ? {} : { rival: strength(leg.rival) }),
          }),
        ),
      ),
    });
    known.set(id, bent);
  }
  return bent;
}

/** `value` to the nearest 1/`parts`. */
function round(value: number, parts: number): number {
  return Math.round(value * parts) / parts;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** What a tier does, in short lines, as the player reads it before a run. */
export function tierLines({ opponents, hazards, spares, score }: TierDef): readonly string[] {
  const { average } = opponents;
  const percent = Math.round(Math.abs(average - 1) * 100);
  return [
    average === 1
      ? "Opponents at full strength"
      : `Opponents score ${percent}% ${average < 1 ? "less" : "more"}`,
    hazards === 0
      ? "Hazards as each venue has them"
      : `Hazards build up ${Math.abs(hazards)} level${Math.abs(hazards) === 1 ? "" : "s"} ${hazards < 0 ? "less" : "more"}`,
    spares === 0 ? "No spare legs" : `${spares} spare leg${spares === 1 ? "" : "s"}`,
    `Run score ×${score}`,
  ];
}

for (const { id, opponents, hazards, spares, score, wage } of TIERS) {
  const good =
    ID_PATTERN.test(id) &&
    [opponents.average, opponents.checkoutRate, score, wage].every((n) => n > 0 && n <= 10) &&
    Number.isInteger(hazards) &&
    Number.isInteger(spares) &&
    spares >= 0;
  if (!good) throw new RangeError(`the tier ${id} has a bad ID or a number out of range`);
}
