import { lengthText as mainLength } from "../../core/career/match/format";
import type { MatchLength } from "../../core/career/tour/types";
import type { Person } from "../../core/career/world/types";
import { count } from "../count";

/** How the career's screens write numbers, dates and names. Fixed English, whatever the system speaks. */

/** `£12,480`, and `−£40` with a real minus. */
export function money(pounds: number): string {
  const whole = Math.round(pounds);
  return `${whole < 0 ? "−" : ""}£${count(Math.abs(whole))}`;
}

/** Money that came in or went out: `+£1,250`, `−£120`. */
export function signedMoney(pounds: number): string {
  return Math.round(pounds) > 0 ? `+${money(pounds)}` : money(pounds);
}

/** `+3`, `−2` with a real minus, `0`. */
export function signed(n: number): string {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}`;
}

/** `87.4`. */
export function average(value: number): string {
  return value.toFixed(1);
}

/** `35%`, or a dash for nothing thrown. */
export function percent(share: number | null): string {
  return share === null ? "–" : `${Math.round(share * 100)}%`;
}

/** `1st`, `22nd`, `113th`. */
export function ordinal(n: number): string {
  const tens = n % 100;
  const end = tens > 10 && tens < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${end}`;
}

/** How a place moved: up is good, so 77 to 71 is 6. */
export interface Move {
  readonly by: number;
  /** `▲6`, `▼2`, or `–`. */
  readonly text: string;
  readonly tone: "up" | "down" | "same";
}

export function moveOf(before: number | null, now: number | null): Move | null {
  if (before === null || now === null) return null;
  const by = before - now;
  if (by === 0) return { by, text: "–", tone: "same" };
  return by > 0
    ? { by, text: `▲${by}`, tone: "up" }
    : { by, text: `▼${Math.abs(by)}`, tone: "down" };
}

/** `E. Vermeer`, as a table has room for. */
export function shortName({ first, last }: Pick<Person, "first" | "last">): string {
  // A letter with the marks on it, also one that takes more than one place in the text.
  return `${/^.\p{M}*/su.exec(first)?.[0] ?? ""}. ${last}`;
}

export function fullName({ first, last }: Pick<Person, "first" | "last">): string {
  return `${first} ${last}`;
}

/** An event in the middle of a sentence that needs the article: "the Seaside Classic", "the Harbour Open". */
export function withThe(name: string): string {
  return `the ${name.replace(/^The /, "")}`;
}

/** As the beginning of a sentence. */
export function sentence(text: string): string {
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

const MONTHS = [
  ["January", 31],
  ["February", 28],
  ["March", 31],
  ["April", 30],
  ["May", 31],
  ["June", 30],
  ["July", 31],
  ["August", 31],
  ["September", 30],
  ["October", 31],
  ["November", 30],
  ["December", 31],
] as const;

/** The weeks of a season. The one after the last is the first of the next. */
const WEEKS = 52;

/**
 * The season's calendar is always the same year: week 1 begins on Monday the 1st of January, and week 52
 * ends on the 30th of December. `day` is counted from the week's Monday, 0.
 */
export function dateOf(week: number, day = 0): { readonly month: string; readonly day: number } {
  let left = ((((week - 1) * 7 + day) % (WEEKS * 7)) + WEEKS * 7) % (WEEKS * 7);
  for (const [month, days] of MONTHS) {
    if (left < days) return { month, day: left + 1 };
    left -= days;
  }
  return { month: "December", day: 31 };
}

/** `12–18 March`, or `26 February – 4 March`. */
export function weekDates(week: number): string {
  return dates(week, 0, week, 6);
}

/** With the season in front when it isn't this one: `Season 2, 5–11 March`. */
export function inSeason(when: string, season: number, now: number): string {
  return season === now ? when : `Season ${season}, ${when}`;
}

/** From one day to another: `15 March`, `15–16 March`, `30 June – 1 July`. */
export function dates(week: number, day: number, toWeek: number, toDay: number): string {
  const [a, b] = [dateOf(week, day), dateOf(toWeek, toDay)];
  if (a.month !== b.month) return `${a.day} ${a.month} – ${b.day} ${b.month}`;
  return a.day === b.day ? `${a.day} ${a.month}` : `${a.day}–${b.day} ${a.month}`;
}

export const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export function dayName(day: number): string {
  return DAYS[((day % 7) + 7) % 7] ?? "";
}

/** `Best of 11 legs, two clear legs`, `First to 3 sets`. */
export function lengthText(length: MatchLength): string {
  return [
    mainLength(length),
    ...(length.clear ? ["two clear legs"] : []),
    ...(length.doubleIn ? ["double in"] : []),
  ].join(", ");
}

/** `1 title`, `3 titles`. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${count(n)} ${n === 1 ? one : many}`;
}
