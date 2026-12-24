import { GAME_CONTENT } from "../core/content/game";
import { type Ladder, PLACEHOLDER_LADDER, venueOf } from "../core/content/ladder";
import { SHOP } from "../core/content/shop";
import { STYLES } from "../core/content/styles";
import { hasTier } from "../core/content/tiers";
import { currentLeg, currentPlayer } from "../core/match/match";
import { countedLike } from "../core/meta/profile";
import { lastStyle, lastTier, openStyles } from "../core/meta/unlocks";
import { DEFAULT_PLAY_TIMING } from "../core/play/play";
import type { DealtOpponent, OpponentCard, Risk } from "../core/run/choice";
import type { dailyRun } from "../core/run/daily";
import {
  awaitsChoice,
  opponentOf,
  PLAYER,
  quirkInfo,
  type RunState,
  runStats,
  starterOf,
} from "../core/run/run";
import { parseSeedInput } from "../core/run/seed";
import { type RunSave, type RunSession, startRunSession } from "../core/run/session";
import { shopView } from "../core/run/shop";
import { onLeave } from "../platform/leaving";
import { createPatience, type Patience } from "../platform/patience";
import {
  createProfileKeeper,
  type Elsewhere,
  type ProfileKeeper,
  runKey,
} from "../platform/profile-save";
import { dailySaveSlot, runSaveSlot, saveRun } from "../platform/run-save";
import type { LoadResult, SaveResult, SaveStorage } from "../platform/save-slot";
import {
  type Haste,
  pageStorage,
  SAVE_WAIT_MS,
  sharedHaste,
  waitBudget,
} from "../platform/storage";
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
import { withSettingsNotice } from "./settings-notice";
import { type OcheGame, ocheScene } from "./throw-scene";
import { venueIdOf } from "./venues";
import type { RunView, SceneFactory } from "./view";

export interface RunSceneOptions {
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
  /** The player's clock, which says what day it is for the daily run. The computer's by default. */
  readonly now?: () => Date;
}

/** `daily` is past the title in the daily run of its slot (`daily-game.ts`). */
export type RunStart = "title" | "play" | "paused" | "book" | "style" | "daily";

/** The page the run is played in, as far as saving and pausing need it. */
export interface RunPage {
  /**
   * Where the page's `visibilitychange`, `pagehide` and `blur` events arrive, and its canvas's
   * `webglcontextlost` on the way down: the window.
   */
  readonly events: EventTarget;
  /** Whether the page is hidden now. */
  hidden(): boolean;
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
 * run on the summary and the daily run on the title (`daily-game.ts`), and it starts again when the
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
  /** What its file says of one of its runs that needs a number. */
  elsewhere: Elsewhere;
  /** Tries again what failed, while the other run is the one on show. */
  standBy(dtMs: number): void;
  /** Lets go of what it was about to show as earned, after a reset. */
  forget(): void;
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
  const elsewhere: Elsewhere = (keys) => {
    for (const saved of runs) {
      const said = saved.elsewhere(keys);
      if (said !== null) return said;
    }
    return null;
  };
  const keeper =
    options.profile === false
      ? null
      : createProfileKeeper(storage, GAME_CONTENT, patience, allNumbered, elsewhere);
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
 *   the game may be open in another tab, and so does Continue, which goes on from what the file holds. For `SCREEN_GUARD_MS` after the
 *   question comes up, its answer is ignored, so a double click on New run doesn't also answer it.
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
 *   the graphics card loses the picture, so the turn's timer doesn't run on behind a frozen one.
 *   Opening the settings at the oche does the same without the menu (`settingsOver`), until they close.
 *   While paused nothing steps: the frame loop takes no steps at all (`SceneView.paused`), so
 *   neither the leg nor a screen's guard time moves, and the screens' buttons do nothing. The pause
 *   menu shows the run's seed, resumes, and quits to the title, saving the run first.
 * - **Saving.** The run is saved when it starts, after every dart that lands, when a visit times
 *   out or is cleared, when a leg ends, after everything done in the shop, when the shop closes,
 *   when the next leg starts (with the card picked for it), and when it is paused or quit to the
 *   title. While the player aims it is also saved
 *   every `AIMING_SAVE_MS`, and at once when the page is hidden or left, so a reload doesn't give
 *   back aiming time. The board behind the title, before any run starts, is never saved. A save
 *   that fails is tried again soon (`SAVE_RETRY_MS`), and whenever the run would be saved anyway.
 *   While the player aims or a dart flies, a save never waits for a file another program holds, so
 *   the game doesn't stutter. Once such a save has failed, one waits a little while the visit's
 *   darts stay in the board, or on the result card: behind a program that opens every new file, no
 *   save that doesn't wait gets through. The other saves come while the game stands still, and wait
 *   a little too. Once one has waited in vain, the next ones don't wait until a save has worked or
 *   `PATIENCE_MS` are over, so a folder that can't be written doesn't hold the game up at every
 *   button. Only quitting to the title and leaving the page always wait: a save lost there is
 *   progress lost. While the game is paused, a timer tries again.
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
    };
    const game = withSettingsNotice(createDailyGame(ctx.seed, { page, ...options }), ctx.settings);
    const guided = options.guide ?? options.start === undefined;
    return ocheScene(ctx, guided ? withGuide(game, { settings: ctx.settings, page }) : game);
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
  /** The runs other windows have saved in the slot, each as it was last seen there. */
  const foreign = new Map<string, ForeignRun>();
  /** How often one was seen. */
  let sightings = 0;
  const slot = (daily === null ? runSaveSlot : dailySaveSlot)(storage, sessionOptions, (save) => {
    const key = runKey(save.run);
    const at = ++sightings;
    const first = foreign.get(key)?.first ?? at;
    foreign.delete(key);
    foreign.set(key, { save, first, at });
  });
  const guardMs = DEFAULT_PLAY_TIMING.rematchGuardMs;
  const earned = createEarnedQueue();

  let loaded = slot.load();
  if (loaded.problems.length > 0) {
    console.warn(
      `oche: the ${daily === null ? "" : "daily "}run save had problems: ${loaded.problems.join("; ")}`,
    );
  }
  let saved: SaveResult | null = null;
  let saves = 0;
  let seeds = 0;
  /** A seed for a new run: the page's seed first, then numbered ones, never `avoid`. */
  const nextSeed = (avoid: string | null): string => {
    for (;;) {
      const n = seeds++;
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
  /** The player's runs on this page, by their keys. */
  const known = new Map<string, PageRun>();
  /** Notes the run of `held` as it is now. The file holds it if it is `stored`. */
  const note = (stored: boolean, from: Partial<PageRun> = {}, held = session): void => {
    const key = runKey(held.run);
    const before = known.get(key) ?? { loaded: false, not: [], since: null, ...from };
    const since = before.since ?? (stored ? sightings : null);
    known.set(key, { ...before, since, as: held.save() });
  };
  if (!fresh) note(true, { loaded: true });
  /** What the file says of the run that has `keys` here (`Elsewhere`). */
  const elsewhere = (keys: readonly string[], haste: Haste | undefined): ReturnType<Elsewhere> => {
    const runs = keys.flatMap((key) => known.get(key) ?? []);
    const last = runs.at(-1);
    if (last === undefined) return null;
    if (!slot.locked && !slot.readOnly) slot.look(haste);
    const since = Math.min(...runs.map((run) => run.since ?? Number.POSITIVE_INFINITY));
    const theirs = [...foreign.values()].filter(({ save }) => !save.run.provisional);
    // What was there before the file held this run is another one.
    const same = theirs.filter(({ save, first }) => first > since && isSameRun(save, last.as));
    const number = same.at(-1)?.save.run.number;
    if (number !== undefined) return number;
    // Loaded with a stand-in, or with a number another run has, it may have had its own in another window
    // before that. The seed of a daily run says too little for that: it may be an earlier try.
    const maybe =
      [...foreign.values()].some(({ at }) => at > since) ||
      (daily === null && runs.some(({ loaded }) => loaded));
    if (!maybe) return null;
    const others = theirs.filter(
      ({ save, first }) => first <= since || isSameRun(save, last.as) === false,
    );
    return { not: [...runs.flatMap((run) => run.not), ...others.map((o) => o.save.run.number)] };
  };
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
   * seed or null, the screen New run was pressed on, and the saved run they said it for.
   */
  let pending: {
    readonly seed: string | null;
    readonly from: "title" | "summary";
    readonly over?: RunSave;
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
  /**
   * Whether another window has saved since this one last did, and nothing was played here since then: the run
   * here is the older one, and is never written over the other only for its number.
   */
  const isOutdated = (haste: Haste | undefined): boolean =>
    !dirty && slot.look(haste) === "changed";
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
    if (started && settle(session) && !isOutdated(wait === "never" ? "quick" : patience.haste()))
      save(wait);
    else keeper?.save(wait === "never" ? "quick" : patience.haste());
  };
  /**
   * Counts what the slot's runs hold and the profile doesn't, because the game stopped before it was
   * saved: of the run just loaded, and of the one it replaced, which is still the backup right after.
   */
  const catchUp = (haste?: Haste): void => {
    if (keeper === null) return;
    if (loaded.status === "loaded" && loaded.from === "backup") keeper.fromBackup(session.run);
    const before =
      loaded.status === "loaded" && loaded.from === "save" ? slot.peekBackup(haste) : null;
    const same = (a: RunState, b: RunState): boolean => a.number === b.number && a.seed === b.seed;
    const unnumbered = (run: RunState): boolean => run.provisional || keeper.numberOf(run) !== null;
    // A backup without a number of its own was counted when the run after it got its number. It may
    // also be that run, as it was before.
    if (
      before !== null &&
      !same(before.run, session.run) &&
      (unnumbered(session.run) || !unnumbered(before.run))
    ) {
      if (daily === null) note(true, { loaded: true }, before);
      settle(before);
      keeper.leave(before.run, before.record());
    }
    if (settle(session)) save();
    else track(haste);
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
  /** Saves the run, and nothing of the profile. */
  const store = (haste: Haste | undefined): SaveResult => {
    const wasReadOnly = slot.readOnly;
    // Another window may have the number by now, and has saved the run with it. It mustn't be lost here.
    const said = session.run.provisional ? elsewhere([runKey(session.run)], haste) : null;
    const number = typeof said === "number" ? said : null;
    const result = saveRun(slot, session, haste, number);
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
      unnumbered = session.run.provisional && number === null;
      note(true);
    }
    // A newer version wrote the save while this run played: from now on nothing is saved, and the
    // slot holds that version's save rather than this run.
    if (slot.readOnly) {
      inSlot = false;
      unnumbered = false;
    }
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
      if (started && settle(session) && !isOutdated(haste)) store(haste);
    },
    elsewhere: (keys) => elsewhere(keys, "quick"),
    standBy: (dtMs) => tryAgain(dtMs),
    forget: () => earned.clear(),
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

  if (fresh && started) save();
  // A run the profile is behind on, such as one from before there was a profile.
  else if (started) catchUp();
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
    loaded = slot.load(haste);
    if (loaded.status === "locked") {
      patience.tried(haste, false, slot.name);
      return;
    }
    // The run here is no older than the backup of a file that was damaged since.
    if (!wasLocked && started && !slot.readOnly) {
      if (loaded.status !== "loaded" || loaded.from === "backup") return;
    }
    notice = noticeFor(loaded);
    if (slot.readOnly) {
      // A newer version's save took the run's place.
      inSlot = false;
      unnumbered = false;
    }
    if (loaded.status !== "loaded") return;
    // The run played meanwhile gives way to it.
    if (started && !isRun(session.save(), loaded.value.save())) {
      keeper?.leave(session.run, session.record());
    }
    session = loaded.value;
    started = true;
    inSlot = true;
    unnumbered = session.run.provisional;
    note(true, { loaded: true });
    dirty = false;
    failures = 0;
    catchUp(haste);
  };
  /**
   * The last chance to find the saved run before the player goes on with it or replaces it: the file may have
   * been held, or another tab may have written it since.
   */
  const findSaved = (): void => {
    const haste = patience.haste();
    if (slot.locked || (!slot.readOnly && slot.look(haste) === "changed")) readAgain(haste);
  };
  /** Asks before a new run replaces a run the player wasn't asked about: another tab may just have started it. */
  const asksAgain = (): boolean => {
    const over = pending?.over;
    findSaved();
    if (!canContinue() || (over !== undefined && isRun(session.save(), over))) return false;
    screen = "confirm";
    shown = null;
    return true;
  };
  const flush = (): void => {
    if (dirty) save();
  };
  /** The page is being left, and nothing tries again after this. */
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
    const saveNow = (): void => {
      const haste = left();
      save(haste === "quick" ? "never" : haste);
    };
    // As the screen showed it, whatever the profile says once it is read again.
    const played = nightNow();
    // The last chance to find what the player has unlocked, and to keep what the profile hasn't of
    // the run that makes way.
    if (keeper?.read(left())) settleOthers(left());
    if (started) {
      if (settle(session)) dirty = true;
      if (dirty) saveNow();
      keeper?.leave(session.run, session.record());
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
      // Its number is all it takes from the player's profile.
      const today = daily();
      const { number = 1, provisional = false } = from ?? {};
      session = startRunSession(today.seed, sessionOptions, {
        ...today.start,
        number,
        provisional,
      });
    }
    // Whatever was counted before it started isn't this run, also if it has its seed.
    const counted = keeper === null ? [] : countedLike(keeper.profile, session.run).runs;
    note(false, { not: counted.filter((r) => r.seed === session.run.seed).map((r) => r.run) });
    night = null;
    earned.clear();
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
  /** The player is back at the oche. */
  const goOn = (): void => {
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
      if (stopped()) return;
      if (screen !== shown) {
        shown = screen;
        screenMs = 0;
      }
      screenMs += dtMs;
      if (keeper?.retry(dtMs, patience.haste())) profileRead("sometimes");
      tryAgain(dtMs);
    },
    step(input, dtMs) {
      if (screen !== null || stopped()) return [];
      shown = null;
      earned.step(dtMs);
      const step = session.step({ ...input, rematch: false }, dtMs);
      dirty = true;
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
    resultAction() {
      if (screen !== null || stopped() || session.state.phase !== "leg-over") return;
      if (session.run.status !== "playing") {
        screen = "summary";
        // It lists all of it.
        earned.clear();
      } else if (betweenScreen() !== null) {
        screen = betweenScreen();
      } else {
        session.nextLeg(guardMs);
        screen = betweenScreen();
        save();
      }
    },
    chooseOpponent(risk: Risk) {
      if (!awaitsChoice(session.run)) return;
      // Too soon after the cards came up: the press was meant for the screen before.
      if (!ready("choice", CHOICE_GUARD_MS)) return;
      session.choose(risk);
      session.nextLeg(guardMs);
      screen = null;
      save();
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
      // A run that isn't saved as it is goes on as it is.
      if (!dirty) findSaved();
      if (!canContinue()) {
        // It ended in another tab.
        screen = "title";
        pending = null;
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
      findSaved();
      if (canContinue() || slot.locked) screen = "confirm";
      else if (daily === null) screen = "style";
      else begin(null, "");
      shown = null;
    },
    confirmNewRun() {
      // Too soon after the question came up: the press was meant for New run.
      if (!ready("confirm") || pending === null) return;
      pending = { ...pending, over: session.save() };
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
    get earnedShown() {
      return earned.shown;
    },
    shopAction(action) {
      if (!ready("shop")) return { ok: false, reason: "closed" };
      const result = session.shop(action);
      if (result.ok) save();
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
      save();
    },
    pause,
    resume() {
      if (!paused || held) return;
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
      if (started) save(SAVE_WAIT_MS);
      paused = false;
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

/** Whether two saves are of the same run, which can have been given its number in between. */
function isRun(a: RunSave, b: RunSave): boolean {
  return (a.run.number === b.run.number && a.run.seed === b.run.seed) || isSameRun(a, b) === true;
}

/** A run another window has saved, and which sightings of such runs were its first and its last. */
interface ForeignRun {
  readonly save: RunSave;
  readonly first: number;
  readonly at: number;
}

/** One of the player's runs on the page. */
interface PageRun {
  /** How many saves of other windows had been seen as the file first held it, or null if it never did. */
  readonly since: number | null;
  /** Whether it came from the file. */
  readonly loaded: boolean;
  /** The numbers of runs with its seed that were counted before it started. */
  readonly not: readonly number[];
  /** As this page last stored, loaded or started it. */
  readonly as: RunSave;
}

/**
 * Whether `theirs`, another window's save, is the run `ours`: they started alike, and so did their first legs.
 * After that the two windows may each have played on. Null if it can't be told.
 */
function isSameRun(theirs: RunSave, ours: RunSave): boolean | null {
  const start = ({ seed, style, terms, unlocked, daily }: RunState): string =>
    JSON.stringify([seed, style, terms, unlocked, daily]);
  if (start(theirs.run) !== start(ours.run)) return false;
  const [leg, ourLeg] = [theirs, ours].map(({ run }) => run.results[0]);
  const [dart, ourDart] = [theirs, ours].map((save) => save.leg?.play.actions[0]);
  // Every try at a day's run starts alike. Other runs only do if the player types in a seed again.
  const isDaily = ours.run.daily !== undefined;
  if (leg !== undefined && ourLeg !== undefined) {
    return JSON.stringify(leg) === JSON.stringify(ourLeg) || (isDaily ? false : null);
  }
  if (leg === undefined && ourLeg === undefined) {
    if (dart !== undefined && ourDart !== undefined) {
      return JSON.stringify(dart) === JSON.stringify(ourDart);
    }
    if (dart === ourDart) return true;
  }
  return isDaily ? null : true;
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
