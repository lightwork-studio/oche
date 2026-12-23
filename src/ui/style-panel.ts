import "./style.css";
import { goalIcon } from "./progress-panel";
import type { HudStyleCard, HudStyles } from "./style-model";

/**
 * The starting styles, to pick one for a new run (`style.css`): a card of card stock each, with what
 * the style does for the player in green ink and what it costs in claret, and a sign before each line,
 * so the two never differ by colour alone. One that isn't open has a padlock, what opens it and how
 * far the player is.
 *
 * A click on a card starts the run with it, and so does its key (1 to 4). As the screen opens the
 * focus is on the style of the last run, so Enter starts with that; the arrow keys move the focus. A
 * locked card takes the focus too, to be read, and does nothing. Escape goes back (`hud.ts`). A press
 * on the screen never reaches the game.
 */
export interface StylePanel {
  update(styles: HudStyles | null): void;
  dispose(): void;
}

export interface StylePanelOptions {
  readonly onChoose: (style: string) => void;
  readonly onBack: () => void;
  /** Whether something else on top takes the keys, such as the settings. */
  readonly blocked: () => boolean;
}

/** How far each arrow key moves the focus, in cards along a row or in rows. */
const STEPS: Readonly<Record<string, { readonly by: "card" | "row"; readonly to: 1 | -1 }>> = {
  ArrowLeft: { by: "card", to: -1 },
  ArrowRight: { by: "card", to: 1 },
  ArrowUp: { by: "row", to: -1 },
  ArrowDown: { by: "row", to: 1 },
};

/** The sign before a line, by what it does for the player. */
const SIGNS = { good: "+", bad: "\u2212", plain: "\u00b7" } as const;

export function createStylePanel(
  parent: HTMLElement,
  options: StylePanelOptions,
  win: Window = window,
): StylePanel {
  const box = el("div", "hud-screen hud-menu", "style-choice");
  box.hidden = true;
  box.addEventListener("pointerdown", (e) => e.stopPropagation());
  const card = el("div", "hud-panel hud-card hud-styles");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Pick your darts");
  const title = el("div", "hud-result-title", "style-title");
  const line = el("div", "hud-result-line", "style-line");
  const list = el("div", "hud-style-cards", "style-cards");
  const back = button("hud-action hud-action-quiet hud-style-back", "style-back", () =>
    options.onBack(),
  );
  back.textContent = "Back";
  card.append(title, line, list, back);
  box.append(card);
  parent.append(box);

  let shown: HudStyles | null = null;
  let buttons: HTMLButtonElement[] = [];
  let last = "";

  /** Where the focus is along the cards, or -1. */
  const focusedCard = (): number =>
    (buttons as (Element | null)[]).indexOf(win.document.activeElement);

  const choose = (style: HudStyleCard | undefined): void => {
    if (style !== undefined && style.lock === null) options.onChoose(style.id);
  };
  const draw = (styles: HudStyles): void => {
    title.textContent = styles.title;
    line.textContent = styles.line;
    const at = focusedCard();
    buttons = styles.cards.map((style) => styleCard(style, () => choose(style)));
    list.replaceChildren(...buttons);
    // A card drawn again keeps the focus it had.
    buttons[at]?.focus();
  };

  /** How many cards one row down is, as the window's shape has them stand; 1 when they all share one. */
  const rowStep = (): number => {
    const across = buttons.filter((b) => b.offsetTop === buttons[0]?.offsetTop).length;
    return across === buttons.length ? 1 : across;
  };

  const onKey = (e: KeyboardEvent): void => {
    if (shown === null || options.blocked() || e.ctrlKey || e.altKey || e.metaKey) return;
    const focused = win.document.activeElement;
    const { cards } = shown;
    if (e.key === "Enter" || e.key === " ") {
      // A key held down since the screen before isn't a pick. A focused button takes a fresh press as
      // its own click, and after a click elsewhere the first style still has it.
      if (e.repeat) e.preventDefault();
      else if (!(focused instanceof HTMLButtonElement) && e.key === "Enter") {
        e.preventDefault();
        choose(cards.find((c) => c.first));
      }
      return;
    }
    if (e.repeat) return;
    const step = STEPS[e.key];
    const byKey = cards.find((c) => e.code === `Digit${c.key}` || e.code === `Numpad${c.key}`);
    if (byKey !== undefined) {
      choose(byKey);
    } else if (step !== undefined) {
      const from = focusedCard();
      const first = cards.findIndex((c) => c.first);
      const by = step.to * (step.by === "row" ? rowStep() : 1);
      const to = from < 0 ? first : (from + by + buttons.length) % buttons.length;
      buttons[to]?.focus();
    } else {
      return;
    }
    e.preventDefault();
  };
  win.addEventListener("keydown", onKey);

  return {
    update(next) {
      const opened = next !== null && shown === null;
      const closed = next === null && shown !== null;
      box.hidden = next === null;
      shown = next;
      if (closed) {
        // Once hidden a card would keep the focus, where Space would press it again.
        const focused = win.document.activeElement;
        if (focused instanceof HTMLElement && box.contains(focused)) focused.blur();
      }
      if (next === null) return;
      const key = JSON.stringify(next);
      if (key !== last) {
        last = key;
        draw(next);
      }
      if (opened) buttons[next.cards.findIndex((c) => c.first)]?.focus();
    },
    dispose() {
      win.removeEventListener("keydown", onKey);
      box.remove();
    },
  };
}

function styleCard(style: HudStyleCard, onPick: () => void): HTMLButtonElement {
  const b = button("hud-style hud-cardstock", `style-${style.id}`, onPick);
  b.dataset.locked = String(style.lock !== null);
  b.dataset.first = String(style.first);
  b.setAttribute("aria-label", style.label);
  if (style.lock !== null) b.setAttribute("aria-disabled", "true");
  const head = el("span", "hud-style-head");
  head.append(text(el("span", "hud-style-tag"), style.tag), text(el("span", "hud-key"), style.key));
  const lines = el("span", "hud-style-lines");
  lines.append(
    ...style.lines.map(({ text: words, tone }) => {
      const line = el("span", "hud-style-line");
      line.dataset.tone = tone;
      line.append(text(el("span", "hud-style-sign"), SIGNS[tone]), text(el("span"), words));
      return line;
    }),
  );
  b.append(
    head,
    text(el("span", "hud-style-name"), style.name),
    text(el("span", "hud-style-about"), style.about),
    lines,
  );
  if (style.lock !== null) {
    const { how, progress, fraction } = style.lock;
    const lock = el("span", "hud-style-lock", `style-lock-${style.id}`);
    const mark = el("span", "hud-style-padlock");
    mark.append(goalIcon(false));
    const words = el("span", "hud-style-how");
    words.append(text(el("span"), how), text(el("span", "hud-style-progress"), progress));
    const bar = el("span", "hud-style-bar");
    const fill = el("span", "hud-style-fill");
    fill.style.transform = `scaleX(${fraction.toFixed(4)})`;
    bar.append(fill);
    lock.append(mark, words, bar);
    b.append(lock);
  } else if (style.record !== null) {
    b.append(text(el("span", "hud-style-record"), style.record));
  }
  return b;
}

/** A button that takes the mouse, without the press reaching the game. */
function button(className: string, testId: string, onClick: () => void): HTMLButtonElement {
  const b = el("button", className, testId);
  b.type = "button";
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
