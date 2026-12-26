import { checksum } from "../checksum";
import { findCharacter } from "../content/cast";
import { drawHazards, everyoneOn, type Ladder, venueOf } from "../content/ladder";
import { LEANS } from "../content/lean";
import { quirkEffects, quirkNumbers } from "../content/old-business";
import type { ContentRegistry } from "../content/registry";
import type { ContentKind } from "../content/schema";
import { DataError, readNumber, readObject } from "../plain";
import {
  type DealtOpponent,
  drawChoice,
  drawFoe,
  facing,
  type OpponentCard,
  type OpponentChoice,
  pickedCard,
} from "./choice";
import type { LegRecord } from "./tally";

/**
 * What a leg is dealt: its hazards, and its opponent or its two opponent cards, drawn from the tables
 * when the run reaches the leg, and the numbers its hazards, its twist and its opponent's quirk are
 * built with once it starts.
 *
 * **A dealt leg keeps what it was dealt.** The tables (the venues' people, hazards and caps, the
 * legs' strengths, the card pools and rewards, who has which quirk, the effects' numbers) change
 * with every balance pass and every new piece of content, and a run saved before such a change has
 * to go on with what it had. So the run keeps the drawn hazards, opponent and cards (`RunState`), a
 * leg in play keeps its numbers (`RunSave.leg.numbers`), and the run says which tables dealt the
 * leg (`RunState.deal`):
 *
 * - **Dealt from today's tables** (`deal` is `dealKey`): the hazards, the opponent, the cards and
 *   the numbers must be exactly the ones this seed draws for this leg, so nothing in them can have
 *   been changed.
 * - **Dealt from other tables** (another key, or null for a save from before there were keys): the
 *   draw can't be repeated, so they must be something the content allows: hazards that are hazards,
 *   each once, opponents of the cast at a strength the AI can play, twists that are twists, quirks
 *   that are quirks, and numbers their factories take
 *   (`assertDeal`). The factories' ranges, and the floor under a visit's time (`leastVisitMs`),
 *   are what keeps a leg playable, so no such leg can crash the game or be impossible to finish. The
 *   leg after it is dealt from today's tables again. A leg that hasn't started keeps its hazards and
 *   cards, and takes today's numbers and caps when it does.
 *
 * A save is a file on the player's own machine and holds no secret. Someone who works out the
 * checksum can already write themselves any gold and any upgrades; naming other tables gets them no
 * further than that. What the check keeps out is damage and content that doesn't exist or fit.
 *
 * **Tiers.** The run's difficulty tier bends the ladder's strengths and hazard caps
 * (`content/tiers.ts`), so everything here takes the ladder as the run plays it (`ladderOf`), and each tier
 * has a key of its own. A leg played again with a spare leg keeps what it was dealt.
 *
 * So a change to the tables needs no new save version. These still do: removing or renaming a
 * hazard, a twist, a quirk or an opponent that a save can hold, changing an effect's factory, its
 * state or which numbers it has, whether a twist clears the hazards, narrowing a number's range
 * past one in use, a shorter ladder, or another ladder ID. A longer ladder needs none: a run in
 * play goes on up it, and a run already won stays won, on the ladder it was played on
 * (`readRunState`).
 */

/** The effects' numbers of a leg, by effect ID, then by number. */
export type LegNumbers = Readonly<Record<string, Readonly<Record<string, number>>>>;

/** The part of a run that a leg is dealt from and keeps. */
export interface Dealt {
  readonly seed: string;
  readonly leg: number;
  readonly hazards: readonly string[];
  readonly foe: DealtOpponent | null;
  readonly choice: OpponentChoice | null;
  readonly results: readonly LegRecord[];
}

/** Whom the run played on the legs before leg `index`, as far as its results say. */
function metBefore(results: readonly LegRecord[], index: number): readonly string[] {
  return results
    .filter((r) => r.leg < index)
    .flatMap(({ tally }) => (tally === null ? [] : [tally.opponent]));
}

/**
 * Whom `run` met before the leg it is at with no other card to pick, as far as its results say: the bosses
 * among them. Two people who are bosses now were on the cards as regulars once, and an old run that met them
 * so has met no boss in them.
 */
export function metBy(run: Pick<Dealt, "leg" | "results">): readonly string[] {
  return metBefore(
    run.results.filter(({ tally }) => tally?.risk === null),
    run.leg,
  );
}

/** The content IDs of the effects that the leg's quirk is, or none (`quirkEffects`). */
export function quirkIdsOf(
  run: Pick<Dealt, "leg" | "results" | "foe" | "choice">,
): readonly string[] {
  return quirkEffects(facing(run)?.quirk ?? null, metBy(run));
}

/**
 * The edition of the code that deals from the tables. It goes up by one when that code makes
 * something else of the same tables, because then a leg dealt by the old code no longer matches the
 * new one's though the key would be the same. It covers:
 * - the draw: how `drawHazards`, `drawPeople`, `peopleAt`, `drawFoe` and `drawChoice` pick, and their streams'
 *   names;
 * - `legNumbers`: the values a leg's hazards, twist and quirk start with, the cap among them.
 *
 * Which numbers a leg has (`hazardsInPlay`, `clearsHazards`) is checked against today's content even
 * for a leg from other tables, so changing that needs a new save version instead.
 *
 * `deal.test.ts` pins a draw and its numbers, and says so.
 */
const DRAW_EDITION = 3;

const keys = new WeakMap<Ladder, WeakMap<ContentRegistry, string>>();

/**
 * Names the tables legs are dealt from: the checksum of everything on the ladder and in the content
 * that a leg's hazards, opponents, cards or numbers come from. The same tables always have the same
 * key.
 */
export function dealKey(ladder: Ladder, content: ContentRegistry): string {
  const known = keys.get(ladder)?.get(content);
  if (known !== undefined) return known;
  const pools = ladder.venues.flatMap((v) => v.hazards?.pool ?? []);
  const twists = [...(ladder.cards?.riskier.twists ?? []), ...(ladder.cards?.safer.twists ?? [])];
  const people = everyoneOn(ladder).map((id) => {
    const { quirk = null, lean } = findCharacter(id) ?? {};
    return [id, quirk, lean === undefined ? null : LEANS[lean]] as const;
  });
  const quirks = people.flatMap(([, quirk]) => quirk ?? []);
  const effects = [...new Set([...pools, ...twists, ...quirks])].sort().map((id) => {
    if (!content.has(id)) return [id];
    const { type, numbers } = content.get(id).effect;
    return [id, type, numbers];
  });
  const key = checksum(
    canonical([
      DRAW_EDITION,
      ladder.venues.map((v) => [v.id, v.hazards ?? null, v.regulars ?? null]),
      ladder.legs,
      people,
      ladder.cards ?? null,
      ladder.apart ?? null,
      effects,
    ]),
  );
  const own = keys.get(ladder) ?? new WeakMap<ContentRegistry, string>();
  own.set(content, key);
  keys.set(ladder, own);
  return key;
}

/** `value` as JSON with every object's fields in order of name, so their order makes no difference. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) =>
    typeof v === "object" && v !== null && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

/** What a run holds of its leg `index`, freshly dealt after `results`. */
export function dealLeg(
  ladder: Ladder,
  content: ContentRegistry,
  seed: string,
  index: number,
  results: readonly LegRecord[] = [],
): Pick<Dealt, "hazards" | "foe" | "choice"> & { readonly deal: string } {
  const met = metBefore(results, index);
  return {
    hazards: drawHazards(ladder, seed, index),
    foe: drawFoe(ladder, seed, index, met),
    choice: drawChoice(ladder, seed, index, met),
    deal: dealKey(ladder, content),
  };
}

/**
 * The hazards the leg is played with: the drawn ones, or none when the picked card's twist keeps
 * them away (`Effect.clearsHazards`).
 */
export function hazardsInPlay(
  run: Pick<Dealt, "hazards" | "choice">,
  content: ContentRegistry,
): readonly string[] {
  const twist = pickedCard(run.choice)?.twist;
  const cleared = twist !== undefined && content.createEffect(twist.id).clearsHazards === true;
  return cleared ? [] : run.hazards;
}

/**
 * The numbers the leg's hazards, twist and quirk start with today: the content's, with the venue's cap
 * for a hazard and the numbers the card rolled for its twist. The last boss's quirk has those of the rules
 * it brings back (`old-business.ts`).
 */
export function legNumbers(
  run: Pick<Dealt, "leg" | "hazards" | "foe" | "choice" | "results">,
  ladder: Ladder,
  content: ContentRegistry,
): LegNumbers {
  const cap = venueOf(ladder, run.leg).hazards?.maxLevel ?? 0;
  const twist = pickedCard(run.choice)?.twist;
  return {
    ...Object.fromEntries(
      hazardsInPlay(run, content).map((id) => [id, { ...content.get(id).effect.numbers, cap }]),
    ),
    ...(twist === undefined
      ? {}
      : { [twist.id]: { ...content.get(twist.id).effect.numbers, ...twist.numbers } }),
    ...quirkNumbers(facing(run)?.quirk ?? null, metBy(run), content),
  };
}

/**
 * Checks that the hazards, the opponent and the cards a saved run holds were dealt to it, or could
 * have been (see above), and returns the key it goes on with: today's, or null for a leg from other
 * tables. Among those, no hazards pass too, and one opponent where the leg now offers cards: a save
 * from before they existed had its leg in play so. Throws a `DataError` naming the problem.
 */
export function assertDeal(
  run: Dealt,
  deal: string | null,
  path: string,
  ladder: Ladder,
  content: ContentRegistry,
): string | null {
  if (deal === dealKey(ladder, content)) {
    assertOwnDraw(run, path, ladder);
    return deal;
  }
  const seen = new Set<string>();
  for (const id of run.hazards) {
    if (!isKind(content, id, "hazard")) throw new DataError(`${path}.hazards: ${id} is no hazard`);
    if (seen.has(id)) throw new DataError(`${path}.hazards: ${id} is in it twice`);
    seen.add(id);
  }
  if (run.foe !== null) assertFoe(run.foe, `${path}.foe`, content);
  if (run.choice === null) return null;
  const { riskier, safer } = run.choice;
  assertCard(riskier, `${path}.choice.riskier`, content);
  assertCard(safer, `${path}.choice.safer`, content);
  // The card a leg was played with is told from the other one by its twist and its opponent.
  if (riskier.twist.id === safer.twist.id) {
    throw new DataError(`${path}.choice: both cards have the twist ${safer.twist.id}`);
  }
  if (riskier.opponent === safer.opponent) {
    throw new DataError(`${path}.choice: both cards are against ${safer.opponent}`);
  }
  return null;
}

/** Checks a leg dealt from today's tables: the same seed and leg must draw the same again. */
function assertOwnDraw(run: Dealt, path: string, ladder: Ladder): void {
  const drawn = drawHazards(ladder, run.seed, run.leg);
  if (run.hazards.join() !== drawn.join()) {
    throw new DataError(
      `${path}.hazards: leg ${run.leg + 1} has the hazards ${drawn.join(", ") || "none"}, not ${run.hazards.join(", ") || "none"}`,
    );
  }
  const met = metBefore(run.results, run.leg);
  if (canonical(run.foe) !== canonical(drawFoe(ladder, run.seed, run.leg, met))) {
    throw new DataError(`${path}.foe: this isn't who leg ${run.leg + 1} is against`);
  }
  const own = drawChoice(ladder, run.seed, run.leg, met);
  if (own === null && run.choice === null) return;
  if (own === null) throw new DataError(`${path}.choice: leg ${run.leg + 1} offers no choice`);
  if (run.choice === null) {
    throw new DataError(`${path}.choice: leg ${run.leg + 1} offers a choice, but the run has none`);
  }
  const { riskier, safer } = run.choice;
  if (canonical([riskier, safer]) !== canonical([own.riskier, own.safer])) {
    throw new DataError(`${path}.choice: these aren't leg ${run.leg + 1}'s opponent cards`);
  }
}

function assertFoe(
  { opponent, quirk }: DealtOpponent,
  path: string,
  content: ContentRegistry,
): void {
  if (findCharacter(opponent) === null) {
    throw new DataError(`${path}.opponent: the cast has nobody ${opponent}`);
  }
  const isQuirk = (["habit", "strength", "rule"] as const).some(
    (kind) => quirk !== null && isKind(content, quirk, kind),
  );
  if (quirk !== null && !isQuirk) {
    throw new DataError(`${path}.quirk: ${quirk} is no quirk`);
  }
}

function assertCard(card: OpponentCard, path: string, content: ContentRegistry): void {
  const { id, numbers } = card.twist;
  assertFoe(card, path, content);
  if (!isKind(content, id, "twist")) throw new DataError(`${path}.twist: ${id} is no twist`);
  fits(`${path}.twist`, () => content.createEffect(id, id, numbers));
}

/**
 * Reads the numbers a leg in play was started with (`RunSave.leg.numbers`), for `run` as already
 * read: exactly the leg's hazards, twist and quirk, each with exactly the numbers its factory
 * takes, in range, and the card's own rolls. For a leg dealt from today's tables they must be
 * today's numbers.
 */
export function readLegNumbers(
  value: unknown,
  path: string,
  run: Dealt & { readonly deal: string | null },
  ladder: Ladder,
  content: ContentRegistry,
): LegNumbers {
  const today = legNumbers(run, ladder, content);
  const ids = Object.keys(today);
  const record = readObject(value, path, ids);
  const twist = pickedCard(run.choice)?.twist;
  const numbers: Record<string, Record<string, number>> = {};
  for (const id of ids) {
    const at = `${path}.${id}`;
    const names = Object.keys(content.get(id).effect.numbers);
    const own = readObject(record[id], at, names);
    const read: Record<string, number> = {};
    for (const name of names) read[name] = readNumber(own[name], `${at}.${name}`);
    fits(at, () => content.createEffect(id, id, read));
    for (const [name, rolled] of Object.entries(twist?.id === id ? twist.numbers : {})) {
      if (read[name] !== rolled) {
        throw new DataError(`${at}.${name} must be ${rolled}, as the card rolled it`);
      }
    }
    numbers[id] = read;
  }
  if (run.deal !== null && canonical(numbers) !== canonical(today)) {
    throw new DataError(`${path}: these aren't the numbers leg ${run.leg + 1} is played with`);
  }
  return numbers;
}

function isKind(content: ContentRegistry, id: string, kind: ContentKind): boolean {
  return content.has(id) && content.get(id).kind === kind;
}

/** Runs `check`, and names the place in the save if it throws. */
function fits(path: string, check: () => unknown): void {
  try {
    check();
  } catch (error) {
    throw new DataError(`${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
