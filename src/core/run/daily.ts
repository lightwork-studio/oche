import { checksum } from "../checksum";
import { ECONOMY } from "../content/economy";
import type { Ladder } from "../content/ladder";
import type { ContentRegistry } from "../content/registry";
import type { ShopTable } from "../content/shop";
import { STYLES } from "../content/styles";
import { LEVEL_TIER, tierLadder, tierOf } from "../content/tiers";
import { DEFAULT_MATCH_CONFIG } from "../match/match";
import { DataError, readBoolean, readObject, readString } from "../plain";
import { DEFAULT_PLAY_TIMING } from "../play/play";
import { createRng } from "../rng";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { canonical, dealKey } from "./deal";
import type { NewRun, RunState } from "./run";
import { finalScore } from "./terms";

/**
 * The daily run: one run a day that is the same for everybody.
 *
 * **The day** is the date on the player's own clock (`dayOf`), and the run keeps the one it was started
 * on (`RunDaily.day`). So a run played past midnight, or through a change of the clock or the time
 * zone, stays that day's run.
 *
 * **The same for everybody.** The day gives the seed (`dailySeed`) and the starting style (`dailyStyle`).
 * The night is always the middle one (`DAILY_TIER`), with the hints on, and every upgrade can turn up,
 * unlocked or not. So nothing in a player's profile makes it easier or harder. The accessibility options
 * work as in any run. The one that makes the throw itself easier, the sway assist, is marked on the
 * score (`RunDaily.eased`), and refuses nothing.
 *
 * **The score** is what the run counts already (`dailyScore`): the legs won come first, then the run
 * score. A run that was won beats every one that wasn't.
 *
 * **The content version** (`contentVersion`) names the game's rules and numbers. Two scores can be compared
 * only under the same one. A run that goes on after an update keeps the one it was started with, as it
 * keeps its day: that is the version its seed's first leg was dealt from, and nobody can start another run
 * under it any more, so its score stands beside today's and never against it. Its later legs are dealt and
 * played with the new numbers all the same. So a score under the old version may be partly the new one's,
 * and nothing says so: it takes the place of a lower one that was played under the old version alone.
 */

/** What makes a run a daily run. */
export interface RunDaily {
  /** The day it is of, as `dayOf` writes it. */
  readonly day: string;
  /** The content version it was started with (`contentVersion`). */
  readonly content: string;
  /** Whether the player threw a dart of it with the sway eased (`PlayInput.swayLeft`). */
  readonly eased: boolean;
}

/** How a daily run went. */
export interface DailyScore {
  readonly won: boolean;
  /** Legs of the ladder won. */
  readonly legs: number;
  /** The run score, as the run's summary shows it (`finalScore`). */
  readonly points: number;
  /** Whether the sway was eased (`RunDaily.eased`). */
  readonly eased: boolean;
}

/** The night every daily run is played on: the middle one, which plays the ladder as it is written. */
export const DAILY_TIER = LEVEL_TIER;

/** What a `Date` says of the player's calendar. */
export type CalendarDate = Pick<Date, "getFullYear" | "getMonth" | "getDate">;

/**
 * The day `date` is on in the player's time zone, as `2026-12-24`. Always one that `isDay` takes, whatever
 * the clock says, since a day that can't be read back would keep the player's files from being saved.
 */
export function dayOf(date: CalendarDate): string {
  const year = date.getFullYear();
  if (!Number.isInteger(year)) return "1970-01-01";
  const digits = (n: number, length: number): string => String(n).padStart(length, "0");
  const clamped = Math.min(9999, Math.max(1, year));
  const day = `${digits(clamped, 4)}-${digits(date.getMonth() + 1, 2)}-${digits(date.getDate(), 2)}`;
  // The 29th of February of a year that was clamped.
  return isDay(day) ? day : `${digits(clamped, 4)}-01-01`;
}

/** Whether `text` is a day of the calendar, written as `dayOf` does. */
export function isDay(text: string): boolean {
  const [, year = 0, month = 0, day = 0] = (/^(\d{4})-(\d\d)-(\d\d)$/.exec(text) ?? []).map(Number);
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  return year >= 1 && day >= 1 && day <= days;
}

/** The seed of the daily run of `day`. */
export function dailySeed(day: string): string {
  return `daily-${day}`;
}

/** The ID of the starting style of the daily run of `day`, unlocked or not. */
export function dailyStyle(day: string): string {
  const rng = createRng(`${dailySeed(day)}/style`);
  const style = STYLES[rng.int(0, STYLES.length - 1)];
  if (style === undefined) throw new Error("the game has no starting style");
  return style.id;
}

/**
 * How the daily run of `day` starts, under the content version `content`: its seed, and what a run takes
 * at its start. It leaves the upgrades out, so that every one of them can turn up.
 */
export function dailyRun(
  day: string,
  content: string,
): {
  readonly seed: string;
  readonly start: Required<Pick<NewRun, "style" | "tier" | "hints" | "daily">>;
} {
  if (!isDay(day)) throw new RangeError(`${day} isn't a day`);
  return {
    seed: dailySeed(day),
    start: { style: dailyStyle(day), tier: DAILY_TIER, hints: true, daily: { day, content } },
  };
}

/**
 * The edition of the rules that are code and not numbers: how a dart lands and scores, what an effect
 * does, how the opponents throw, how a leg is dealt (`DRAW_EDITION` in `deal.ts` too), how the day's
 * style is drawn. It goes up by one when a change to them makes a daily run harder or easier with the same
 * numbers.
 */
const DAILY_EDITION = 3;

/**
 * Names the rules and numbers a daily run is played by: the checksum of all of them. The names and
 * descriptions of things aren't among them, so a corrected text changes nothing.
 */
export function contentVersion(ladder: Ladder, content: ContentRegistry, shop: ShopTable): string {
  const { spares, score } = tierOf(DAILY_TIER);
  return checksum(
    canonical([
      DAILY_EDITION,
      dealKey(tierLadder(ladder, DAILY_TIER), content),
      content.all.map(({ id, kind, rarity, traits, effect, levels }) => [
        id,
        kind,
        rarity,
        traits ?? [],
        effect,
        (levels ?? []).map((level) => level.numbers),
      ]),
      shop,
      STYLES.map(({ id, gear }) => [id, gear]),
      [DAILY_TIER, spares, score],
      ECONOMY,
      DEFAULT_THROW_PARAMS,
      DEFAULT_PLAY_TIMING,
      DEFAULT_MATCH_CONFIG,
    ]),
  );
}

/**
 * The score of the daily run `run` as far as it is played, or null for any other run, and for one that has
 * neither won a leg nor ended. It goes by the finished legs and only ever gets better as the run goes on,
 * so a run that is never finished still has the score it got to.
 */
export function dailyScore(
  run: Pick<RunState, "daily" | "status" | "results" | "score" | "terms">,
): DailyScore | null {
  if (run.daily === undefined) return null;
  const legs = run.results.filter((r) => r.won).length;
  if (legs === 0 && run.status === "playing") return null;
  return { won: run.status === "won", legs, points: finalScore(run), eased: run.daily.eased };
}

/**
 * Which of two scores is better: above 0 for `a`, below 0 for `b`, 0 for neither. A won run comes before
 * one that wasn't, then more legs won, then the higher run score. The same again without the sway eased
 * comes first.
 */
export function compareDaily(a: DailyScore, b: DailyScore): number {
  return (
    Number(a.won) - Number(b.won) ||
    a.legs - b.legs ||
    a.points - b.points ||
    Number(b.eased) - Number(a.eased)
  );
}

/** The better of two scores, where null is none. */
export function betterDaily(a: DailyScore | null, b: DailyScore | null): DailyScore | null {
  if (a === null || b === null) return a ?? b;
  return compareDaily(b, a) > 0 ? b : a;
}

/** A content version as `contentVersion` writes it: a checksum. */
const CONTENT_VERSION = /^[0-9a-f]{8}$/;

export function readDay(value: unknown, path: string): string {
  const day = readString(value, path, { maxLength: 10 });
  if (!isDay(day)) throw new DataError(`${path} isn't a day: ${JSON.stringify(day)}`);
  return day;
}

export function readContentVersion(value: unknown, path: string): string {
  return readString(value, path, { pattern: CONTENT_VERSION });
}

/** Reads what makes the run with `seed` a daily run: the seed must be the day's. */
export function readRunDaily(value: unknown, path: string, seed: string): RunDaily {
  const d = readObject(value, path, ["day", "content", "eased"]);
  const day = readDay(d.day, `${path}.day`);
  if (seed !== dailySeed(day)) {
    throw new DataError(`${path}.day: the daily run of ${day} doesn't have the seed ${seed}`);
  }
  return {
    day,
    content: readContentVersion(d.content, `${path}.content`),
    eased: readBoolean(d.eased, `${path}.eased`),
  };
}
