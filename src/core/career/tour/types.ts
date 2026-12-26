import type { PersonId } from "../world/types";

/** Unique in a world: the season and the event's own key, such as "3:floor-07". */
export type EventId = string;

export type EventKind =
  /** One night of the local league. */
  | "pub"
  /** Weekend open: anybody without a card. */
  | "open"
  /** Chalkboard Series, for those without a card. */
  | "challenge"
  /** Fledgling Series, up to age 24. */
  | "next"
  /** One day of the Card School: its first stage, and its final stage with 128 players. */
  | "school-first"
  | "school-final"
  | "floor"
  /** Passport Tour. Its finals are `continental-finals`. */
  | "continental"
  | "winter-masters"
  | "open-draw"
  | "seaside"
  | "double-in"
  | "continental-finals"
  | "groups"
  | "floor-finals"
  | "world"
  /** The invitational: a league night, and its last night. */
  | "thursday"
  | "thursday-final"
  /** Plays for places in another event (`EventPlan.feeds`). */
  | "qualifier";

/** How long a match is. All counts are "first to". */
export interface MatchLength {
  /** Legs that win the match, or the set where there are sets. */
  readonly legs: number;
  /** Sets that win the match. Left out for a match of legs. */
  readonly sets?: number;
  /**
   * The match (its last possible set, where there are sets) has to be won by two clear legs. After
   * this many extra legs each, one leg decides.
   */
  readonly clear?: number;
  /** Every leg starts on a double, too. */
  readonly doubleIn?: true;
}

/** The three sizes a player can choose from. The world always plays "real". */
export type LengthSize = "real" | "normal" | "short";

export interface RoundPlan {
  /** Such as "Last 32", "Semi-finals", "Group stage 2". */
  readonly name: string;
  /** Weeks after the event's first (0 but for the World Championship). */
  readonly week: number;
  /** 0 is Monday. */
  readonly day: number;
  readonly length: MatchLength;
  /** What losing here pays. For the group stage it is 0: the table pays. */
  readonly loser: number;
}

/** An event in the calendar, before anybody has entered. */
export interface EventPlan {
  readonly id: EventId;
  readonly kind: EventKind;
  readonly name: string;
  readonly season: number;
  /** The week it starts in, 1 to 52. */
  readonly week: number;
  readonly rounds: readonly RoundPlan[];
  /** How many play. The School's first stage takes up to this many. */
  readonly size: number;
  /** What the winner gets. */
  readonly winner: number;
  /** All prize money. */
  readonly total: number;
  /** Counts for the World Ranking. */
  readonly ranking: boolean;
  /** Played on a stage with a crowd. */
  readonly stage: boolean;
  /** For a qualifier, the event it gives places in. */
  readonly feeds?: EventId;
  /** How many a qualifier, or a day of the School's first stage, lets through. */
  readonly places?: number;
}

/** A match of a draw. `a` or `b` is null while not known, or for good where the other has a bye. */
export interface TourMatch {
  readonly a: PersonId | null;
  readonly b: PersonId | null;
  /** Null until played. */
  readonly result: MatchResult | null;
}

export interface MatchResult {
  /** Sets, or legs where the match has no sets: `a`'s, then `b`'s. */
  readonly score: readonly [number, number];
  /** All legs of the match, the same as `score` where it has no sets. */
  readonly legs: readonly [number, number];
  /** Points per three darts. */
  readonly averages: readonly [number, number];
}

export interface DrawRound {
  /**
   * `tree`: the winners of matches 2n and 2n+1 meet in match n of the next round, but a round
   * twice as wide as that has its other places filled by seeds. `drawn`: pairs are drawn anew.
   * `group`: groups of four in a row of the draw's `field`. `team`: a league night.
   */
  readonly kind: "tree" | "drawn" | "group" | "team";
  readonly matches: readonly TourMatch[];
}

/** An event with its field, being played or finished. */
export interface EventDraw {
  readonly id: EventId;
  readonly kind: EventKind;
  /** Everybody in it. Seeds first, in their order. */
  readonly field: readonly PersonId[];
  readonly seeds: number;
  /** One for every round of the plan that is drawn, in its order. */
  readonly rounds: readonly DrawRound[];
}

/** The player's match that is due, and all somebody needs to play it. */
export interface PlayerMatch {
  readonly event: EventId;
  readonly round: number;
  readonly match: number;
  readonly opponent: PersonId;
  /** Whether the player is `a` in the draw. Results are always given as the player's, then theirs. */
  readonly playerIsA: boolean;
  /** Whether the player throws first in the first leg. */
  readonly playerStarts: boolean;
}

export type EntryRoute =
  /** In the field itself. */
  | "field"
  /** Through its qualifier, which entering the event enters too. */
  | "qualifier";

export type NoEntry =
  | "no-player"
  | "started"
  | "needs-card"
  | "has-card"
  | "too-old"
  | "not-invited"
  | "not-qualified"
  /** They skip the School's first stage, and only have to enter its final stage. */
  | "skips-this"
  | "same-days";

/** Whether the player can enter an event, as things stand now. */
export type EntryCheck =
  | { readonly ok: true; readonly route: EntryRoute; readonly entered: boolean }
  | { readonly ok: false; readonly why: NoEntry };

export type NoLeave =
  | "not-entered"
  /** It, or its qualifier, has begun. */
  | "started"
  /** The invitational has begun: who is in it plays all of its nights. */
  | "whole-season";

/** Whether the player can still leave an event they have entered. */
export type LeaveCheck = { readonly ok: true } | { readonly ok: false; readonly why: NoLeave };
