import type { OpponentProfile } from "../ai/opponent";
import { createRng } from "../rng";
import { characterOf } from "./cast";
import type { ContentRegistry } from "./registry";
import { ID_PATTERN } from "./schema";

/**
 * The ladder a run climbs: its legs in order, each at a venue against an opponent.
 *
 * This is the placeholder ladder for M2: nine legs across three venues, three legs at each, with
 * opponents that get stronger with every leg. Each venue has a pool of hazards, one or two of them
 * its own (`venue-hazards.ts`), and each of its legs draws some of them, capped by the venue. The
 * ladder grows to 12–15 legs across four venues with bosses in M4.T5. The venues'
 * names here are working names, our own. The opponents are characters of the cast (`cast.ts`):
 * the ladder says how strong each one plays, the cast who they are.
 *
 * **Opponent choice.** A leg with a `rival` offers the player two opponent cards before it starts
 * (`run/choice.ts`): the riskier card, against the rival, and the safer one, against the leg's own
 * opponent. Each card carries a rule twist drawn from its tier's pool and pays its tier's reward
 * (`Ladder.cards`). A leg without a rival is played against its own opponent, with no twist.
 */
export interface VenueDef {
  /** In `ID_PATTERN` form. Saves and scenes refer to the venue by it. */
  readonly id: string;
  /** The name players see. */
  readonly name: string;
  /** The hazards of the venue's legs. None when left out. */
  readonly hazards?: VenueHazards;
}

/**
 * The hazards at a venue: which ones its legs draw from, how many each leg gets, and how far they
 * build up here (see `content/hazards.ts`).
 */
export interface VenueHazards {
  /** The hazards a leg here can have, by content ID, each once. */
  readonly pool: readonly string[];
  /** How many of the pool each leg draws, from 0 up to the pool's size. */
  readonly perLeg: number;
  /** The level every hazard here builds up to: the venue's cap. */
  readonly maxLevel: number;
}

/** The most a venue may cap a hazard at, the most any hazard can build up to. */
export const MAX_HAZARD_LEVEL = 6;

export interface OpponentDef {
  /**
   * In `ID_PATTERN` form: the character's in the cast (`cast.ts`), which has their portrait and
   * banter. A ladder uses an ID for one opponent only.
   *
   * Only opponent cards store the ID in a save (`OpponentCard.opponent`), so it never changes once a
   * game with it shipped. Their name and strength may. A saved leg without cards takes the opponent
   * the ladder has there today.
   *
   * A saved leg keeps its cards, so opponents can move to other legs or roles, and legs and
   * opponents can be added, without breaking a save (`run/deal.ts`). Removing or renaming one that
   * a save can hold needs a new save version and a migration (`run/save.ts`).
   */
  readonly id: string;
  /** The name players see. */
  readonly name: string;
  readonly profile: OpponentProfile;
}

export interface LadderLeg {
  /** The venue's ID. */
  readonly venue: string;
  /** The leg's own opponent: the only one on a leg without a rival, the safer card's on one with. */
  readonly opponent: OpponentDef;
  /**
   * The riskier card's opponent, stronger than `opponent`, on a leg that offers the player a
   * choice of two opponents. None on a leg without a choice.
   */
  readonly rival?: OpponentDef;
}

/** What the two opponent cards of a leg with a rival carry besides their opponents. */
export interface CardTable {
  /** The rival's card: a twist meant to be harsher and a bigger reward. */
  readonly riskier: CardTier;
  /** The leg's own opponent's card: a milder twist and a smaller reward. */
  readonly safer: CardTier;
  /**
   * The twist numbers a card rolls afresh for each leg, by twist content ID, then by number: each
   * a whole number from `min` to `max`. The bounty rolls its segment here, so it falls on a new
   * number every time.
   */
  readonly rolls: Readonly<Record<string, Readonly<Record<string, CardRoll>>>>;
}

export interface CardTier {
  /**
   * The twists the card can carry, by content ID, each once. One is drawn per leg. A twist may be in
   * both tiers: the safer card then never draws the one the riskier card has, so a leg's two cards
   * always differ.
   */
  readonly twists: readonly string[];
  /** The reward: gold paid into the run when the player wins the leg, a whole number. */
  readonly gold: number;
  /** What a harsher twist pays on top of `gold`, by content ID, a whole number. None left out. */
  readonly extra?: Readonly<Record<string, number>>;
}

export interface CardRoll {
  readonly min: number;
  readonly max: number;
}

/** The most gold a card pays, far past anything the game offers. */
export const MAX_CARD_GOLD = 10_000;

export interface Ladder {
  /** In `ID_PATTERN` form. A save names the ladder it was made on. */
  readonly id: string;
  /** In the order the run reaches them. */
  readonly venues: readonly VenueDef[];
  /** In the order they are played. Each venue's legs are played one after the other. */
  readonly legs: readonly LadderLeg[];
  /** What the opponent cards carry. Needed when any leg has a rival. */
  readonly cards?: CardTable;
}

function hazards(pool: readonly string[], perLeg: number, maxLevel: number): VenueHazards {
  return Object.freeze({ pool: Object.freeze([...pool]), perLeg, maxLevel });
}

/**
 * The League Final's hazards, for its legs in M4.T5: the hall has its scene, but no leg yet. The
 * power cut stays away, since the spotlight already takes the lights.
 */
export const LEAGUE_FINAL_HAZARDS: VenueHazards = hazards(
  ["spotlight", "jukebox", "spinning-board", "shuffled-numbers", "shrinking-bull", "last-call"],
  2,
  4,
);

/** The character `id` of the cast, playing at this strength. */
function opponent(id: string, average: number, checkoutRate: number): OpponentDef {
  const { name } = characterOf(id);
  return Object.freeze({ id, name, profile: Object.freeze({ average, checkoutRate }) });
}

function leg(
  venue: string,
  id: string,
  average: number,
  checkoutRate: number,
  rival?: OpponentDef,
): LadderLeg {
  return Object.freeze({
    venue,
    opponent: opponent(id, average, checkoutRate),
    ...(rival === undefined ? {} : { rival }),
  });
}

/**
 * Nine legs across three venues. The first opponent averages 40 a visit and finishes 15 % of
 * their darts at a double, a pub player a new player should beat. The last averages 80 and finishes
 * 38 %, a county player who takes a good run to beat.
 *
 * Hazards pile up venue by venue: a leg in the Back Room has one of five gentle hazards, built up
 * to level 2, the jukebox and the smoke among them; a leg at the Harbour Bar has two of five, up to
 * level 3, and the board may turn or swing with the waves; a leg at the Ski Lodge has two of seven,
 * up to level 4, where the numbers may swap, the rings ice over and the air is thin.
 *
 * From the second venue on, every leg offers a choice. The rival averages 6 more than the leg's own
 * opponent and finishes 3 points more often, a little stronger than the next leg's opponent. The
 * riskier card carries a twist meant to be harsher and pays 40 gold for the win, and more for the
 * twists that look like costing the player most; the safer card carries a milder one and pays 10.
 * Some twists can be on either card, because they cut both ways. These are first guesses: in small
 * samples Long Night and Winner Stays On weren't harder for a skill 4 bot than a plain leg. How much
 * Closing Time costs depends on how the bot hurries, which is a guess (`docs/simulator.md`). M4.T7
 * balances them. A leg earns about 90 gold from its darts at the Harbour Bar, so the rival's purse is worth
 * about half a leg.
 */
export const PLACEHOLDER_LADDER: Ladder = Object.freeze({
  id: "placeholder-1",
  venues: Object.freeze([
    Object.freeze({
      id: "back-room",
      name: "The Back Room",
      hazards: hazards(["last-call", "sticky-floor", "power-cut", "jukebox", "smoke-bank"], 1, 2),
    }),
    Object.freeze({
      id: "harbour-bar",
      name: "The Harbour Bar",
      hazards: hazards(
        ["spinning-board", "shrinking-bull", "sticky-floor", "power-cut", "heavy-swell"],
        2,
        3,
      ),
    }),
    Object.freeze({
      id: "ski-lodge",
      name: "The Ski Lodge",
      hazards: hazards(
        [
          "shuffled-numbers",
          "spinning-board",
          "shrinking-bull",
          "last-call",
          "power-cut",
          "iced-rings",
          "thin-air",
        ],
        2,
        4,
      ),
    }),
  ]),
  legs: Object.freeze([
    leg("back-room", "regular", 40, 0.15),
    leg("back-room", "pool-shark", 46, 0.18),
    leg("back-room", "landlady", 52, 0.21),
    leg("harbour-bar", "deckhand", 56, 0.24, opponent("net-mender", 62, 0.27)),
    leg("harbour-bar", "ferry-captain", 61, 0.27, opponent("tide-caller", 67, 0.3)),
    leg("harbour-bar", "harbourmaster", 66, 0.3, opponent("lamp-keeper", 72, 0.33)),
    leg("ski-lodge", "lift-attendant", 70, 0.32, opponent("piste-basher", 76, 0.35)),
    leg("ski-lodge", "ski-instructor", 75, 0.35, opponent("mountain-guide", 81, 0.38)),
    leg("ski-lodge", "lodge-keeper", 80, 0.38, opponent("avalanche-warden", 86, 0.41)),
  ]),
  cards: Object.freeze({
    riskier: Object.freeze({
      twists: Object.freeze([
        "long-night",
        "short-leg",
        "closing-time",
        "head-start",
        "stay-on",
        "rowdy-house",
      ]),
      gold: 40,
      extra: Object.freeze({ "short-leg": 15, "head-start": 15, "closing-time": 5 }),
    }),
    safer: Object.freeze({
      twists: Object.freeze([
        "happy-hour",
        "bounty-segment",
        "quiet-night",
        "any-way-home",
        "stay-on",
        "rowdy-house",
      ]),
      gold: 10,
    }),
    rolls: Object.freeze({
      "bounty-segment": Object.freeze({ segment: Object.freeze({ min: 1, max: 20 }) }),
    }),
  }),
});

/**
 * Throws a `RangeError` for a ladder a run can't climb: no legs, an ID in the wrong form, a venue
 * listed twice or never played, a leg at an unknown venue, legs of a venue that aren't together or
 * out of the venues' order, a blank name, an opponent ID used for two different opponents, an
 * opponent profile outside what the AI can fit, venue hazards that don't add up (a hazard listed
 * twice, more per leg than the pool has, a cap out of range), a rival no stronger than the leg's
 * own opponent, or a rival without a card table, or a card table that doesn't add up (an empty
 * twist pool or one with a twist twice, no twist left for the safer card, a reward out of range or
 * for a twist the card can't carry, a roll that isn't a whole range). Whether the hazards and
 * twists exist is `assertLadderContent`'s check.
 */
export function assertLadder(ladder: Ladder): void {
  if (!ID_PATTERN.test(ladder.id)) throw new RangeError(`bad ladder ID: ${ladder.id}`);
  if (ladder.legs.length === 0) throw new RangeError("a ladder needs at least one leg");
  const order = new Map<string, number>();
  ladder.venues.forEach((venue, i) => {
    if (!ID_PATTERN.test(venue.id)) throw new RangeError(`bad venue ID: ${venue.id}`);
    if (order.has(venue.id)) throw new RangeError(`the venue ${venue.id} is listed twice`);
    if (venue.name.trim() === "") throw new RangeError(`the venue ${venue.id} has no name`);
    if (venue.hazards !== undefined) assertVenueHazards(venue.id, venue.hazards);
    order.set(venue.id, i);
  });
  let at = 0;
  const opponents = new Map<string, OpponentDef>();
  ladder.legs.forEach((leg, i) => {
    const index = order.get(leg.venue);
    if (index === undefined) throw new RangeError(`leg ${i} is at an unknown venue: ${leg.venue}`);
    if (index !== at && index !== at + 1) {
      throw new RangeError(`leg ${i} at ${leg.venue} is out of the venues' order`);
    }
    if (i === 0 && index !== 0) throw new RangeError("the first leg must be at the first venue");
    at = index;
    assertOpponent(leg.opponent, `leg ${i}'s opponent`, opponents);
    if (leg.rival !== undefined) {
      assertOpponent(leg.rival, `leg ${i}'s rival`, opponents);
      const [own, rival] = [leg.opponent.profile, leg.rival.profile];
      if (!(rival.average > own.average && rival.checkoutRate >= own.checkoutRate)) {
        throw new RangeError(`leg ${i}'s rival must be stronger than its own opponent`);
      }
      if (ladder.cards === undefined) {
        throw new RangeError(`leg ${i} has a rival, but the ladder has no card table`);
      }
    }
  });
  if (at !== ladder.venues.length - 1) throw new RangeError("every venue must have a leg");
  if (ladder.cards !== undefined) assertCardTable(ladder.cards);
}

/** Checks one opponent, and that every opponent `seen` under its ID is the same one. */
function assertOpponent(opponent: OpponentDef, what: string, seen: Map<string, OpponentDef>): void {
  if (!ID_PATTERN.test(opponent.id)) throw new RangeError(`${what} has a bad ID: ${opponent.id}`);
  if (opponent.name.trim() === "") throw new RangeError(`${what} has no name`);
  const { average, checkoutRate } = opponent.profile;
  if (!(average > 1 && average < 180)) {
    throw new RangeError(`${what}'s average must be above 1 and below 180`);
  }
  if (!(checkoutRate > 0 && checkoutRate < 1)) {
    throw new RangeError(`${what}'s checkout rate must be above 0 and below 1`);
  }
  const same = seen.get(opponent.id) ?? opponent;
  if (
    same.name !== opponent.name ||
    same.profile.average !== average ||
    same.profile.checkoutRate !== checkoutRate
  ) {
    throw new RangeError(`the opponent ID ${opponent.id} is used for two different opponents`);
  }
  seen.set(opponent.id, opponent);
}

function assertCardTable(cards: CardTable): void {
  for (const tier of ["riskier", "safer"] as const) {
    const { twists, gold } = cards[tier];
    if (twists.length === 0) throw new RangeError(`the ${tier} card has no twists to draw`);
    const seen = new Set<string>();
    for (const id of twists) {
      if (!ID_PATTERN.test(id)) throw new RangeError(`the ${tier} card has a bad twist ID: ${id}`);
      if (seen.has(id)) throw new RangeError(`the ${tier} card lists the twist ${id} twice`);
      seen.add(id);
    }
    if (!Number.isInteger(gold) || gold < 0 || gold > MAX_CARD_GOLD) {
      throw new RangeError(`the ${tier} card pays ${gold} gold, not 0 to ${MAX_CARD_GOLD}`);
    }
    for (const [id, more] of Object.entries(cards[tier].extra ?? {})) {
      if (!seen.has(id))
        throw new RangeError(`the ${tier} card pays more for ${id}, not its twist`);
      if (!Number.isInteger(more) || more < 0 || gold + more > MAX_CARD_GOLD) {
        throw new RangeError(`the ${tier} card pays ${more} gold more for ${id}`);
      }
    }
  }
  // The safer card never draws the riskier card's twist, so it needs another one to draw.
  const [only, ...more] = cards.safer.twists;
  if (more.length === 0 && only !== undefined && cards.riskier.twists.includes(only)) {
    throw new RangeError(`the safer card has only ${only}, which the riskier card can draw too`);
  }
  for (const [id, numbers] of Object.entries(cards.rolls)) {
    if (!ID_PATTERN.test(id)) throw new RangeError(`a roll names a bad twist ID: ${id}`);
    for (const [name, roll] of Object.entries(numbers)) {
      if (
        !Number.isSafeInteger(roll.min) ||
        !Number.isSafeInteger(roll.max) ||
        roll.min > roll.max
      ) {
        throw new RangeError(`${id} rolls ${name} from ${roll.min} to ${roll.max}`);
      }
    }
  }
}

function assertVenueHazards(venue: string, h: VenueHazards): void {
  const seen = new Set<string>();
  for (const id of h.pool) {
    if (!ID_PATTERN.test(id)) throw new RangeError(`the venue ${venue} has a bad hazard ID: ${id}`);
    if (seen.has(id)) throw new RangeError(`the venue ${venue} lists the hazard ${id} twice`);
    seen.add(id);
  }
  if (!Number.isInteger(h.perLeg) || h.perLeg < 0 || h.perLeg > h.pool.length) {
    throw new RangeError(
      `the venue ${venue} draws ${h.perLeg} hazards a leg from a pool of ${h.pool.length}`,
    );
  }
  if (!Number.isInteger(h.maxLevel) || h.maxLevel < 0 || h.maxLevel > MAX_HAZARD_LEVEL) {
    throw new RangeError(
      `the venue ${venue} caps its hazards at ${h.maxLevel}, not 0 to ${MAX_HAZARD_LEVEL}`,
    );
  }
}

/**
 * Throws a `RangeError` if a venue's pool names a hazard `content` doesn't have, a card names a
 * twist it doesn't have, or a roll names a twist no card carries or a number its twist doesn't take
 * across the whole range.
 */
export function assertLadderContent(ladder: Ladder, content: ContentRegistry): void {
  for (const venue of ladder.venues) {
    for (const id of venue.hazards?.pool ?? []) {
      if (!content.has(id) || content.get(id).kind !== "hazard") {
        throw new RangeError(`the venue ${venue.id} names ${id}, which is no hazard`);
      }
    }
  }
  const cards = ladder.cards;
  if (cards === undefined) return;
  const carried = [...cards.riskier.twists, ...cards.safer.twists];
  for (const id of carried) {
    if (!content.has(id) || content.get(id).kind !== "twist") {
      throw new RangeError(`a card names ${id}, which is no twist`);
    }
  }
  for (const [id, numbers] of Object.entries(cards.rolls)) {
    if (!carried.includes(id)) throw new RangeError(`the roll for ${id} names no card's twist`);
    for (const [name, roll] of Object.entries(numbers)) {
      // The content checks a number the twist doesn't take, or one out of its range.
      content.createEffect(id, id, { [name]: roll.min });
      content.createEffect(id, id, { [name]: roll.max });
    }
  }
}

/**
 * The hazards of leg `index` (from 0) of a run with `seed`: `perLeg` of its venue's pool, drawn
 * from a stream of their own (`<seed>/leg-<index>/hazards`), so the draw takes nothing from the
 * leg's stream. In the pool's order.
 */
export function drawHazards(ladder: Ladder, seed: string, index: number): readonly string[] {
  const venue = venueOf(ladder, index);
  const h = venue.hazards;
  if (h === undefined || h.perLeg === 0) return [];
  const rng = createRng(`${seed}/leg-${index}/hazards`);
  const left = h.pool.map((_, i) => i);
  const picked: number[] = [];
  for (let n = 0; n < h.perLeg; n++) {
    const at = rng.int(0, left.length - 1);
    picked.push(...left.splice(at, 1));
  }
  return picked.sort((a, b) => a - b).map((i) => h.pool[i] ?? "");
}

/** The venue of leg `index` (from 0), with its place in the ladder's venues (from 0). */
export function venueOf(ladder: Ladder, index: number): VenueDef & { readonly index: number } {
  const leg = legOf(ladder, index);
  const at = ladder.venues.findIndex((v) => v.id === leg.venue);
  const venue = ladder.venues[at];
  if (venue === undefined) throw new RangeError(`leg ${index} is at an unknown venue`);
  return { ...venue, index: at };
}

/** Leg `index` of the ladder, from 0. */
export function legOf(ladder: Ladder, index: number): LadderLeg {
  const found = ladder.legs[index];
  if (found === undefined) throw new RangeError(`the ladder has no leg ${index}`);
  return found;
}

/** The opponent `id` of the ladder, as a leg's own or as a rival. */
export function opponentById(ladder: Ladder, id: string): OpponentDef {
  for (const { opponent, rival } of ladder.legs) {
    if (opponent.id === id) return opponent;
    if (rival?.id === id) return rival;
  }
  throw new RangeError(`the ladder has no opponent ${id}`);
}
