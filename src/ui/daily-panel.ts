import "./daily.css";
import {
  type HudDailyAsk,
  type HudDailyEntry,
  type HudDailyPage,
  keepNumbers,
} from "./daily-model";
import type { FocusLayer } from "./focus";
import { button, el, overlay, text } from "./menu-parts";

/**
 * What the daily run adds to the menus (`daily-model.ts`), in the HUD's style (`daily.css`): the title's
 * entry, the question about an unfinished one, and the record book's page.
 */

/** One of the title's two tiles, for the daily run and the career: a name and a small line under it. */
export function titleTile(
  id: string,
  onPress: () => void,
): Record<"tile" | "name" | "line", HTMLElement> & { readonly tile: HTMLButtonElement } {
  const tile = button("hud-action hud-action-quiet hud-menu-button hud-daily", id, "", onPress);
  const name = el("span", "hud-daily-name", id === "daily-run" ? "daily-name" : `${id}-name`);
  const line = el("span", "hud-daily-line", id === "daily-run" ? "daily-line" : `${id}-line`);
  tile.append(name, " ", line);
  return { tile, name, line };
}

/** The title's entry: one quiet button with the date and the best on it. */
export interface DailyEntry {
  readonly button: HTMLButtonElement;
  /** That the saved run is safe, under the button. */
  readonly safe: HTMLElement;
  update(entry: HudDailyEntry | null): void;
}

/** `onStart` gets the day that was on the button, so what it says is what is played. */
export function createDailyEntry(onStart: (day: string) => void): DailyEntry {
  let day = "";
  const { tile: start, name, line } = titleTile("daily-run", () => onStart(day));
  const safe = el("div", "hud-menu-hint", "daily-safe");
  safe.id = "hud-menu-daily-safe";
  start.setAttribute("aria-describedby", safe.id);
  return {
    button: start,
    safe,
    update(entry) {
      start.hidden = entry === null;
      safe.hidden = entry === null || entry.safe === null;
      safe.textContent = entry?.safe ?? "";
      if (entry === null) return;
      day = entry.day;
      name.textContent = entry.name;
      line.textContent = keepNumbers(entry.line);
    },
  };
}

/** The question before another daily run takes the place of an unfinished one. */
export interface DailyQuestion {
  update(ask: HudDailyAsk | null): void;
  readonly layer: FocusLayer;
  dispose(): void;
}

export interface DailyQuestionOptions {
  readonly onGoOn: () => void;
  readonly onStart: () => void;
  readonly onBack: () => void;
}

export function createDailyQuestion(
  parent: HTMLElement,
  options: DailyQuestionOptions,
  win: Window = window,
): DailyQuestion {
  const { box, card } = overlay("daily-question", "Unfinished daily run");
  const title = el("div", "hud-result-title", "daily-question-title");
  const line = el("div", "hud-result-line", "daily-question-line");
  const uncounted = el("div", "hud-menu-hint hud-daily-uncounted", "daily-question-uncounted");
  const goOn = button("hud-action hud-menu-button", "daily-go-on", "Go on with it", () =>
    options.onGoOn(),
  );
  const start = button(
    "hud-action hud-action-danger hud-menu-button",
    "daily-start",
    "Start again",
    () => options.onStart(),
  );
  const back = button("hud-action hud-action-quiet hud-menu-button", "daily-back", "Back", () =>
    options.onBack(),
  );
  card.append(title, line, uncounted, goOn, start, back);
  parent.append(box);
  let shown = false;
  return {
    update(ask) {
      const opened = ask !== null && !shown;
      const closed = ask === null && shown;
      shown = ask !== null;
      box.hidden = ask === null;
      if (closed) {
        const focused = win.document.activeElement;
        if (focused instanceof HTMLElement && box.contains(focused)) focused.blur();
      }
      if (ask === null) return;
      title.textContent = ask.title;
      line.textContent = ask.line;
      uncounted.hidden = ask.uncounted === null;
      uncounted.textContent = ask.uncounted ?? "";
      start.textContent = ask.start;
      if (opened) goOn.focus();
    },
    layer: { element: box, shown: () => shown, first: () => goOn },
    dispose: () => box.remove(),
  };
}

/** The record book's page: a line for each day. */
export function dailyCards({ line, rows }: HudDailyPage): HTMLElement[] {
  const head = text(el("p", "hud-book-line"), line);
  if (rows.length === 0) return [head];
  const table = el("table", "hud-stats hud-daily-days", "daily-days");
  table.append(
    ...rows.map((row) => {
      const tr = el("tr");
      const day = text(el("td"), row.day);
      if (row.note !== null) day.append(text(el("div", "hud-daily-note"), row.note));
      tr.append(day, text(el("td"), row.best), text(el("td"), row.tries));
      return tr;
    }),
  );
  return [head, table];
}
