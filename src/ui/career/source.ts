import type { Defended, RankingLine, RankingName } from "../../core/career/ranking/types";
import type {
  EntryCheck,
  EventDraw,
  EventId,
  EventPlan,
  MatchLength,
  PlayerMatch,
} from "../../core/career/tour/types";
import type { CountryCode, Person, PersonId, PubLeague } from "../../core/career/world/types";
import type { Face } from "./face";

/**
 * What the career's screens read and what they ask for. The models (`*-model.ts`) turn a source into
 * what each screen says, and the pages only draw that. So the screens don't know whether a real career
 * or a test scenario is behind them.
 *
 * The people, the draws, the calendar and the rankings come in the tour's own types. What belongs to the
 * player's week (slots, freshness, money, messages) is `You`.
 */
export interface CareerSource {
  /** Another number whenever anything below may say something new. The screens draw again then. */
  readonly revision: number;
  /** From 1. */
  readonly season: number;
  /** The week being planned or played, 1 to 52. */
  readonly week: number;
  /** Null before a career has a player. */
  readonly you: You | null;
  person(id: PersonId): Person;
  ranking(name: RankingName): readonly RankingLine[];
  /** What drops out of a ranking within the coming weeks. */
  defended(person: PersonId, name: RankingName, weeks: number): readonly Defended[];
  /** This season's events, in the order they start. */
  calendar(): readonly EventPlan[];
  /** Any event the world still knows, also one of last season. */
  plan(event: EventId): EventPlan | null;
  check(event: EventId): EntryCheck;
  draw(event: EventId): EventDraw | null;
  /** The draws there are to look at, the newest first. */
  draws(): readonly EventId[];
  /** The local league, with the player's team first, or null once they have left it. */
  readonly pub: PubLeague | null;
  /** The player's match that is due. */
  readonly due: PlayerMatch | null;
}

/** What the player can ask for on these screens. */
export interface CareerActions {
  /** Starts a career. */
  create(player: NewCareer): void;
  /** Puts something into one of the week's free slots. */
  plan(slot: number, what: SlotUse): void;
  enter(event: EventId): void;
  leave(event: EventId): void;
  /** The way on: the next thing in the week, or the next week. */
  goOn(): void;
  /** Plays the weeks up to the next tournament with the week as it is planned. */
  skip(): void;
  /** Marks a message as read. */
  read(message: string): void;
  /** Buys or signs something on the money page. */
  take(offer: string): void;
  /** Out of the career, to the title. */
  quit(): void;
}

export const DIFFICULTIES = ["amateur", "semi-pro", "professional", "world-class"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export type Hand = "right" | "left";

/** What the player says of themselves as a career starts. */
export interface NewCareer {
  readonly first: string;
  readonly last: string;
  readonly nickname: string;
  readonly country: CountryCode;
  readonly age: number;
  readonly hand: Hand;
  readonly face: Face;
  readonly difficulty: Difficulty;
}

export const ATTRIBUTES = [
  "steadiness",
  "rhythm",
  "grouping",
  "breath",
  "finishing",
  "nerve",
] as const;
export type Attribute = (typeof ATTRIBUTES)[number];

/** The player's own side of the career. */
export interface You {
  readonly id: PersonId;
  readonly face: Face;
  readonly hand: Hand;
  readonly difficulty: Difficulty;
  /** Pounds in the account. */
  readonly balance: number;
  /** 0 to 100. */
  readonly freshness: number;
  /** 0 to 99 each. */
  readonly attributes: Readonly<Record<Attribute, number>>;
  /** What each has gained over the last weeks. */
  readonly gained: Readonly<Partial<Record<Attribute, number>>>;
  /** Their place in the World Ranking a week ago, or null without one. */
  readonly placeBefore: number | null;
  /** The five slots of the week. */
  readonly slots: readonly Slot[];
  /** Newest first. */
  readonly messages: readonly Message[];
  readonly figures: Figures;
  /** Finished seasons, oldest first. */
  readonly seasons: readonly SeasonRecord[];
  /** The world ranking's place and the average after each of the last weeks, oldest first. */
  readonly weeks: readonly WeekPoint[];
  readonly bests: Readonly<Partial<Record<Drill, string>>>;
  readonly ledger: readonly LedgerLine[];
  readonly offers: readonly Offer[];
  /** The last match played, and the last event that ended, or null. */
  readonly lastMatch: MatchReport | null;
  readonly lastEvent: EventReport | null;
}

/** What a slot of the week can be used for by choice. */
export type SlotUse =
  | { readonly kind: "train"; readonly drill: Drill }
  | { readonly kind: "work" }
  | { readonly kind: "rest" };

export const DRILLS = [
  "clock",
  "hundred",
  "ladder",
  "one-two-one",
  "pressure",
  "long-breath",
  "practice",
] as const;
export type Drill = (typeof DRILLS)[number];

export interface Slot {
  readonly use:
    | SlotUse
    /** A tournament, which the week is planned round. */
    | { readonly kind: "event"; readonly event: EventId };
  readonly done: boolean;
}

export interface Message {
  readonly id: string;
  readonly from: string;
  readonly subject: string;
  readonly text: string;
  readonly read: boolean;
  /** What it is about, to go there. */
  readonly about?:
    | { readonly kind: "draw"; readonly event: EventId }
    | { readonly kind: "calendar"; readonly event: EventId }
    | { readonly kind: "money" };
}

/** Figures over many matches. */
export interface Figures {
  readonly average: number;
  /** Over the first nine darts of a leg. */
  readonly firstNine: number;
  readonly maximums: number;
  /** Darts at a double, and those that hit it. */
  readonly doubles: { readonly thrown: number; readonly hit: number };
  readonly highestFinish: number;
  readonly won: number;
  readonly lost: number;
  readonly earned: number;
  /** The best result, such as "Quarter-final", with where. */
  readonly best: { readonly result: string; readonly event: string } | null;
}

export interface SeasonRecord extends Figures {
  readonly season: number;
  /** Where the World Ranking had them at the end, or null without a card. */
  readonly place: number | null;
  readonly titles: readonly string[];
  readonly difficulty: Difficulty;
}

export interface WeekPoint {
  readonly season: number;
  readonly week: number;
  readonly place: number | null;
  readonly average: number | null;
}

/** One side of a finished match. */
export interface Side {
  readonly average: number;
  readonly firstNine: number;
  readonly maximums: number;
  readonly doubles: { readonly thrown: number; readonly hit: number };
  /** 0 when they won no leg. */
  readonly highestFinish: number;
}

export interface MatchReport {
  readonly event: EventId;
  /** The index of the round in the event's plan. */
  readonly round: number;
  readonly opponent: PersonId;
  readonly length: MatchLength;
  /** Sets, or legs in a match without them: yours, then theirs. */
  readonly score: readonly [number, number];
  readonly you: Side;
  readonly them: Side;
  /** Matches against each other so far, this one included: won, lost. */
  readonly record: readonly [number, number];
  /** What it is worth so far: what losing the next match pays, or for a lost one what this round paid. */
  readonly money: number;
}

export interface EventReport {
  readonly event: EventId;
  /** The matches, the first round first. */
  readonly matches: readonly {
    readonly round: number;
    readonly opponent: PersonId;
    readonly score: readonly [number, number];
    readonly average: number;
  }[];
  /** "Quarter-final", "Winner". */
  readonly result: string;
  readonly figures: Side;
  readonly money: number;
  /** Whether the money counts for the World Ranking. */
  readonly counts: boolean;
  /** The place in `list` before and after. */
  readonly list: RankingName;
  readonly before: number | null;
  readonly after: number | null;
  readonly costs: number;
}

export interface LedgerLine {
  readonly season: number;
  readonly week: number;
  readonly what: string;
  readonly amount: number;
}

/** Something to buy or to sign. */
export interface Offer {
  readonly id: string;
  readonly name: string;
  readonly text: string;
  /** What it costs now, or null for a contract that pays. */
  readonly price: number | null;
  /** Such as "£40 a week". */
  readonly terms: string | null;
  /** Why it can't be had now, or null. */
  readonly why: string | null;
  readonly owned: boolean;
}
