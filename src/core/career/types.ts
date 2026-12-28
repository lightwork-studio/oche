import type { MatchSnapshot } from "./match/save";
import type { MatchStats } from "./match/tally";
import type { Attribute, Attributes } from "./player/attributes";
import type { PlayedLeg } from "./player/form";
import type { Difficulty } from "./player/hand";
import type { EventId, EventKind, LengthSize } from "./tour/types";
import type { CountryCode, PersonId, World } from "./world/types";

/**
 * A career: the living world, the player in it, and what the player has decided.
 *
 * It is plain JSON data, saved as it is after every decision and every leg (`save.ts`). Every function
 * that takes a career returns a new one (`api.ts`). Chance comes from the world's seed and the thing
 * decided, so a career that is loaded goes on exactly as it would have.
 */
export const CAREER_VERSION = 2;

export interface Career {
  readonly version: typeof CAREER_VERSION;
  /** Goes up by one with every change, so of two copies of a career the newer one can be told. */
  readonly step: number;
  readonly world: World;
  readonly look: PlayerLook;
  /** As trained. What counts at the board also has the darts in it (`playingAttributes`). */
  readonly attributes: Attributes;
  /** From 0 to 100. */
  readonly freshness: number;
  /** From −5 to 5. */
  readonly form: number;
  readonly options: CareerOptions;
  readonly money: Money;
  readonly plan: Plan;
  /** Coming events the player has left again. The standing plan stays away from them. */
  readonly declined: readonly EventId[];
  /**
   * The week the pub league is back in, counted as `weekIndex` does, once the player has said that they
   * play no opens in its break. Missing until they first say so.
   */
  readonly noOpensUntil?: number;
  readonly week: WeekInPlay;
  /** What the last week brought, or null before the first is over. */
  readonly lastWeek: WeekReport | null;
  readonly belongings: Belongings;
  readonly contracts: readonly Contract[];
  /** The last legs the player threw themselves, oldest first (`strengthOf`). */
  readonly playedLegs: readonly PlayedLeg[];
  /** The match at the board, or null. While there is one, `world.due` is the same match. */
  readonly match: MatchInPlay | null;
  /** The drill at the board, or null. */
  readonly drill: DrillInPlay | null;
  /** Oldest first. Old ones go, those that wait for an answer never do. */
  readonly messages: readonly Message[];
  readonly nextMessage: number;
  /** The player's matches of this season, oldest first. */
  readonly matches: readonly MatchLine[];
  /** The last events the player had a match in (`KEPT_EVENTS`), the one being played included, oldest first. */
  readonly events: readonly EventReport[];
  /**
   * The events before those, in short, back to `KEPT_SEASONS` seasons ago. This season's have their matches in
   * `matches`. No event is in here and in `events`.
   */
  readonly past: readonly PastEvent[];
  /** Score against everybody the player has met. */
  readonly meetings: readonly Meeting[];
  readonly bests: Bests;
  /** This season so far. */
  readonly season: SeasonSoFar;
  /** Every finished season, oldest first. */
  readonly history: readonly SeasonRecord[];
}

/** What only the screens need to know of the player. Names and country are the person's in the world. */
export interface PlayerLook {
  /** What the face is made from. Any text gives one. */
  readonly face: string;
  /** Colours, as "#rrggbb". */
  readonly shirt: string;
  readonly walkOn: string;
  readonly hand: "right" | "left";
}

export const TRAINING_SPEEDS = ["slow", "normal", "fast"] as const;
export type TrainingSpeed = (typeof TRAINING_SPEEDS)[number];

/** All of these can be changed at any time but in the middle of a match. */
export interface CareerOptions {
  readonly difficulty: Difficulty;
  /** How long the player's own matches are. The world always plays the real length. */
  readonly size: LengthSize;
  readonly training: TrainingSpeed;
}

/** What somebody fills in to start a career. */
export interface NewCareer {
  readonly seed: string;
  readonly first: string;
  readonly last: string;
  /** Without quotation marks, or "". */
  readonly nickname: string;
  readonly country: CountryCode;
  /** 16 to 40. */
  readonly age: number;
  readonly look: PlayerLook;
  readonly options: CareerOptions;
}

// --- The week ---------------------------------------------------------------------------------------

export const SLOTS = 5;

export const DRILLS = [
  "clock",
  "hundred-at-twenty",
  "doubles-ladder",
  "one-two-one",
  "pressure",
  "long-breath",
  "practice-match",
] as const;
export type DrillKind = (typeof DRILLS)[number];

/** What a free slot is used for. */
export type Activity =
  | { readonly do: "train"; readonly drill: DrillKind }
  | { readonly do: "work" }
  | { readonly do: "rest" };

export interface Plan {
  /**
   * What every week is filled with, five slots. Events take their slots from the end, so what matters
   * most comes first.
   */
  readonly standing: readonly Activity[];
  /** This week, where it differs from the standing plan, or null. Five slots, too. */
  readonly thisWeek: readonly Activity[] | null;
  /** Kinds of events entered by themselves a few weeks ahead, where the way in and the money allow. */
  readonly enter: readonly EventKind[];
}

/**
 * - `plan`: the week waits to be played. The plan can be changed, and drills can be played.
 * - `playing`: its training, work and rest are done, and its events are on.
 */
export interface WeekInPlay {
  readonly stage: "plan" | "playing";
  /** What has been done, by its slot. A slot in here can't be done again or changed. */
  readonly done: readonly SlotDone[];
  /** Costs paid for the events the player has entered and not yet travelled to. */
  readonly booked: readonly Booking[];
  /** The player as the week began, to say what it brought. */
  readonly opened: {
    readonly attributes: Attributes;
    readonly freshness: number;
    readonly form: number;
  };
}

export interface SlotDone {
  readonly slot: number;
  readonly activity: Activity;
  /** For training: 1 when it went by itself, 0.8 to 1.5 when it was played. */
  readonly factor: number;
  /** The points it brought. Those it didn't change are left out. */
  readonly gains: Gains;
}

export type Gains = Readonly<Partial<Record<Attribute, number>>>;

export interface Booking {
  /**
   * The event itself, also for a player who has to get in through its qualifier. Of several that are
   * entered as one, such as the days of the School, the first.
   */
  readonly event: EventId;
  /** What leaving it gives back, but for the way of others on the same trip (`shares`). */
  readonly paid: number;
  /** What its way there and back costs on its own, and how they travel. */
  readonly travel: number;
  readonly way: Travel;
  /** Whether another booking of the same trip has paid the way. */
  readonly shares: boolean;
}

/** One of the week's five slots, as the office shows it (`CareerApi.weekSlots`). */
export type WeekSlot =
  | {
      readonly kind: "activity";
      readonly slot: number;
      readonly activity: Activity;
      readonly done: SlotDone | null;
    }
  | { readonly kind: "event"; readonly slot: number; readonly event: EventId };

export interface WeekReport {
  readonly season: number;
  readonly week: number;
  readonly done: readonly SlotDone[];
  /** Attributes over the whole week, matches included. */
  readonly gains: Gains;
  readonly freshness: readonly [before: number, after: number];
  readonly form: readonly [before: number, after: number];
  readonly money: readonly MoneyLine[];
  readonly matches: readonly MatchLine[];
  /** The place in the World Ranking, or null without one. */
  readonly place: readonly [before: number | null, after: number | null];
}

// --- Training ---------------------------------------------------------------------------------------

/** A drill the player has begun to play. It takes its slot from the first dart on. */
export interface DrillInPlay {
  readonly slot: number;
  readonly drill: DrillKind;
  /** The seed of everything that is chance in it. */
  readonly seed: string;
  /** Whatever the drill needs to go on where it stopped, as plain numbers. The drill decides. */
  readonly notes: readonly number[];
}

/** What a played drill hands in. */
export interface DrillResult {
  /** The drill's own count: darts needed, points, the finish reached. Kept as the best. */
  readonly score: number;
  /**
   * How well it went for a player with these attributes: 0 is the worst that still counts, 0.4 as good
   * as going by itself, 1 as good as it gets. It becomes a factor from 0.8 to 1.5.
   */
  readonly quality: number;
}

export interface DrillBest {
  readonly drill: DrillKind;
  readonly score: number;
  readonly season: number;
  readonly week: number;
}

// --- Money ------------------------------------------------------------------------------------------

export type MoneyKind =
  | "prize"
  | "tax"
  | "work"
  | "sponsor"
  | "bonus"
  | "living"
  | "event"
  | "refund"
  | "gear"
  | "coach"
  | "room"
  | "physio"
  /** Money that came in and went to what was owed. */
  | "debt";

export interface MoneyLine {
  readonly season: number;
  readonly week: number;
  readonly kind: MoneyKind;
  /** Positive for money that came in. */
  readonly amount: number;
  readonly event?: EventId;
}

/** What is in the player's account, never below 0. Ranking money is the world's (`TourApi.ranking`). */
export interface Money {
  readonly account: number;
  /**
   * What a week cost and nobody could pay. The next money that comes in pays it first, so while there is
   * a debt the account is empty.
   */
  readonly debt: number;
  /** The last movements, oldest first. */
  readonly lines: readonly MoneyLine[];
  /** Sums of this season by kind. */
  readonly season: Readonly<Partial<Record<MoneyKind, number>>>;
}

export const GEAR_PARTS = ["weight", "grip", "length", "flight"] as const;
export type GearPart = (typeof GEAR_PARTS)[number];
export type GearId = string;
export const ROOMS = ["pub", "home", "own"] as const;
export type Room = (typeof ROOMS)[number];
export const TRAVEL = ["cheap", "comfortable"] as const;
export type Travel = (typeof TRAVEL)[number];

/** What costs something every week. */
export interface Staff {
  readonly room: Room;
  readonly coach: Coach | null;
  readonly physio: boolean;
}

/** What the player owns, rents and employs. */
export interface Belongings extends Staff {
  /** Whether they still have the day job. Without it no slot can be a day at work. */
  readonly job: boolean;
  /** The darts, part by part. */
  readonly gear: Readonly<Record<GearPart, GearId>>;
  /** Everything ever bought, so it can be put back on for nothing. */
  readonly owned: readonly GearId[];
  /** For trips that are booked from now on. */
  readonly travel: Travel;
  /**
   * The room, the coach and the physio of next week, or null when nothing changes. They come and go with
   * the week, and a week costs what was there in it.
   */
  readonly next: Staff | null;
}

export interface Coach {
  readonly level: 1 | 2 | 3;
  readonly attribute: Attribute;
}

/** Something to buy, rent, employ or give up (`CareerApi.buy`). */
export type Purchase =
  | { readonly type: "gear"; readonly gear: GearId }
  | { readonly type: "room"; readonly room: Room }
  | { readonly type: "travel"; readonly travel: Travel }
  | { readonly type: "coach"; readonly coach: Coach | null }
  | { readonly type: "physio"; readonly physio: boolean }
  | { readonly type: "job"; readonly job: boolean };

export interface PurchasePreview {
  readonly name: string;
  readonly text: string;
  /** Once, and with every week from then on. */
  readonly price: number;
  readonly weekly: number;
  /** Attribute points at the board, for gear. */
  readonly brings: Gains;
  /** When it counts: the room, the coach and the physio change with the week. */
  readonly from: "now" | "next-week";
  /** Owned already, or what there is from next week on. */
  readonly owned: boolean;
  readonly ok: boolean;
  /** Why not, or null. */
  readonly why: "money" | "name" | "same" | null;
}

export type GoalKind = "matches-won" | "quarter-finals" | "ranking-place";

export interface Contract {
  readonly id: number;
  readonly sponsor: string;
  /** Paid every fourth week. */
  readonly monthly: number;
  readonly goal: { readonly kind: GoalKind; readonly target: number };
  /** Paid once the goal is reached. */
  readonly bonus: number;
  /** How much of the goal is done. For a ranking place, the best place so far, or 0. */
  readonly progress: number;
  readonly reached: boolean;
  /** Whether the bonus was paid. */
  readonly paid: boolean;
  /** Weeks since it was signed, and how many it runs for. */
  readonly weeks: number;
  readonly runs: number;
}

// --- Matches ----------------------------------------------------------------------------------------

/**
 * How the player takes a match: every leg, those from the first one that can win it for either player, or none.
 */
export type MatchMode = "play" | "join" | "simulate";

/** The match at the board. It goes on from `snapshot` (`restoreMatch`). */
export interface MatchInPlay {
  readonly event: EventId;
  readonly round: number;
  readonly opponent: PersonId;
  readonly snapshot: MatchSnapshot;
}

/** A finished match of the player's. */
export interface MatchLine {
  readonly season: number;
  readonly week: number;
  readonly event: EventId;
  readonly kind: EventKind;
  /** The round's name, such as "Last 32". */
  readonly round: string;
  readonly opponent: PersonId;
  readonly won: boolean;
  /** Sets, or legs where there are none, the player's first. */
  readonly score: readonly [number, number];
  readonly average: number;
  readonly theirAverage: number;
  readonly s180: number;
  readonly highestFinish: number | null;
  readonly simulated: boolean;
  /**
   * Both players' numbers, the player's first. Simulated matches are thrown dart by dart, too, so they
   * have them. They are kept only in `Career.events`, to keep the save small.
   */
  readonly numbers?: readonly [MatchNumbers, MatchNumbers];
}

/** What one player threw in a match, as the page after it shows it. */
export type MatchNumbers = Pick<
  MatchStats,
  "average" | "firstNine" | "doubles" | "doublesHit" | "s180" | "highestFinish"
>;

/** How an event went for the player. */
export interface EventReport {
  readonly event: EventId;
  /** Every round the player played, oldest first, with both players' numbers. */
  readonly matches: readonly MatchLine[];
  /** The place in the World Ranking, or null without one. The one after is null until it is over. */
  readonly place: readonly [before: number | null, after: number | null];
  /** Whether the event has been played to its end, which is when the ranking counts it. */
  readonly over: boolean;
  /** Missing from an event that was played before reports had it. */
  readonly money?: EventMoney;
}

/** What stays of an event once others have taken its place in `Career.events`. */
export interface PastEvent extends Pick<EventReport, "event" | "over" | "money"> {
  /** The round of the player's last match in it, and whether they won that. */
  readonly round: string;
  readonly won: boolean;
  /** As in the report. Missing where nobody wrote it down: version 1 of the save had only the matches. */
  readonly place?: EventReport["place"];
}

/** What an event did to the account. The account itself forgets its lines after a while. */
export interface EventMoney {
  /** For the entry and the trip, less what was paid back. All days of the School were paid as one. */
  readonly paid: number;
  readonly prize: number;
  /** What the tax took of the prize. */
  readonly tax: number;
}

export interface Meeting {
  readonly person: PersonId;
  readonly won: number;
  readonly lost: number;
}

/** Only legs the player threw themselves count. Null for what hasn't happened. */
export interface Bests {
  readonly highestFinish: number | null;
  /** Fewest darts for a won leg. */
  readonly bestLeg: number | null;
  /** Over a whole match. */
  readonly bestAverage: number | null;
  readonly most180s: number | null;
  /** The best place in the World Ranking. */
  readonly place: number | null;
  readonly drills: readonly DrillBest[];
}

export interface SeasonSoFar {
  readonly won: number;
  readonly lost: number;
  /** All legs of the player's matches this season, simulated ones included, added up. */
  readonly stats: SeasonStats;
  /** Prize money before tax. */
  readonly prize: number;
  /** Events won, the best of them first in no order. */
  readonly titles: readonly EventId[];
  /** Where they got to in the events that matter, best first. */
  readonly results: readonly SeasonResult[];
}

/** The parts of `MatchStats` that add up. */
export type SeasonStats = Pick<
  MatchStats,
  "legs" | "darts" | "doubles" | "doublesHit" | "s180" | "s140" | "s100"
> & { readonly points: number };

export interface SeasonResult {
  readonly event: EventId;
  readonly kind: EventKind;
  /** The round they went out in, or "Winner". */
  readonly round: string;
  /** Rounds left when they went out: 0 for the winner, 1 for the finalist. */
  readonly left: number;
}

export interface SeasonRecord {
  readonly season: number;
  readonly age: number;
  readonly difficulty: Difficulty;
  readonly won: number;
  readonly lost: number;
  readonly average: number;
  readonly finishing: number | null;
  readonly s180: number;
  readonly overall: number;
  /** Place in the World Ranking at the end, or null without a card. */
  readonly place: number | null;
  readonly card: boolean;
  readonly prize: number;
  readonly account: number;
  readonly titles: readonly EventId[];
  readonly best: SeasonResult | null;
}

// --- Messages ---------------------------------------------------------------------------------------

/** What happened, for each message: it says only what its cause says (`messageView`). */
export type MessageCause =
  | { readonly type: "welcome" }
  | {
      readonly type: "draw";
      readonly event: EventId;
      readonly round: string;
      readonly opponent: PersonId;
    }
  /** Asks: the player has a place in an event and hasn't entered it. */
  | { readonly type: "invitation"; readonly event: EventId }
  /** The next Card School comes closer, and what it costs. */
  | { readonly type: "school-ahead"; readonly cost: number }
  /** Asks: whether to go to the Card School, for whoever hasn't planned it. */
  | { readonly type: "school"; readonly event: EventId }
  /**
   * Asks: whether the standing plan should enter the opens. Comes once for the opens of a season,
   * from December of the one before, when the player is ready for this one (`OpenTip.ready`), is in none
   * and could go to it.
   */
  | { readonly type: "opens-ready"; readonly event: EventId }
  /** Asks: an event the standing plan wants to enter costs more than there is. */
  | {
      readonly type: "short-of-money";
      readonly event: EventId;
      readonly cost: number;
      /** What there was then. */
      readonly account: number;
    }
  /** Asks: a week cost more than there was, and this much is owed. */
  | { readonly type: "in-debt"; readonly debt: number }
  /** Asks: whether the standing plan should enter the tour's events from now on. */
  | { readonly type: "card-won"; readonly until: number }
  | { readonly type: "card-kept"; readonly until: number; readonly place: number | null }
  | { readonly type: "card-lost"; readonly place: number | null }
  /** Among this many of the World Ranking for the first time. */
  | { readonly type: "ranking-mark"; readonly mark: number; readonly place: number }
  | { readonly type: "title"; readonly event: EventId }
  /** Asks: signing `offer`. */
  | { readonly type: "sponsor-offer"; readonly offer: Contract }
  | { readonly type: "sponsor-goal"; readonly sponsor: string; readonly bonus: number }
  | { readonly type: "sponsor-over"; readonly sponsor: string; readonly reached: boolean }
  /** Asks: whether to give up the job, once there is a card or the money for it. */
  | { readonly type: "job"; readonly why: "card" | "money" }
  /** There was no money for it any more. */
  | { readonly type: "gave-up"; readonly what: "coach" | "room" | "physio" }
  /**
   * Events that were entered and that the player may no longer play, as with the smaller ones once a
   * card is won. What they had cost and nothing else needs has been paid back.
   */
  | { readonly type: "lapsed"; readonly events: readonly EventId[]; readonly refund: number }
  | { readonly type: "first-180"; readonly event: EventId }
  | { readonly type: "season-over"; readonly season: number };

export interface Message {
  /** Unique in a career. */
  readonly id: number;
  readonly season: number;
  readonly week: number;
  readonly cause: MessageCause;
  readonly read: boolean;
  /** The choice taken, or null: not answered yet, or nothing to answer. */
  readonly answer: string | null;
}

export interface MessageView {
  readonly from: string;
  readonly title: string;
  readonly text: string;
  /** Empty for a message that asks nothing. */
  readonly choices: readonly { readonly id: string; readonly label: string }[];
}
