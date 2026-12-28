import type { MenuPress } from "../../platform/controls";
import { el, text } from "../menu-parts";
import type { CalendarEvent, MonthSheet, SheetBar, SheetWeek } from "./calendar-model";
import { DAYS } from "./format";
import { HELD_MS } from "./long-list";

/**
 * A month on paper, Monday to Sunday, with its events as bars over their days. Like a long list
 * (`long-list.ts`) it takes the focus once, as a whole, and the arrows move a cursor in it: left and right go
 * through a week's events, up and down to the line or the week over or under it. At its edges they leave it.
 * Home and End go to the month's first and last event. Enter, the gamepad's button or a second click open the
 * event the cursor is on.
 */
export interface SheetView {
  readonly element: HTMLElement;
  /** What takes the focus. */
  readonly control: HTMLElement;
  /** Shows a month, with the cursor on one of its events. `isSame` is for the month that is there already. */
  show(sheet: MonthSheet, cursor: number, isSame: boolean): void;
  /** Takes a press while the sheet has the focus. */
  press(press: MenuPress): boolean;
}

export interface SheetOptions {
  readonly testId: string;
  readonly label: string;
  /** The cursor is on an event now. */
  readonly onCursor: (event: CalendarEvent) => void;
  readonly onOpen: () => void;
  /** Page up and down turn to the month before or after. */
  readonly onTurn: (by: 1 | -1) => void;
}

/** A bar with its week's place on the sheet. */
interface Placed extends SheetBar {
  readonly row: number;
}

export type Way = "up" | "down" | "left" | "right";

/** The event an arrow leads to from the one at `from`, or null at the sheet's edge. */
export function nextOn({ weeks }: MonthSheet, from: number, way: Way): number | null {
  const bars = weeks.flatMap((week, row) => week.bars.map((bar): Placed => ({ ...bar, row })));
  const own = bars.filter(({ at }) => at === from);
  // An event over several weeks is left from its last one, or upwards from its first.
  const here = way === "up" || way === "left" ? own[0] : own.at(-1);
  if (here === undefined) return null;
  const others = bars.filter(({ at }) => at !== from);
  if (way === "left" || way === "right") {
    const by = way === "right" ? 1 : -1;
    const ahead = others
      .filter(({ row }) => row === here.row)
      .filter((b) => by * inWeek(b, here) > 0)
      .sort((a, b) => by * inWeek(a, b));
    return ahead[0]?.at ?? null;
  }
  const by = way === "down" ? 1 : -1;
  const line = ({ row, lane }: Placed): number => by * (row * 10 + lane);
  const away = (b: Placed): number => Math.max(0, b.from - here.to, here.from - b.to);
  const next = others
    .filter((b) => line(b) > line(here) && (b.row !== here.row || away(b) === 0))
    // The nearest line that has anything, and there what is most nearly under or over it.
    .sort((a, b) => by * (a.row - b.row) || away(a) - away(b) || line(a) - line(b));
  return next[0]?.at ?? null;
}

/** The order of two bars in a week. */
function inWeek(a: SheetBar, b: SheetBar): number {
  return a.from - b.from || a.lane - b.lane;
}

export function createMonthSheet(options: SheetOptions): SheetView {
  const { testId } = options;
  const control = el("div", "career-month-sheet", testId);
  control.tabIndex = 0;
  control.setAttribute("role", "listbox");
  const title = el("div", "career-month-sheet-title", `${testId}-title`);
  const head = el("div", "career-month-sheet-head");
  for (const e of [title, head]) e.setAttribute("aria-hidden", "true");
  head.append(el("span"), ...DAYS.map((day) => text(el("span"), day.slice(0, 3))));
  // It scrolls as the long lists do (`showCursor`).
  const scroller = el(
    "div",
    "career-list-scroll career-month-sheet-weeks hud-scrolls career-fades",
  );
  control.append(title, head, scroller);

  let sheet: MonthSheet = { title: null, weeks: [], events: [], now: -1, empty: null };
  let cursor = -1;
  let held = { at: Number.NEGATIVE_INFINITY, press: "" as string };

  const barsAt = (at: number): readonly HTMLElement[] => [
    ...scroller.querySelectorAll<HTMLElement>(`[data-at="${at}"]`),
  ];
  const setCursor = (next: number, scrolls: boolean): void => {
    const event = sheet.events[next];
    for (const bar of scroller.querySelectorAll<HTMLElement>("[data-cursor]")) {
      delete bar.dataset.cursor;
      if (bar.role === "option") bar.setAttribute("aria-selected", "false");
    }
    cursor = event === undefined ? -1 : next;
    const [first, ...rest] = barsAt(cursor);
    if (event === undefined || first === undefined) {
      control.removeAttribute("aria-activedescendant");
      return;
    }
    for (const bar of [first, ...rest]) bar.dataset.cursor = "true";
    first.setAttribute("aria-selected", "true");
    control.setAttribute("aria-activedescendant", first.id);
    if (scrolls) scrollTo(first);
    options.onCursor(event);
  };
  /**
   * Brings a bar's week into view, clear of the edges where the sheet fades out. It scrolls the sheet only,
   * never the page round it.
   */
  const scrollTo = (bar: HTMLElement): void => {
    const week = bar.parentElement;
    if (week === null) return;
    const edge = week.offsetHeight / 2;
    const [top, bottom] = [week.offsetTop - edge, week.offsetTop + week.offsetHeight + edge];
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    else if (bottom > scroller.scrollTop + scroller.clientHeight) {
      scroller.scrollTop = bottom - scroller.clientHeight;
    }
  };
  const open = (): void => {
    if (cursor >= 0) options.onOpen();
  };

  control.addEventListener("click", (e) => {
    const bar = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-at]") : null;
    if (bar === null) {
      // The gamepad's press on the sheet, and not the mouse's beside the bars.
      if (e.detail === 0) open();
      return;
    }
    const at = Number(bar.dataset.at);
    if (at === cursor) open();
    else setCursor(at, true);
  });
  control.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === "Enter" || e.key === " ") {
      if (!e.repeat) open();
    } else if (e.key === "PageDown") options.onTurn(1);
    else if (e.key === "PageUp") options.onTurn(-1);
    else if (e.key === "Home") setCursor(0, true);
    else if (e.key === "End") setCursor(sheet.events.length - 1, true);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  return {
    element: control,
    control,
    show(next, at, isSame) {
      const { scrollTop } = scroller;
      sheet = next;
      title.hidden = next.title === null;
      title.textContent = next.title ?? "";
      control.setAttribute("aria-label", [options.label, next.title ?? []].flat().join(", "));
      const drawn = new Set<number>();
      scroller.replaceChildren(
        ...next.weeks.map((week) => weekRow(week, next.events, testId, drawn)),
      );
      scroller.scrollTop = isSame ? scrollTop : 0;
      setCursor(at, !isSame);
    },
    press(press) {
      if (press !== "up" && press !== "down" && press !== "left" && press !== "right") return false;
      const now = performance.now();
      const again = held.press === press && now - held.at < HELD_MS;
      held = { at: now, press };
      const next = nextOn(sheet, cursor, press);
      // At its edge the next press leaves the sheet, but not one that is still held.
      if (next === null) return again;
      setCursor(next, true);
      return true;
    },
  };
}

/** One week with its dates and bars. `drawn` has the events that a week before it has shown already. */
function weekRow(
  { week, label, isNow, days, bars }: SheetWeek,
  events: readonly CalendarEvent[],
  testId: string,
  drawn: Set<number>,
): HTMLElement {
  const row = el("div", "career-week", `${testId}-week-${week}`);
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", label);
  row.dataset.now = String(isNow);
  const number = text(el("div", "career-week-number"), `wk ${week}`);
  number.setAttribute("aria-hidden", "true");
  row.append(number);
  days.forEach(({ day, isOther, isToday }, i) => {
    const cell = el("div", "career-day");
    cell.setAttribute("aria-hidden", "true");
    cell.style.gridColumn = String(i + 2);
    cell.dataset.other = String(isOther);
    cell.dataset.today = String(isToday);
    cell.dataset.weekend = String(i > 4);
    cell.append(text(el("span"), String(day)));
    row.append(cell);
  });
  for (const { at, from, to, lane, begins, ends } of bars) {
    const event = events[at];
    if (event === undefined) continue;
    const bar = el("div", "career-event-bar", `${testId}-${event.event}`);
    bar.dataset.at = String(at);
    bar.dataset.look = event.look;
    bar.dataset.major = String(event.major);
    bar.dataset.begins = String(begins);
    bar.dataset.ends = String(ends);
    bar.style.gridColumn = `${from + 2} / ${to + 3}`;
    bar.style.gridRow = String(lane + 2);
    bar.title = event.label;
    if (drawn.has(at)) {
      // It is the same event, which has been read out already.
      bar.setAttribute("aria-hidden", "true");
      bar.dataset.testid = `${testId}-${event.event}-on`;
    } else {
      bar.id = `${testId}-${at}`;
      bar.setAttribute("role", "option");
      bar.setAttribute("aria-selected", "false");
      bar.setAttribute("aria-label", event.label);
      drawn.add(at);
    }
    bar.dataset.yours = String(event.result?.yours === true);
    const { long, less } = wordsOn(event, to - from + 1);
    const marks = (event.look === "entered" ? TICK : 0) + (event.major ? TICK : 0);
    if (long === less) bar.append(...wordsOf(long));
    else {
      bar.dataset.room = String(roomFor(long, marks));
      const [more, few] = [
        el("span", "career-event-bar-long"),
        el("span", "career-event-bar-less"),
      ];
      more.append(...wordsOf(long));
      few.append(...wordsOf(less));
      bar.append(more, few);
    }
    row.append(bar);
  }
  return row;
}

/** What is written on a bar: the event's name, how it went, or both. */
interface Words {
  readonly name: string;
  readonly result: string;
}

/** How wide a bar's writing can be (`data-room`), in em. The style shows the lesser words where a bar isn't wider. */
const ROOMS = [4.5, 5.5, 6, 6.5, 7, 7.5, 8.5, 10, 12.5, 15, 24] as const;
/** What a tick or a star takes with the gap after it, in em. */
const TICK = 1.2;
/** Between the name and the result. */
const GAP = 0.4;
/** What a single day has room for in the usual window. */
const ONE_DAY = 7.5;
/** And every day of a longer bar in the narrowest one. */
const LEAST = 3.3;

/** How wide letters are in the bars' type, at their boldest and rounded up. */
const WIDTHS: readonly (readonly [letters: RegExp, em: number])[] = [
  [/[ ']/, 0.26],
  [/[ijlI.]/, 0.34],
  [/[frt-]/, 0.42],
  [/[csvxzJ]/, 0.51],
  [/[FLSTY]/, 0.58],
  [/[mw]/, 0.83],
  [/[MW]/, 0.93],
  [/\p{Lu}/u, 0.72],
];
const WIDTH = 0.58;

/** What a bar of so many days says where it has room, and where it hasn't. */
export function wordsOn(
  { name, short, tiny, result }: CalendarEvent,
  days: number,
): { readonly long: Words; readonly less: Words } {
  const plain = (words: string): Words => ({ name: words, result: "" });
  const bare = plain(days > 2 ? name : days === 2 ? short : tiny);
  if (result === null) {
    const long = plain(days > 1 ? name : short);
    return { long: long.name === bare.name ? bare : long, less: bare };
  }
  const { brief } = result;
  // How the player did counts more than the name. How somebody else did doesn't.
  const less =
    brief === null
      ? bare
      : ([name, short, tiny]
          .map((words): Words => ({ name: words, result: brief }))
          .find((words) => days > 1 && widthOf(words) <= days * LEAST) ?? {
          name: "",
          result: brief,
        });
  if (days > 1) return { long: { name, result: result.text }, less };
  const long = [result.text, ...(result.brief === null ? [] : [result.brief])]
    .flatMap((how) => [short, tiny].map((words): Words => ({ name: words, result: how })))
    .find((words) => widthOf(words) <= ONE_DAY);
  // Somebody's long name may leave no room for the event's.
  return { long: long ?? plain(short), less };
}

function wordsOf({ name, result }: Words): readonly HTMLElement[] {
  return [
    ...(name === "" ? [] : [text(el("span", "career-event-bar-name"), name)]),
    ...(result === "" ? [] : [text(el("span", "career-event-bar-result"), result)]),
  ];
}

function widthOf({ name, result }: Words): number {
  const letters = [...name, ...result].reduce(
    (sum, letter) => sum + (WIDTHS.find(([some]) => some.test(letter))?.[1] ?? WIDTH),
    0,
  );
  return letters + (name === "" || result === "" ? 0 : GAP);
}

function roomFor(words: Words, marks: number): number {
  const width = widthOf(words) + marks;
  return ROOMS.find((room) => width <= room) ?? ROOMS[ROOMS.length - 1] ?? 0;
}
