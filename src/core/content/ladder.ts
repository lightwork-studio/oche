import type { OpponentProfile } from "../ai/opponent";
import { createRng, type Rng } from "../rng";
import { characterOf, findCharacter } from "./cast";
import type { ContentRegistry } from "./registry";
import { ID_PATTERN } from "./schema";

/**
 * The ladder a run climbs: its legs in order, each at a venue, thirteen of them across four venues.
 *
 * **Who plays where.** The ladder says how strong a leg is, and the cast (`cast.ts`) who somebody
 * is. Every venue has regulars, and a run draws the people of its legs from them by its seed
 * (`peopleAt`), nobody twice, so two runs meet different people, and the same person can come
 * early in one and late in the next. A leg can also have people of its own (`LadderLeg.waiting`): the
 * venue's bosses, on its last leg. The run's seed says which one of them waits there.
 *
 * **Bosses.** A boss is a character whose quirk is a house rule (`content/quirks.ts` and
 * `content/boss-rules.ts`): a rule that changes the whole leg. Every venue has two, and a run meets
 * one of them. A boss leg offers no choice of opponent, and pays a purse of its own.
 *
 * **Opponent choice.** A leg with a `rival` strength offers the player two opponent cards before it
 * starts (`run/choice.ts`): the riskier card, somebody at that strength, and the safer one, somebody
 * at the leg's own. Each card carries a rule twist drawn from its tier's pool and pays its tier's
 * reward (`Ladder.cards`). A leg without one is played against its own opponent, with no twist.
 *
 * Each venue also has a pool of hazards, one or two of them its own (`venue-hazards.ts`), and each of
 * its legs draws some of them, capped by the venue. The venues' names are our own.
 */
export interface VenueDef {
  /** In `ID_PATTERN` form. Saves and scenes refer to the venue by it. */
  readonly id: string;
  /** The name players see. */
  readonly name: string;
  /**
   * The people its legs draw their opponents from, by their ID in the cast, each once. Somebody can
   * be a regular at more than one venue: a run still meets them once. Left out for a venue whose
   * legs all have somebody of their own.
   *
   * Saves and the profile hold the IDs, so they never change. People can join, leave a venue for
   * another or play at any strength without breaking a save (`run/deal.ts`). Taking somebody off
   * the ladder whom a save can hold needs a new save version and a migration (`run/save.ts`).
   */
  readonly regulars?: readonly string[];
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

/** Somebody at the oche: who they are and how strong they play this leg. */
export interface OpponentDef {
  /** Their ID in the cast (`cast.ts`), which has their portrait, their lines and their quirk. */
  readonly id: string;
  /** The name players see. */
  readonly name: string;
  readonly profile: OpponentProfile;
}

export interface LadderLeg {
  /** The venue's ID. */
  readonly venue: string;
  /**
   * How strong the leg's own opponent plays: the only one on a leg without a rival, the safer
   * card's on one with.
   */
  readonly strength: OpponentProfile;
  /**
   * How strong the riskier card's opponent plays, stronger than `strength`, on a leg that offers the
   * player a choice of two opponents. None on a leg without a choice.
   */
  readonly rival?: OpponentProfile;
  /**
   * The IDs of the people one of whom waits at this leg, such as the venue's bosses, each once. They
   * play no other leg. Left out, the leg draws from the venue's regulars. A leg with them has no rival.
   */
  readonly waiting?: readonly string[];
  /** Gold a win pays on a leg without cards, a whole number: a boss's purse. None when left out. */
  readonly purse?: number;
  /** Hazards of the venue's pool the leg always has. The rest of its hazards are drawn as ever. */
  readonly hazards?: readonly string[];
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
  /**
   * What never comes together in one leg, by content ID, in pairs: two hazards, or a twist and a hazard
   * or a quirk, or a hazard and a boss's rule. One would undo the other, or both together ask too much.
   * A leg draws its hazards first and has its opponent, so a card draws its twist from those that go with
   * them. A leg where somebody waits draws hazards that go with the rules of all who might.
   */
  readonly apart?: readonly (readonly [string, string])[];
}

/** Whether `a` and `b` never come together in a leg (`Ladder.apart`). */
export function areApart({ apart = [] }: Pick<Ladder, "apart">, a: string, b: string): boolean {
  return apart.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

function hazards(pool: readonly string[], perLeg: number, maxLevel: number): VenueHazards {
  return Object.freeze({ pool: Object.freeze([...pool]), perLeg, maxLevel });
}

function people(...ids: string[]): readonly string[] {
  return Object.freeze(ids);
}

/**
 * The League Final's hazards. The power cut stays away, since the spotlight already takes the lights.
 */
export const LEAGUE_FINAL_HAZARDS: VenueHazards = hazards(
  [
    "spotlight",
    "jukebox",
    "spinning-board",
    "shuffled-numbers",
    "shrinking-bull",
    "last-call",
    "boom-mic",
  ],
  2,
  4,
);

function strength(average: number, checkoutRate: number): OpponentProfile {
  return Object.freeze({ average, checkoutRate });
}

function pair(a: string, b: string): readonly [string, string] {
  return Object.freeze([a, b] as const);
}

/** A leg against one of the venue's regulars. */
function leg(venue: string, own: OpponentProfile, rival?: OpponentProfile): LadderLeg {
  return Object.freeze({ venue, strength: own, ...(rival === undefined ? {} : { rival }) });
}

/** The last leg of a venue, against one of its bosses. */
function bossLeg(
  venue: string,
  bosses: readonly string[],
  own: OpponentProfile,
  purse: number,
  hazards: readonly string[] = [],
): LadderLeg {
  return Object.freeze({
    venue,
    strength: own,
    waiting: Object.freeze([...bosses]),
    purse,
    ...(hazards.length === 0 ? {} : { hazards: Object.freeze([...hazards]) }),
  });
}

/**
 * Thirteen legs across four venues: three at each of the first three and four at the League Final,
 * each venue's last against one of its two bosses. The first opponent averages 36 a visit and finishes 14 % of
 * their darts at a double, a pub player a new player should beat. The climb is gentle as far as the
 * Ski Lodge, so that a middling player gets to leg 8, and steep from its boss on: the last opponents
 * play better than any league player, and only a good run with a good build beats them.
 *
 * The first throw changes hands every leg, and every second leg is the opponent's. Those are harder
 * than their numbers say, so on legs 10 and 12 the opponents are little or no stronger than on the
 * leg before.
 *
 * Hazards pile up venue by venue: a leg in the Back Room has one of six gentle hazards, built up
 * to level 2, the jukebox, the smoke and the sign among them; a leg at the Harbour Bar has two of seven,
 * up to level 3, and the board may turn, tip, swing with the waves or stand under water; a leg at the Ski
 * Lodge has two of nine, up to level 4, where the numbers may swap, the rings ice over, the air is thin
 * and the clock calls; a leg at the League Final has two of seven, and the last one always the spotlight.
 *
 * From the second venue on, every leg but the boss's offers a choice. The rival's strength is an average
 * 6 or 7 above the leg's own opponent's and 3 points more at the doubles. Then each of the two leans their
 * own way (`lean.ts`): the rival still has the higher average, but may well finish less often. The riskier
 * card carries a twist that costs the player legs or can, and pays 50 gold for the win, and more for the
 * harshest; the safer card carries a milder one and pays 10. Two twists can be on either card, because
 * they cut both ways. A few hazards, twists, habits, strengths and rules never share a leg (`apart`). A boss
 * pays more than a riskier card does before its extra.
 *
 * The numbers are set with the balance simulator, on league night (`docs/balance/`). How much Closing
 * Time and a boss's clock cost depends on how the bot hurries, which is a guess (`docs/simulator.md`).
 * The ID says "placeholder" because saves name it.
 */
export const PLACEHOLDER_LADDER: Ladder = Object.freeze({
  id: "placeholder-1",
  venues: Object.freeze([
    Object.freeze({
      id: "back-room",
      name: "The Back Room",
      regulars: people(
        "regular",
        "pool-shark",
        "raffle-seller",
        "quiz-setter",
        "street-sweeper",
        "jukebox-man",
        "baker",
      ),
      hazards: hazards(
        ["last-call", "sticky-floor", "power-cut", "jukebox", "smoke-bank", "pub-sign"],
        1,
        2,
      ),
    }),
    Object.freeze({
      id: "harbour-bar",
      name: "The Harbour Bar",
      regulars: people(
        "deckhand",
        "net-mender",
        "ferry-captain",
        "lamp-keeper",
        "pool-shark",
        "raffle-seller",
        "beachcomber",
        "fishmonger",
        "gull-counter",
        "night-bus-driver",
      ),
      hazards: hazards(
        [
          "spinning-board",
          "shrinking-bull",
          "sticky-floor",
          "power-cut",
          "heavy-swell",
          "one-nail",
          "high-tide",
        ],
        2,
        3,
      ),
    }),
    Object.freeze({
      id: "ski-lodge",
      name: "The Ski Lodge",
      regulars: people(
        "lift-attendant",
        "piste-basher",
        "ski-instructor",
        "mountain-guide",
        "ferry-captain",
        "quiz-setter",
        "clockmaker",
        "snow-maker",
        "gondola-painter",
        "jukebox-man",
      ),
      hazards: hazards(
        [
          "shuffled-numbers",
          "spinning-board",
          "shrinking-bull",
          "last-call",
          "power-cut",
          "iced-rings",
          "thin-air",
          "one-nail",
          "cuckoo-clock",
        ],
        2,
        4,
      ),
    }),
    Object.freeze({
      id: "league-final",
      name: "The League Final",
      regulars: people(
        "treasurer",
        "minute-taker",
        "sandwich-steward",
        "vice-chair",
        "trophy-polisher",
        "first-reserve",
        "regular",
        "mountain-guide",
        "baker",
        "night-bus-driver",
      ),
      hazards: LEAGUE_FINAL_HAZARDS,
    }),
  ]),
  legs: Object.freeze([
    leg("back-room", strength(36, 0.14)),
    leg("back-room", strength(40, 0.16)),
    bossLeg("back-room", ["landlady", "quiz-host"], strength(44, 0.18), 60),
    leg("harbour-bar", strength(48, 0.2), strength(54, 0.23)),
    leg("harbour-bar", strength(52, 0.22), strength(58, 0.25)),
    bossLeg("harbour-bar", ["harbourmaster", "tide-caller"], strength(56, 0.24), 70),
    leg("ski-lodge", strength(59, 0.26), strength(66, 0.29)),
    leg("ski-lodge", strength(70, 0.32), strength(77, 0.35)),
    bossLeg("ski-lodge", ["lodge-keeper", "avalanche-warden"], strength(92, 0.43), 80),
    leg("league-final", strength(92, 0.43), strength(99, 0.46)),
    leg("league-final", strength(106, 0.5), strength(113, 0.53)),
    leg("league-final", strength(109, 0.52), strength(116, 0.55)),
    bossLeg("league-final", ["chairwoman", "rule-keeper"], strength(122, 0.57), 100, ["spotlight"]),
  ]),
  cards: Object.freeze({
    riskier: Object.freeze({
      twists: Object.freeze([
        "quiet-night",
        "short-leg",
        "closing-time",
        "head-start",
        "stay-on",
        "rowdy-house",
        "knock-first",
        "elbow-room",
        "dead-centre",
      ]),
      gold: 50,
      extra: Object.freeze({
        "short-leg": 15,
        "head-start": 15,
        "closing-time": 5,
        "knock-first": 15,
      }),
    }),
    safer: Object.freeze({
      twists: Object.freeze([
        "happy-hour",
        "bounty-segment",
        "long-night",
        "any-way-home",
        "stay-on",
        "rowdy-house",
        "hot-potato",
        "eye-opener",
        "after-you",
        "topsy-turvy",
      ]),
      gold: 10,
    }),
    rolls: Object.freeze({
      "bounty-segment": Object.freeze({ segment: Object.freeze({ min: 1, max: 20 }) }),
      // The numbers worth a thought: a poor one doubled would change nobody's aim.
      "hot-potato": Object.freeze({ segment: Object.freeze({ min: 16, max: 20 }) }),
    }),
  }),
  apart: Object.freeze([
    // A board that hangs crooked goes by which side a number is on, and stays so.
    pair("one-nail", "shuffled-numbers"),
    pair("one-nail", "spinning-board"),
    // The bull is what these two twists are about.
    pair("dead-centre", "shrinking-bull"),
    pair("eye-opener", "shrinking-bull"),
    // Two ways to finish that rule each other out.
    pair("dead-centre", "same-old-double"),
    pair("dead-centre", "shuts-double"),
    // How far somebody is ahead, or from a finish, goes by what the visits scored. A shove isn't in it.
    pair("elbow-room", "front-runner"),
    pair("elbow-room", "closer"),
    // They go by the 100 on the bare board, which isn't the 100 the visit counts here.
    pair("rattled", "topsy-turvy"),
    pair("rattled", "hot-potato"),
    pair("rattled", "eye-opener"),
    pair("rattled", "knock-first"),
    // Two rules that shut numbers in turn.
    pair("hot-potato", "shuts-number"),
    // A tide on the board that comes and goes by the clock, and one on the wall that turns by the visit.
    pair("tide-table", "high-tide"),
    // A double to get in, with the doubles icing over.
    pair("knock-first", "iced-rings"),
  ]),
});

/**
 * Throws a `RangeError` for a ladder a run can't climb: no legs, an ID in the wrong form, a venue
 * listed twice or never played, a leg at an unknown venue, legs of a venue that aren't together or
 * out of the venues' order, a blank name, somebody who isn't in the cast, is listed twice or
 * waits at one leg and could be drawn for another, a leg with nobody to wait at it, a venue that could run out of people to draw, a
 * strength outside what the AI can fit, venue hazards that don't add up (a hazard listed twice, more
 * per leg than the pool has, a cap out of range, a leg that always has one the venue doesn't), a
 * purse out of range or on a leg with cards, a rival no stronger than the leg's own opponent, or a
 * rival without a card table, or a card table that doesn't add up (an empty twist pool or one with a
 * twist twice, no twist left for the safer card, a reward out of range or for a twist the card can't
 * carry, a roll that isn't a whole range), or pairs apart that leave a draw nothing. Whether the hazards, twists and quirks exist is
 * `assertLadderContent`'s check.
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
  ladder.legs.forEach((leg, i) => {
    const index = order.get(leg.venue);
    if (index === undefined) throw new RangeError(`leg ${i} is at an unknown venue: ${leg.venue}`);
    if (index !== at && index !== at + 1) {
      throw new RangeError(`leg ${i} at ${leg.venue} is out of the venues' order`);
    }
    if (i === 0 && index !== 0) throw new RangeError("the first leg must be at the first venue");
    at = index;
    assertLeg(ladder, leg, i);
  });
  if (at !== ladder.venues.length - 1) throw new RangeError("every venue must have a leg");
  assertPeople(ladder);
  if (ladder.cards !== undefined) assertCardTable(ladder.cards);
  assertApart(ladder);
}

/** Checks the pairs that stay apart: each a real pair, and enough left to draw whatever else a leg has. */
function assertApart(ladder: Ladder): void {
  const { apart = [], cards } = ladder;
  for (const [a, b] of apart) {
    for (const id of [a, b]) {
      if (!ID_PATTERN.test(id)) throw new RangeError(`a pair apart has a bad ID: ${id}`);
    }
    if (a === b) throw new RangeError(`${a} can't be apart from itself`);
  }
  for (const leg of ladder.legs) {
    const h = ladder.venues.find((v) => v.id === leg.venue)?.hazards;
    if (h === undefined || h.perLeg === 0) continue;
    const pool = poolAt(ladder, leg, h);
    // At worst every hazard drawn before the last one keeps all it is apart from out of the draw.
    const most = Math.max(0, ...pool.map((x) => pool.filter((y) => areApart(ladder, x, y)).length));
    if (pool.length - (h.perLeg - 1) * (1 + most) < 1) {
      throw new RangeError(`the venue ${leg.venue} could run out of hazards that go together`);
    }
  }
  ladder.legs.forEach((leg, i) => {
    const { hazards = [] } = leg;
    const others = [...hazards, ...rulesAt(leg)];
    const together = hazards.find((a) => others.some((b) => areApart(ladder, a, b)));
    if (together !== undefined) {
      throw new RangeError(`leg ${i} always has ${together} and what it is apart from`);
    }
  });
  for (const tier of cards === undefined ? [] : [cards.riskier, cards.safer]) {
    // One is on the other card at worst, and at least one has to go with everything.
    const free = tier.twists.filter((id) => !apart.some((p) => p.includes(id)));
    if (apart.length > 0 && free.length < 2 && free.length < tier.twists.length) {
      throw new RangeError("a card needs two twists that go with everything");
    }
  }
}

/** The rules of the people who might wait at `leg`. */
function rulesAt({ waiting = [] }: LadderLeg): readonly string[] {
  return waiting.flatMap((id) => findCharacter(id)?.quirk ?? []);
}

/** What `leg` draws its hazards from: its venue's pool, without those apart from the rule of a person waiting. */
function poolAt(ladder: Ladder, leg: LadderLeg, { pool }: VenueHazards): readonly string[] {
  const rules = rulesAt(leg);
  return pool.filter((id) => !rules.some((rule) => areApart(ladder, id, rule)));
}

function assertLeg(ladder: Ladder, leg: LadderLeg, i: number): void {
  assertStrength(leg.strength, `leg ${i}'s opponent`);
  const { rival, waiting, purse } = leg;
  if (rival !== undefined) {
    assertStrength(rival, `leg ${i}'s rival`);
    const own = leg.strength;
    if (!(rival.average > own.average && rival.checkoutRate >= own.checkoutRate)) {
      throw new RangeError(`leg ${i}'s rival must be stronger than its own opponent`);
    }
    if (ladder.cards === undefined) {
      throw new RangeError(`leg ${i} has a rival, but the ladder has no card table`);
    }
    if (waiting !== undefined) {
      throw new RangeError(`${waiting.join(" or ")} waits at leg ${i}, so it can't have a rival`);
    }
  }
  if (purse !== undefined) {
    if (!Number.isInteger(purse) || purse < 0 || purse > MAX_CARD_GOLD) {
      throw new RangeError(`leg ${i} pays ${purse} gold, not 0 to ${MAX_CARD_GOLD}`);
    }
    if (rival !== undefined) throw new RangeError(`leg ${i} has cards, which pay its gold`);
  }
  const always = leg.hazards ?? [];
  const venue = ladder.venues.find((v) => v.id === leg.venue)?.hazards;
  if (new Set(always).size !== always.length || always.length > (venue?.perLeg ?? 0)) {
    throw new RangeError(`leg ${i} always has ${always.length} hazards, which don't fit its venue`);
  }
  const stranger = always.find((id) => venue?.pool.includes(id) !== true);
  if (stranger !== undefined) {
    throw new RangeError(`leg ${i} always has ${stranger}, which isn't in its venue's pool`);
  }
}

/** Whether the AI can be fitted to a strength: neither stat at or past its end. */
export function isStrength({ average, checkoutRate }: OpponentProfile): boolean {
  return average > 1 && average < 180 && checkoutRate > 0 && checkoutRate < 1;
}

function assertStrength(profile: OpponentProfile, what: string): void {
  if (isStrength(profile)) return;
  throw new RangeError(
    `${what} needs an average above 1 and below 180, and a checkout rate above 0 and below 1`,
  );
}

/** Checks that everybody is in the cast, and that no draw can run out of people. */
function assertPeople(ladder: Ladder): void {
  const waiting = new Set<string>();
  ladder.legs.forEach((leg, i) => {
    if (leg.waiting?.length === 0) throw new RangeError(`nobody waits at leg ${i}`);
    for (const id of leg.waiting ?? []) {
      if (waiting.has(id)) throw new RangeError(`${id} waits at two legs, or twice at one`);
      waiting.add(id);
    }
  });
  const before = new Set<string>();
  for (const venue of ladder.venues) {
    const regulars = venue.regulars ?? [];
    if (new Set(regulars).size !== regulars.length) {
      throw new RangeError(`the venue ${venue.id} lists a regular twice`);
    }
    const both = regulars.find((id) => waiting.has(id));
    if (both !== undefined) {
      throw new RangeError(`${both} waits at a leg, so ${venue.id} can't draw them`);
    }
    // At worst every regular who also plays at an earlier venue has been met there.
    const left = regulars.filter((id) => !before.has(id)).length;
    const needed = ladder.legs
      .filter((l) => l.venue === venue.id && l.waiting === undefined)
      .reduce((n, l) => n + (l.rival === undefined ? 1 : 2), 0);
    if (left < needed) {
      throw new RangeError(
        `the venue ${venue.id} needs ${needed} regulars of its own, not ${left}`,
      );
    }
    for (const id of regulars) before.add(id);
  }
  for (const id of [...waiting, ...before]) {
    if (findCharacter(id) === null) throw new RangeError(`the cast has no character ${id}`);
  }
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
 * Throws a `RangeError` if a venue's pool names a hazard `content` doesn't have, somebody on the
 * ladder has a quirk it doesn't have, a regular has a house rule, which is a boss's, a card names a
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
  for (const id of everyoneOn(ladder)) {
    const { quirk } = characterOf(id);
    if (quirk === undefined) continue;
    const kind = content.has(quirk) ? content.get(quirk).kind : null;
    const waits = ladder.legs.some((l) => l.waiting?.includes(id) === true);
    if (kind !== "habit" && kind !== "strength" && !(kind === "rule" && waits)) {
      throw new RangeError(
        `${id} has the quirk ${quirk}, which is no ${waits ? "quirk" : "habit or strength"}`,
      );
    }
  }
  for (const id of (ladder.apart ?? []).flat()) {
    if (!content.has(id)) throw new RangeError(`a pair apart names ${id}, which there isn't`);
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
 * The hazards of leg `index` (from 0) of a run with `seed`: those the leg always has, and more of its
 * venue's pool up to `perLeg`, drawn from a stream of their own (`<seed>/leg-<index>/hazards`), so the
 * draw takes nothing from the leg's stream. Two that stay apart are never drawn together, nor one with
 * the rule of somebody who might wait at the leg. In the pool's order.
 */
export function drawHazards(ladder: Ladder, seed: string, index: number): readonly string[] {
  const h = venueOf(ladder, index).hazards;
  if (h === undefined || h.perLeg === 0) return [];
  const leg = legOf(ladder, index);
  const pool = poolAt(ladder, leg, h);
  const rng = createRng(`${seed}/leg-${index}/hazards`);
  const drawn = [...(leg.hazards ?? [])];
  while (drawn.length < h.perLeg) {
    const left = pool.filter(
      (id) => !drawn.includes(id) && !drawn.some((other) => areApart(ladder, id, other)),
    );
    drawn.push(...draw(left, 1, rng));
  }
  return h.pool.filter((id) => drawn.includes(id));
}

/** Who plays a leg: its own opponent, and the riskier card's when it has cards. */
export interface LegPeople {
  readonly own: string;
  readonly rival: string | null;
}

/**
 * Who a run with `seed` meets at every leg, by ID, nobody twice. Of the people who wait at a leg
 * one is drawn, from a stream of the leg's own (`<seed>/leg-<index>/waiting`). The others are drawn venue
 * by venue from its regulars whom the run hasn't met, each venue from a stream of its own
 * (`<seed>/venue-<n>/people`): a leg's own opponent first, then its rival. A rival with the same habit or
 * strength is drawn again among those with another, so the two cards always differ, as long as the venue has
 * somebody for it. Whom that leaves out can still turn up at a later leg.
 */
export function drawPeople(ladder: Ladder, seed: string): readonly LegPeople[] {
  const met = new Set<string>();
  const drawn = new Map<string, string[]>();
  ladder.venues.forEach((venue, i) => {
    const legs = ladder.legs.filter((l) => l.venue === venue.id && l.waiting === undefined);
    const rng = createRng(`${seed}/venue-${i}/people`);
    const people: string[] = [];
    const oneOf = (fits: (id: string) => boolean = () => true): string | undefined => {
      const left = (venue.regulars ?? []).filter((id) => !met.has(id) && fits(id));
      return left.length === 0 ? undefined : draw(left, 1, rng)[0];
    };
    const meet = (id = ""): void => {
      met.add(id);
      people.push(id);
    };
    for (const { rival } of legs) {
      const own = oneOf() ?? "";
      meet(own);
      if (rival === undefined) continue;
      const other = oneOf();
      const again = other !== undefined && alike(own, other);
      meet((again ? oneOf((id) => !alike(own, id)) : undefined) ?? other);
    }
    drawn.set(venue.id, people);
  });
  return ladder.legs.map((l, i) => {
    if (l.waiting !== undefined) {
      return {
        own: draw(l.waiting, 1, createRng(`${seed}/leg-${i}/waiting`))[0] ?? "",
        rival: null,
      };
    }
    const people = drawn.get(l.venue) ?? [];
    const own = people.shift() ?? "";
    return { own, rival: l.rival === undefined ? null : (people.shift() ?? "") };
  });
}

/**
 * Who leg `index` (from 0) of a run with `seed` is against, by ID. `met` are the people the run has
 * played before it. The run's own draw (`drawPeople`) names none of them, but a run from an older
 * ladder can have met anybody. Such a person makes way for one of the venue's regulars whom the run
 * neither met nor has ahead of it, if there is one, and rather for one who doesn't have the other card's
 * habit. Somebody who waits at the leg makes way for somebody else who does.
 */
export function peopleAt(
  ladder: Ladder,
  seed: string,
  index: number,
  met: readonly string[] = [],
): LegPeople {
  const { own, rival } = drawPeople(ladder, seed)[index] ?? { own: "", rival: null };
  const waiting = ladder.legs[index]?.waiting;
  if (waiting !== undefined) {
    // Whoever is a boss now may have been a regular the run met before.
    const other = waiting.find((id) => !met.includes(id));
    return { own: met.includes(own) ? (other ?? own) : own, rival };
  }
  const ahead = drawPeople(ladder, seed)
    .slice(index)
    .flatMap((l) => [l.own, ...(l.rival === null ? [] : [l.rival])]);
  const free = (venueOf(ladder, index).regulars ?? []).filter(
    (id) => !met.includes(id) && !ahead.includes(id),
  );
  const others = draw(free, free.length, createRng(`${seed}/leg-${index}/people`));
  const fresh = (id: string, beside: string | null): string => {
    if (!met.includes(id)) return id;
    const fits = others.findIndex((other) => beside === null || !alike(other, beside));
    return others.splice(Math.max(0, fits), 1)[0] ?? id;
  };
  const first = fresh(own, rival !== null && !met.includes(rival) ? rival : null);
  return { own: first, rival: rival === null ? null : fresh(rival, first) };
}

/** Whether two people of the cast have the same habit or strength. */
function alike(a: string, b: string): boolean {
  const quirk = findCharacter(a)?.quirk;
  return quirk !== undefined && quirk === findCharacter(b)?.quirk;
}

/** `count` of `from`, each at most once, in the order drawn. */
function draw<T>(from: readonly T[], count: number, rng: Rng): T[] {
  const left = [...from];
  const picked: T[] = [];
  for (let n = 0; n < count; n++) picked.push(...left.splice(rng.int(0, left.length - 1), 1));
  return picked;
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

/** Everybody a run on the ladder can meet, by ID, each once: the venues' people in their order. */
export function everyoneOn(ladder: Ladder): readonly string[] {
  return [
    ...new Set(
      ladder.venues.flatMap((v) => [
        ...(v.regulars ?? []),
        ...ladder.legs.flatMap((l) => (l.venue === v.id ? (l.waiting ?? []) : [])),
      ]),
    ),
  ];
}

/** The character `id` of the cast, playing at `profile`. */
export function opponentAt(id: string, profile: OpponentProfile): OpponentDef {
  return { id, name: characterOf(id).name, profile };
}
