import { DataError, readBoolean, readList, readNullable, readNumber, readObject } from "../plain";
import {
  betterDaily,
  type DailyScore,
  dailyScore,
  readContentVersion,
  readDay,
} from "../run/daily";
import type { RunState } from "../run/run";

/**
 * What the profile keeps of the daily runs (`run/daily.ts`): for each day played, how often, and the best
 * score of it.
 *
 * - **One entry for a day and a content version.** Scores of different versions can't be compared, so a day
 *   that was played before and after an update has two.
 * - **A try counts once**, as the profile first counts its run (`countRun`), and the best only ever gets
 *   better. So a run that is loaded again, from its backup too, changes neither.
 * - **Only so many days** (`DAILY_DAYS`). The one that was played longest ago makes way, and not the
 *   earliest date: with the clock set back, today's entry may have the earliest of all.
 */
export interface DailyDay {
  readonly day: string;
  /** The content version its runs were started with. */
  readonly content: string;
  /** The runs started. */
  readonly tries: number;
  /** The best score, or null while no leg was won and no run ended. */
  readonly best: DailyScore | null;
}

/** The most entries a profile keeps. Part of its format, as `COUNTED_RUNS` is. */
export const DAILY_DAYS = 30;

/** The most tries and points an entry says, far past what anybody plays. */
const MOST = Number.MAX_SAFE_INTEGER;

/** The entry of `day` under the content version `content`, or null. */
export function dailyDay(days: readonly DailyDay[], day: string, content: string): DailyDay | null {
  return days.find((d) => d.day === day && d.content === content) ?? null;
}

/**
 * `days` with the daily run `run` as far as it is played. `first` says that its try wasn't counted yet:
 * its day is then the one played last. `days` as they are for a run that is no daily run.
 */
export function countDaily(
  days: readonly DailyDay[],
  run: RunState,
  first: boolean,
): readonly DailyDay[] {
  if (run.daily === undefined) return days;
  const { day, content } = run.daily;
  const known = dailyDay(days, day, content);
  const next: DailyDay = {
    day,
    content,
    tries: Math.min(MOST, (known?.tries ?? 0) + (first || known === null ? 1 : 0)),
    best: betterDaily(known?.best ?? null, dailyScore(run)),
  };
  if (known !== null && !first) return days.map((d) => (d === known ? next : d));
  return [...days.filter((d) => d !== known), next].slice(-DAILY_DAYS);
}

/**
 * The days of two profiles in one: the better score of each, and the higher number of tries, since nobody
 * can say which of them the two have in common (`joinProfiles`). With days from both there is no order
 * they were played in, so they go by date then, and the latest stay. A day with two content versions goes
 * by those, whichever is the newer: so the same days stay in whatever order profiles are joined and
 * however often, and two PCs come to agree.
 */
export function joinDays(
  stays: readonly DailyDay[],
  other: readonly DailyDay[],
): readonly DailyDay[] {
  const joined = stays.map((d) => {
    const twin = dailyDay(other, d.day, d.content);
    if (twin === null) return d;
    return { ...d, tries: Math.max(d.tries, twin.tries), best: betterDaily(d.best, twin.best) };
  });
  const more = other.filter((d) => dailyDay(stays, d.day, d.content) === null);
  if (more.length === 0) return joined;
  return [...joined, ...more]
    .sort((a, b) => inOrder(a.day, b.day) || inOrder(a.content, b.content))
    .slice(-DAILY_DAYS);
}

function inOrder(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Whether joining `days` to `other` adds nothing to it: no day that there is room for, no more tries and no
 * better score.
 */
export function daysWithin(days: readonly DailyDay[], other: readonly DailyDay[]): boolean {
  return joinDays(other, days).every((d) => {
    const twin = dailyDay(other, d.day, d.content);
    return twin !== null && twin.tries === d.tries && twin.best === d.best;
  });
}

export function readDays(value: unknown, path: string): DailyDay[] {
  const count = (v: unknown, at: string, min = 0): number =>
    readNumber(v, at, { min, max: MOST, integer: true });
  const days = readList(
    value,
    path,
    (v, at): DailyDay => {
      const d = readObject(v, at, ["day", "content", "tries", "best"]);
      return {
        day: readDay(d.day, `${at}.day`),
        content: readContentVersion(d.content, `${at}.content`),
        tries: count(d.tries, `${at}.tries`, 1),
        best: readNullable(d.best, `${at}.best`, (v2, p) => {
          const s = readObject(v2, p, ["won", "legs", "points", "eased"]);
          return {
            won: readBoolean(s.won, `${p}.won`),
            legs: count(s.legs, `${p}.legs`),
            points: count(s.points, `${p}.points`),
            eased: readBoolean(s.eased, `${p}.eased`),
          };
        }),
      };
    },
    DAILY_DAYS,
  );
  days.forEach((d, i) => {
    if (dailyDay(days, d.day, d.content) !== days[i]) {
      throw new DataError(`${path} has ${d.day} twice under one content version`);
    }
  });
  return days;
}
