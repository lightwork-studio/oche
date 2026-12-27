import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER, venueOf } from "../core/content/ladder";
import { SHOP } from "../core/content/shop";
import { type DailyDay, dailyDay } from "../core/meta/daily";
import {
  contentVersion,
  dailyRun,
  dailyScore,
  dayOf,
  isDay,
  type RunDaily,
} from "../core/run/daily";
import { startRunSession } from "../core/run/session";
import type { HudDailyInput } from "../ui/daily-model";
import type { HudNoticeKind, HudUnsaved } from "../ui/hud-model";
import { widestRadius } from "./board/changeover";
import {
  createRunGame,
  type RunGame,
  type RunSceneOptions,
  type SavedRun,
  SCREEN_GUARD_MS,
  shareProgress,
} from "./run-scene";
import type { RoomId } from "./venue";
import { venueIdOf } from "./venues";

/**
 * The player's two runs in one game: the daily run (`core/run/daily.ts`), and the other one.
 *
 * **Neither can lose the other.** Each is played by a game of its own (`createRunGame`), from a save slot of
 * its own, and all they share is the player's profile. So a run stopped in the middle waits at the title
 * while the other one is played, and starting one never asks about the other, or touches it.
 *
 * **One of them is on.** The other one's game is at its title then, and nothing the player does reaches it.
 * At the title it is the other run's game that is on, whose title is the game's: the daily run comes on
 * when it is started or gone on with, and is off again with its own title.
 *
 * **The day** that is played is the one the button says, and the run keeps it. The title asks the clock
 * whenever it is drawn, so it offers the new day's run after midnight, with the game open or not. The press
 * says which day was on the button, so not even one in the moment before it changes plays another. An
 * unfinished run is gone on with, whatever its day, until the player starts one in its place.
 *
 * Without a profile (`RunSceneOptions.profile`) there is nowhere to keep a score, and no daily run.
 */
export interface DailyGame extends RunGame {
  /**
   * Starts the run of `day`, which is today when it is left out, or asks first when an unfinished daily run
   * would be lost. At the title and on the summary of a daily run.
   */
  startDaily(day?: string): void;
  /** Goes on with the daily run in the slot. At the title and on that question. */
  continueDaily(): void;
  /** What the title says of the daily run, or null where there is none. */
  daily(): DailyView | null;
}

export interface DailyView {
  /** Today, on the player's clock. */
  readonly day: string;
  /** The game's content version, which scores are compared under. */
  readonly content: string;
  /** What today's run is played with, by ID. */
  readonly style: string;
  readonly tier: string;
  /** The player's tries and best of today under this content version, or null before the first. */
  readonly today: DailyDay | null;
  /** The last days played, in the order they were played, those of other content versions too. */
  readonly days: readonly DailyDay[];
  /** The run `continueDaily` goes on with, which may be another day's, or null for none. */
  readonly inPlay: (RunDaily & { readonly leg: number; readonly legs: number }) | null;
  /** How the daily run's file was found, why it isn't saved, and what to tell the player about it. */
  readonly loaded: SavedRun["loaded"];
  readonly unsaved: HudUnsaved | null;
  readonly notice: HudNoticeKind | null;
}

/** A room, and how far its widest board reaches (`OcheGame.nextWidest`), or null for the board on show's. */
interface Room {
  readonly venue: RoomId;
  readonly widest: number | null;
}

export function createDailyGame(pageSeed: string, options: RunSceneOptions = {}): DailyGame {
  const now = options.now ?? (() => new Date());
  const shared = shareProgress(options);
  const { keeper } = shared;
  const inDaily = options.start === "daily";
  const other = createRunGame(pageSeed, inDaily ? { ...options, start: "title" } : options, shared);
  if (keeper === null) {
    shared.runs[0]?.showMissed();
    const none: Pick<DailyGame, "startDaily" | "continueDaily" | "daily"> = {
      startDaily() {},
      continueDaily() {},
      daily: () => null,
    };
    return Object.assign(Object.create(other), none) as DailyGame;
  }

  const ladder = options.ladder ?? PLACEHOLDER_LADDER;
  const content = contentVersion(ladder, GAME_CONTENT, SHOP);
  /** The day the player asked for last. The question about an unfinished run says it, and the run is of it. */
  let asked = dayOf(now());
  const daily = createRunGame(
    pageSeed,
    { ...options, start: inDaily ? "play" : "title" },
    shared,
    () => dailyRun(asked, content),
  );
  const [otherRun, dailySaved] = shared.runs as [SavedRun, SavedRun];
  const atTitle = (game: RunGame): boolean => game.screen === "title";
  const dailyOn = (): boolean => !atTitle(daily);
  const canStart = (): boolean => !dailyOn() && atTitle(other);

  // Everything the page asks for is the game's that is on.
  const routed: PropertyDescriptorMap = {};
  for (const key of Object.keys(other) as (keyof RunGame)[]) {
    routed[key] = { enumerable: true, get: () => (dailyOn() ? daily : other)[key] };
  }
  /**
   * How long the title, or the daily run's question, has been up, up to the title's guard time. The daily run
   * is the one thing on the title that starts at once, so a double click on the button that led there mustn't.
   */
  let titleMs = SCREEN_GUARD_MS;
  /** Does `leave`, which may lead to the title. */
  const leaving = (leave: () => void): void => {
    const was = canStart();
    leave();
    if (!was && canStart()) titleMs = 0;
  };
  const start = (day = dayOf(now())): void => {
    if (canStart() ? titleMs < SCREEN_GUARD_MS : daily.screen !== "summary") return;
    asked = isDay(day) ? day : dayOf(now());
    titleMs = 0;
    daily.newRun?.();
  };
  /**
   * At the title, the summary of a run that ended without the player seeing it comes up first. With one of
   * each kind, the second comes after the first.
   */
  const showMissed = (): void => {
    for (const run of [otherRun, dailySaved]) if (canStart()) run.showMissed();
  };
  /** The room of the leg `game` is at, and the one it says is next. */
  const roomOf = ({ venue, state }: RunGame): Room => ({ venue, widest: widestRadius(state) });
  const ahead = ({ nextVenue }: RunGame): Room | null =>
    nextVenue == null ? null : { venue: nextVenue, widest: null };
  let starts: { readonly day: string; readonly room: Room } | null = null;
  /** The room a new daily run of `day` starts in, whose board depends on the day's style. */
  const newRoom = (day: string): Room => {
    if (starts?.day !== day) {
      const { seed, start } = dailyRun(day, content);
      const { state } = startRunSession(seed, { ladder, content: GAME_CONTENT, shop: SHOP }, start);
      const venue = venueIdOf(venueOf(ladder, 0).id);
      starts = { day, room: { venue, widest: widestRadius(state) } };
    }
    return starts.room;
  };
  /**
   * The room to get ready behind what is on show, where one press may change it. The scene gets one ready at
   * a time, so the first of these that isn't on show already:
   *
   * - **At the title,** the daily run's, unfinished or new, since its button goes there at once. A new run of
   *   the other kind has a style to be picked first, and its room gets ready behind that.
   * - **At the daily run's question,** a new one's, and then the title's. The room on show is the unfinished
   *   run's already.
   * - **While the daily run is paused,** the title's. But between two legs the next leg's stays ready, if it is
   *   another one, since the player is more likely to go on. Behind the settings (`held`) there is no way to it.
   * - **On its summary,** another try's or the new day's, whichever the button starts, since that one starts at
   *   once. A short wait on the way to the title costs the player nothing. Then the title's.
   *
   * It waits for the title's guard time after a press that has changed the room, so that this press doesn't
   * have to build another one too.
   */
  const nextRoom = (): Room | null => {
    const on = roomOf(dailyOn() ? daily : other);
    const first = (...rooms: Room[]): Room | null =>
      rooms.find((r) => r.venue !== on.venue || r.widest !== on.widest) ?? null;
    const settled = titleMs >= SCREEN_GUARD_MS;
    if (dailyOn()) {
      const next = ahead(daily);
      if (daily.paused === true && !daily.held) {
        const moves = daily.screen !== "summary" && next !== null && next.venue !== on.venue;
        return moves ? next : first(roomOf(other));
      }
      if (daily.screen === "summary") return first(newRoom(dayOf(now())), roomOf(other));
      if (daily.screen === "confirm") return settled ? first(newRoom(asked), roomOf(other)) : null;
      return next;
    }
    if (other.screen !== "title" && other.screen !== "book") return ahead(other);
    if (!settled) return null;
    return first(dailySaved.canContinue ? roomOf(daily) : newRoom(dayOf(now())));
  };
  /** Whether what the title has to tell about a file is about the daily run's: the other's comes first. */
  const tellsDaily = (): boolean =>
    !dailyOn() && atTitle(other) && otherRun.notice === null && dailySaved.notice !== null;
  const view = (): DailyView => {
    const day = dayOf(now());
    const { style, tier } = dailyRun(day, content).start;
    const { days } = keeper.profile.daily;
    const { canContinue, run, loaded, unsaved, notice } = dailySaved;
    return {
      ...{ day, content, style, tier, days, loaded, unsaved, notice },
      today: dailyDay(days, day, content),
      inPlay:
        canContinue && run?.daily !== undefined
          ? { ...run.daily, leg: run.leg, legs: run.legs }
          : null,
    };
  };
  /** The daily run as the HUD gets it. */
  const shown = (): HudDailyInput => {
    const { run } = dailySaved;
    const on = dailyOn();
    const all = view();
    if (!on || run?.daily === undefined) return { ...all, on, asked, run: null };
    const { day, content: played } = run.daily;
    const kept = dailyDay(all.days, day, played);
    // As the profile counts it: a day that made way for others doesn't come back.
    const late = kept !== null && run.number > keeper.profile.daily.since;
    const counts = keeper.counts(run) ? "all" : late ? "day" : "nothing";
    return { ...all, on, asked, run: { day, score: dailyScore(run), kept, counts } };
  };
  const own: Pick<
    DailyGame,
    | "nextVenue"
    | "nextWidest"
    | "idle"
    | "flush"
    | "leave"
    | "earnedShown"
    | "dispose"
    | "newRun"
    | "back"
    | "resume"
    | "settingsOver"
    | "quitToMenu"
    | "dismissNotice"
    | "hudRun"
    | "startDaily"
    | "continueDaily"
    | "daily"
  > = {
    get nextVenue() {
      return nextRoom()?.venue ?? null;
    },
    get nextWidest() {
      return nextRoom()?.widest ?? null;
    },
    idle(dtMs) {
      const [on, off] = dailyOn() ? [daily, otherRun] : [other, dailySaved];
      on.idle?.(dtMs);
      titleMs = Math.min(SCREEN_GUARD_MS, titleMs + dtMs);
      // Only here, where the game stands still anyway.
      if (on.paused !== true) off.standBy(dtMs);
      showMissed();
    },
    flush() {
      other.flush();
      daily.flush();
    },
    leave(leftMs) {
      other.leave(leftMs);
      daily.leave(leftMs);
      // The runs get the numbers a profile read this late has for them, before it counts them.
      if (keeper.read(leftMs())) for (const run of [otherRun, dailySaved]) run.settle(leftMs());
      keeper.save(leftMs());
    },
    get earnedShown() {
      return (other.earnedShown ?? 0) + (daily.earnedShown ?? 0);
    },
    dispose() {
      other.dispose?.();
      daily.dispose?.();
    },
    newRun(seed) {
      if (dailyOn()) start();
      else other.newRun?.(seed);
    },
    back() {
      leaving(() => (dailyOn() ? daily : other).back?.());
    },
    // Another tab may have the run by now, and then these lead to the title too.
    resume() {
      leaving(() => (dailyOn() ? daily : other).resume?.());
    },
    settingsOver(open) {
      leaving(() => (dailyOn() ? daily : other).settingsOver?.(open));
    },
    quitToMenu() {
      leaving(() => (dailyOn() ? daily : other).quitToMenu?.());
    },
    dismissNotice() {
      (dailyOn() || tellsDaily() ? daily : other).dismissNotice?.();
    },
    hudRun() {
      const run = (dailyOn() ? daily : other).hudRun();
      return run === null ? null : { ...run, daily: shown() };
    },
    startDaily: start,
    continueDaily() {
      if (canStart() || daily.screen === "confirm") daily.continueRun?.();
    },
    daily: view,
  };
  showMissed();
  return Object.defineProperties(
    {},
    { ...routed, ...Object.getOwnPropertyDescriptors(own) },
  ) as DailyGame;
}
