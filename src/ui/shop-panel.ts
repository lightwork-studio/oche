import type { ShopAction } from "../core/run/shop";
import { type Control, isKey, keyLabel, pickOf } from "../platform/bindings";
import type { MenuPress } from "../platform/controls";
import { count } from "./count";
import { createDoublePress } from "./double-press";
import type { FocusLayer } from "./focus";
import type { HudOwned, HudPrice, HudSet, HudShop, HudShopCard, HudTrait } from "./hud-model";
import { createSkip } from "./lesson-panel";
import { traitIcon } from "./trait-icons";

/**
 * The shop screen, drawn from the HUD model's `HudShop` over a darkened board, in the HUD's style
 * (`hud.css`):
 *
 * - At the top, the title, the leg that comes next, and the player's gold.
 * - The counter: one card per offer, with its rarity, name, level, what it does, its set traits and
 *   a buy button with its price. A sold offer leaves an empty card.
 * - The staples, which never sell out, as smaller cards.
 * - The player's upgrades, one row per slot, each with its level and traits and a sell button that
 *   shows the gold it gives back, then the free slots.
 * - Beside all that, or below in a portrait window, the sets: for every trait how many the player has, and
 *   its bonuses, those in force lit.
 * - Under the sets, Reroll with its price, and Continue to the next leg.
 *
 * Every price is a brass coin with the number (`priceTag`), and its button says the same in words
 * to a screen reader.
 *
 * **Mouse and keyboard.** Every control is a button, so Tab and Enter or Space work as anywhere, and the
 * arrow keys and the gamepad move the focus (`focus.ts`). On top of that, while the shop is on show, the number keys buy the item with that number (the
 * counter's from 1, then the staples), R rerolls, and Enter continues when nothing in the shop has the focus.
 * On the sets and the free slot, which only take the focus to be scrolled to, it does nothing.
 * Only the first nine items have a number key, and only they show one: the game's shop has five,
 * and a shop with more is bought from with the mouse or Tab past the ninth. A button clicked with
 * the mouse gives the focus back, so Enter after a click on Reroll continues rather than rerolling
 * again; a button reached with Tab keeps it, and Enter presses it. While `blocked` says so (the
 * settings are open over the shop), the shop's keys do nothing. The second press of a double click doesn't
 * buy, sell or reroll once more, nor does that of a key or a gamepad's button (`double-press.ts`). On a
 * focused button it does nothing at all, since the focus may be on another one by then: what was bought can be
 * sold out. Once the player has moved the focus themselves, a press is one they mean. A press on the shop never reaches
 * the game, so a click never throws a dart. Leaving the shop takes the focus off its buttons, so
 * Space steadies the breath again rather than pressing one.
 */
export interface ShopPanel {
  update(model: HudShop | null): void;
  /** The shop, for the focus. The gamepad has buttons of its own for Reroll and Continue. */
  readonly layer: FocusLayer;
  dispose(): void;
}

export interface ShopPanelOptions {
  /** Does what the player asks for, and says whether the shop heard it: just opened, it doesn't yet. */
  readonly onShop: (action: ShopAction) => boolean;
  readonly onLeave: () => void;
  /** Skips the rest of the lesson, from its shop. */
  readonly onSkipLesson?: () => void;
  /** True while something over the shop, such as the settings, takes the keys. */
  readonly blocked?: () => boolean;
}

/** The presses that move the focus. */
const MOVES: ReadonlySet<MenuPress> = new Set(["up", "down", "left", "right"]);

/** The items with a number key: `1` to `9`. */
const NUMBER_KEY = /^[1-9]$/;

/** Less than this under the edge of a part that scrolls is nothing to scroll for. */
const LEFT_OVER_PX = 4;

export function createShopPanel(
  parent: HTMLElement,
  options: ShopPanelOptions,
  win: Window = window,
): ShopPanel {
  const box = el("div", "hud-screen hud-shop", "shop");
  box.hidden = true;
  const card = el("div", "hud-panel hud-card hud-shop-card");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Shop");

  const head = el("div", "hud-shop-head");
  const heading = el("div", "hud-shop-heading");
  const title = el("div", "hud-result-title hud-shop-title", "shop-title");
  const line = el("div", "hud-result-line hud-shop-line", "shop-line");
  const tip = el("div", "hud-shop-tip", "shop-tip");
  const skip = createSkip("shop-skip-lesson", () => options.onSkipLesson?.());
  heading.append(title, line, tip, skip);
  const gold = el("div", "hud-shop-gold");
  const goldValue = el("span", "hud-shop-gold-value", "shop-gold");
  gold.setAttribute("role", "img");
  gold.append(coin(), goldValue);
  head.append(heading, gold);

  const offers = el("div", "hud-shop-offers", "shop-offers");
  const staples = el("div", "hud-shop-staples", "shop-staples");
  const ownedLabel = el("div", "hud-shop-label", "shop-slots");
  const owned = el("ul", "hud-shop-owned", "shop-owned");
  const sets = el("ul", "hud-shop-sets hud-scrolls", "shop-sets");
  sets.setAttribute("aria-label", "Sets");

  const foot = el("div", "hud-shop-foot");
  const reroll = button("hud-action hud-action-quiet", "shop-reroll", (clicks) =>
    act({ type: "reroll" }, clicks),
  );
  const leave = button("hud-action", "shop-continue", (clicks) => {
    if (clicks === 0 && pressed.againOnFocus("onward")) return;
    // Either the shop is left now, or it didn't hear this yet.
    pressed.forget();
    leaveShop();
  });
  leave.append(text(el("span"), "Continue"), keyHint("onward"));
  foot.append(reroll, leave);

  const goods = el("div", "hud-shop-goods hud-scrolls");
  goods.append(
    text(el("div", "hud-shop-label"), "On the counter"),
    offers,
    text(el("div", "hud-shop-label"), "On tap all night"),
    staples,
    ownedLabel,
    owned,
  );
  const side = el("div", "hud-shop-side");
  const setsLabel = el("div", "hud-shop-label hud-shop-sets-label", "shop-sets-label");
  side.append(setsLabel, sets, foot);
  const body = el("div", "hud-shop-body");
  body.append(goods, side);
  card.append(head, body);
  box.append(card);
  parent.append(box);

  const pressed = createDoublePress(() => performance.now());
  /** Does what a key, a button of the gamepad or a click asks for. `clicks` is 0 for a focused button's press. */
  const act = (action: ShopAction, clicks?: number): void => {
    const what = JSON.stringify(action);
    const second = clicks === 0 ? pressed.againOnFocus(what) : pressed.again(what, clicks);
    if (!second && !options.onShop(action)) pressed.forget();
  };

  let current: HudShop | null = null;
  let last = "";

  // Longer than their place, which the largest writing makes them, the sets take the focus to be scrolled.
  // Where they scroll with the counter, the focus brings them into view. The last free slot takes it too, or
  // nothing would bring the counter's end into view.
  const tooLong = (e: HTMLElement): boolean => e.scrollHeight > e.clientHeight + 1;
  const reach = (e: HTMLElement, on: boolean): void => {
    if (on) e.tabIndex = 0;
    else e.removeAttribute("tabindex");
  };
  const makeReadable = (): void => {
    const end = owned.querySelector<HTMLElement>(".hud-owned-free:last-child");
    reach(sets, tooLong(sets) || tooLong(body));
    if (end !== null) reach(end, tooLong(goods) || tooLong(body));
  };
  const readable = new ResizeObserver(() => {
    makeReadable();
    showMore();
  });
  // Each says so while there is more of it under its edge (`hud.css`).
  const parts = [sets, body, goods];
  const showMore = (): void => {
    for (const e of parts) {
      e.dataset.more = String(e.scrollHeight - e.clientHeight - e.scrollTop > LEFT_OVER_PX);
    }
  };
  for (const e of parts) {
    readable.observe(e);
    e.addEventListener("scroll", showMore, { passive: true });
  }

  const leaveShop = (): void => {
    blurInside();
    options.onLeave();
  };
  const blurInside = (): void => {
    const focused = win.document.activeElement;
    if (focused instanceof HTMLElement && box.contains(focused)) focused.blur();
  };

  // A press on the shop is not a throw.
  box.addEventListener("pointerdown", (e) => e.stopPropagation());
  const onKey = (e: KeyboardEvent): void => {
    const shop = current;
    if (e.key === "Tab") pressed.forget();
    if (shop === null || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (options.blocked?.() === true) return;
    if (isKey(e, "reroll")) {
      // Asked for without the gold, the shop says no, and that is heard.
      act({ type: "reroll" });
      return;
    }
    if (isKey(e, "onward")) {
      // A focused button takes Enter as its own click, also the one of a notice over the shop. The sets and the
      // free slot have nothing to press, and it isn't the way on from there either: the player is reading.
      const { activeElement } = win.document;
      if (activeElement instanceof HTMLButtonElement || box.contains(activeElement)) return;
      e.preventDefault();
      leaveShop();
      return;
    }
    const digit = pickOf(e.code);
    if (digit === null) return;
    const item = [...shop.offers, ...shop.staples].find((c) => c.key === digit);
    if (item !== undefined && item.state !== "sold") act({ type: "buy", item: item.item });
  };
  win.addEventListener("keydown", onKey);

  return {
    update(model) {
      const wasOpen = current !== null;
      current = model;
      box.hidden = model === null;
      if (model === null) {
        if (wasOpen) blurInside();
        last = "";
        return;
      }
      const key = JSON.stringify(model);
      if (key === last) return;
      last = key;
      title.textContent = model.title;
      line.textContent = model.line;
      tip.hidden = model.tip === null;
      tip.textContent = model.tip ?? "";
      skip.hidden = !model.lesson;
      goldValue.textContent = count(model.gold);
      gold.setAttribute("aria-label", `You have ${count(model.gold)} gold`);
      offers.replaceChildren(...model.offers.map((c) => itemCard(c, "hud-offer")));
      staples.replaceChildren(...model.staples.map((c) => itemCard(c, "hud-offer hud-staple")));
      ownedLabel.textContent = `Your dart case · ${model.slots}`;
      owned.replaceChildren(
        ...model.owned.map(ownedRow),
        ...Array.from({ length: model.free }, () =>
          text(el("li", "hud-owned hud-owned-free"), "Free slot"),
        ),
      );
      setsLabel.textContent = `Sets · ${model.setsHint}`;
      sets.replaceChildren(...model.sets.map(setRow));
      fill(reroll, model.reroll);
      reroll.append(keyHint("reroll"));
      reroll.disabled = !model.reroll.enabled;
      // The counter keeps its size as what is in it changes.
      makeReadable();
      showMore();
    },
    layer: {
      element: box,
      shown: () => current !== null,
      press(press) {
        // The arrows and the stick come by here before they move the focus.
        if (MOVES.has(press)) pressed.forget();
        if (press === "reroll") act({ type: "reroll" });
        else if (press === "onward") leaveShop();
        else return false;
        return true;
      },
    },
    dispose() {
      win.removeEventListener("keydown", onKey);
      readable.disconnect();
      box.remove();
    },
  };

  function itemCard(c: HudShopCard, className: string): HTMLElement {
    const item = el(
      "div",
      c.state === "sold" ? className : `${className} hud-cardstock`,
      `shop-item-${c.key}`,
    );
    item.dataset.state = c.state;
    if (c.rarity !== null) item.dataset.rarity = c.rarity;
    if (c.state === "sold") {
      item.append(text(el("div", "hud-offer-sold"), "Sold"));
      return item;
    }
    const top = el("div", "hud-offer-top");
    top.append(text(el("span", "hud-offer-rarity"), c.rarityLabel));
    if (NUMBER_KEY.test(c.key)) top.append(keyCap(c.key));
    const buy = button("hud-action hud-offer-buy", `shop-buy-${c.key}`, (clicks) =>
      act({ type: "buy", item: c.item }, clicks),
    );
    fill(buy, c.action);
    buy.disabled = c.state !== "buy";
    const name = text(el("div", "hud-offer-name"), c.name);
    const description = text(el("div", "hud-offer-text"), c.description);
    item.append(top, name);
    if (c.level !== null) item.append(text(el("div", "hud-offer-level"), c.level));
    item.append(description);
    if (c.traits.length > 0) item.append(traitTags(c.traits));
    item.append(buy);
    return item;
  }

  function ownedRow(o: HudOwned): HTMLElement {
    const row = el("li", "hud-owned", `shop-owned-${o.slot}`);
    row.dataset.rarity = o.rarity;
    const about = el("div", "hud-owned-about");
    // The row has room for two lines of it, so the full text shows on hover.
    about.title = `${o.name}: ${o.description}`;
    const line = el("div", "hud-owned-line");
    line.append(text(el("span", "hud-owned-name"), o.name));
    about.append(line, text(el("div", "hud-owned-text"), o.description));
    if (o.level !== null || o.traits.length > 0) {
      const tags = traitTags(o.traits);
      if (o.level !== null) tags.prepend(text(el("span", "hud-owned-level"), o.level));
      about.append(tags);
    }
    const sell = button(
      "hud-action hud-action-quiet hud-owned-sell",
      `shop-sell-${o.slot}`,
      (clicks) => act({ type: "sell", slot: o.slot }, clicks),
    );
    fill(sell, o.sell);
    row.append(about, sell);
    return row;
  }
}

/** The brass coin that stands for gold. */
function coin(): HTMLElement {
  const mark = el("span", "hud-coin");
  mark.setAttribute("aria-hidden", "true");
  return mark;
}

/** What `price` says, on a button: its words, then the coin with the number. */
function fill(target: HTMLButtonElement, price: HudPrice): void {
  target.classList.add("hud-priced");
  target.replaceChildren(text(el("span"), price.text));
  if (price.gold !== null) {
    const tag = el("span", "hud-price");
    tag.append(coin(), text(el("span"), count(price.gold)));
    target.append(tag);
  }
  target.setAttribute("aria-label", price.label);
}

/** An upgrade's set traits, each with its icon and name. */
function traitTags(traits: readonly HudTrait[]): HTMLElement {
  const tags = el("div", "hud-traits");
  tags.append(
    ...traits.map((t) => {
      const tag = el("span", "hud-trait");
      tag.dataset.trait = t.id;
      tag.append(traitIcon(t.id), text(el("span"), t.name));
      return tag;
    }),
  );
  return tags;
}

/** A set: its icon and name, a pip per upgrade to its last bonus in reach, and its bonuses. */
function setRow(set: HudSet): HTMLElement {
  const row = el("li", "hud-set", `shop-set-${set.id}`);
  row.dataset.owned = String(set.owned);
  const head = el("div", "hud-set-head");
  const pips = el("span", "hud-set-pips");
  pips.setAttribute("aria-hidden", "true");
  for (let i = 0; i < set.full; i++) {
    const pip = el("span", "hud-set-pip");
    pip.dataset.on = String(i < set.owned);
    pips.append(pip);
  }
  head.append(
    traitIcon(set.id),
    text(el("span", "hud-set-name"), set.name),
    pips,
    text(el("span", "hud-set-count"), set.label),
  );
  row.append(head);
  for (const b of set.bonuses) {
    const bonus = el("div", "hud-set-bonus");
    bonus.dataset.active = String(b.active);
    bonus.dataset.fits = String(b.fits);
    bonus.append(text(el("span", "hud-set-need"), String(b.count)), text(el("span"), b.text));
    row.append(bonus);
  }
  return row;
}

/**
 * A small key cap, such as `Enter`, that says which key does the same (`hud.ts` keeps it up to date). With a
 * gamepad it says which button is `control`'s instead, and a cap without a control goes (`focus.css`).
 */
function keyHint(control: Control): HTMLElement {
  const hint = keyCap(keyLabel(control));
  hint.dataset.control = control;
  return hint;
}

function keyCap(key: string): HTMLElement {
  const cap = text(el("kbd", "hud-key"), key);
  cap.setAttribute("aria-hidden", "true");
  return cap;
}

/**
 * A button that takes the mouse, without the press reaching the game. A click with the mouse
 * (`detail` counts its clicks; a press from the keyboard has 0) gives the focus back, so the shop's
 * Enter continues after it. `onClick` is told that count.
 */
function button(
  className: string,
  testId: string,
  onClick: (clicks: number) => void,
): HTMLButtonElement {
  const b = el("button", className, testId);
  b.type = "button";
  b.addEventListener("click", (e) => {
    if (e.detail > 0) b.blur();
    onClick(e.detail);
  });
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
