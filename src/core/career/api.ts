import { SaveError } from "../save-file";
import type { DrillKept } from "./drills/drill";
import type { Partner } from "./drills/partners";
import type { CareerMatch } from "./match/match";
import type { MatchSnapshot } from "./match/save";
import type { MatchSetup } from "./match/setup";
import type { Attributes } from "./player/attributes";
import type { PlayerStrength } from "./player/form";
import type { Shape } from "./player/hand";
import type { EntryCheck, EventId, EventPlan, LengthSize, NoLeave, RoundPlan } from "./tour/types";
import type {
  Activity,
  Career,
  CareerOptions,
  DrillResult,
  Gains,
  MatchMode,
  Meeting,
  Message,
  MessageView,
  NewCareer,
  Plan,
  Purchase,
  PurchasePreview,
  WeekSlot,
} from "./types";
import type { Person, PersonId } from "./world/types";

/**
 * What the screens call. `careerApi(tour)` (`career.ts`) makes one from the tour's functions.
 *
 * Every function is pure. The ones that change a career return the new one, with `step` one higher,
 * and are to be saved right away. What can't be done throws a `CareerError`: ask first what waits
 * (`waiting`) and what something would bring (`preview…`).
 */
export interface CareerApi {
  create(player: NewCareer): Career;

  /** What the career waits for. A match comes before a question, and a question before the week. */
  waiting(career: Career): Waiting;
  /**
   * Goes on to the next decision: a match that is due, a message that needs an answer, or the next
   * week's plan. The week's training, work and rest come first. It can only be called when `waiting`
   * says `week`, and otherwise gives the career back as it is.
   */
  goOn(career: Career): Career;
  /**
   * "On to the next tournament": plays weeks with the standing plan until a match is due or a message
   * asks something, a year at most. One of the messages comes once for the opens of a season, when the
   * player is ready for one and in none (`opens-ready`). It also stops where there is an open to ask about
   * in an empty break of the pub league (`OpenTip.asks`), unless that was so before. `waiting` says which
   * it was.
   */
  goToNextEvent(career: Career): Career;

  // The plan
  /** The week's five slots, as they will be played. */
  weekSlots(career: Career): readonly WeekSlot[];
  /** Changes one slot, of this week or of the standing plan. */
  setSlot(career: Career, slot: number, activity: Activity, which: "week" | "standing"): Career;
  setPlan(career: Career, plan: Partial<Pick<Plan, "standing" | "thisWeek" | "enter">>): Career;
  /**
   * What an activity would bring in this week, on top of what is done already: today, or as fresh as the
   * player is on the day of `slot`. With one it also says whether the plan can be changed to it.
   */
  previewSlot(career: Career, activity: Activity, slot?: number): SlotPreview;

  // Events
  previewEvent(career: Career, event: EventId): EventPreview;
  /** Enters an event and pays for it, also one the player had left. */
  enter(career: Career, event: EventId): Career;
  /** Whether it can still be left, and what that gives back. Also takes a qualifier's ID. */
  previewLeave(career: Career, event: EventId): LeavePreview;
  /**
   * Leaves it again, before it or its qualifier has begun. The money comes back, but for the way there
   * when another event of the same trip still needs it. The standing plan stays away from it.
   */
  leave(career: Career, event: EventId): Career;
  /**
   * The next open to point the player to, or null. A career begins with the pub league alone, so somebody
   * has to: there is one for as long as the standing plan enters no opens, none is entered, there is no
   * card, and the player could go and pay. `setPlan` with "open" added to `plan.enter` enters them all.
   */
  openTip(career: Career): OpenTip | null;
  /** The pub league's break while the player has nothing to play until it is over, or null. */
  emptyBreak(career: Career): EmptyBreak | null;
  /** No opens until the pub league is back: `OpenTip.asks` is false for the rest of its break. */
  turnDownOpens(career: Career): Career;

  // The match that is due
  /** Everything about the match that is due, or null. */
  due(career: Career): DueMatch | null;
  /**
   * Takes on the match that is due. `play` and `join` put it at the board (`career.match`), unless a
   * match that is joined is over before it gets to a deciding leg. Then, and with `simulate`, its
   * result is in the career that comes back. `simulate` also ends a match that is at the board.
   */
  takeOn(career: Career, mode: MatchMode, size?: LengthSize): Career;
  /**
   * Keeps the match at the board as it is now (`snapshotMatch`): after every leg, and whenever the
   * player leaves. Before the first dart, `setup.firstStarter` may have changed: a throw at the bull
   * settles it. A won match gives its result to the tour, and `career.match` is null again.
   */
  keepMatch(career: Career, snapshot: MatchSnapshot): Career;

  /** Gives up the match at the board: every leg still needed goes to the opponent, and the match is lost. */
  giveUp(career: Career): Career;

  // Drills
  /** Begins to play the drill of a training slot of this week. The slot is taken from now on. */
  startDrill(career: Career, slot: number, partner?: PersonId): Career;
  /** Who there is to play a practice match against (`partner`). Somebody as good is there without asking. */
  drillPartners(career: Career): readonly Partner[];
  /** Keeps the drill as it stands (`drills/drill.ts`), to go on from there after a stop. */
  keepDrill(career: Career, kept: DrillKept): Career;
  /** Hands the result in. Null for a drill left early, which brings what it brings by itself. */
  finishDrill(career: Career, result: DrillResult | null): Career;

  // Messages
  read(career: Career, message: number): Career;
  answer(career: Career, message: number, choice: string): Career;
  viewMessage(career: Career, message: Message): MessageView;

  // Money and options
  previewPurchase(career: Career, purchase: Purchase): PurchasePreview;
  buy(career: Career, purchase: Purchase): Career;
  /** Everything there is to buy now, whether the player can or not. */
  shop(career: Career): readonly Purchase[];
  setOptions(career: Career, options: Partial<CareerOptions>): Career;

  // Looking at the player
  player(career: Career): Person;
  /** The attributes at the board: as trained, with the darts in hand. */
  playingAttributes(career: Career): Attributes;
  /** The shape they are in today, or on the day of a slot of this week. */
  shape(career: Career, slot?: number): Shape;
  /** How the player throws in the shape they are in, before any pressure. */
  strength(career: Career): PlayerStrength;
}

export type Waiting =
  | { readonly kind: "match"; readonly atBoard: boolean }
  | { readonly kind: "drill" }
  | { readonly kind: "message"; readonly message: Message }
  | { readonly kind: "week" };

export interface SlotPreview {
  /** Points per attribute, as if it went by itself. */
  readonly gains: Gains;
  /** What changes, within what there can be: a rested player gets nothing from more rest. */
  readonly freshness: number;
  readonly form: number;
  /** The wage. A debt is paid from it first. */
  readonly money: number;
  /** False for a day at work without a job. It is a day off then, and that is what the rest says. */
  readonly ok: boolean;
  /** Why the slot can't be changed to it, or null (`SlotFixed`). */
  readonly fixed: SlotFixed | null;
}

/**
 * What keeps a slot of the week as it is: its own drill waits at the board (`drill`), or a drill of a later
 * day has begun, for which the player would then have been less fresh (`tired`).
 */
export type SlotFixed = "drill" | "tired";

export interface LeavePreview {
  readonly ok: boolean;
  /** What comes back. Nothing for the School once its first day has begun: the fee is for all of it. */
  readonly refund: number;
  /**
   * Why it can't be left, or null. `started` is also for everything in a week that is being played: the
   * player is on the way.
   */
  readonly why: NoLeave | null;
}

export interface EventPreview {
  readonly plan: EventPlan;
  readonly entry: EntryCheck;
  readonly cost: { readonly entry: number; readonly travel: number; readonly hotel: number };
  readonly total: number;
  /** Slots it takes in its first week. */
  readonly slots: number;
  /** About how much freshness it costs, if they win half of it. */
  readonly freshness: number;
  readonly ok: boolean;
  /** Why the player can't go: the tour says no (`entry`), no money, or no free slots that week. */
  readonly why: "entry" | "money" | "slots" | null;
}

export interface OpenTip {
  /** The soonest they can enter, and what it takes. */
  readonly event: EventPreview;
  /**
   * Whether they have a chance there. Where this turns true, a player as good as that wins the first match
   * about one time in three, on every difficulty and in an open of any size. The bigger ones need more, so
   * it can be true for one open and false for the next. It goes by today's shape: rest can bring it back.
   */
  readonly ready: boolean;
  /** Whether the pub league has a break: no night of it in this week and the three after it. */
  readonly pubRests: boolean;
  /** Whether the message `opens-ready` came this week, so that nobody asks about the opens twice. */
  readonly justTold: boolean;
  /**
   * Whether to ask the player about it now: the league rests, they have nothing to play until it is back
   * (`emptyBreak`), they haven't turned the opens down in this break, and no message has just asked them.
   */
  readonly asks: boolean;
}

/** No night of the pub league in the coming four weeks, and nothing entered or planned before the next. */
export interface EmptyBreak {
  /** The night the league is back with. */
  readonly back: EventPlan;
  /** The next open, when it and all others of the coming weeks cost more than there is. Null otherwise. */
  readonly tooDear: EventPreview | null;
}

export interface DueMatch {
  readonly event: EventPlan;
  readonly round: RoundPlan;
  readonly opponent: Person;
  /** Every win and loss against them, or null for a first meeting. */
  readonly meeting: Meeting | null;
  /** The match as it would be played at the career's size. */
  readonly setup: MatchSetup;
}

/** A career that can't do what was asked. */
export class CareerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CareerError";
  }
}

/** What `read` gives. What a save couldn't hold can't be done either, so it is a `CareerError`. */
export function allowed<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof RangeError || error instanceof SaveError) {
      throw new CareerError(error.message);
    }
    throw error;
  }
}

/** Whether a match at the board is worth keeping now: it has been won, or another leg has. */
export function hasNewLeg(career: Career, match: CareerMatch): boolean {
  return match.legs.length > (career.match?.snapshot.legs.length ?? 0);
}
