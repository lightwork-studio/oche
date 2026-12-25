import type { EventDraw, EventId, EventKind, PlayerMatch } from "../tour/types";

/**
 * The living world under a career: its people, what they have won and what is being played now.
 *
 * Everything here is plain JSON data. A `World` can be saved at any point, also between two
 * matches, and goes on exactly as it would have. Every function that takes a world returns a new
 * one and leaves the old one alone. Chance comes from the world's `seed` and the thing decided
 * (a draw, a match), never from a position in a stream, so how the player's own match ends changes
 * no other match of the round.
 */

/** Raised whenever saved worlds need a change to load. */
export const WORLD_VERSION = 1;

/** The longest name, and the longest seed, that a saved world may have. */
export const NAME_LENGTH = 80;
export const SEED_LENGTH = 200;
/** The youngest and the oldest that anybody in a saved world may be. */
export const AGES = [10, 120] as const;

/** Unique in a world for good: the ID of someone who stops is never given again. */
export type PersonId = number;

/** Three letters, such as "ENG" (`world/names.ts` has them all with their names). */
export type CountryCode = string;

/**
 * How somebody plays, beyond how well. It moves simulated matches a little.
 * - `steady` / `streaky`: small or large swings from day to day.
 * - `scorer` / `finisher`: lives from trebles, or from doubles.
 * - `stage` / `floor`: better before a crowd, or better in a hall without one.
 */
export type Style = "steady" | "streaky" | "scorer" | "finisher" | "stage" | "floor";

/** The right to play the tour. */
export interface Card {
  /** The season it was won. Money won before it counts for nothing in the World Ranking. */
  readonly since: number;
  /** The last season it is good for, unless its holder ends that season in the top 64. */
  readonly until: number;
}

export interface Person {
  readonly id: PersonId;
  readonly first: string;
  readonly last: string;
  /** Without the quotation marks, or "" for somebody who has none. */
  readonly nickname: string;
  readonly country: CountryCode;
  readonly age: number;
  /** Points per three darts over whole matches, as a broadcast would show it. */
  readonly average: number;
  /** Share of darts at a finishing double that hit it, 0 to 1. */
  readonly finishing: number;
  /** 0 to 100. 50 changes nothing, less costs points in deciding legs and on stage. */
  readonly nerve: number;
  /** The average they have, or will have, at their best. */
  readonly talent: number;
  /** −5 to +5, from their last results. */
  readonly form: number;
  readonly style: Style;
  /** The number of the double they like to finish on. */
  readonly double: number;
  readonly card: Card | null;
  /** The season they stopped after, or null. They stay in the list while results name them. */
  readonly retired: number | null;
  /** All prize money ever, whatever it counted for. */
  readonly earned: number;
  /** One line per finished season with a card, and for the player every season. */
  readonly seasons: readonly SeasonLine[];
}

export interface SeasonLine {
  readonly season: number;
  readonly average: number;
  /** Place in the World Ranking when the season ended, or null without a card. */
  readonly place: number | null;
  /** Prize money of that season. */
  readonly earned: number;
  /** Events won, without the pub league and weekend opens. */
  readonly titles: number;
}

/** What one person took from one event: who, and how much. Short, since a world keeps thousands. */
export type Payment = readonly [person: PersonId, amount: number];

/** A finished event. The world keeps two years of them, which is all the rankings need. */
export interface EventResult {
  readonly id: EventId;
  readonly kind: EventKind;
  /** The week it ended in, counted through all seasons (`weekIndex`). */
  readonly at: number;
  /** Null for events nobody wins alone: qualifiers and league nights. */
  readonly winner: PersonId | null;
  readonly finalist: PersonId | null;
  /** Who got through, for qualifiers. Empty for others. */
  readonly through: readonly PersonId[];
  readonly payments: readonly Payment[];
  /**
   * Whose money counts for no ranking: seeds of a Continental event who lost their first match.
   * Left out where there are none.
   */
  readonly uncounted?: readonly PersonId[];
}

/** Who won what, kept for good. */
export interface Title {
  readonly season: number;
  readonly id: EventId;
  readonly kind: EventKind;
  readonly winner: PersonId;
  readonly finalist: PersonId;
}

/** Points in a table that isn't about money. */
export interface Standing {
  readonly person: PersonId;
  readonly points: number;
  /** Legs won less legs lost, which decides ties. */
  readonly legs: number;
}

export interface PubTeam {
  readonly name: string;
  readonly members: readonly PersonId[];
  readonly played: number;
  readonly won: number;
  readonly drawn: number;
  /** Singles won and lost. */
  readonly for: number;
  readonly against: number;
}

/** The local league, from autumn to spring. The player's team is the first. */
export interface PubLeague {
  /** The season it began in: it ends in the spring of the next. */
  readonly season: number;
  readonly teams: readonly PubTeam[];
  readonly champions: string | null;
}

export interface World {
  readonly version: typeof WORLD_VERSION;
  readonly seed: string;
  /** The career's first season is 1. Those before it were played to give everyone a past. */
  readonly season: number;
  /** 1 to 52: the week that is played next or is being played. */
  readonly week: number;
  /** How many of this week's sessions are over. A session is one round of one event. */
  readonly session: number;
  readonly people: readonly Person[];
  readonly nextId: PersonId;
  readonly playerId: PersonId | null;
  /** Events the player has entered and that aren't over. */
  readonly entries: readonly EventId[];
  /**
   * Entries that were dropped because the player can't play there any more: they have won or lost a
   * card, grown too old, or had no place left when it began. Kept until the career has seen to them
   * (`clearLapsed`). What the player left themselves, went out of in a qualifier or has played isn't
   * in here, nor are the School's first days for those who begin with its final stage.
   */
  readonly lapsed: readonly EventId[];
  /** Events being played: some of their rounds are done. */
  readonly running: readonly EventDraw[];
  /** The player's match that is due. The world waits for its result. */
  readonly due: PlayerMatch | null;
  /** Finished draws that are kept to be looked at: the last weeks, and a year of majors. */
  readonly draws: readonly EventDraw[];
  /** The last two years, oldest first. */
  readonly results: readonly EventResult[];
  readonly titles: readonly Title[];
  /** Points of this January's Card School: its first stage and its final stage. */
  readonly school: { readonly first: readonly Standing[]; readonly final: readonly Standing[] };
  /** The table of the invitational that runs from February to May. */
  readonly thursday: readonly Standing[];
  readonly pub: PubLeague;
}
