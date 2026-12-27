import type { Look } from "../../core/content/cast";
import type { MenuPress } from "../../platform/controls";
import { el, text } from "../menu-parts";
import { portrait } from "../portrait";
import type { Figure } from "./office-model";
import type { Curve } from "./player-model";

/** What the career's pages are put together from. */

/** Small capitals over a group. */
export function label(words: string): HTMLElement {
  return text(el("div", "career-label"), words);
}

export function heading(words: string, testId?: string): HTMLElement {
  return text(el("h2", "career-heading", testId), words);
}

/** A line of plain text, quiet unless it says otherwise. */
export function line(words: string, className = "career-quiet", testId?: string): HTMLElement {
  return text(el("div", className, testId), words);
}

export function box(className: string, ...children: readonly (Node | string)[]): HTMLElement {
  const element = el("div", className);
  element.append(...children);
  return element;
}

/** What scrolls on a page. A long list sees to itself (`long-list.ts`). */
export const SCROLLS = ".hud-scrolls:not(.career-list-scroll)";

/** Remembers where what scrolls in `root` is, and gives what puts it back there, also where it is made anew. */
export function rememberScrolled(root: HTMLElement, scrolls = ".hud-scrolls"): () => void {
  const all = (): readonly HTMLElement[] =>
    [root, ...root.querySelectorAll<HTMLElement>(scrolls)].filter((e) => e.matches(scrolls));
  // The first class is the name of what it is.
  const nameOf = (e: HTMLElement): string => `${e.classList[0]} ${e.dataset.of ?? ""}`;
  const before = all().map((e) => ({ name: nameOf(e), top: e.scrollTop, left: e.scrollLeft }));
  return () => {
    const after = all();
    for (const { name, top, left } of before) {
      const e = after.find((e) => nameOf(e) === name);
      if (e !== undefined) [e.scrollTop, e.scrollLeft] = [top, left];
    }
  };
}

/**
 * Draws `root` anew, and leaves what scrolls in it where it was. Otherwise it jumps to its start, and the next
 * press of the mouse finds something else under it.
 */
export function keepScrolled(root: HTMLElement, draw: () => void, scrolls = SCROLLS): void {
  const putBack = rememberScrolled(root, scrolls);
  draw();
  putBack();
}

/** Fills the card beside a list. That of another row, whose ID is `of`, starts at its top. */
export function fillCard(card: HTMLElement, of: string, children: readonly HTMLElement[]): void {
  const isOther = card.dataset.of !== of;
  card.dataset.of = of;
  card.replaceChildren(...children);
  if (isOther) card.scrollTop = 0;
}

/** Somebody's portrait in its frame. */
export function face(id: string, look: Look, testId = "career-face"): HTMLElement {
  const frame = el("div", "hud-portrait career-face", testId);
  frame.append(portrait(id, look));
  return frame;
}

/** Figures in pairs: what it is, and the number. */
export function figures(rows: readonly Figure[], testId: string): HTMLElement {
  const list = el("dl", "career-figures", testId);
  for (const { label: name, value } of rows) {
    const pair = el("div", "career-figure");
    pair.append(text(el("dt"), name), text(el("dd"), value));
    list.append(pair);
  }
  return list;
}

/** A bar from 0 to 100 that says its value in words beside it, never by its colour alone. */
export function meter(value: number, tone: string, name: string): HTMLElement {
  const bar = el("div", "career-meter");
  bar.dataset.tone = tone;
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", `${name}: ${value} of 100`);
  const fill = el("div", "career-meter-fill");
  fill.style.width = `${Math.max(0, Math.min(100, value))}%`;
  bar.append(fill);
  return bar;
}

/** A plain table for a few rows, with its first row as the head. */
export function table(
  head: readonly string[],
  rows: readonly { readonly cells: readonly (string | Node)[]; readonly you?: boolean }[],
  testId: string,
  kind = "",
): HTMLElement {
  const element = el("table", `career-table ${kind}`.trim(), testId);
  const top = el("tr");
  top.append(...head.map((words) => text(el("th"), words)));
  const thead = el("thead");
  thead.append(top);
  const body = el("tbody");
  for (const { cells, you } of rows) {
    const row = el("tr");
    row.dataset.you = String(you === true);
    row.append(
      ...cells.map((cell) => {
        const td = el("td");
        td.append(cell);
        return td;
      }),
    );
    body.append(row);
  }
  element.append(thead, body);
  return element;
}

/** Tabs over a page: the arrows go from one to the next, and so do the gamepad's page buttons. */
export interface Tabs<T extends string> {
  readonly element: HTMLElement;
  show(id: T): void;
  /** Opens the tab beside the one that is open, and says whether the press was for that. */
  turn(press: MenuPress): boolean;
}

export function createTabs<T extends string>(
  name: string,
  testId: string,
  tabs: readonly { readonly id: T; readonly name: string }[],
  onPick: (id: T) => void,
): Tabs<T> {
  const element = el("div", "career-tabs", testId);
  element.setAttribute("role", "tablist");
  element.setAttribute("aria-label", name);
  let open: T | null = null;
  const buttons = tabs.map(({ id, name: words }) => {
    const b = text(el("button", "career-tab", `${testId}-${id}`), words);
    b.type = "button";
    b.setAttribute("role", "tab");
    b.addEventListener("click", (e) => {
      if (e.detail > 0) b.blur();
      onPick(id);
    });
    element.append(b);
    return { id, b };
  });
  return {
    element,
    show(id) {
      open = id;
      for (const { id: other, b } of buttons) b.setAttribute("aria-selected", String(other === id));
    },
    turn(press) {
      const by = press === "pageLeft" ? -1 : press === "pageRight" ? 1 : 0;
      if (by === 0) return false;
      const at = tabs.findIndex(({ id }) => id === open);
      const next = tabs[(at + by + tabs.length) % tabs.length];
      if (next !== undefined) onPick(next.id);
      return true;
    },
  };
}

/** A list to pick from, with its name in front. */
export function picker<T extends string>(
  name: string,
  testId: string,
  options: readonly { readonly id: T; readonly name: string }[],
  value: T,
  onPick: (id: T) => void,
): { readonly row: HTMLLabelElement; pick(id: T): void } {
  const row = el("label", "career-field");
  const select = el("select", "hud-select career-select", testId);
  select.append(
    ...options.map((o) => {
      const option = text(el("option"), o.name);
      option.value = o.id;
      return option;
    }),
  );
  const pick = (id: T): void => {
    select.selectedIndex = options.findIndex((o) => o.id === id);
  };
  pick(value);
  select.addEventListener("change", () => {
    const picked = options[select.selectedIndex];
    if (picked !== undefined) onPick(picked.id);
  });
  row.append(text(el("span", "career-field-name"), name), select);
  return { row, pick };
}

const SVG = "http://www.w3.org/2000/svg";

/**
 * One line over the seasons. The marks and their numbers are HTML over the drawing, so they keep their
 * shape and their size of writing however wide it is.
 */
export function curve(view: Curve, testId: string): HTMLElement {
  const element = el("figure", "career-curve", testId);
  const caption = text(el("figcaption", "career-label"), view.title);
  caption.id = `${testId}-name`;
  element.setAttribute("aria-labelledby", caption.id);
  element.append(caption);
  const { points } = view;
  if (points.length < 2) {
    element.append(line(points[0] === undefined ? view.empty : `${points[0].text} so far.`));
    return element;
  }
  const values = points.map((p) => p.value);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const span = high - low || 1;
  const placed = points.map((p, i) => {
    const up = (p.value - low) / span;
    return {
      ...p,
      x: (i / (points.length - 1)) * 100,
      y: view.lowIsGood ? up * 100 : 100 - up * 100,
    };
  });
  const plot = el("div", "career-curve-plot");
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  for (const y of [0, 50, 100]) {
    const rule = document.createElementNS(SVG, "path");
    rule.setAttribute("d", `M0 ${y}H100`);
    rule.setAttribute("class", "career-curve-rule");
    svg.append(rule);
  }
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", placed.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(""));
  path.setAttribute("class", "career-curve-line");
  svg.append(path);
  plot.append(svg);
  const best = placed.reduce((a, b) => (view.lowIsGood === b.value < a.value ? b : a));
  placed.forEach((p, i) => {
    const dot = el("div", "career-curve-dot");
    dot.style.left = `${p.x}%`;
    dot.style.top = `${p.y}%`;
    dot.title = `${p.when}: ${p.text}`;
    // The number stands on the few that matter. All of them are in the table.
    if (points.length <= 6 || p === best || i === placed.length - 1) {
      const number = text(el("span", "career-curve-number"), p.text);
      // A line that climbs from the first point goes through the place over it, so that number is under it.
      const climbs = i === 0 && (placed[1]?.y ?? p.y) < p.y;
      const side = i === 0 ? "right" : i === placed.length - 1 ? "left" : "middle";
      number.dataset.side = climbs ? "below" : side;
      if (climbs) plot.dataset.below = "true";
      dot.append(number);
    }
    plot.append(dot);
  });
  const axis = el("div", "career-curve-axis");
  const [first, last] = [points[0], points.at(-1)];
  axis.append(text(el("span"), first?.when ?? ""), text(el("span"), last?.when ?? ""));
  element.append(plot, axis);
  return element;
}
