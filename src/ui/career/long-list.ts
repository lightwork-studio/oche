import type { MenuPress } from "../../platform/controls";
import { el, text } from "../menu-parts";

/**
 * A long table one can stay in: a ranking, a season's calendar. It takes the focus once, as a whole, and
 * the arrows move a cursor in it, faster while they are held. At its ends they leave it. Page up and down,
 * Home and End go further. Enter, the gamepad's button or a second click open the row the cursor is on.
 */
export interface LongList {
  readonly element: HTMLElement;
  /** What takes the focus. */
  readonly control: HTMLElement;
  /** Shows these rows. If they are those it has already, it stays where it is scrolled to. */
  show(rows: readonly ListRow[], cursor: number): void;
  /** Puts the cursor on a row, in the middle of the list. */
  find(index: number): void;
  /** Takes a press while the list has the focus. */
  press(press: MenuPress): boolean;
}

export interface ListRow {
  readonly id: string;
  readonly cells: readonly (string | Node)[];
  readonly you?: boolean;
  /** Drawn quieter: over, or closed. */
  readonly quiet?: boolean;
  /** A heading over the row, such as a month. */
  readonly head?: string | null;
  /** The line under the row, with what it says. */
  readonly line?: string | null;
}

export interface LongListOptions {
  readonly testId: string;
  readonly label: string;
  /** The columns' names. Their widths are the style's (`--cols`). */
  readonly columns: readonly string[];
  readonly kind: string;
  /** The cursor is on a row now. */
  readonly onCursor: (row: ListRow) => void;
  readonly onOpen: (row: ListRow) => void;
}

/** Presses closer together than this are one that is held, and after so many of them it goes faster. */
const HELD_MS = 220;
const FASTER: readonly (readonly [presses: number, by: number])[] = [
  [18, 5],
  [7, 2],
  [0, 1],
];

const centre = (scroller: HTMLElement, { offsetTop, offsetHeight }: HTMLElement): void => {
  scroller.scrollTop = offsetTop + (offsetHeight - scroller.clientHeight) / 2;
};

/** Brings the row the cursor is on to the middle of the page's list, if it isn't in view. */
export function showCursor(page: HTMLElement): void {
  const item = page.querySelector<HTMLElement>('.career-list-scroll [aria-selected="true"]');
  const scroller = item?.closest<HTMLElement>(".career-list-scroll");
  if (item == null || scroller == null) return;
  const { scrollTop, clientHeight } = scroller;
  const [top, bottom] = [item.offsetTop, item.offsetTop + item.offsetHeight];
  if (top < scrollTop || bottom > scrollTop + clientHeight) centre(scroller, item);
}

export function createLongList(options: LongListOptions): LongList {
  const { testId, kind } = options;
  const element = el("div", `career-list ${kind}`);
  const head = el("div", "career-list-head");
  head.setAttribute("aria-hidden", "true");
  head.append(...options.columns.map((name) => text(el("span"), name)));
  const control = el("div", "career-list-rows", testId);
  control.tabIndex = 0;
  control.setAttribute("role", "listbox");
  control.setAttribute("aria-label", options.label);
  // The rows scroll inside, so what fades out at the edges isn't the light round the list.
  const scroller = el("div", "career-list-scroll hud-scrolls career-fades");
  control.append(scroller);
  element.append(head, control);

  let rows: readonly ListRow[] = [];
  let items: readonly HTMLElement[] = [];
  let cursor = -1;
  let held = { at: Number.NEGATIVE_INFINITY, press: "" as string, times: 0 };

  const setCursor = (index: number, block: ScrollLogicalPosition | null): void => {
    const next = Math.max(0, Math.min(rows.length - 1, index));
    const [row, item] = [rows[next], items[next]];
    if (row === undefined || item === undefined) return;
    items[cursor]?.setAttribute("aria-selected", "false");
    item.setAttribute("aria-selected", "true");
    control.setAttribute("aria-activedescendant", item.id);
    control.dataset.cursor = row.id;
    if (block !== null) scrollTo(item, block);
    if (next === cursor) return;
    cursor = next;
    options.onCursor(row);
  };
  /** Scrolls the list only, never the page round it. */
  const scrollTo = (item: HTMLElement, block: ScrollLogicalPosition): void => {
    const [top, bottom] = [item.offsetTop, item.offsetTop + item.offsetHeight];
    const { clientHeight, scrollTop } = scroller;
    const edge = item.offsetHeight;
    if (block === "center") centre(scroller, item);
    else if (top - edge < scrollTop) scroller.scrollTop = top - edge;
    else if (bottom + edge > scrollTop + clientHeight) {
      scroller.scrollTop = bottom + edge - clientHeight;
    }
  };
  const open = (): void => {
    const row = rows[cursor];
    if (row !== undefined) options.onOpen(row);
  };

  control.addEventListener("click", (e) => {
    const item = e.target instanceof Element ? e.target.closest("[role=option]") : null;
    // Without a row it is the gamepad's press on the list.
    const at = item === null ? cursor : items.indexOf(item as HTMLElement);
    if (at < 0) return;
    if (at === cursor) open();
    else setCursor(at, "nearest");
  });
  control.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const page = Math.max(1, Math.floor(scroller.clientHeight / (items[0]?.offsetHeight || 1)) - 2);
    if (e.key === "Enter" || e.key === " ") {
      if (!e.repeat) open();
    } else if (e.key === "PageDown") setCursor(cursor + page, "nearest");
    else if (e.key === "PageUp") setCursor(cursor - page, "nearest");
    else if (e.key === "Home") setCursor(0, "nearest");
    else if (e.key === "End") setCursor(rows.length - 1, "nearest");
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  return {
    element,
    control,
    show(next, at) {
      const same =
        at === cursor &&
        next.length === rows.length &&
        next.every(({ id }, i) => id === rows[i]?.id);
      const { scrollTop } = scroller;
      rows = next;
      cursor = -1;
      const all: HTMLElement[] = [];
      const made: HTMLElement[] = [];
      rows.forEach((row, i) => {
        if (row.head != null) all.push(text(el("div", "career-list-group"), row.head));
        const item = el("div", "career-row", `${testId}-${row.id}`);
        item.id = `${testId}-${i}`;
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", "false");
        item.dataset.you = String(row.you === true);
        item.dataset.quiet = String(row.quiet === true);
        for (const cell of row.cells) {
          const span = el("span");
          span.append(cell);
          item.append(span);
        }
        made.push(item);
        all.push(item);
        if (row.line != null) {
          const cut = el("div", "career-cut", `${testId}-cut`);
          cut.append(text(el("span"), row.line));
          all.push(cut);
        }
      });
      items = made;
      scroller.replaceChildren(...all);
      control.hidden = rows.length === 0;
      if (same) scroller.scrollTop = scrollTop;
      setCursor(at, same ? null : "center");
    },
    find: (index) => setCursor(index, "center"),
    press(press) {
      if (press !== "up" && press !== "down") return false;
      const now = performance.now();
      const again = held.press === press && now - held.at < HELD_MS;
      held = { at: now, press, times: again ? held.times + 1 : 0 };
      const by = FASTER.find(([presses]) => held.times >= presses)?.[1] ?? 1;
      const to = press === "down" ? 1 : -1;
      // At its end the next press leaves the list, but not one that is still held.
      const end = to === 1 ? cursor >= rows.length - 1 : cursor <= 0;
      if (end) return again;
      setCursor(cursor + to * by, "nearest");
      return true;
    },
  };
}
