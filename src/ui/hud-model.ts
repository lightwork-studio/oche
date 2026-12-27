import type { Hit } from "../core/board/hit-test";
import { findCharacter } from "../core/content/cast";
import { GAME_CONTENT } from "../core/content/game";
import type { Rarity, Trait } from "../core/content/schema";
import { styleOf } from "../core/content/styles";
import { tierOf } from "../core/content/tiers";
import type { PlaySummary } from "../core/play/play";
import type { Risk } from "../core/run/choice";
import type { RunStats } from "../core/run/run";
import type { SetProgress } from "../core/run/sets";
import type { ShopBlock, ShopItem, ShopOfferView, ShopOwnedView, ShopView } from "../core/run/shop";
import type { CalloutTone } from "../render/juice";
import type { LostPicture } from "../render/lost-picture";
import { count } from "./count";
import {
  DAILY_NOT_SAVING,
  DAILY_NOTICES,
  dailyAsk,
  dailyEntry,
  dailyLockedAsk,
  dailyNotice,
  dailyRows,
  dailyUncounted,
  dayName,
  type HudDailyAsk,
  type HudDailyEntry,
  type HudDailyInput,
  pointsRows,
} from "./daily-model";
import { GAME_NAME } from "./game-name";
import type { HudLesson, HudLessonOffer, HudTip } from "./lesson-model";
import { nightLine, nightRules, scoreRows, spareNote } from "./night-model";
import {
  bookOf,
  earnedInRun,
  type HudBook,
  type HudEarned,
  type HudProgressInput,
  PROGRESS_NOT_SAVING,
  PROGRESS_NOTICES,
  type ProgressNoticeKind,
  toastsOf,
} from "./progress-model";
import { type HudStyles, type HudStylesInput, stylesOf } from "./style-model";

/**
 * What the HUD shows, worked out from the play summary as plain data. The HUD's DOM (`hud.ts`)
 * only draws this, so the rules for what is on screen are tested here without a browser, and the
 * test hook reads the same model the player sees.
 */
export interface HudModel {
  /** One row per player, in player order. */
  readonly players: readonly HudPlayer[];
  /**
   * The opponent beside the leg, or null while a screen or the result card is up, and against one
   * who isn't in the cast.
   */
  readonly opponent: HudOpponent | null;
  /** Whose visit is on show, for the banner over the board. Null once the leg is over. */
  readonly turn: HudTurn | null;
  readonly visit: HudVisit;
  /**
   * The checkout route for the player's own visit, as dart labels, or null. A run without hints never
   * has one.
   */
  readonly checkout: readonly string[] | null;
  /** The player's visit timer, or null when it isn't their visit. */
  readonly timer: HudTimer | null;
  /** The player's gold, points, hot streak and crowd, or null when no seat is human. */
  readonly economy: HudEconomy | null;
  /** The result card, once the leg is over. */
  readonly result: HudResult | null;
  /** Where the run is, over the board. Null outside a run. */
  readonly run: HudRunBar | null;
  /**
   * The biggest moment called out since the last darts were pulled out, or null. The notes on what the
   * hazards do make way for it until the visit is over.
   */
  readonly called: CalloutTone | null;
  /** The leg's hazards, each with how far it has built up. Empty without any. */
  readonly hazards: readonly HudHazard[];
  /** The rule twist of the leg at the oche, from the opponent card the player picked, or null. */
  readonly twist: HudTwist | null;
  /** The habit or the house rule of the opponent at the oche, and what it is doing, or null. */
  readonly quirk: HudQuirk | null;
  /**
   * A screen over the game that waits for the player: the title, the question before a new run
   * replaces the saved one, the shop between legs, the next leg's opponent cards, the boss who waits
   * at it, or the run's summary.
   */
  readonly screen: HudScreen | null;
  /** The pause menu, over everything else, while the game is paused. */
  readonly pause: HudPause | null;
  /** Whether the game stands still for the settings, opened at the oche: they lie over the dimmed board. */
  readonly held: boolean;
  /**
   * Whether the game can be paused now (Escape pauses it): in a run's leg, its shop, at its
   * opponent cards or a boss's announcement.
   */
  readonly pausable: boolean;
  /** A note on the run's save, or the profile's, the player should know about, until they dismiss it. */
  readonly notice: HudNotice | null;
  /** What the player just unlocked or achieved, while it shows. Empty while a screen is up. */
  readonly earned: readonly HudEarned[];
  /** What the lesson says, under the board, or null outside it (`lesson-model.ts`). */
  readonly lesson: HudLesson | null;
  /** A hint of the player's first runs, beside the board, or null. */
  readonly tip: HudTip | null;
}

/** Whose visit it is, and whose board they throw at. */
export interface HudTurn {
  readonly name: string;
  readonly you: boolean;
  /**
   * `Your board` or `House board` once the player's upgrades make the two differ, so it is clear
   * why the rings change with the turn. Null while everyone throws at the same board.
   */
  readonly board: string | null;
  /** In the leg's first visit: that it is the first throw, and why it is theirs. Null after it. */
  readonly first: string | null;
}

/**
 * Why the run's save needs a word with the player:
 * - `newer`: the save is from a newer version of the game. It is kept, and runs aren't saved.
 * - `unreadable`: neither the save nor its backup could be read, so there is no run to go on with.
 * - `backup`: the latest save couldn't be read, so the run went on from the one before it.
 * - `locked`: there is a save, but another program holds its file. The title keeps trying.
 *
 * The kinds that start with `progress-` say the same of the player's profile, and `settings-newer` of
 * their settings.
 */
export type HudNoticeKind =
  | "newer"
  | "unreadable"
  | "unreadable-lost"
  | "backup"
  | "locked"
  | "settings-newer"
  | ProgressNoticeKind;

export interface HudNotice {
  readonly kind: HudNoticeKind;
  readonly text: string;
}

/** A hazard of the leg, as the HUD lists it: its icon, its name and its level. */
export interface HudHazard {
  /** The hazard's ID, which picks its icon. */
  readonly id: string;
  readonly name: string;
  /** How far it has built up, from 0 (not yet) to `cap`. */
  readonly level: number;
  /** The level it builds up to in this leg. */
  readonly cap: number;
  /** Whether it acts yet: from level 1 on. */
  readonly active: boolean;
  /** How the level reads, for example `Level 2 of 3`, or `Building` at level 0. */
  readonly label: string;
  /** What it does, as the content says it. */
  readonly description: string;
  /**
   * Whether to spell the description out under the name: while the hazard is still building, which is
   * when the player meets it, and neither a result nor anything just earned needs the room.
   */
  readonly introduced: boolean;
}

/** A rule twist as the HUD and the cards show it. */
export interface HudTwist {
  /** Its content ID, which has its icon. */
  readonly id: string;
  readonly name: string;
  /** What it does this leg, for example `701 to start`. */
  readonly detail: string;
}

/** What somebody does their own way, as the cards say it. */
export interface HudHabit {
  /** Its content ID. */
  readonly id: string;
  /** Whether it is a boss's house rule, for everyone, rather than somebody's habit. */
  readonly rule: boolean;
  /** Whether it is a plain strength, which asks for no answer. */
  readonly strength: boolean;
  /** `Habit`, `Form` for a plain strength, or `House rule`. */
  readonly label: string;
  readonly name: string;
  readonly description: string;
  /** What to do about it: `Put a dart in the 13`. */
  readonly detail: string;
}

/** The same beside the leg. */
export interface HudQuirk extends HudHabit {
  /** What it is doing now, in short lines. */
  readonly status: readonly string[];
}

/** The opponent as a character of the cast (`core/content/cast.ts`). */
export interface HudOpponent {
  /** Their ID in the cast, which has their portrait. */
  readonly id: string;
  readonly name: string;
  /** Who they are: `The landlady`. */
  readonly role: string;
}

/** One of the two opponent cards, as the choice screen shows it. */
export interface HudCard {
  readonly risk: Risk;
  /** `Riskier` or `Gentler`. */
  readonly tag: string;
  /** The key that picks it: `1` for the riskier card, `2` for the safer. */
  readonly key: string;
  readonly opponent: string;
  /** Who the opponent is, or null for one who isn't in the cast. */
  readonly character: (HudOpponent & { readonly about: string }) | null;
  /** The opponent's stats as they read: `Average` `62`, `Checkout` `27%`. */
  readonly stats: readonly { readonly label: string; readonly value: string }[];
  /** Their habit, or null for somebody who just plays. */
  readonly habit: HudHabit | null;
  readonly twist: HudTwist & { readonly description: string };
  /** The reward as it reads: `+40 gold for the win`. */
  readonly reward: string;
}

/** Where the run is. */
export interface HudRunBar {
  /** The leg, for example `Leg 4 of 9`. */
  readonly leg: string;
  readonly venue: string;
  /** The night it is played on. */
  readonly night: string;
  /** The spare legs left and whether the hints are off: `2 spare legs · no hints`. Empty for neither. */
  readonly rules: string;
}

export type HudScreen =
  /** The title: continue the saved run when there is one, or start a new run. */
  | HudTitle
  /** Before a new run replaces the saved one, or can't be saved beside it: go ahead, or not. */
  | {
      readonly kind: "confirm";
      readonly title: string;
      readonly line: string;
    }
  /** Before another daily run takes the place of an unfinished one. */
  | HudDailyAsk
  /** The starting styles, to pick one for a new run. */
  | HudStyles
  /** The record book: the player's stats, unlocks and achievements. */
  | HudBook
  /** The shop, between a won leg and the next. */
  | HudShop
  /** The next leg's two opponent cards, to pick one before it starts. */
  | {
      readonly kind: "choice";
      readonly title: string;
      readonly line: string;
      /** Who throws first, and why. */
      readonly first: string;
      /** The riskier card first, then the safer. */
      readonly cards: readonly HudCard[];
    }
  /** A boss waits at the next leg: who they are and the rule they play by, before it starts. */
  | HudBoss
  /** The run is over. */
  | {
      readonly kind: "summary";
      readonly won: boolean;
      readonly title: string;
      readonly line: string;
      readonly rows: readonly { readonly label: string; readonly value: string }[];
      /** What a daily run no longer counts for, or null (`dailyUncounted`). */
      readonly uncounted: string | null;
      /** What the run unlocked and achieved, a row for each. Empty when it was neither. */
      readonly earned: readonly { readonly label: string; readonly value: string }[];
      /** The run's seed, to copy and play again, or null for a daily run, which has its day. */
      readonly seed: string | null;
      /** The button for another run: with the day it plays after a daily run, and null after any other. */
      readonly again: { readonly label: string; readonly day: string | null };
    }
  /** The lesson is through. */
  | { readonly kind: "lesson-end"; readonly title: string; readonly line: string };

/** A boss's announcement. */
export interface HudBoss {
  readonly kind: "boss";
  readonly title: string;
  readonly line: string;
  readonly first: string;
  readonly opponent: string;
  readonly character: HudCard["character"];
  readonly stats: HudCard["stats"];
  readonly rule: HudHabit;
  /** What beating them pays: `+50 gold for the win`. */
  readonly reward: string;
}

/** The title screen. */
export interface HudTitle {
  readonly kind: "title";
  readonly title: string;
  readonly line: string;
  /** Where the saved run stands, which Continue picks up, or null when there is none. */
  readonly resume: string | null;
  /** Says that the saved run doesn't count in the record book any more, or null when it does. */
  readonly uncounted: string | null;
  /** Why the runs started here won't be saved, or null when they will. */
  readonly note: string | null;
  /** The lesson's button, or null where there is no lesson. */
  readonly lesson: HudLessonOffer | null;
  /** The daily run's button, or null where there is none. */
  readonly daily: HudDailyEntry | null;
}

/**
 * Why runs aren't saved: the slot holds a newer version's save (`newer`) or one that can't be read
 * yet (`locked`), or there is no storage to save in, or it refuses to keep them (`storage`).
 */
export type HudUnsaved = "newer" | "locked" | "storage";

/** The pause menu. */
export interface HudPause {
  readonly title: string;
  /** Where the run stands. */
  readonly line: string;
  /** The run's seed, to copy and play again, or null for the lesson, which has none. */
  readonly seed: string | null;
  /** What a daily run no longer counts for, or null (`dailyUncounted`). */
  readonly uncounted: string | null;
  /** Why this run isn't saved, or null when it is. */
  readonly note: string | null;
  /** Why the player can't go on now, or null when they can. */
  readonly held: string | null;
  /** The button that leaves for the title. */
  readonly quit: string;
}

/**
 * What a shop button says: a word or two and a price, which the shop draws as a coin with the
 * number. `label` is all of it in words, for a screen reader.
 */
export interface HudPrice {
  readonly text: string;
  /** The gold, or null for a button without a price. */
  readonly gold: number | null;
  readonly label: string;
}

/** A set trait an upgrade belongs to. Its ID picks its icon (`trait-icons.ts`). */
export interface HudTrait {
  readonly id: Trait;
  readonly name: string;
}

/** How far the player is with the set of a trait, and what it gives. */
export interface HudSet extends HudTrait {
  /** How many of the player's upgrades belong to it. */
  readonly owned: number;
  /** How many the last bonus takes that the player has the slots for. */
  readonly full: number;
  /** The progress to that in words: `2 of 4`. */
  readonly label: string;
  /** Its bonuses, the smallest first, each with how many upgrades it takes. */
  readonly bonuses: readonly {
    readonly count: number;
    readonly text: string;
    readonly active: boolean;
    /** Whether the player has the slots for it. Without them the text says so instead. */
    readonly fits: boolean;
  }[];
}

/**
 * The shop: the gold, the counter, the staples, the player's upgrades, the sets and the buttons.
 * Every item that can be bought has a key, `1` and up, offers first.
 */
export interface HudShop {
  readonly kind: "shop";
  readonly title: string;
  /** Which leg comes next, where and against whom. */
  readonly line: string;
  /** What a shop is for, the first time the player is in one, or null. */
  readonly tip: string | null;
  /** Whether it is the lesson's shop, which can be skipped with the rest of it. */
  readonly lesson: boolean;
  readonly gold: number;
  /** The slots, for example `2 of 4 slots`. */
  readonly slots: string;
  /** The counter, in order, sold offers included. */
  readonly offers: readonly HudShopCard[];
  readonly staples: readonly HudShopCard[];
  /** The player's upgrades, slot by slot. */
  readonly owned: readonly HudOwned[];
  /** Slots still free. */
  readonly free: number;
  /** How many of a kind the bonuses in reach take: `own 2 or 4 of a kind`. */
  readonly setsHint: string;
  /** Every set trait, in the same order on every visit, whether the player has any of it or not. */
  readonly sets: readonly HudSet[];
  readonly reroll: HudPrice & { readonly enabled: boolean };
}

/** One thing for sale. */
export interface HudShopCard {
  /**
   * The item's number, `1` and up. The first nine are also the number keys that buy them
   * (`shop-panel.ts`).
   */
  readonly key: string;
  /** What buying it sends to the shop. */
  readonly item: ShopItem;
  /** Empty once sold. */
  readonly name: string;
  readonly rarity: Rarity | null;
  /** The rarity as it reads, `Rare`. */
  readonly rarityLabel: string;
  /** What it does, at the level that is for sale. */
  readonly description: string;
  /** The level for sale, `Level 2 of 3`, or null for an upgrade without levels. */
  readonly level: string | null;
  readonly traits: readonly HudTrait[];
  /**
   * `buy` when it can be bought, `gold` when the player can't pay, `slots` when every slot is
   * taken, `sold` once bought.
   */
  readonly state: "buy" | NonNullable<ShopBlock> | "sold";
  /** The button: the price, and what it buys or why it can't be bought. */
  readonly action: HudPrice;
}

/** The button that raises an upgrade in the dart case. It stays in its place when there is nothing to raise. */
export interface HudRaise extends HudPrice {
  /** Off when the player can't pay, and at the top level. */
  readonly enabled: boolean;
  /** What the next level is called and does, or null at the top one. */
  readonly next: { readonly level: string; readonly description: string } | null;
}

/** One of the player's upgrades, with its buttons. */
export interface HudOwned {
  readonly slot: number;
  readonly id: string;
  readonly name: string;
  readonly rarity: Rarity;
  readonly description: string;
  /** Its level, `Level 2 of 3`, or null for an upgrade without levels. */
  readonly level: string | null;
  readonly traits: readonly HudTrait[];
  /** The button for its next level, or null for an upgrade without levels. */
  readonly raise: HudRaise | null;
  /** The sell button, with the gold it gives back. */
  readonly sell: HudPrice;
  /** The sell button once it was pressed, which asks before it does it. */
  readonly sellSure: HudPrice;
}

/** The open shop, with the leg it comes before. */
export interface HudShopInput {
  readonly view: ShopView;
  /** The leg the shop comes before, from 0. */
  readonly leg: number;
  readonly venue: string;
  /** The leg's opponent, or null while the cards after the shop are still to pick from. */
  readonly opponent: string | null;
}

/** What the HUD needs to know about the run being played. */
export interface HudRunInput {
  readonly stats: RunStats;
  readonly seed: string;
  /** The leg at the oche, from 0. */
  readonly leg: number;
  /** The venue of the leg at the oche. */
  readonly venue: string;
  /** The opponent at the oche. */
  readonly opponent: string;
  /** All there is to say about them. */
  readonly foe: HudFoeInput;
  /** Whether the player throws first in the leg at the oche. */
  readonly starts: boolean;
  /** Whether nobody has finished a visit in it yet. */
  readonly opening: boolean;
  /** What the opponent's quirk is doing now. */
  readonly quirkNow: readonly string[];
  /** Where the twist stands in this visit, shown in place of its detail line while there is something to say. */
  readonly twistNow?: string | null;
  /** The ID of the style the run was started with. */
  readonly style: string;
  /** The starting styles while the player picks one for a new run, or null. */
  readonly styles: HudStylesInput | null;
  /** The screen on show, if any. */
  readonly screen: Exclude<HudScreen["kind"], "lesson-end" | "daily"> | null;
  /** Whether the game is paused, with the pause menu on show. */
  readonly paused: boolean;
  /** Whether the graphics card has lost the picture, which holds the pause. */
  readonly lostPicture?: LostPicture | null;
  /** Whether it stands still for the settings over it. */
  readonly held?: boolean;
  /** Whether the game can be paused now. */
  readonly pausable: boolean;
  /** Whether the save slot holds a run to continue. */
  readonly canContinue: boolean;
  /** Why runs aren't saved, or null while they are. */
  readonly unsaved: HudUnsaved | null;
  /** The notice on show, if any. */
  readonly notice: HudNoticeKind | null;
  /** The shop while it is open, whether or not it is on show yet. */
  readonly shop: HudShopInput | null;
  /** The twist of the leg at the oche, or null. */
  readonly twist: (HudTwist & { readonly description: string }) | null;
  /** The next leg's opponent cards while they wait for the player's pick, or null. */
  readonly choice: HudChoiceInput | null;
  /** The gold the card picked for the leg at the oche pays for a win, or null without a card. */
  readonly purse: number | null;
  /** The player's profile, or null or left out when the run doesn't count towards one. */
  readonly progress?: HudProgressInput | null;
  /** The daily run, at the oche or not, or null or left out where there is none. */
  readonly daily?: HudDailyInput | null;
}

/** The next leg's opponent cards, waiting for the player's pick. */
export interface HudChoiceInput {
  /** The leg the cards are for, from 0. */
  readonly leg: number;
  /** Its venue. */
  readonly venue: string;
  /** Whether the player throws first in it. */
  readonly starts: boolean;
  readonly riskier: HudCardInput;
  readonly safer: HudCardInput;
}

/** Somebody a leg is against. */
export interface HudFoeInput {
  /** The opponent's ID, which is their character's in the cast. */
  readonly id: string;
  readonly opponent: string;
  readonly average: number;
  /** From 0 to 1. */
  readonly checkoutRate: number;
  /** Their habit or house rule, or null. */
  readonly quirk: Omit<HudHabit, "label"> | null;
  readonly gold: number;
}

export interface HudCardInput extends HudFoeInput {
  readonly twist: HudTwist & { readonly description: string };
}

export interface HudPlayer {
  readonly name: string;
  readonly score: number;
  /** Legs won since play started, across rematches. Null in a run, which plays one leg against each opponent. */
  readonly legs: number | null;
  /** Whether it is this player's visit on show. */
  readonly active: boolean;
  /** Whether this is the person at the keyboard. */
  readonly you: boolean;
  /** Whether they threw first in a run's leg. */
  readonly first: boolean;
}

export interface HudVisit {
  /** Whose visit it is. */
  readonly name: string;
  /** Whether it is the visit of the person at the keyboard. */
  readonly you: boolean;
  /** One label per dart of the visit: the dart's bed, `…` in the air, or "" not thrown yet. */
  readonly slots: readonly string[];
  /** Points the stuck darts of the visit scored. */
  readonly total: number;
  /** Darts still in the hand. */
  readonly dartsLeft: number;
  /** How the visit ended, when it ended early, won the leg or lets the player throw again. */
  readonly status: "bust" | "checkout" | "time" | "again" | null;
}

export interface HudEconomy {
  readonly gold: number;
  readonly score: number;
  /** The hot streak: its level out of its cap, and its multiplier as it reads, `×1.50`. */
  readonly streak: { readonly level: number; readonly cap: number; readonly multiplier: string };
  /** The crowd: how full it is, from 0 to 1, and its multiplier as it reads, `×1.30`. */
  readonly crowd: { readonly fraction: number; readonly multiplier: string };
}

export interface HudTimer {
  /** Whole seconds left, rounded up, so it reads 0 only once the time is up. */
  readonly seconds: number;
  /** Share of the visit's time left, from 1 down to 0. */
  readonly fraction: number;
  /** True in the last `URGENT_MS` of the visit. */
  readonly urgent: boolean;
}

export interface HudResult {
  /** Whether the person at the keyboard won. */
  readonly won: boolean;
  readonly title: string;
  /** One sentence on how the leg was won. */
  readonly line: string;
  /** The legs won since play started, for example `2 – 1`, in player order. Null in a run (`HudPlayer.legs`). */
  readonly legs: string | null;
  /**
   * The label of the card's button: `Rematch` for a single leg. In a run, `Next leg` after a win,
   * `Play it again` after a loss that a spare leg covers, `Run over` after any other, and `Finish run`
   * after winning the last leg.
   */
  readonly action: string;
  /** What a lost leg cost the player, when a spare leg covers it, or null. */
  readonly spare: string | null;
  /** The gold the picked opponent card paid for the win, as it reads, or null. */
  readonly purse: string | null;
  readonly rows: readonly {
    readonly name: string;
    readonly darts: number;
    /** Points per three darts, to two decimals. */
    readonly average: string;
  }[];
}

/** The timer turns urgent in the visit's last five seconds. */
export const URGENT_MS = 5000;

/** How a dart reads on the HUD: T20, D16, 5, BULL, 25 or MISS. */
export function dartLabel(hit: Pick<Hit, "ring" | "segment" | "score">): string {
  switch (hit.ring) {
    case "miss":
      return "MISS";
    case "bull":
      return "BULL";
    case "outer-bull":
      return String(hit.score);
    case "treble":
      return `T${hit.segment}`;
    case "double":
      return `D${hit.segment}`;
    case "single":
      return String(hit.score);
  }
}

/** The HUD for `play` in `run`, with the biggest moment `called` out in the visit so far, if any. */
export function hudModel(
  play: PlaySummary,
  run: HudRunInput | null = null,
  called: CalloutTone | null = null,
): HudModel {
  const over = play.phase === "leg-over";
  const turnSeat = play.seats[play.turn];
  const yourTurn = turnSeat?.kind === "human";
  const earned = run?.progress == null || run.screen !== null ? [] : toastsOf(run.progress);
  const starter = (you: boolean): boolean => run !== null && run.starts === you;
  const players = play.scores.map((score, i) => ({
    name: play.seats[i]?.name ?? `Player ${i + 1}`,
    score,
    legs: run === null ? (play.legsWon[i] ?? 0) : null,
    active: !over && i === play.turn,
    you: play.seats[i]?.kind === "human",
    first: starter(play.seats[i]?.kind === "human"),
  }));
  const throwing = play.phase === "aiming" || play.phase === "flight";
  const away = play.result !== null || (run !== null && run.screen !== null);

  return {
    players,
    opponent: away ? null : opponentOf(play),
    turn:
      over || turnSeat === undefined
        ? null
        : {
            name: turnSeat.name,
            you: yourTurn,
            board: play.board === null ? null : BOARD_LABELS[play.board],
            first: run?.opening === true && starter(yourTurn) ? `First throw. ${FIRST_WHY}` : null,
          },
    visit: visitOf(play, turnSeat?.name ?? "", yourTurn),
    checkout:
      yourTurn && throwing && play.checkout !== null && run?.stats.terms.hints !== false
        ? play.checkout.map((d) => d.label)
        : null,
    timer:
      yourTurn && play.timer !== null && !over
        ? {
            seconds: Math.max(0, Math.ceil(play.timer.leftMs / 1000 - 1e-9)),
            fraction: play.timer.totalMs > 0 ? play.timer.leftMs / play.timer.totalMs : 0,
            urgent: play.timer.leftMs <= URGENT_MS,
          }
        : null,
    economy: play.economy === null ? null : economyOf(play.economy),
    result: play.result === null ? null : resultOf(play, play.result, run),
    run: run === null ? null : runBarOf(run),
    called,
    hazards: play.hazards.map((h) => ({
      id: h.id,
      name: h.name,
      level: h.level,
      cap: h.cap,
      active: h.level > 0,
      label: h.level > 0 ? `Level ${h.level} of ${h.cap}` : "Building",
      description: GAME_CONTENT.has(h.id) ? GAME_CONTENT.get(h.id).description : "",
      introduced:
        h.level === 0 && GAME_CONTENT.has(h.id) && earned.length === 0 && play.result === null,
    })),
    twist:
      run?.twist == null || run.screen !== null
        ? null
        : {
            id: run.twist.id,
            name: run.twist.name,
            detail: run.twistNow ?? run.twist.detail,
          },
    quirk:
      run === null || run.screen !== null || run.foe.quirk === null
        ? null
        : { ...habitOf(run.foe.quirk), status: run.quirkNow },
    screen: run === null ? null : screenOf(run),
    pause: run?.paused === true ? pauseOf(run, play) : null,
    held: run?.held === true,
    pausable: run?.pausable === true,
    notice: run === null ? null : noticeOf(run),
    earned,
    lesson: null,
    tip: null,
  };
}

/** The first opponent who is a character of the cast, or null. */
function opponentOf(play: PlaySummary): HudOpponent | null {
  for (const seat of play.seats) {
    const found = seat.kind === "ai" ? findCharacter(seat.id) : null;
    if (found !== null) return { id: found.id, name: seat.name, role: found.role };
  }
  return null;
}

/** What each notice about the run's save says. */
export const NOTICES: Readonly<Record<HudNoticeKind, string>> = {
  newer: `Your saved run is from a newer version of ${GAME_NAME}. It is kept as it is, and runs played here won't be saved.`,
  unreadable: "Your saved run couldn't be read. The damaged save is kept.",
  "unreadable-lost": `Your saved run couldn't be read. ${GAME_NAME} couldn't keep a copy of the damaged save, so the next run replaces it.`,
  backup: "Your last save couldn't be read, so the run goes on from the save before it.",
  locked: `Your saved run can't be read right now. Another program, such as a virus scanner, may be using it. ${GAME_NAME} keeps trying, and leaves the save as it is.`,
  "settings-newer": `Your settings are from a newer version of ${GAME_NAME}. They are kept as they are, and what you change here won't be saved.`,
  ...PROGRESS_NOTICES,
};

/** `locked` once a run plays, which the player chose to start without saving. */
const LOCKED_IN_RUN = `This run isn't being saved. Your saved run couldn't be read, so ${GAME_NAME} leaves it as it is, and tries again when you go back to the title.`;

function noticeOf(run: HudRunInput): HudNotice | null {
  const { screen } = run;
  // The title is where the player hears of the daily run's file too, after the other run's.
  const daily = screen === "title" ? (run.daily?.notice ?? null) : null;
  const own = run.notice !== null && !Object.hasOwn(PROGRESS_NOTICES, run.notice);
  const beforeRun = screen === "title" || screen === "confirm" || screen === "style";
  const { notice } = run;
  const about = daily !== null && !own ? daily : own && run.daily?.on === true ? notice : null;
  if (about !== null && Object.hasOwn(DAILY_NOTICES, about)) {
    const kind = about as keyof typeof DAILY_NOTICES;
    return { kind, text: dailyNotice(kind, !beforeRun, keepsScores(run)) };
  }
  if (notice === null) return null;
  return {
    kind: notice,
    text: notice === "locked" && !beforeRun ? LOCKED_IN_RUN : NOTICES[notice],
  };
}

/** Whether the record book, which the daily run's scores are in, is saved, and wasn't just lost. */
function keepsScores({ progress, notice }: HudRunInput): boolean {
  const lost = notice === "progress-unreadable" || notice === "progress-unreadable-lost";
  return (progress?.unsaved ?? null) === null && !lost;
}

function economyOf(e: NonNullable<PlaySummary["economy"]>): HudEconomy {
  return {
    gold: e.gold,
    score: e.score,
    streak: { level: e.streak.level, cap: e.streak.cap, multiplier: times(e.streak.multiplier) },
    crowd: {
      fraction: e.crowd.max > 0 ? e.crowd.level / e.crowd.max : 0,
      multiplier: times(e.crowd.multiplier),
    },
  };
}

/** A multiplier as it reads: `×1.25`. */
export function times(multiplier: number): string {
  return `×${multiplier.toFixed(2)}`;
}

/** Where the run is: the leg at the oche, or the leg whose cards are on show. */
function runBarOf(run: HudRunInput): HudRunBar {
  const next = run.screen === "choice" ? run.choice : null;
  const leg = next?.leg ?? run.leg;
  return {
    leg: `Leg ${leg + 1} of ${run.stats.legs}`,
    venue: next?.venue ?? run.venue,
    // Every daily run is on the same night, so that it is one says more.
    night: run.daily?.run == null ? tierOf(run.stats.terms.tier).name : "Daily run",
    rules: nightRules(run.stats),
  };
}

const RISK_TAGS: Readonly<Record<Risk, string>> = { riskier: "Riskier", safer: "Gentler" };

/** The digit key that picks each card, on the top row or the keypad. The HUD listens for them. */
export const RISK_KEYS: Readonly<Record<Risk, string>> = { riskier: "1", safer: "2" };

function cardOf(risk: Risk, card: HudCardInput): HudCard {
  return {
    risk,
    tag: RISK_TAGS[risk],
    key: RISK_KEYS[risk],
    ...foeOf(card),
    habit: card.quirk === null ? null : habitOf(card.quirk),
    twist: { ...card.twist },
  };
}

/** What a card and a boss's announcement both say of somebody. */
function foeOf(foe: HudFoeInput): Pick<HudCard, "opponent" | "character" | "stats" | "reward"> {
  const found = findCharacter(foe.id);
  return {
    opponent: foe.opponent,
    character:
      found === null
        ? null
        : { id: found.id, name: foe.opponent, role: found.role, about: found.about },
    stats: [
      { label: "Average", value: foe.average.toFixed(0) },
      { label: "Checkout", value: `${(foe.checkoutRate * 100).toFixed(0)}%` },
    ],
    reward: `+${count(foe.gold)} gold for the win`,
  };
}

function habitOf(quirk: NonNullable<HudFoeInput["quirk"]>): HudHabit {
  const label = quirk.rule ? "House rule" : quirk.strength ? "Form" : "Habit";
  return { ...quirk, label };
}

/** Why whoever throws first does. */
const FIRST_WHY = "It changes hands every leg.";

/** Who throws first in a leg, and why. `them` is the opponent's name, or null while still open. */
export function firstThrow(you: boolean, them: string | null): string {
  return `${you ? "You have" : `${them ?? "Your opponent"} has`} the first throw. ${FIRST_WHY}`;
}

/**
 * Where the run stands: the leg at the oche, the shop before the next, or the next leg's cards
 * still to pick from.
 */
function whereOf(run: HudRunInput): string {
  const { legs } = run.stats;
  if (run.shop !== null) {
    return `In the shop, before leg ${run.shop.leg + 1} of ${legs} at ${run.shop.venue}.`;
  }
  if (run.choice !== null) {
    return `Leg ${run.choice.leg + 1} of ${legs} at ${run.choice.venue}, your opponent still to choose.`;
  }
  return `Leg ${run.leg + 1} of ${legs} at ${run.venue}, against ${run.opponent}.`;
}

/**
 * The leg just played, while its result card is up, or null. The run is at its shop or in the next leg by
 * then, but the player isn't yet.
 */
function playedOf(run: HudRunInput, { result, seats }: PlaySummary): string | null {
  if (run.screen !== null || result === null) return null;
  const verb = seats[result.winner]?.kind === "human" ? "won" : "lost";
  return `You ${verb} leg ${run.leg + 1} of ${run.stats.legs} at ${run.venue}, against ${run.opponent}.`;
}

/** What the title and the pause menu say while runs aren't saved, by why. */
const NOT_SAVING: Readonly<Record<HudUnsaved, string>> = {
  newer: `Your save is from a newer version of ${GAME_NAME}, so it is kept as it is and runs played here aren't saved.`,
  locked:
    "Your saved run can't be read right now, so it is kept as it is and runs played here aren't saved.",
  storage: `${GAME_NAME} can't write its saves here, so the runs you play aren't kept.`,
};

/** Why the run isn't saved or, when it is, why what it earns isn't. Null when both are. */
function notSaving({ unsaved, progress, daily, screen }: HudRunInput): string | null {
  if (unsaved !== null) return (daily?.on === true ? DAILY_NOT_SAVING : NOT_SAVING)[unsaved];
  const other = screen === "title" ? (daily?.unsaved ?? null) : null;
  if (other !== null) return DAILY_NOT_SAVING[other];
  const why = progress?.unsaved ?? null;
  return why === null ? null : PROGRESS_NOT_SAVING[why];
}

function pauseOf(run: HudRunInput, play: PlaySummary): HudPause {
  const daily = run.daily ?? null;
  const where = playedOf(run, play) ?? whereOf(run);
  return {
    title: "Paused",
    line:
      daily?.run == null
        ? where
        : `The daily run of ${dayName(daily.run.day, daily.day)}. ${where}`,
    // Typed in, a daily run's seed starts an ordinary run, which isn't the same for everybody.
    seed: daily?.run == null ? run.seed : null,
    uncounted: dailyUncounted(daily?.run ?? null, keepsScores(run)),
    note: notSaving(run),
    held: heldBy(run.lostPicture ?? null, notSaving(run) === null),
    quit: "Quit to menu",
  };
}

/** What the pause menu and the title say while there is no picture. `saved` says whether there is a saved run. */
export function heldBy(lost: LostPicture | null, saved: boolean): string | null {
  if (lost === null) return null;
  if (lost === "gone") return "The picture is gone for a moment. You can go on once it is back.";
  return `The picture is still gone. Reload the page to get it back.${saved ? " Your run is saved." : ""}`;
}

function screenOf(run: HudRunInput): HudScreen | null {
  const { stats } = run;
  switch (run.screen) {
    case null:
      return null;
    case "title":
      return {
        kind: "title",
        title: GAME_NAME,
        line: "A darts run up the pub ladder, one leg of 501 at a time.",
        resume: run.canContinue ? whereOf(run) : null,
        uncounted:
          run.canContinue && run.progress?.counts === false
            ? "This run no longer counts in your record book."
            : null,
        // Without a picture the title stands on nothing, which matters more just then.
        note:
          heldBy(run.lostPicture ?? null, run.canContinue && notSaving(run) === null) ??
          notSaving(run),
        lesson: null,
        daily: run.daily == null ? null : dailyEntry(run.daily, run.canContinue),
      };
    case "style":
      return run.styles === null ? null : stylesOf(run.styles);
    case "book":
      return run.progress == null ? null : bookOf(run.progress, run.daily ?? null);
    case "confirm":
      if (run.unsaved === "locked") {
        return {
          kind: "confirm",
          title: "Play without saving?",
          line:
            run.daily?.on === true
              ? dailyLockedAsk(keepsScores(run))
              : "Your saved run can't be read right now. It is kept as it is, and a new run won't be saved.",
        };
      }
      if (run.daily?.on === true) return dailyAsk(run.daily, whereOf(run), keepsScores(run));
      return {
        kind: "confirm",
        title: "Start a new run?",
        line: `It replaces your saved run: ${lowerFirst(whereOf(run))}`,
      };
    case "shop":
      return run.shop === null ? null : shopOf(run.shop, stats.legs);
    case "choice": {
      const choice = run.choice;
      if (choice === null) return null;
      return {
        kind: "choice",
        title: "Who's up next?",
        line: `Leg ${choice.leg + 1} of ${stats.legs} at ${choice.venue}. Take your pick.`,
        first: firstThrow(choice.starts, null),
        cards: [cardOf("riskier", choice.riskier), cardOf("safer", choice.safer)],
      };
    }
    case "boss": {
      const { foe } = run;
      if (foe.quirk === null) return null;
      const last = run.leg === stats.legs - 1;
      return {
        kind: "boss",
        title: `${foe.opponent} is waiting`,
        line: `${last ? "The last leg" : `Leg ${run.leg + 1} of ${stats.legs}`}, and the boss of ${run.venue}.`,
        first: firstThrow(run.starts, foe.opponent),
        ...foeOf(foe),
        rule: habitOf(foe.quirk),
      };
    }
    case "summary": {
      const won = stats.status === "won";
      const daily = run.daily ?? null;
      const played = daily?.run ?? null;
      return {
        kind: "summary",
        won,
        title: won ? "Run won" : "Run over",
        line:
          (daily === null || played === null
            ? ""
            : `The daily run of ${dayName(played.day, daily.day)}. `) +
          (won
            ? `You beat all ${stats.legs} opponents.`
            : `Knocked out on leg ${stats.legsPlayed} of ${stats.legs}, at ${stats.venue.name}.`),
        rows: [
          { label: "Style", value: styleOf(run.style).name },
          // Every daily run is on the same night, and its own rows need the room.
          ...(played === null ? [{ label: "Night", value: nightLine(stats) }] : []),
          { label: "Legs won", value: `${stats.legsWon} of ${stats.legs}` },
          {
            label: "Venue reached",
            value: `${stats.venue.name} (${stats.venue.index + 1} of ${stats.venues})`,
          },
          { label: "Darts", value: count(stats.darts) },
          { label: "Average", value: stats.average.toFixed(2) },
          { label: "Best visit", value: count(stats.bestVisit) },
          {
            label: "Checkouts",
            value:
              stats.bestCheckout === null
                ? count(stats.checkouts)
                : `${count(stats.checkouts)} (best ${count(stats.bestCheckout)})`,
          },
          { label: "Gold", value: count(stats.gold) },
          ...(played?.score == null
            ? scoreRows(stats)
            : pointsRows(scoreRows(stats), played.score)),
          ...(daily === null ? [] : dailyRows(daily)),
        ],
        uncounted: dailyUncounted(played, keepsScores(run)),
        earned: run.progress == null ? [] : earnedInRun(run.progress),
        seed: played === null ? run.seed : null,
        again:
          daily === null || played === null
            ? { label: "New run", day: null }
            : {
                label:
                  played.day === daily.day
                    ? "Try again"
                    : `Play ${dayName(daily.day, daily.day)}'s`,
                day: daily.day,
              },
      };
    }
  }
}

export function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

const BOARD_LABELS = { own: "Your board", house: "House board" } as const;

const RARITY_LABELS: Readonly<Record<Rarity, string>> = {
  common: "Common",
  uncommon: "Uncommon",
  rare: "Rare",
  legendary: "Legendary",
};

/** `Level 2 of 3`, or null for an upgrade that has only one. */
function levelLabel(level: number, maxLevel: number): string | null {
  return maxLevel > 1 ? `Level ${level} of ${maxLevel}` : null;
}

/** The button for the next level of an upgrade in the case. */
function raiseOf({ name, maxLevel, raise }: ShopOwnedView): HudRaise | null {
  if (maxLevel === 1) return null;
  if (raise === null) {
    const label = `${name} is at its top level`;
    return { text: "Top level", gold: null, label, enabled: false, next: null };
  }
  const { level, price: gold, description } = raise;
  const costs = `${count(gold)} gold`;
  const next = { level: levelLabel(level, maxLevel) ?? "", description };
  return raise.blocked === null
    ? {
        text: "Raise",
        gold,
        label: `Raise ${name} to level ${level} for ${costs}`,
        enabled: true,
        next,
      }
    : {
        text: "Too dear",
        gold,
        label: `Raising ${name} to level ${level} costs ${costs}, which is too dear`,
        enabled: false,
        next,
      };
}

/**
 * The button of an offer or a staple. An offer above level 1 raises the upgrade the player has: a counter saved
 * before upgrades were raised in the case can have one.
 */
function buyAction(offer: ShopOfferView): HudPrice {
  const { name, level, price: gold } = offer;
  const costs = `${count(gold)} gold`;
  switch (offer.blocked) {
    case "gold":
      return { text: "Too dear", gold, label: `${name} costs ${costs}, which is too dear` };
    case "slots":
      return {
        text: "Slots full",
        gold,
        label: `${name} costs ${costs}, but your slots are full`,
      };
    case null:
      return level > 1
        ? { text: "Raise for", gold, label: `Raise ${name} to level ${level} for ${costs}` }
        : { text: "Yours for", gold, label: `Buy ${name} for ${costs}` };
  }
}

/** The counts of the bonuses of `sets` that the player has the slots for, or else the lowest one. */
function countsInReach(sets: readonly SetProgress[]): number[] {
  const bonuses = sets.flatMap((s) => s.bonuses);
  const reach = bonuses.filter((b) => b.fits).map((b) => b.count);
  if (reach.length === 0) return [Math.min(...bonuses.map((b) => b.count))];
  return [...new Set(reach)].sort((a, b) => a - b);
}

function setOf(set: SetProgress, slots: number): HudSet {
  const full = Math.max(...countsInReach([set]));
  return {
    id: set.trait,
    name: set.name,
    owned: set.owned,
    full,
    label: `${Math.min(set.owned, full)} of ${full}`,
    bonuses: set.bonuses.map(({ count, description, active, fits }) => ({
      count,
      text: fits ? description : `Out of reach: you have ${slots} slots`,
      active,
      fits,
    })),
  };
}

export function shopOf(shop: HudShopInput, legs: number): HudShop {
  const { view } = shop;
  let keys = 0;
  const card = (offer: ShopOfferView | null, item: ShopItem): HudShopCard => {
    const key = String(++keys);
    if (offer === null) {
      return {
        key,
        item,
        name: "",
        rarity: null,
        rarityLabel: "",
        description: "",
        level: null,
        traits: [],
        state: "sold",
        action: { text: "Sold", gold: null, label: "Sold" },
      };
    }
    return {
      key,
      item,
      name: offer.name,
      rarity: offer.rarity,
      rarityLabel: RARITY_LABELS[offer.rarity],
      description: offer.description,
      level: levelLabel(offer.level, offer.maxLevel),
      traits: offer.traits,
      state: offer.blocked ?? "buy",
      action: buyAction(offer),
    };
  };
  return {
    kind: "shop",
    title: "Shop",
    line:
      shop.opponent === null
        ? `Before leg ${shop.leg + 1} of ${legs} at ${shop.venue}, your opponent still to choose.`
        : `Before leg ${shop.leg + 1} of ${legs} at ${shop.venue}, against ${shop.opponent}.`,
    tip: null,
    lesson: false,
    gold: view.gold,
    slots: `${view.slots.used} of ${view.slots.total} slots`,
    offers: view.offers.map((o, i) => card(o, { offer: i })),
    staples: view.staples.map((s) => card(s, { staple: s.id })),
    owned: view.owned.map((o, slot) => ({
      slot,
      id: o.id,
      name: o.name,
      rarity: o.rarity,
      description: o.description,
      level: levelLabel(o.level, o.maxLevel),
      traits: o.traits,
      raise: raiseOf(o),
      sell: { text: "Pawn", gold: o.refund, label: `Pawn ${o.name} for ${count(o.refund)} gold` },
      sellSure: {
        text: "Sure?",
        gold: o.refund,
        label: `Press again to pawn ${o.name} for ${count(o.refund)} gold`,
      },
    })),
    free: Math.max(0, view.slots.total - view.slots.used),
    setsHint: `own ${countsInReach(view.sets).join(" or ")} of a kind`,
    sets: view.sets.map((set) => setOf(set, view.slots.total)),
    reroll:
      view.reroll.blocked === "rerolls"
        ? { text: "No more rerolls", gold: null, label: "No more rerolls", enabled: false }
        : {
            text: "Reroll",
            gold: view.reroll.cost,
            label: `Reroll the counter for ${count(view.reroll.cost)} gold`,
            enabled: view.reroll.blocked === null,
          },
  };
}

/** The result card's button in a run, after the leg the run has just recorded. */
function runAction(run: HudRunInput, won: boolean): string {
  switch (run.stats.status) {
    case "playing":
      return won ? "Next leg" : "Play it again";
    case "won":
      return "Finish run";
    case "lost":
      return "Run over";
  }
}

function visitOf(play: PlaySummary, name: string, you: boolean): HudVisit {
  const stuck = play.darts.filter((d) => d.stuck);
  // Until it sticks, the match hasn't counted the dart in the air. Once the visit is over, the
  // match already shows the next visit, so the slots are the darts in the board.
  const throwing = play.phase === "aiming" || play.phase === "flight";
  const slotCount = throwing ? stuck.length + play.dartsLeft : play.darts.length;
  const slots = Array.from({ length: slotCount }, (_, i) => {
    const dart = play.darts[i];
    if (dart === undefined) return "";
    return dart.stuck ? dartLabel(dart) : "…";
  });
  const last = stuck[stuck.length - 1];
  const status =
    last?.outcome === "bust"
      ? "bust"
      : last?.outcome === "checkout"
        ? "checkout"
        : last?.timedOut
          ? "time"
          : null;
  // A big visit under a twist that lets the player stay at the oche: the next one is theirs too.
  // Alone at the oche every visit is, and says nothing.
  const again =
    status === null &&
    play.phase === "visit-over" &&
    play.seats.length > 1 &&
    play.player === play.turn;
  return {
    name,
    you,
    slots,
    total: status === "bust" ? 0 : stuck.reduce((sum, d) => sum + d.score, 0),
    dartsLeft: throwing ? slotCount - play.darts.length : 0,
    status: again ? "again" : status,
  };
}

function resultOf(
  play: PlaySummary,
  result: NonNullable<PlaySummary["result"]>,
  run: HudRunInput | null,
): HudResult {
  const winner = play.seats[result.winner];
  const name = winner?.name ?? `Player ${result.winner + 1}`;
  const won = winner?.kind === "human";
  const stats = result.stats[result.winner];
  const from = stats?.checkout == null ? "" : ` ${stats.checkout}`;
  return {
    won,
    title: !won ? "Leg lost" : run?.foe.quirk?.rule === true ? `${run.opponent} beaten` : "Leg won",
    line: `${won ? "You" : name} checked out${from} in ${stats?.darts ?? 0} darts.`,
    legs: run === null ? play.legsWon.join(" – ") : null,
    action: run === null ? "Rematch" : runAction(run, won),
    spare: !won && run?.stats.status === "playing" ? spareNote(run.stats.spares) : null,
    purse:
      won && run !== null && run.purse !== null ? `+${count(run.purse)} gold for the win` : null,
    rows: result.stats.map((s, i) => ({
      name: play.seats[i]?.name ?? `Player ${i + 1}`,
      darts: s.darts,
      average: s.average.toFixed(2),
    })),
  };
}
