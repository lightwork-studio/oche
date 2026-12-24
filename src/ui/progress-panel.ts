import "./progress.css";
import type { MenuPress } from "../platform/controls";
import { dailyCards } from "./daily-panel";
import type { FocusLayer } from "./focus";
import {
  BOOK_PAGES,
  type BookPage,
  type HudBook,
  type HudEarned,
  type HudGoals,
} from "./progress-model";

/**
 * The record book and the notes of what was just earned, in the HUD's style (`progress.css`).
 *
 * **The book** is a wide card over the board with four pages: the lifetime stats, the unlocks, the
 * achievements and the days of the daily run. The title opens it. Its tabs take the focus as it opens; the left and right arrows
 * turn the page from anywhere in it, up, down, Page Up, Page Down, Home and End scroll the page, and
 * Escape goes back (`hud.ts`). With the mouse, the tabs, the wheel and the Back button do the same. A
 * press on it never reaches the game.
 *
 * **The notes** sit in the HUD's right column, under the leg's hazards, clear of the board. They take
 * no mouse, so a throw goes through them.
 */
export interface RecordBook {
  update(book: HudBook | null): void;
  /** The book, for the focus: sideways turns its pages, and up and down scroll the one that is open. */
  readonly layer: FocusLayer;
  dispose(): void;
}

export interface RecordBookOptions {
  readonly onBack: () => void;
  /** Whether something else on top takes the keys, such as the settings. */
  readonly blocked: () => boolean;
}

const LABELS: Readonly<Record<BookPage, string>> = {
  stats: "Stats",
  unlocks: "Unlocks",
  achievements: "Achievements",
  daily: "Daily",
};

/** How many pages on a press turns, and how far one scrolls, as a share of what is in view. */
const TURNS: Partial<Record<MenuPress, 1 | -1>> = {
  left: -1,
  pageLeft: -1,
  right: 1,
  pageRight: 1,
};
const SCROLLS: Partial<Record<MenuPress, number>> = { up: -0.2, down: 0.2 };

/** How far a key scrolls the page. */
const SCROLL_KEYS: Readonly<Record<string, number>> = {
  PageUp: -0.9,
  PageDown: 0.9,
};

export function createRecordBook(
  parent: HTMLElement,
  options: RecordBookOptions,
  win: Window = window,
): RecordBook {
  const box = el("div", "hud-screen hud-menu", "record-book");
  box.hidden = true;
  box.addEventListener("pointerdown", (e) => e.stopPropagation());
  const card = el("div", "hud-panel hud-card hud-book");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Record book");
  const title = el("div", "hud-result-title", "book-title");
  const tabs = el("div", "hud-book-tabs");
  tabs.setAttribute("role", "tablist");
  const page = el("div", "hud-book-page", "book-page");
  page.id = "hud-book-page";
  page.setAttribute("role", "tabpanel");
  // A page that scrolls takes the focus, so a screen reader and the keyboard get to all of it.
  page.tabIndex = 0;
  const note = el("div", "hud-menu-note", "book-note");
  const back = button("hud-action hud-action-quiet hud-book-back", "book-back", "Back", () =>
    options.onBack(),
  );
  const buttons = BOOK_PAGES.map((id) => {
    const tab = button("hud-book-tab", `book-tab-${id}`, LABELS[id], () => turnTo(id));
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", page.id);
    const count = el("span", "hud-book-count");
    tab.append(" ", count);
    tabs.append(tab);
    return { id, tab, count };
  });
  card.append(title, tabs, page, note, back);
  box.append(card);
  parent.append(box);

  let current: BookPage = "stats";
  let book: HudBook | null = null;
  let last = "";

  const draw = (): void => {
    if (book === null) return;
    for (const { id, tab, count } of buttons) {
      const on = id === current;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      count.textContent = id === "unlocks" || id === "achievements" ? book[id].count : "";
      if (id === "daily") tab.hidden = book.daily === null;
      if (on) page.setAttribute("aria-label", LABELS[id]);
    }
    page.dataset.page = current;
    page.replaceChildren(...cardsOf(book, current));
  };
  function turnTo(next: BookPage): void {
    if (next === current) return;
    current = next;
    draw();
    page.scrollTop = 0;
  }

  const press = (press: MenuPress): boolean => {
    const turn = TURNS[press];
    const scroll = SCROLLS[press];
    if (turn !== undefined) {
      const pages = BOOK_PAGES.filter((id) => id !== "daily" || book?.daily != null);
      const at = pages.indexOf(current) + turn + pages.length;
      const next = pages[at % pages.length] ?? current;
      turnTo(next);
      buttons.find((b) => b.id === next)?.tab.focus();
    } else if (scroll !== undefined) {
      page.scrollTop += scroll * page.clientHeight;
    } else {
      return false;
    }
    return true;
  };

  const onKey = (e: KeyboardEvent): void => {
    if (book === null || options.blocked() || e.ctrlKey || e.altKey || e.metaKey) return;
    const scroll = SCROLL_KEYS[e.key];
    if (scroll !== undefined) {
      page.scrollTop += scroll * page.clientHeight;
    } else if (e.key === "Home" || e.key === "End") {
      page.scrollTop = e.key === "Home" ? 0 : page.scrollHeight;
    } else {
      return;
    }
    e.preventDefault();
  };
  win.addEventListener("keydown", onKey);

  return {
    update(next) {
      const opened = next !== null && book === null;
      const closed = next === null && book !== null;
      box.hidden = next === null;
      book = next;
      if (closed) {
        const focused = win.document.activeElement;
        if (focused instanceof HTMLElement && box.contains(focused)) focused.blur();
        last = "";
        return;
      }
      if (next === null) return;
      if (opened) current = "stats";
      const key = JSON.stringify(next);
      if (key !== last) {
        last = key;
        title.textContent = next.title;
        note.hidden = next.note === null;
        note.textContent = next.note ?? "";
        draw();
      }
      if (opened) {
        page.scrollTop = 0;
        buttons[0]?.tab.focus();
      }
    },
    layer: {
      element: box,
      shown: () => book !== null,
      first: () => buttons.find((b) => b.id === current)?.tab,
      press,
    },
    dispose() {
      win.removeEventListener("keydown", onKey);
      box.remove();
    },
  };
}

function cardsOf(book: HudBook, page: BookPage): HTMLElement[] {
  if (page === "stats") return statCards(book);
  if (page === "daily") return book.daily === null ? [] : dailyCards(book.daily);
  return goalCards(book[page]);
}

function statCards({ statsLine, stats }: HudBook): HTMLElement[] {
  const tables = stats.map((group) => {
    const section = el("section", "hud-book-stats");
    const table = el("table", "hud-stats hud-summary");
    table.append(
      ...group.rows.map((row) => {
        const tr = el("tr");
        tr.append(text(el("td"), row.label), text(el("td"), row.value));
        return tr;
      }),
    );
    section.append(text(el("h3", "hud-book-head"), group.title), table);
    return section;
  });
  const columns = el("div", "hud-book-columns");
  columns.append(...tables);
  return [text(el("p", "hud-book-line"), statsLine), columns];
}

function goalCards({ line, goals }: HudGoals): HTMLElement[] {
  const list = el("ul", "hud-goals");
  list.append(
    ...goals.map((goal) => {
      const item = el("li", "hud-goal", `goal-${goal.id}`);
      item.dataset.done = String(goal.done);
      if (goal.rarity !== null) item.dataset.rarity = goal.rarity;
      const mark = el("span", "hud-goal-mark");
      mark.append(goalIcon(goal.done));
      const words = el("div", "hud-goal-words");
      words.append(
        text(el("div", "hud-goal-name"), goal.name),
        text(el("div", "hud-goal-how"), goal.how),
      );
      if (goal.gives !== null) words.append(text(el("div", "hud-goal-gives"), goal.gives));
      const bar = el("span", "hud-goal-bar");
      const fill = el("span", "hud-goal-fill");
      fill.style.transform = `scaleX(${goal.fraction.toFixed(4)})`;
      bar.append(fill);
      const at = el("div", "hud-goal-at");
      at.append(text(el("span", "hud-goal-progress"), goal.progress));
      if (!goal.done) at.append(bar);
      item.append(mark, words, at);
      return item;
    }),
  );
  return [text(el("p", "hud-book-line"), line), list];
}

/** What was just earned: a note each. */
export interface EarnedNotes {
  readonly element: HTMLElement;
  update(earned: readonly HudEarned[]): void;
}

export function createEarnedNotes(): EarnedNotes {
  const element = el("div", "hud-earned", "earned");
  element.setAttribute("role", "status");
  let shown: { readonly key: number; readonly note: HTMLElement }[] = [];
  return {
    element,
    update(earned) {
      // The ones that stay keep their element, so a screen reader reads only what is new.
      for (const old of shown) if (!earned.some((e) => e.key === old.key)) old.note.remove();
      shown = earned.map((e) => {
        const known = shown.find((s) => s.key === e.key);
        if (known !== undefined) return known;
        const note = el("div", "hud-panel hud-earned-note", `earned-${e.id}`);
        note.dataset.kind = e.kind;
        const words = el("div", "hud-goal-words");
        words.append(
          text(el("div", "hud-earned-tag"), e.tag),
          text(el("div", "hud-goal-name"), e.name),
          text(el("div", "hud-goal-how"), e.detail),
        );
        const mark = el("span", "hud-goal-mark");
        mark.append(goalIcon(true));
        note.append(mark, words);
        element.append(note);
        return { key: e.key, note };
      });
    },
  };
}

/** A rosette for what is done, a padlock for what isn't. */
export function goalIcon(done: boolean): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of done ? ROSETTE : PADLOCK) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

const ROSETTE = [
  "M12 3 a6 6 0 1 0 0.01 0 Z",
  "M9.6 9.2 L11.4 11 L14.6 7.6",
  "M8.4 14 L6.6 21 L12 18.2 L17.4 21 L15.6 14",
];
const PADLOCK = ["M6 11 h12 v9 h-12 Z", "M8.5 11 V8 a3.5 3.5 0 0 1 7 0 V11", "M12 14.5 v2.2"];

/** A button that takes the mouse, without the press reaching the game. */
function button(
  className: string,
  testId: string,
  label: string,
  onClick: () => void,
): HTMLButtonElement {
  const b = el("button", className, testId);
  b.type = "button";
  b.textContent = label;
  b.addEventListener("click", () => onClick());
  b.addEventListener("pointerdown", (e) => e.stopPropagation());
  return b;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  testId?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className !== "") element.className = className;
  if (testId !== undefined) element.dataset.testid = testId;
  return element;
}

function text<T extends HTMLElement>(element: T, content: string): T {
  element.textContent = content;
  return element;
}
