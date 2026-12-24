import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { SHOP } from "../core/content/shop";
import { type DailyDay, dailyDay } from "../core/meta/daily";
import { contentVersion, dailyRun, dayOf, type RunDaily } from "../core/run/daily";
import type { HudNoticeKind, HudUnsaved } from "../ui/hud-model";
import {
  createRunGame,
  type RunGame,
  type RunSceneOptions,
  type SavedRun,
  shareProgress,
} from "./run-scene";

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
 * **The day** is asked as a daily run begins, and the run keeps it. The title asks again whenever it is
 * drawn, so it offers the new day's run after midnight, with the game open or not. An unfinished run of
 * another day can still be gone on with, for that day's score, until the player starts another.
 *
 * Without a profile (`RunSceneOptions.profile`) there is nowhere to keep a score, and no daily run.
 */
export interface DailyGame extends RunGame {
  /** Starts today's run, or asks first when an unfinished daily run would be lost. Only at the title. */
  startDaily(): void;
  /** Goes on with the daily run in the slot. Only at the title. */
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
  readonly inPlay: RunDaily | null;
  /** How the daily run's file was found, why it isn't saved, and what to tell the player about it. */
  readonly loaded: SavedRun["loaded"];
  readonly unsaved: HudUnsaved | null;
  readonly notice: HudNoticeKind | null;
}

export function createDailyGame(pageSeed: string, options: RunSceneOptions = {}): DailyGame {
  const now = options.now ?? (() => new Date());
  const shared = shareProgress(options);
  const { keeper } = shared;
  const other = createRunGame(pageSeed, options, shared);
  if (keeper === null) {
    const none: Pick<DailyGame, "startDaily" | "continueDaily" | "daily"> = {
      startDaily() {},
      continueDaily() {},
      daily: () => null,
    };
    return Object.assign(Object.create(other), none) as DailyGame;
  }

  const content = contentVersion(options.ladder ?? PLACEHOLDER_LADDER, GAME_CONTENT, SHOP);
  const daily = createRunGame(pageSeed, { ...options, start: "title" }, shared, () =>
    dailyRun(dayOf(now()), content),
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
  const own: Pick<
    DailyGame,
    "idle" | "flush" | "earnedShown" | "dispose" | "startDaily" | "continueDaily" | "daily"
  > = {
    idle(dtMs) {
      const [on, off] = dailyOn() ? [daily, otherRun] : [other, dailySaved];
      on.idle?.(dtMs);
      // Only here, where the game stands still anyway.
      if (on.paused !== true) off.standBy(dtMs);
    },
    flush() {
      other.flush();
      daily.flush();
    },
    get earnedShown() {
      return (other.earnedShown ?? 0) + (daily.earnedShown ?? 0);
    },
    dispose() {
      other.dispose?.();
      daily.dispose?.();
    },
    startDaily() {
      if (canStart()) daily.newRun?.();
    },
    continueDaily() {
      if (canStart()) daily.continueRun?.();
    },
    daily() {
      const day = dayOf(now());
      const { style, tier } = dailyRun(day, content).start;
      const { days } = keeper.profile.daily;
      const { canContinue, run, loaded, unsaved, notice } = dailySaved;
      return {
        ...{ day, content, style, tier, days, loaded, unsaved, notice },
        today: dailyDay(days, day, content),
        inPlay: canContinue ? (run?.daily ?? null) : null,
      };
    },
  };
  return Object.defineProperties(
    {},
    { ...routed, ...Object.getOwnPropertyDescriptors(own) },
  ) as DailyGame;
}
