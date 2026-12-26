import { GAME_CONTENT } from "../core/content/game";
import { type Ladder, PLACEHOLDER_LADDER, venueOf } from "../core/content/ladder";
import { SHOP } from "../core/content/shop";
import { STYLES } from "../core/content/styles";
import { hasTier } from "../core/content/tiers";
import { currentLeg, currentPlayer } from "../core/match/match";
import { lastStyle, lastTier, openStyles } from "../core/meta/unlocks";
import { DEFAULT_PLAY_TIMING } from "../core/play/play";
import type { DealtOpponent, OpponentCard, Risk } from "../core/run/choice";
import type { dailyRun } from "../core/run/daily";
import {
  awaitsChoice,
  opponentOf,
  PLAYER,
  plainId,
  quirkInfo,
  type RunState,
  runStats,
  starterOf,
} from "../core/run/run";
import { parseSeedInput } from "../core/run/seed";
import { type RunSession, startRunSession } from "../core/run/session";
import { shopView } from "../core/run/shop";
import { desktopBridge } from "../platform/desktop";
import { onLeave } from "../platform/leaving";
import { createPatience, type Patience } from "../platform/patience";
import { createProfileKeeper, type ProfileKeeper } from "../platform/profile-save";
import { dailySaveSlot, runSaveSlot, saveRun } from "../platform/run-save";
import type { LoadResult, SaveResult, SaveStorage } from "../platform/save-slot";
import {
  type Haste,
  pageStorage,
  SAVE_WAIT_MS,
  sharedHaste,
  waitBudget,
} from "../platform/storage";
import type { CareerTile } from "../ui/career/title-entry";
import type {
  HudCardInput,
  HudChoiceInput,
  HudFoeInput,
  HudNoticeKind,
  HudUnsaved,
} from "../ui/hud-model";
import { createDailyGame } from "./daily-game";
import { createEarnedQueue } from "./earned";
import { withGuide } from "./guide";
import { watchPicture } from "./lost-picture";
import { type SettingsTold, withSettingsNotice } from "./settings-notice";
import { type SummarySettings, seenSummaries } from "./summaries";
import { type OcheGame, ocheScene } from "./throw-scene";
import { venueIdOf } from "./venues";
import type { RunView, SceneFactory } from "./view";

export interface RunSceneOptions {
  /** Goes to the career from the title. The title only has the way there when it is given. */
  readonly onCareer?: () => void;
  /** What the way there says of the career, and its code where that is loaded on demand. */
  readonly careerTile?: CareerTile;
  /**
   * How many of the game's seeds for new runs the page has used, for a title that is made more than once in
   * a page: it goes on from there, and doesn't deal the same run again.
   */
  readonly seeds?: SeedsUsed;
  /** Whether the page has said that the settings are a newer game's, for such a title as well. */
  readonly settingsTold?: SettingsTold;
  /** The ladder the run climbs. The placeholder ladder by default. */
  readonly ladder?: Ladder;
  /**
   * Where the run is saved: the page's storage by default (`pageStorage`), or null to keep
   * nothing.
   */
  readonly storage?: SaveStorage | null;
  /**
   * The page, whose hiding saves the run at once, and whose losing the focus or the picture pauses
   * it. `createRunScene` gives it the window. Null, the default for `createRunGame`, listens to
   * nothing.
   */
  readonly page?: RunPage | null;
  /**
   * Where the page opens:
   * - `title`, the default: the title screen.
   * - `play`: past the title, straight into the saved run where it was (its leg, its shop, its
   *   opponent cards or its summary), or into a new run on the page's seed when there is none to
   *   go on with. Scenarios and tests use it to skip the title.
   * - `paused`: as `play`, with the game paused, for the pause menu's scenario.
   * - `book`: the record book, opened from the title, for its scenario.
   * - `style`: the starting styles, opened from the title, for their scenario.
   */
  readonly start?: RunStart;
  /**
   * Whether the run counts towards the player's profile, saved in the same storage: true by default.
   * Without one everything is unlocked, and nothing is counted or earned, for scenarios.
   */
  readonly profile?: boolean;
  /**
   * Whether the title offers the lesson and a player's first run has its hints (`guide.ts`). By default the
   * game does, and a scenario that opens somewhere of its own (`start`) doesn't.
   */
  readonly guide?: boolean;
  /**
   * The settings, which keep the finished runs the player has seen the summary of (`summaries.ts`).
   * `createRunScene` gives it the page's. Without them only the page remembers.
   */
  readonly settings?: SummarySettings | null;
  /** The player's clock, which says what day it is for the daily run. The computer's by default. */
  readonly now?: () => Date;
}

/** `daily` is past the title in the daily run of its slot (`daily-game.ts`). */
export type RunStart = "title" | "play" | "paused" | "book" | "style" | "daily";

/** Counts on as new runs take their seeds. */
export interface SeedsUsed {
  used: number;
}

/** The page the run is played in, as far as saving and pausing need it. */
export interface RunPage {
  /**
   * Where the page's `visibilitychange`, `pagehide` and `blur` events arrive, and its canvas's
   * `webglcontextlost` on the way down: the window.
   */
  readonly events: EventTarget;
  /** Whether the page is hidden now. */
  hidden(): boolean;
  /** Whether the player can load the page again: true by default. In the desktop game they can't. */
  readonly reloads?: boolean;
}

/** How often the run is saved while the player aims, in milliseconds of play. */
export const AIMING_SAVE_MS = 1000;

/**
 * How long after a save failed it is tried again, in milliseconds. Another program, such as a
 * virus scanner, mostly holds a file for a moment only, so the first `SAVE_RETRIES` tries come
 * soon. After those it is tried every `AIMING_SAVE_MS`.
 */
export const SAVE_RETRY_MS = 100;
export const SAVE_RETRIES = 4;

/** How often the title tries again to read a saved run that is there but can't be read yet. */
export const LOCKED_RETRY_MS = 1000;

/**
 * How long a screen ignores its buttons and keys once it is on show, in milliseconds of the
 * screen's time: the second click of a double click, or a key pressed twice, meant for the button
 * that brought the screen up doesn't act on it. It covers the question before a new run (its
 * "Start new run" sits where New run was), the starting styles, the shop, the opponent cards, a new
 * run on the summary, the way out of a summary the player didn't ask for, and the daily run on the title
 * (`daily-game.ts`), and it starts again when the
 * game resumes from a pause over one of them.
 * The scene does the same for the button on a leg's result (`throw-scene.ts`).
 */
export const SCREEN_GUARD_MS = 300;

/**
 * How long the opponent cards ignore a pick once they are on show: a key or click meant for the
 * shop before them, a buy (1 to 5) or Continue (Enter) pressed twice, doesn't pick a card.
 */
export const CHOICE_GUARD_MS = SCREEN_GUARD_MS;

/**
 * Whether a save waits for a file another program holds: `never`, for a leg in play, `sometimes`,
 * as `createPatience` says, or always, up to a number of milliseconds, for the last chance to save.
 */
type SaveWait = "never" | "sometimes" | number;
/** How a save waits that has `haste` left of what it shares with others, or nothing it shares. */
const waitOf = (haste: Haste | undefined): SaveWait =>
  haste === "quick" ? "never" : (haste ?? "sometimes");

/**
 * What the game's saved runs share. The daily run has a slot of its own beside the other run's
 * (`run-save.ts`), and a game each plays them (`daily-game.ts`), for one player with one profile.
 */
export interface SharedProgress {
  readonly storage: SaveStorage | null;
  readonly patience: Patience;
  readonly keeper: ProfileKeeper | null;
  /** The saved runs, each as its game has it. A game adds its own. */
  readonly runs: SavedRun[];
  /** The run on show behind the title, for the game that has none of its own to show. */
  preview: RunSession | null;
}

/** A saved run, as far as the other one's game needs it. */
export interface SavedRun {
  /** The player's run, or null for none: what is only on show isn't theirs. */
  readonly run: RunState | null;
  /** Whether the title can go on with it. */
  readonly canContinue: boolean;
  /**
   * Whether its file may still hold a run with a stand-in number. The profile can't be saved then: it counts
   * the run under its own number, and would count it again when the file is loaded.
   */
  readonly unnumbered: boolean;
  /** Gives it its own number, if the profile can say it by now, and stores it with that. */
  settle(haste: Haste | undefined): void;
  /** Tries again what failed, while the other run is the one on show. */
  standBy(dtMs: number): void;
  /** Lets go of what it was about to show as earned, after a reset. */
  forget(): void;
  /** At the title: shows the summary of a run that is over, if the player hasn't seen it yet. */
  showMissed(): void;
  /** Why it isn't saved, and what to tell the player about its file. */
  readonly unsaved: HudUnsaved | null;
  readonly notice: HudNoticeKind | null;
  /** How its file was found. */
  readonly loaded: LoadResult<RunSession>["status"];
}

/** How a new daily run starts: on the day that was on the button, or in the question before it. */
export type DailyStart = () => ReturnType<typeof dailyRun>;

export function shareProgress(options: RunSceneOptions = {}): SharedProgress {
  const storage = options.storage === undefined ? pageStorage(window).saves : options.storage;
  const patience = createPatience();
  const runs: SavedRun[] = [];
  const allNumbered = (): boolean => runs.every((r) => !r.unnumbered);
  const keeper =
    options.profile === false
      ? null
      : createProfileKeeper(storage, GAME_CONTENT, patience, allNumbered);
  return { storage, patience, keeper, runs, preview: null };
}

/** The game a run scene plays, with what the page needs to save it at once. */
export interface RunGame extends OcheGame {
  /** The screen that waits for the player, or null while the leg is on. */
  readonly screen: RunView["screen"];
  /** Whether the game stands still only until the settings over it close, with no pause menu. */
  readonly held: boolean;
  /** Saves the run, and the profile, now if they moved on since the last save. */
  flush(): void;
  /**
   * The title is about to go away with the game: the last chance to save what couldn't be. `leftMs` says how
   * long that may still wait. The daily game's (`daily-game.ts`) saves the profile, too.
   */
  leave(leftMs: () => number): void;
}

/**
 * The game: a title screen, then a run up the ladder, one leg after another at the oche, saved as
 * it goes.
 *
 * - **The title.** The page opens on the title screen, over the board. It loads the saved run
 *   (`runSaveSlot`) first. **Continue** shows only when the slot holds a run still being played,
 *   and picks it up where it was: in its leg, its shop or at its opponent cards. **New run** starts
 *   a run on the seed the player typed in (`parseSeedInput`), or on a seed of the game's when they
 *   typed none: the page's seed first, then numbered ones after it. A seed that isn't valid starts
 *   nothing. When the slot holds a run that could be continued, New run asks first, and only
 *   replaces it once the player says so; going back keeps it. It looks at the file again for that, since
 *   the game may be open in another tab, and so does Continue, which goes on from what the file holds.
 *   For `SCREEN_GUARD_MS` after the question comes up, its answer is ignored, so a double click on New
 *   run doesn't also answer it.
 * - **The starting style.** Every new run begins with the player's pick of a style
 *   (`core/content/styles.ts`), after that question if there is one. The style of their last run is
 *   the first offered, so one more press starts the run. One they haven't unlocked can't be picked.
 *   The same screen sets the night (`core/content/tiers.ts`) and the hints, as the last run had
 *   them until the player changes them.
 *   Nothing is replaced before the pick, and going back returns to where New run was pressed. For
 *   `SCREEN_GUARD_MS` after the styles come up a pick is ignored.
 * - **Saves it can't use.** A save that can't be read is set aside by the slot. A save from a
 *   newer version is left alone: the slot turns read-only, the title says so, and runs started
 *   from it aren't saved, so nothing writes over the newer save. When the latest save couldn't be
 *   read, or the save is from a newer version, a notice tells the player until they dismiss it.
 *   So does a newer version writing the save while the run plays, which stops the saving.
 * - **A save it can't read yet**, because another program holds the file. The title says so and
 *   tries again every `LOCKED_RETRY_MS`, and offers the run once it is read. Until then nothing is
 *   written over it: New run asks first, on the title and on the summary, and the run it starts
 *   isn't saved, which a notice says.
 * - **Play.** Each leg plays as in the throw scene. When it ends, the result card's button reads
 *   "Next leg" after a win, "Play it again" after a loss that a spare leg covers, which starts the same
 *   leg over without a shop, and "Run over" after any other loss (or "Finish run" after the last leg),
 *   which shows the run's summary, with its seed. From the summary the player starts a new run on a new
 *   seed, or goes back to the title.
 * - **The summary comes up once,** however the player leaves the last result: quitting from there leads to it,
 *   and when the game was closed instead, the next title gives way to it (`summaries.ts`). It counts as seen
 *   after `SCREEN_GUARD_MS`. Until then its buttons do nothing, so a press meant for the result doesn't take it
 *   away. Leaving it saves the run only if that failed before.
 * - **The shop.** "Next leg" opens the shop (`core/run/shop.ts`) first. The player buys, sells
 *   and rerolls there, and its Continue button starts the next leg. For `SCREEN_GUARD_MS` after
 *   it comes up, it ignores its buttons, so a press meant for the button before doesn't buy.
 * - **Opponent choice.** When the next leg offers a choice, the shop's Continue button shows its
 *   two opponent cards, and the leg starts once the player picks one, by mouse or keyboard. For
 *   `CHOICE_GUARD_MS` after the cards come up a pick is ignored, so a press meant for the shop
 *   doesn't pick.
 * - **Bosses.** A leg with a boss offers no choice. The shop's Continue button shows who waits, with
 *   their house rule, over the leg, which starts once the player steps up (`stepUp`). The screen
 *   ignores its button at first, as the others do, and comes back on a reload until the leg has
 *   started.
 * - **Pause.** In a run, in its leg, its shop, at its opponent cards or a boss's screen, the player
 *   can pause, and the game pauses by itself when the page loses the focus or is hidden, or when
 *   the graphics card loses the picture, so the turn's timer doesn't run on behind a frozen one. It stays
 *   paused until the picture is back (`lost-picture.ts`), and a run started without one pauses at once.
 *   Opening the settings at the oche does the same without the menu (`settingsOver`), until they close.
 *   While paused nothing steps: the frame loop takes no steps at all (`SceneView.paused`), so
 *   neither the leg nor a screen's guard time moves, and the screens' buttons do nothing. The pause
 *   menu shows the run's seed, resumes, and quits to the title. If another tab has saved a newer run
 *   by the time the player resumes, the title comes up instead and offers that one (`overtaken`).
 * - **Saving.** The run is saved when it starts, after every dart that lands, when a visit times
 *   out or is cleared, when a leg ends, after everything done in the shop, when the shop closes,
 *   when the next leg starts (with the card picked for it), and when it is paused. Quitting to the
 *   title saves it only if that has failed. With nothing new since the last try to save it, it
 *   never goes over what another tab has saved since, not even to try again what failed
 *   (`giveWay`). While the player aims it is also saved
 *   every `AIMING_SAVE_MS`, and at once when the page is hidden or left, so a reload doesn't give
 *   back aiming time. The board behind the title, before any run starts, is never saved. A save
 *   that fails is tried again soon (`SAVE_RETRY_MS`), and whenever the run would be saved anyway.
 *   While the player aims or a dart flies, a save never waits for a file another program holds, so
 *   the game doesn't stutter. Once such a save has failed, one waits a little while the visit's
 *   darts stay in the board, or on the result card: behind a program that opens every new file, no
 *   save that doesn't wait gets through. The other saves come while the game stands still, and wait
 *   a little too. Once one has waited in vain, the next ones don't wait until a save has worked or
 *   `PATIENCE_MS` are over, so a folder that can't be written doesn't hold the game up at every
 *   button. Only quitting to the title, going from there to the career and leaving the page always wait: a
 *   save lost there is progress lost. While the game is paused, a timer tries again.
 *
 * - **The profile.** The lifetime stats, unlocks and achievements (`core/meta/`) are in a file of
 *   their own (`profile-save.ts`), brought up to date and saved after every save of the run, and
 *   from the run and its backup as they are loaded. A new
 *   run draws from what is unlocked as it starts. What is earned shows at the oche for a moment
 *   (`earned.ts`), and in the run's summary. The title opens the record book, where the player reads
 *   it all, and the settings can clear it.
 *
 * - **The daily run** (`core/run/daily.ts`) is played by a game of its own, which is this one with another
 *   slot and no choices before the run (`daily-game.ts`).
 *
 * After every button that puts the player at the oche (continue, new run, resume, the next leg),
 * the player's clicks are held off for the rematch guard, so the second click of a double click
 * doesn't throw.
 */
export function createRunScene(options: RunSceneOptions = {}): SceneFactory {
  return (ctx) => {
    const page: RunPage = {
      events: window,
      hidden: () => document.visibilityState === "hidden",
      reloads: desktopBridge(window) === null,
    };
    const daily = createDailyGame(ctx.seed, { page, settings: ctx.settings, ...options });
    const game = withSettingsNotice(daily, ctx.settings, options.settingsTold);
    const guided = options.guide ?? options.start === undefined;
    const { onCareer } = options;
    /** Called once the career is there to go to. Until then the title stays, and tries again by itself. */
    const toCareer = (): void => {
      daily.leave(waitBudget(SAVE_WAIT_MS));
      onCareer?.();
    };
    return ocheScene(ctx, guided ? withGuide(game, { settings: ctx.settings, page }) : game, {
      onCareer: onCareer === undefined ? undefined : toCareer,
      careerTile: options.careerTile,
    });
  };
}

/**
 * The run's game logic for `createRunScene`, without the scene. `seed` is the page's seed. With `daily`, it
 * plays the daily run instead: from the daily run's slot, and every new run is the one `daily` says.
 */
export function createRunGame(
  pageSeed: string,
  options: RunSceneOptions = {},
  shared: SharedProgress = shareProgress(options),
  daily: DailyStart | null = null,
): RunGame {
  const ladder = options.ladder ?? PLACEHOLDER_LADDER;
  const content = GAME_CONTENT;
  const table = SHOP;
  const { storage, patience, keeper } = shared;
  const start = options.start ?? "title";
  const inMenu = start === "title" || start === "book" || start === "style";
  const sessionOptions = { ladder, content, shop: table };
  const slot = (daily === null ? runSaveSlot : dailySaveSlot)(storage, sessionOptions);
  const guardMs = DEFAULT_PLAY_TIMING.rematchGuardMs;
  const earned = createEarnedQueue();
  const summaries = seenSummaries(options.settings ?? null, daily === null ? "run" : "daily");

  let loaded = slot.load();
  if (loaded.problems.length > 0) {
    console.warn(
      `oche: the ${daily === null ? "" : "daily "}run save had problems: ${loaded.problems.join("; ")}`,
    );
  }
  let saved: SaveResult | null = null;
  let saves = 0;
  // The daily run's seeds are its own.
  const seeds: SeedsUsed = (daily === null ? options.seeds : undefined) ?? { used: 0 };
  /** A seed for a new run: the page's seed first, then numbered ones, never `avoid`. */
  const nextSeed = (avoid: string | null): string => {
    for (;;) {
      const n = seeds.used++;
      const seed = n === 0 ? pageSeed : `${pageSeed}-${n}`;
      if (seed !== avoid) return seed;
    }
  };

  const fresh = loaded.status !== "loaded";
  /**
   * The run at the oche. Behind the title, before the player starts or loads a run, it is a run on
   * the page's seed that is only on show: never played, never saved.
   */
  let session: RunSession =
    loaded.status === "loaded"
      ? loaded.value
      : inMenu
        ? (shared.preview ?? startRunSession(pageSeed, sessionOptions))
        : startRunSession(nextSeed(null), sessionOptions, keeper?.newRun(0));
  shared.preview ??= session;
  /** Whether `session` is the player's run (loaded, or started on this page), not the preview. */
  let started = !fresh || !inMenu;
  /** Whether the slot holds `session`'s run: it was loaded from there, or saved there since. */
  let inSlot = !fresh;
  /** Whether the file holds a run with a stand-in number, as far as the game knows. */
  let unnumbered = !fresh && session.run.provisional;
  /** Whether the leg at the oche is a boss's: somebody with a house rule. */
  const atBoss = (): boolean => session.quirk?.rule === true;
  /**
   * The screen between legs: the shop, then the next leg's cards or the boss who waits at it, until
   * the leg has started. None once all are done.
   */
  const betweenScreen = (): RunView["screen"] => {
    if (session.run.shop !== null) return "shop";
    if (awaitsChoice(session.run)) return "choice";
    return atBoss() && !session.between && session.state.timeMs === 0 ? "boss" : null;
  };
  let screen: RunView["screen"] = inMenu
    ? start
    : session.run.status !== "playing"
      ? "summary"
      : betweenScreen();
  /**
   * The new run waiting for the player to say it may replace the saved one, and for their style: its
   * seed or null, the screen New run was pressed on, and the ID of the saved run they said it for.
   */
  let pending: {
    readonly seed: string | null;
    readonly from: "title" | "summary";
    readonly over?: string;
  } | null = start === "style" ? { seed: null, from: "title" } : null;
  /** The night and the hints of the new run, as picked so far. Null offers the last run's. */
  let night: { readonly tier: string; readonly hints: boolean } | null = null;
  const nightNow = (): { readonly tier: string; readonly hints: boolean } => {
    if (night !== null) return night;
    if (keeper === null) return { tier: session.run.terms.tier, hints: session.run.terms.hints };
    return { tier: lastTier(keeper.profile), hints: keeper.profile.hints };
  };
  let paused = false;
  /**
   * Whether the settings were opened at the oche and are still open: the game stands still for them. When
   * it is `paused` as well by then, the pause menu comes up once they close.
   */
  let held = false;
  const stopped = (): boolean => paused || held;
  let notice: HudNoticeKind | null = noticeFor(loaded);
  /** Play since the last save, in milliseconds, and whether anything stepped. */
  let unsavedMs = 0;
  let dirty = false;
  /** Whether that is more than the last try to save it had, and not only what that failed to store. */
  let news = false;
  /** Saves that failed since the last one that worked. */
  let failures = 0;
  /** Tries a failed save again while the game is paused, when nothing steps. */
  let pausedRetry: ReturnType<typeof setTimeout> | undefined;
  /** How long the title has waited since it last tried to read a locked save. */
  let lockedMs = 0;
  /** The screen whose time `screenMs` counts, and how long it has been on show. */
  let shown: RunView["screen"] = null;
  let screenMs = 0;
  /** Whether `kind` is on show, not paused over, and past its guard time. */
  const ready = (kind: NonNullable<RunView["screen"]>, guard = SCREEN_GUARD_MS): boolean =>
    screen === kind && !stopped() && shown === kind && screenMs >= guard;

  /**
   * Counts what is new of the player's run in their profile, and shows what it earned them. `stored`
   * says whether the run is saved as it is.
   */
  const track = (haste?: Haste, stored = true): void => {
    if (keeper === null || !started) return;
    earned.add(keeper.track(session.run, session.record(), haste, stored));
  };
  /**
   * Gives `played` its own number in place of a stand-in or of one another run has, if the profile can
   * say it by now.
   */
  const settle = (played: RunSession): boolean => {
    const number = keeper?.numberOf(played.run) ?? null;
    if (number !== null) played.renumber(number);
    return number !== null;
  };
  /** The same for the other saved runs, which are stored with it before the profile is. */
  const settleOthers = (haste: Haste | undefined): void => {
    for (const other of shared.runs) if (other !== self) other.settle(haste);
  };
  /**
   * After the profile's file was read late: the run gets its number and is saved with it, and only
   * then the profile, so the two always agree on which run it is.
   */
  const profileRead = (wait: SaveWait): void => {
    settleOthers(wait === "never" ? "quick" : patience.haste());
    // The run behind the title is nobody's, whatever number it has.
    if (started && settle(session)) save(wait);
    else keeper?.save(wait === "never" ? "quick" : patience.haste());
  };
  /**
   * Counts what the slot's runs hold and the profile doesn't, because the game stopped before it was
   * saved: of the run just loaded, and of the one it replaced, which is still the backup right after.
   * `haste` is what is left of the wait it shares.
   */
  const catchUp = (haste: () => Haste | undefined = () => undefined): void => {
    if (keeper === null) return;
    const before =
      loaded.status === "loaded" && loaded.from === "save" ? slot.peekBackup(haste()) : null;
    const unnumbered = (run: RunState): boolean => run.provisional || keeper.numberOf(run) !== null;
    // From before the runs had IDs, one without a number of its own was counted when the run after it got
    // its number, and nothing says under which. It may also be that run, as it was before.
    const wasCounted = (run: RunState): boolean =>
      run.id === plainId(run) && unnumbered(run) && !unnumbered(session.run);
    if (before !== null && before.run.id !== session.run.id && !wasCounted(before.run)) {
      settle(before);
      keeper.leave(before.run, before.record());
    }
    if (settle(session)) save(waitOf(haste()));
    else track(haste());
  };
  const save = (wait: SaveWait = "sometimes"): void => {
    settle(session);
    const leftMs = typeof wait === "number" ? waitBudget(wait) : null;
    const hasteNow = (): Haste | undefined =>
      leftMs !== null ? leftMs() : wait === "never" ? "quick" : patience.haste();
    const result = store(hasteNow());
    // After the run, which holds what the profile counts: whichever save the game stops at, the
    // profile catches up from the run. And not while the run can't be stored, or the profile would
    // know of legs the player gets to play again.
    track(hasteNow(), result.ok || result.reason !== "storage");
    if (stopped()) retryWhilePaused();
  };
  /** Saves what the player just did. */
  const saveNews = (): void => {
    news = true;
    save();
  };
  /**
   * The ID of the run that left the file to what another window saved. It doesn't need the file again until
   * something is played in it.
   */
  let gaveWay: string | null = null;
  /** Whether `run` is the run here as it was before it was over. */
  const wasBefore = ({ id, status }: RunState): boolean =>
    id === session.run.id && status === "playing" && session.run.status !== "playing";
  /** The run this tab last started another one over, as it was then. */
  let replaced: RunSession | null = null;
  /**
   * Whether `theirs` is the run here or the one it replaced, no further than that has come here. With nothing
   * thrown since, it may only have been to the shop, so what it has must be the same too.
   */
  const isBehind = (theirs: RunSession): boolean =>
    [session, replaced].some((ours) => {
      if (ours?.run.id !== theirs.run.id) return false;
      const legs = ours.run.results.length - theirs.run.results.length;
      const darts = (ours.record()?.darts ?? 0) - (theirs.record()?.darts ?? 0);
      if (legs !== 0 || darts !== 0) return legs > 0 || (legs === 0 && darts > 0);
      const [here, there] = [ours, theirs].map(({ run: { shop, gold, upgrades } }) =>
        JSON.stringify([shop, gold, upgrades]),
      );
      return here === there;
    });
  /**
   * What comes of a save that has to look at the file first, or null if it may go over what is there. What
   * another window has saved since stays (`ok`) when this one has nothing new to say: when it only tries again
   * what failed, or gives the run its number. And a run that is over never goes over another run, new or not,
   * but always over an older state of itself, in which it could be gone on with. A run that gives way is only
   * still to be counted, which the profile owes it for as long as the page is open. While nobody can say what
   * is in the file, it is a save that failed. A locked file stays, unless a run that is over finds itself in it.
   */
  const giveWay = (haste: () => Haste): SaveResult | null => {
    const { id, status } = session.run;
    if (slot.readOnly || (status === "playing" && (slot.locked || news))) return null;
    if (gaveWay === id && !news) return { ok: true };
    // It was there already when what is tried again now was played.
    if (status === "playing" && slot.look(haste(), "tried") === "same") return null;
    const theirs = slot.peekOthers(haste());
    if (theirs !== null && theirs !== "held" && wasBefore(theirs.run)) {
      slot.passBackup();
      return null;
    }
    if (slot.locked) return null;
    if (theirs === "held") {
      return { ok: false, reason: "storage", message: `${slot.name}: can't be read` };
    }
    if (theirs === null || (news && theirs.run.id === id)) return null;
    gaveWay = id;
    return { ok: true };
  };
  /** Saves the run, and nothing of the profile. */
  const store = (haste: Haste | undefined): SaveResult => {
    // One wait for the look and the save.
    const left = sharedHaste(haste);
    const wasReadOnly = slot.readOnly;
    const wasLocked = slot.locked;
    if (news) gaveWay = null;
    slot.claimBackup(isBehind, left());
    const result = giveWay(left) ?? saveRun(slot, session, left());
    news = false;
    saved = result;
    // A slot that refuses the save doesn't touch the file.
    if (result.ok || result.reason === "storage") patience.tried(haste, result.ok, slot.name);
    saves++;
    unsavedMs = 0;
    // A save that failed is still to be made, unless there is nowhere to make it: a newer
    // version's save refuses every one.
    dirty = !result.ok && result.reason !== "read-only" && storage !== null;
    failures = dirty ? failures + 1 : 0;
    if (result.ok) {
      inSlot = true;
      unnumbered = session.run.provisional;
    }
    // A newer version wrote the save while this run played: from now on nothing is saved, and the
    // slot holds that version's save rather than this run.
    if (slot.readOnly) {
      inSlot = false;
      unnumbered = false;
    }
    // The backup of a damaged file turned out to be another window's run, which the title will offer. Or
    // this one ended, and goes over that.
    if (slot.locked !== wasLocked) notice = slot.locked ? "locked" : null;
    if (slot.readOnly && !wasReadOnly) notice = "newer";
    // A save that is refused has its notice. One that failed is warned about once, not at every try.
    const refused = !result.ok && (result.reason === "read-only" || result.reason === "locked");
    if (!result.ok && !refused && failures === 1) {
      console.warn(`oche: the run wasn't saved: ${result.message}`);
    }
    return result;
  };
  /** How long after the last try a failed save is due again. */
  const retryMs = (): number => (failures <= SAVE_RETRIES ? SAVE_RETRY_MS : AIMING_SAVE_MS);
  const retryWhilePaused = (): void => {
    clearTimeout(pausedRetry);
    // A locked slot refuses every save until the title has read it.
    if (!dirty || failures === 0 || slot.locked) return;
    pausedRetry = setTimeout(() => {
      if (stopped() && dirty) save();
    }, retryMs());
  };
  const self: SavedRun = {
    get run() {
      return started ? session.run : null;
    },
    get canContinue() {
      return canContinue();
    },
    get unnumbered() {
      return unnumbered;
    },
    settle(haste) {
      if (!started || !settle(session)) return;
      const result = store(haste);
      if (result.ok || result.reason !== "storage") keeper?.stored(session.run);
    },
    standBy: (dtMs) => tryAgain(dtMs),
    forget: () => earned.clear(),
    showMissed() {
      if (screen === "title" && unseen) showSummary();
    },
    get unsaved() {
      return unsaved();
    },
    get notice() {
      return notice;
    },
    get loaded() {
      return loaded.status;
    },
  };
  shared.runs.push(self);
  /** The last number any of the player's runs has, those the profile hasn't counted among them. */
  const lastNumber = (): number => Math.max(0, ...shared.runs.map((r) => r.run?.number ?? 0));

  if (fresh && started) saveNews();
  // A run the profile is behind on, such as one from before there was a profile.
  else if (started) catchUp();
  /** Whether the player's run is over and its summary hasn't been on show, on this page or another. */
  let unseen = false;
  const lookForUnseen = (): void => {
    unseen = started && session.run.status !== "playing" && !summaries.has(session.run);
  };
  /**
   * Whether the summary on show still has to be noted as seen, once it has been up for its guard time. The
   * player can't leave it before. A game that stops before it was drawn shows it again.
   */
  let unnoted = false;
  const noteSummary = (): void => {
    if (unnoted) summaries.add(session.run);
    unnoted = false;
  };
  const summaryUp = (): void => {
    unnoted = !summaries.has(session.run);
    unseen = false;
    // It lists all of what the run earned.
    earned.clear();
    // The run was saved as it ended, and nothing of it changes any more. Another tab may have saved a newer
    // one since, so leaving the summary mustn't save this one again, unless that failed.
    if (failures === 0) dirty = false;
  };
  const showSummary = (): void => {
    screen = "summary";
    shown = null;
    pending = null;
    summaryUp();
  };
  lookForUnseen();
  if (screen === "summary") summaryUp();
  /** Whether a save that failed is due again. */
  const retryDue = (): boolean => dirty && failures > 0 && unsavedMs >= retryMs();
  /**
   * Whether a save that failed may wait for the file now: the leg stands still, with the visit's
   * darts in the board or the result on show, and no save has waited in vain lately. A save the
   * slot refused doesn't get better by waiting.
   */
  const waitDue = (): boolean => {
    const { phase } = session.state;
    return (
      (phase === "visit-over" || phase === "leg-over") &&
      dirty &&
      failures > 0 &&
      saved?.ok === false &&
      saved.reason === "storage" &&
      patience.haste() === undefined
    );
  };
  /** Tries again what failed: to read a save that was locked, or to save the run. */
  const tryAgain = (dtMs: number): void => {
    if (screen === "title" && slot.locked) {
      lockedMs += dtMs;
      if (lockedMs >= LOCKED_RETRY_MS) readAgain("quick");
      return;
    }
    if (dirty) unsavedMs += dtMs;
    if (retryDue()) save();
  };
  /** Reads the save again: one that was locked, or that another tab has written. Then its run is on offer. */
  const readAgain = (haste?: Haste): void => {
    const wasLocked = slot.locked;
    lockedMs = 0;
    // However many files are held, the game stands still for them once.
    const left = sharedHaste(haste);
    if (started) slot.claimBackup(isBehind, left());
    // A run here isn't given up because the backup of a damaged file is held just now.
    loaded = slot.load(left(), started && !wasLocked);
    if (loaded.status === "locked") {
      patience.tried(haste, false, slot.name);
      return;
    }
    // The run here is no older than the backup of a file that was damaged since, unless another tab wrote that.
    if (!wasLocked && started && !slot.readOnly) {
      if (loaded.status !== "loaded") return;
      if (loaded.from === "backup" && loaded.foreign !== true) return;
    }
    // It ended here while the file was locked, and is still to be saved.
    if (dirty && loaded.status === "loaded" && wasBefore(loaded.value.run)) {
      notice = null;
      return;
    }
    notice = noticeFor(loaded);
    if (slot.readOnly) {
      // A newer version's save took the run's place.
      inSlot = false;
      unnumbered = false;
    }
    if (loaded.status !== "loaded") return;
    // Another tab that played it has counted it, and told the player what it earned.
    const counted = keeper?.refresh(left()) ?? true;
    // The run played meanwhile gives way to it.
    if (started && session.run.id !== loaded.value.run.id) {
      keeper?.leave(session.run, session.record());
    }
    session = loaded.value;
    started = true;
    inSlot = true;
    unnumbered = session.run.provisional;
    dirty = false;
    news = false;
    gaveWay = null;
    failures = 0;
    catchUp(left);
    // While the profile can't say what is new of that, it isn't told again.
    if (!counted) earned.clear();
    lookForUnseen();
  };
  /**
   * The last chance to find the saved run before the player goes on with it or replaces it: the file may have
   * been held, or another tab may have written it since. A run in play that couldn't be saved is newer than
   * what was there then, and one that is over is newer than itself in play. If the run it finds is over and
   * the player hasn't seen its summary, that comes up, since a new run would replace it. Says whether it did.
   */
  const findSaved = (): boolean => {
    const haste = sharedHaste(patience.haste());
    const known = session;
    const since = dirty && session.run.status === "playing" ? "tried" : undefined;
    if (slot.locked || (!slot.readOnly && slot.look(haste(), since) === "changed")) {
      const theirs = dirty && !slot.locked ? slot.peekOthers(haste()) : null;
      if (theirs === null || theirs === "held" || !wasBefore(theirs.run)) readAgain(haste());
    }
    if (session === known || !unseen) return false;
    showSummary();
    return true;
  };
  /** Asks before a new run replaces a run the player wasn't asked about: another tab may just have started it. */
  const asksAgain = (): boolean => {
    const over = pending?.over;
    if (findSaved()) return true;
    if (!canContinue() || session.run.id === over) return false;
    screen = "confirm";
    shown = null;
    return true;
  };
  const flush = (): void => {
    if (dirty) save();
  };
  /** The page or the title is being left, and nothing tries again after this. */
  const leave = (leftMs: () => number): void => {
    if (dirty) save(leftMs());
  };
  /**
   * Why runs aren't saved, or null while they are: the slot holds a newer version's save or one
   * that can't be read yet, or there is no storage, or the last save found it refusing to keep
   * anything.
   */
  const unsaved = (): HudUnsaved | null =>
    slot.readOnly
      ? "newer"
      : slot.locked
        ? "locked"
        : storage === null || (saved !== null && !saved.ok && saved.reason === "storage")
          ? "storage"
          : null;
  /** Whether the title offers to continue: the slot holds a run still being played. */
  const canContinue = (): boolean => started && inSlot && session.run.status === "playing";
  /** Whether the player is in a run's leg, its shop or its cards, and not paused already. */
  const canPause = (): boolean =>
    started &&
    !paused &&
    (screen === null || screen === "shop" || screen === "choice" || screen === "boss");
  /** The styles the player can start a run with. Without a profile that is every one. */
  const stylesOpen = (): readonly string[] =>
    keeper === null ? STYLES.map((s) => s.id) : openStyles(keeper.profile);
  /**
   * Starts a new run with `style` on `seed`, or on a seed of the game's, and puts the player at the
   * oche. The daily run has a seed and a style of its own.
   */
  const begin = (seed: string | null, style: string): void => {
    const avoid = started ? session.run.seed : null;
    // However many files that takes, the game stands still for them once.
    const left = sharedHaste(patience.haste());
    const saveNow = (): void => save(waitOf(left()));
    // As the screen showed it, whatever the profile says once it is read again.
    const played = nightNow();
    // The last chance to find what the player has unlocked, and to keep what the profile hasn't of
    // the run that makes way.
    if (keeper?.read(left())) settleOthers(left());
    if (started) {
      if (settle(session)) dirty = true;
      if (dirty) saveNow();
      keeper?.leave(session.run, session.record());
      replaced = session;
    }
    keeper?.save(left());
    const from = keeper?.newRun(lastNumber(), left());
    if (daily === null) {
      session = startRunSession(seed ?? nextSeed(avoid), sessionOptions, {
        ...from,
        ...played,
        style,
      });
    } else {
      // Its ID and its number are all it takes from the player's profile.
      const today = daily();
      const { unlocked: _, ...own } = from ?? {};
      session = startRunSession(today.seed, sessionOptions, { ...own, ...today.start });
    }
    night = null;
    earned.clear();
    unseen = false;
    started = true;
    inSlot = false;
    pending = null;
    screen = null;
    saveNow();
    // The player may have dismissed it for the run before.
    if (slot.locked) notice = "locked";
    session.guard(guardMs);
  };
  const pause = (): void => {
    if (!canPause()) return;
    paused = true;
    saveStill();
  };
  /** Saves everything as the game comes to a stand. */
  const saveStill = (): void => {
    flush();
    keeper?.save(patience.haste());
  };
  /**
   * Whether the run at the oche isn't the one to go on with any more, since another tab went on with it or
   * started its own while this one stood still. Then the title offers what the file holds, or the summary is up
   * if it ended there. A run that is over stays for its result, and never goes over another one.
   */
  const overtaken = (): boolean => {
    if (session.run.status !== "playing" || slot.locked) return false;
    const known = session;
    if (findSaved()) return true;
    if (session === known && !slot.locked) return false;
    backToTitle();
    return true;
  };
  /** The title comes up in place of a run that the file no longer holds, or that nobody can say that of. */
  const backToTitle = (): void => {
    if (slot.locked) notice = "locked";
    screen = "title";
    shown = null;
    pending = null;
  };
  /** The player goes back to the oche. */
  const goOn = (): void => {
    if (overtaken()) return;
    session.guard(guardMs);
    // A screen under the pause menu starts its guard again, so the click that resumed doesn't
    // act on it.
    screenMs = 0;
  };
  /** The notice about the run's save, or the profile's once that is dismissed. */
  const noticeOnShow = (): HudNoticeKind | null => {
    if (notice !== null) return notice;
    const about = keeper?.notice ?? null;
    return about === null ? null : `progress-${about}`;
  };

  const page = options.page ?? null;
  const picture = page === null ? null : watchPicture(page.events, page.reloads);
  /** Pauses what the player got into without a picture, and says whether it did. */
  const pauseUnseen = (): boolean => {
    if (picture == null || picture.lost() === null || !canPause()) return false;
    pause();
    return true;
  };
  const onVisibility = (): void => {
    if (page?.hidden()) {
      flush();
      pause();
    }
  };
  page?.events.addEventListener("visibilitychange", onVisibility);
  page?.events.addEventListener("blur", pause);
  // It doesn't bubble, but the window sees it on its way down to the canvas.
  page?.events.addEventListener("webglcontextlost", pause, { capture: true });
  const stayed = page === null ? null : onLeave(page.events, "run", leave);
  // Once for all runs, and after them.
  const profileStayed =
    page === null || shared.runs[0] !== self
      ? null
      : onLeave(page.events, "profile", (leftMs) => keeper?.save(leftMs()));
  if (start === "paused") pause();

  return {
    get config() {
      return session.config;
    },
    get state() {
      return session.state;
    },
    get venue() {
      return venueIdOf(venueOf(ladder, session.leg).id);
    },
    get nextVenue() {
      switch (screen) {
        case "shop":
        case "choice":
          return venueIdOf(venueOf(ladder, session.run.leg).id);
        case "title":
        case "book":
          // With a run to continue, the room on show is the one it goes on in.
          if (canContinue()) return null;
          return venueIdOf(venueOf(ladder, 0).id);
        case "confirm":
        case "style":
        case "summary":
          // A new run starts on the ladder's first leg.
          return venueIdOf(venueOf(ladder, 0).id);
        default:
          return null;
      }
    },
    get screen() {
      return screen;
    },
    get waiting() {
      return screen !== null || stopped();
    },
    get paused() {
      return stopped();
    },
    get held() {
      return held;
    },
    idle(dtMs) {
      // Paused, the frame loop takes no steps; should anything call this, no time passes either.
      if (stopped() || pauseUnseen()) return;
      if (screen !== shown) {
        shown = screen;
        screenMs = 0;
      }
      screenMs += dtMs;
      if (ready("summary")) noteSummary();
      if (keeper?.retry(dtMs, patience.haste())) profileRead("sometimes");
      tryAgain(dtMs);
    },
    step(input, dtMs) {
      if (screen !== null || stopped() || pauseUnseen()) return [];
      shown = null;
      earned.step(dtMs);
      // A leg that is over was saved as it ended. Its result stands there with nothing new to save, and
      // another tab may have saved a newer run since.
      if (!session.between) {
        dirty = true;
        news = true;
      }
      const step = session.step({ ...input, rematch: false }, dtMs);
      unsavedMs += dtMs;
      const { state } = session;
      const still = state.phase === "visit-over" || state.phase === "leg-over";
      if (keeper?.retry(dtMs, still ? patience.haste() : "quick")) {
        profileRead(still ? "sometimes" : "never");
      }
      const aiming = state.phase === "aiming" && currentPlayer(state.match) === PLAYER;
      if (step.checkpoint || (aiming && unsavedMs >= AIMING_SAVE_MS) || retryDue()) save("never");
      if (waitDue()) save();
      return step.events;
    },
    flush,
    leave,
    resultAction() {
      if (screen !== null || stopped() || session.state.phase !== "leg-over") return;
      if (session.run.status !== "playing") {
        showSummary();
      } else if (betweenScreen() !== null) {
        screen = betweenScreen();
      } else {
        session.nextLeg(guardMs);
        screen = betweenScreen();
        saveNews();
      }
    },
    chooseOpponent(risk: Risk) {
      if (!awaitsChoice(session.run)) return;
      // Too soon after the cards came up: the press was meant for the screen before.
      if (!ready("choice", CHOICE_GUARD_MS)) return;
      session.choose(risk);
      session.nextLeg(guardMs);
      screen = null;
      saveNews();
    },
    stepUp() {
      if (!ready("boss")) return;
      screen = null;
      session.guard(guardMs);
    },
    get boss() {
      return atBoss();
    },
    get shut() {
      return session.shut;
    },
    continueRun() {
      // The question about an unfinished daily run offers it too.
      if (screen === "confirm" ? !ready("confirm") : screen !== "title") return;
      if (!canContinue()) return;
      if (findSaved()) return;
      // It ended in another tab, or that has saved something that can't be loaded yet.
      if (!canContinue() || slot.locked) {
        backToTitle();
        return;
      }
      pending = null;
      screen = betweenScreen();
      shown = null;
      session.guard(guardMs);
    },
    newRun(text = "") {
      // Too soon after the summary came up: the press was meant for the last leg's result.
      if (screen !== "title" && (screen !== "summary" || !ready("summary"))) return;
      const input = parseSeedInput(text);
      if (input.kind === "invalid") return;
      const seed = input.kind === "seed" ? input.seed : null;
      pending = { seed, from: screen };
      // Before the question. After a run that wasn't saved, the summary asks too.
      if (findSaved()) return;
      if (canContinue() || slot.locked) screen = "confirm";
      else if (daily === null) screen = "style";
      else begin(null, "");
      shown = null;
    },
    confirmNewRun() {
      // Too soon after the question came up: the press was meant for New run.
      if (!ready("confirm") || pending === null) return;
      pending = { ...pending, over: session.run.id };
      if (daily === null) screen = "style";
      else if (!asksAgain()) begin(null, "");
    },
    chooseStyle(style) {
      // Too soon after the styles came up: the press was meant for the screen before.
      if (!ready("style") || pending === null || !stylesOpen().includes(style)) return;
      if (!asksAgain()) begin(pending.seed, style);
    },
    chooseTier(tier) {
      if (screen !== "style" || paused || !hasTier(tier)) return;
      night = { ...nightNow(), tier };
    },
    chooseHints(hints) {
      if (screen !== "style" || paused) return;
      night = { ...nightNow(), hints };
    },
    back() {
      if (screen !== "confirm" && screen !== "style" && screen !== "book") return;
      // The summary of a run that is over stays there to go back to, unless a saved run was found since.
      const over = started && session.run.status !== "playing";
      screen = screen === "style" && pending?.from === "summary" && over ? "summary" : "title";
      pending = null;
      night = null;
    },
    openBook() {
      if (screen !== "title" || keeper === null) return;
      screen = "book";
    },
    resetProgress() {
      const done = keeper?.reset(lastNumber()) ?? false;
      if (done) for (const { forget } of shared.runs) forget();
      return done;
    },
    resetRuns() {
      const inRun =
        screen === null || screen === "shop" || screen === "choice" || screen === "boss";
      const saved = shared.runs.filter((run) => run.canContinue && !(inRun && run === self));
      return { inRun: inRun && session.run.status === "playing", saved: saved.length };
    },
    get earnedShown() {
      return earned.shown;
    },
    shopAction(action) {
      if (!ready("shop")) return { ok: false, reason: "closed" };
      const result = session.shop(action);
      if (result.ok) saveNews();
      return result;
    },
    leaveShop() {
      if (!ready("shop")) return;
      if (awaitsChoice(session.run)) {
        // The next leg's cards come after the shop: the leg starts once one is picked.
        session.leaveShop();
        screen = "choice";
      } else {
        session.nextLeg(guardMs);
        screen = betweenScreen();
      }
      saveNews();
    },
    pause,
    resume() {
      if (!paused || held || (picture !== null && picture.lost() !== null)) return;
      paused = false;
      goOn();
    },
    settingsOver(open) {
      if (open) {
        // Only the oche has a clock. The pause menu's settings go back to the pause menu.
        if (screen !== null || !canPause()) return;
        held = true;
        saveStill();
      } else if (held) {
        held = false;
        if (!paused) goOn();
      }
    },
    quitToMenu() {
      if (held) return;
      if (!paused && screen !== "summary") return;
      // Too soon after the summary came up: the press was meant for what was there before.
      if (screen === "summary" && !ready("summary")) return;
      // Pausing has saved the run already. Another tab may have saved a newer one since.
      if (started && dirty) save(SAVE_WAIT_MS);
      else keeper?.save(SAVE_WAIT_MS);
      paused = false;
      if (screen === null && started && session.run.status !== "playing") {
        // The last leg's result is on show, and the summary is still to come.
        showSummary();
        return;
      }
      screen = "title";
      shown = null;
    },
    dismissNotice() {
      // The run's comes first, then the profile's.
      if (notice !== null) notice = null;
      else keeper?.dismiss();
    },
    dispose() {
      clearTimeout(pausedRetry);
      page?.events.removeEventListener("visibilitychange", onVisibility);
      page?.events.removeEventListener("blur", pause);
      page?.events.removeEventListener("webglcontextlost", pause, { capture: true });
      picture?.dispose();
      stayed?.();
      profileStayed?.();
    },
    hudRun: () => {
      const view = shopView(session.run, content, table);
      const { leg } = session.run;
      return {
        stats: runStats(session.run, ladder),
        seed: session.run.seed,
        leg: session.leg,
        venue: venueOf(ladder, session.leg).name,
        opponent: session.config.seats[1]?.name ?? "",
        foe: foeInput(session, session.foe),
        style: session.run.style,
        styles:
          screen !== "style"
            ? null
            : {
                last: keeper === null ? session.run.style : lastStyle(keeper.profile),
                open: stylesOpen(),
                profile: keeper?.profile ?? null,
                ...nightNow(),
              },
        starts: starterOf(session.leg) === PLAYER,
        opening: currentLeg(session.state.match).visits.length === 0,
        quirkNow: session.quirkNow,
        screen,
        paused: paused && !held,
        held,
        lostPicture: picture?.lost() ?? null,
        pausable: canPause(),
        canContinue: canContinue(),
        unsaved: unsaved(),
        notice: noticeOnShow(),
        progress:
          keeper === null
            ? null
            : {
                profile: keeper.profile,
                run: session.run.number,
                counts: keeper.counts(session.run),
                unsaved: keeper.unsaved,
                toasts: earned.list,
              },
        twist: session.twist,
        choice: choiceOf(session, ladder),
        purse: session.foe.gold > 0 ? session.foe.gold : null,
        shop:
          view === null
            ? null
            : {
                view,
                leg,
                venue: venueOf(ladder, leg).name,
                opponent: session.run.foe === null ? null : opponentOf(session.run.foe).name,
              },
      };
    },
    run: () => ({
      id: session.run.id,
      seed: session.run.seed,
      leg: session.leg,
      status: session.run.status,
      style: session.run.style,
      screen,
      paused: stopped(),
      canContinue: canContinue(),
      venue: venueOf(ladder, session.leg).id,
      opponent: session.config.seats[1]?.name ?? "",
      quirk: session.quirk?.id ?? null,
      shut: [...session.shut],
      stats: runStats(session.run, ladder),
      upgrades: [...session.run.upgrades],
      levels: { ...session.run.levels },
      effects: (session.config.effects?.effects ?? []).map((e) => e.id),
      shop: shopView(session.run, content, table),
      choice: session.run.choice,
      twist: session.twist?.id ?? null,
      loaded: {
        status: loaded.status,
        from: loaded.status === "loaded" ? loaded.from : null,
        problems: [...loaded.problems],
      },
      saved,
      saves,
      notice: noticeOnShow(),
      number: session.run.number,
      daily: session.run.daily ?? null,
      unlocked: [...session.run.unlocked],
      profile:
        keeper === null
          ? null
          : {
              ...keeper.profile,
              loaded: {
                status: keeper.loaded.status,
                from: keeper.loaded.status === "loaded" ? keeper.loaded.from : null,
                problems: [...keeper.loaded.problems],
              },
              saved: keeper.saved,
            },
    }),
  };
}

/** Somebody a leg is against, as the HUD shows them. */
function foeInput(session: RunSession, foe: DealtOpponent): HudFoeInput {
  const { id, name } = opponentOf(foe);
  return {
    id,
    opponent: name,
    average: foe.average,
    checkoutRate: foe.checkoutRate,
    quirk: foe.quirk === null ? null : quirkInfo(foe.quirk, session.content),
    gold: foe.gold,
  };
}

/** The next leg's opponent cards while they wait for the player's pick, as the HUD shows them. */
function choiceOf(session: RunSession, ladder: Ladder): HudChoiceInput | null {
  const { run } = session;
  if (!awaitsChoice(run) || run.choice === null) return null;
  const card = (c: OpponentCard): HudCardInput => ({
    ...foeInput(session, c),
    twist: session.twistOf(c),
  });
  return {
    leg: run.leg,
    venue: venueOf(ladder, run.leg).name,
    starts: starterOf(run.leg) === PLAYER,
    riskier: card(run.choice.riskier),
    safer: card(run.choice.safer),
  };
}

/** The notice a load needs, if any. */
function noticeFor(loaded: LoadResult<unknown>): HudNoticeKind | null {
  switch (loaded.status) {
    case "newer":
      return "newer";
    case "unreadable":
      return loaded.kept ? "unreadable" : "unreadable-lost";
    case "locked":
      return "locked";
    case "loaded":
      return loaded.from === "backup" ? "backup" : null;
    case "empty":
      return null;
  }
}
