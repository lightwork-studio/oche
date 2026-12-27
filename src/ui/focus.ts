import { BINDINGS, isKey } from "../platform/bindings";
import type { MenuPress } from "../platform/controls";
import { type Box, type Direction, nextInGrid, type Place } from "./focus-grid";

/**
 * The focus of every screen, for the arrow keys and the gamepad: one system for the menus, the shop, the
 * cards, the styles, the record book and the settings, and for the pages to come. Which control is next is
 * worked out from where they are (`focus-grid.ts`).
 *
 * A screen is a **layer**, added once. The one on show that was added last has the focus. A layer only says
 * where the focus starts, and what a press does there that isn't about the focus (the shop's Reroll,
 * the book's pages). Its controls are the buttons, switches, sliders, lists and fields on show in it, and
 * need nothing done to them. One that is off is left out, unless it is only marked so (`aria-disabled`), to
 * be read.
 *
 * - **Keyboard:** the arrows move the focus. Left and right belong to a slider, a list or a text field
 *   while it has the focus. Tab, Enter and Space work as in any page, but Enter presses a button only once
 *   while it is held. Where the player has put these
 *   controls on keys of their own, those do the same.
 * - **Gamepad:** the stick and the arrows' pad move it, the bottom button presses. Left and right change a
 *   slider or a list. While the gamepad is in use something on the screen always has the focus, and
 *   `data-device` on the HUD has it drawn (`focus.css`).
 *
 * A list that is only read has the focus where it is longer than its place (`.hud-scrolls`): up and down
 * scroll it, and leave it at its ends.
 *
 * A control that is drawn again, such as an offer that was just bought, keeps the focus: by its test ID,
 * or else the nearest one takes it. That is for a player with the keys. A click with the mouse focuses a
 * control too, but Enter then goes on from the screen, and must not press what stands where the click was.
 *
 * Once a notice over the screen is put away, what had the focus before it has it again. If nothing had it,
 * nothing has it now, except that with the gamepad it starts over. A second press right after that does
 * nothing: it was meant for the notice.
 */
export interface FocusLayer {
  readonly element: HTMLElement;
  shown(): boolean;
  /** What has the focus first, or when nothing had it as the player moved it `to` somewhere. */
  first?(to: Direction | null): HTMLElement | null | undefined;
  /** Takes a press for itself, and says whether it did. */
  press?(press: MenuPress): boolean;
}

export interface FocusSystem {
  /** Adds a layer over the ones before it. */
  add(layer: FocusLayer): void;
  /** Handles what the gamepad pressed, and says whether anything on a screen took it. */
  press(press: MenuPress): boolean;
  /** Puts the focus back where it belongs. The HUD calls it on every frame. */
  keep(gamepad: boolean): void;
  dispose(): void;
}

export interface FocusOptions {
  /** Called when the focus moves by an arrow or the gamepad. */
  readonly onMove?: () => void;
  /** What lies over every layer, such as a notice: its controls count as the layer's own while it shows. */
  readonly floating?: HTMLElement;
  readonly window?: Window;
}

const CONTROLS = 'button, input, select, [tabindex="0"]';
/** How far one step of the gamepad moves a slider. */
const SLIDER_STEP = 5;
/** How long after a press on a notice's button the next one does nothing, unless the focus was moved since. */
const NOTICE_GUARD_MS = 700;

export function createFocusSystem(options: FocusOptions = {}): FocusSystem {
  const win = options.window ?? window;
  const doc = win.document;
  const layers: FocusLayer[] = [];
  /** What had the focus last, so it can be found again once it is drawn anew. */
  let last: {
    readonly layer: FocusLayer;
    readonly element: HTMLElement;
    readonly box: DOMRect;
    /** Whether a press of the mouse put the focus there, and no key has been used on it since. */
    byMouse: boolean;
  } | null = null;
  /** What had the focus before a floating control took it. */
  let under: HTMLElement | null = null;
  /** When a key or the gamepad last pressed a floating control, unless the focus was moved since. */
  let pressedAt = Number.NEGATIVE_INFINITY;
  /** Whether the mouse was pressed after the last key or button. */
  let mouse = false;

  const top = (): FocusLayer | null => layers.filter((l) => l.shown()).at(-1) ?? null;
  const focusedIn = (layer: FocusLayer): HTMLElement | null => {
    const { activeElement } = doc;
    const inside = (root: HTMLElement | undefined): boolean =>
      root?.contains(activeElement) === true;
    return activeElement instanceof HTMLElement &&
      (inside(layer.element) || inside(options.floating))
      ? activeElement
      : null;
  };
  /** The controls of `layer`, with the floating ones. */
  const controlsIn = (layer: FocusLayer): HTMLElement[] => {
    const { floating } = options;
    const own = controlsOf(layer.element);
    if (floating === undefined || floating === layer.element) return own;
    return [...own, ...controlsOf(floating)];
  };
  const floats = (element: HTMLElement): boolean => options.floating?.contains(element) === true;
  const note = (layer: FocusLayer, element: HTMLElement): void => {
    if (!floats(element)) under = null;
    else if (last?.layer !== layer) under = null;
    else if (!floats(last.element)) under = last.element;
    last = { layer, element, box: placeOf(element), byMouse: mouse };
  };
  const focus = (layer: FocusLayer, element: HTMLElement): void => {
    element.focus();
    // All of what it stands on, such as the item a button buys.
    const whole = element.closest(".hud-offer, .hud-owned") ?? element;
    whole.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    note(layer, element);
  };
  const start = (layer: FocusLayer, to: Direction | null): void => {
    const all = controlsIn(layer);
    const wanted = layer.first?.(to);
    const element = wanted != null && all.includes(wanted) ? wanted : all[0];
    if (element !== undefined) focus(layer, element);
  };
  /** `element` among `all`, also when it was drawn anew: by its test ID. */
  const likeness = (all: readonly HTMLElement[], element: HTMLElement): HTMLElement | undefined => {
    const id = element.dataset.testid;
    return all.find((e) => e === element || (id !== undefined && e.dataset.testid === id));
  };
  /** The floating control that had the focus is gone, so what had it before has it again, or nothing. */
  const giveBack = (layer: FocusLayer, byMouse: boolean): void => {
    const back = under === null ? undefined : likeness(controlsIn(layer), under);
    last = null;
    under = null;
    if (back !== undefined && !byMouse) focus(layer, back);
    else focusedIn(layer)?.blur();
  };
  /** The focus is lost with the element that had it: its likeness has it now, or the nearest. */
  const again = (layer: FocusLayer): boolean => {
    if (last === null || last.layer !== layer) return false;
    const { element, box } = last;
    const all = controlsIn(layer);
    const same = likeness(all, element);
    const away = (e: HTMLElement): number => {
      const b = placeOf(e);
      return Math.hypot(
        b.left + b.right - box.left - box.right,
        b.top + b.bottom - box.top - box.bottom,
      );
    };
    const next =
      same ??
      all.reduce<HTMLElement | null>(
        (best, e) => (best === null || away(e) < away(best) ? e : best),
        null,
      );
    if (next === null) return false;
    focus(layer, next);
    return true;
  };

  const move = (layer: FocusLayer, to: Direction): void => {
    pressedAt = Number.NEGATIVE_INFINITY;
    const from = focusedIn(layer);
    if (from === null) {
      start(layer, to);
    } else if (from.matches(".hud-scrolls") && scroll(from, to)) {
      return;
    } else {
      const all = controlsIn(layer);
      const at = all.indexOf(from);
      if (at < 0) start(layer, to);
      else {
        const next = all[nextInGrid(placesOf(all), at, to)];
        if (next === undefined || next === from) return;
        focus(layer, next);
      }
    }
    options.onMove?.();
  };

  /** Whether a press now is the second of a double press on a notice. */
  const isSecond = (): boolean => win.performance.now() - pressedAt < NOTICE_GUARD_MS;
  const onFloating = (e: MouseEvent): void => {
    // A click by a key or the gamepad.
    if (e.detail === 0) pressedAt = win.performance.now();
  };

  const onKey = (e: KeyboardEvent): void => {
    // The browser presses a button again and again while Enter is held.
    if (e.repeat && e.key === "Enter" && e.target instanceof HTMLButtonElement) {
      e.preventDefault();
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
    const layer = top();
    if (layer === null) return;
    if (e.key === "Tab") pressedAt = Number.NEGATIVE_INFINITY;
    if ((isKey(e, "confirm") || e.code === "Space") && isSecond()) {
      e.preventDefault();
      // Without a focus, Enter is also the way on.
      e.stopImmediatePropagation();
      return;
    }
    const focused = focusedIn(layer);
    // The browser presses with Enter by itself.
    if (isKey(e, "confirm") && !BINDINGS.confirm.keys.includes(e.code)) {
      if (e.repeat || focused === null || isTextField(focused)) return;
      if (focused.getAttribute("aria-disabled") === "true") return;
      e.preventDefault();
      // The key may also be the way on, and what it pressed may have opened another screen by now.
      e.stopImmediatePropagation();
      focused.click();
      return;
    }
    // On the arrows the pages are the layer's own to turn, with left and right.
    const page = (["pageLeft", "pageRight"] as const).find((p) => isKey(e, p));
    if (page !== undefined && !BINDINGS[page].keys.includes(e.code) && layer.press?.(page)) {
      e.preventDefault();
      return;
    }
    const to = DIRECTIONS.find((d) => isKey(e, d));
    if (to === undefined) return;
    if ((to === "left" || to === "right") && focused !== null && takesSideways(focused)) {
      // The browser only knows the arrows.
      if (!BINDINGS[to].keys.includes(e.code) && change(focused, to)) e.preventDefault();
      return;
    }
    if (layer.press?.(to) !== true) move(layer, to);
    e.preventDefault();
  };
  const onPress = (): void => {
    mouse = true;
    pressedAt = Number.NEGATIVE_INFINITY;
  };
  const onAnyKey = (): void => {
    mouse = false;
    if (last !== null && last.element === doc.activeElement) last.byMouse = false;
  };
  // On the way down, before a panel keeps its keys and presses to itself.
  win.addEventListener("pointerdown", onPress, { capture: true });
  win.addEventListener("keydown", onAnyKey, { capture: true });
  win.addEventListener("keydown", onKey, { capture: true });
  options.floating?.addEventListener("click", onFloating);

  return {
    add: (layer) => layers.push(layer),
    press(press) {
      onAnyKey();
      const layer = top();
      if (layer === null) return false;
      if (press === "confirm" && isSecond()) return true;
      if (layer.press?.(press) === true) return true;
      const focused = focusedIn(layer);
      switch (press) {
        case "up":
        case "down":
        case "left":
        case "right":
          if (focused === null || !change(focused, press)) move(layer, press);
          return true;
        case "confirm":
          if (focused === null) start(layer, null);
          else if (focused.getAttribute("aria-disabled") !== "true") focused.click();
          return true;
        default:
          return false;
      }
    },
    keep(gamepad) {
      const layer = top();
      if (layer === null) return;
      if (last?.layer === layer && floats(last.element) && !isShown(last.element)) {
        giveBack(layer, last.byMouse);
        return;
      }
      const focused = focusedIn(layer);
      if (focused !== null) {
        if (last?.element !== focused) note(layer, focused);
        return;
      }
      // With the keyboard the focus only comes back to what lost it by being drawn again. What gave it
      // up, after a click for instance, meant to.
      const lost =
        last !== null &&
        last.layer === layer &&
        !last.byMouse &&
        (!last.element.isConnected || isOff(last.element));
      if (!gamepad && !lost) {
        last = null;
        return;
      }
      if (!again(layer) && gamepad) start(layer, null);
      else if (!gamepad && focusedIn(layer) === null) last = null;
    },
    dispose() {
      win.removeEventListener("pointerdown", onPress, { capture: true });
      win.removeEventListener("keydown", onAnyKey, { capture: true });
      win.removeEventListener("keydown", onKey, { capture: true });
      options.floating?.removeEventListener("click", onFloating);
      layers.length = 0;
    },
  };
}

const DIRECTIONS = ["up", "down", "left", "right"] as const;

/** The controls on show in `root` that can take the focus. */
function controlsOf(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(CONTROLS)].filter((e) => !isOff(e) && isShown(e));
}

function isShown(element: HTMLElement): boolean {
  return element.getClientRects().length > 0;
}

function isOff(element: HTMLElement): boolean {
  return "disabled" in element && element.disabled === true;
}

/** Where a control counts as being: a setting is its whole row, so rows of different controls line up. */
function placeOf(element: HTMLElement): DOMRect {
  return (element.closest<HTMLElement>("label") ?? element).getBoundingClientRect();
}

/**
 * Where `controls` are, each with the list it scrolls with, where that is longer than its place. What is placed
 * out of the flow goes with what it is placed in, so the shop's buttons under its list don't scroll with it.
 */
function placesOf(controls: readonly HTMLElement[]): Place[] {
  const lists = new Map<Element, Box>();
  const listOf = (control: HTMLElement): Box | undefined => {
    let at = holderOf(control);
    while (at !== null) {
      if (at.scrollHeight > at.clientHeight + 1 && isScrolled(at)) {
        const list = lists.get(at) ?? at.getBoundingClientRect();
        lists.set(at, list);
        return list;
      }
      at = holderOf(at);
    }
    return undefined;
  };
  return controls.map((e) => {
    const { left, top, right, bottom } = placeOf(e);
    const list = listOf(e);
    return { left, top, right, bottom, ...(list !== undefined && { list }) };
  });
}

/** What `element` moves with: what it is in, or what it is placed in. */
function holderOf(element: Element): Element | null {
  const { position } = getComputedStyle(element);
  if (position === "fixed") return null;
  if (position === "absolute" && element instanceof HTMLElement) return element.offsetParent;
  return element.parentElement;
}

function isScrolled(element: Element): boolean {
  return /auto|scroll/.test(getComputedStyle(element).overflowY);
}

function isTextField(element: HTMLElement): boolean {
  return element instanceof HTMLInputElement && element.type === "text";
}

/** How far a press scrolls a list, as a share of what is in view. */
const SCROLL = 0.4;

/** Scrolls a list up or down, and says whether there was more of it that way. */
function scroll(list: HTMLElement, to: Direction): boolean {
  if (to !== "up" && to !== "down") return false;
  const before = list.scrollTop;
  list.scrollTop += (to === "down" ? SCROLL : -SCROLL) * list.clientHeight;
  return Math.abs(list.scrollTop - before) >= 1;
}

/** Whether left and right already mean something to a control. */
function takesSideways(element: HTMLElement): boolean {
  if (element instanceof HTMLSelectElement) return true;
  return element instanceof HTMLInputElement && element.type !== "checkbox";
}

/** Moves a slider or a list one step to the side, as the arrow keys would, and says whether it is one. */
function change(element: HTMLElement, to: Direction): boolean {
  if (to !== "left" && to !== "right") return false;
  const by = to === "right" ? 1 : -1;
  if (element instanceof HTMLInputElement && element.type === "range") {
    const before = element.value;
    element.value = String(Number(before) + by * SLIDER_STEP);
    if (element.value === before) return true;
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }
  if (element instanceof HTMLSelectElement) {
    const next = Math.min(element.options.length - 1, Math.max(0, element.selectedIndex + by));
    if (next !== element.selectedIndex) {
      element.selectedIndex = next;
      element.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return true;
  }
  return false;
}
