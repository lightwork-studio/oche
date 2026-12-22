import type { ShopAction } from "../core/run/shop";
import type { HudOwned, HudShop, HudShopCard } from "./hud-model";

/**
 * The shop screen, drawn from the HUD model's `HudShop` over a darkened board, in the HUD's style
 * (`hud.css`):
 *
 * - At the top, the title, the leg that comes next, and the player's gold.
 * - The counter: one card per offer, with its rarity, name, what it does and a buy button with its
 *   price. A sold offer leaves an empty card.
 * - The staples, which never sell out, as smaller cards.
 * - The player's upgrades, one row per slot, each with a sell button that shows the gold it gives
 *   back, then the free slots.
 * - At the bottom, Reroll with its price, and Continue to the next leg.
 *
 * **Mouse and keyboard.** Every control is a button, so Tab and Enter or Space work as anywhere. On
 * top of that, while the shop is on show, the number keys buy the item with that number (the
 * counter's from 1, then the staples), R rerolls, and Enter continues when no button has the focus.
 * Only the first nine items have a number key, and only they show one: the game's shop has five,
 * and a shop with more is bought from with the mouse or Tab past the ninth. A button clicked with
 * the mouse gives the focus back, so Enter after a click on Reroll continues rather than rerolling
 * again; a button reached with Tab keeps it, and Enter presses it. While `blocked` says so (the
 * settings are open over the shop), the shop's keys do nothing. A press on the shop never reaches
 * the game, so a click never throws a dart. Leaving the shop takes the focus off its buttons, so
 * Space steadies the breath again rather than pressing one.
 */
export interface ShopPanel {
  update(model: HudShop | null): void;
  dispose(): void;
}

export interface ShopPanelOptions {
  readonly onShop: (action: ShopAction) => void;
  readonly onLeave: () => void;
  /** True while something over the shop, such as the settings, takes the keys. */
  readonly blocked?: () => boolean;
}

/** The items with a number key: `1` to `9`. */
const NUMBER_KEY = /^[1-9]$/;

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
  heading.append(title, line);
  const gold = el("div", "hud-shop-gold");
  const goldValue = el("span", "hud-shop-gold-value", "shop-gold");
  gold.append(goldValue, text(el("span", "hud-shop-gold-unit"), "gold"));
  head.append(heading, gold);

  const offers = el("div", "hud-shop-offers", "shop-offers");
  const staples = el("div", "hud-shop-staples", "shop-staples");
  const ownedLabel = el("div", "hud-shop-label", "shop-slots");
  const owned = el("ul", "hud-shop-owned", "shop-owned");

  const foot = el("div", "hud-shop-foot");
  const reroll = button("hud-action hud-action-quiet", "shop-reroll", () =>
    options.onShop({ type: "reroll" }),
  );
  const leave = button("hud-action", "shop-continue", () => leaveShop());
  leave.append(text(el("span"), "Continue"), keyHint("Enter"));
  foot.append(reroll, leave);

  card.append(
    head,
    text(el("div", "hud-shop-label"), "On the counter"),
    offers,
    text(el("div", "hud-shop-label"), "On tap all night"),
    staples,
    ownedLabel,
    owned,
    foot,
  );
  box.append(card);
  parent.append(box);

  let current: HudShop | null = null;
  let last = "";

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
    if (shop === null || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (options.blocked?.() === true) return;
    if (e.code === "KeyR") {
      // Asked for without the gold, the shop says no, and that is heard.
      options.onShop({ type: "reroll" });
      return;
    }
    if (e.code === "Enter" || e.code === "NumpadEnter") {
      // A focused button takes Enter as its own click.
      const focused = win.document.activeElement;
      if (focused instanceof HTMLButtonElement && box.contains(focused)) return;
      e.preventDefault();
      leaveShop();
      return;
    }
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
    if (digit === undefined) return;
    const item = [...shop.offers, ...shop.staples].find((c) => c.key === digit);
    if (item !== undefined && item.state !== "sold")
      options.onShop({ type: "buy", item: item.item });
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
      goldValue.textContent = String(model.gold);
      offers.replaceChildren(...model.offers.map((c) => itemCard(c, "hud-offer")));
      staples.replaceChildren(...model.staples.map((c) => itemCard(c, "hud-offer hud-staple")));
      ownedLabel.textContent = `Your dart case · ${model.slots}`;
      owned.replaceChildren(
        ...model.owned.map(ownedRow),
        ...Array.from({ length: model.free }, () =>
          text(el("li", "hud-owned hud-owned-free"), "Free slot"),
        ),
      );
      reroll.replaceChildren(text(el("span"), model.reroll.label), keyHint("R"));
      reroll.disabled = !model.reroll.enabled;
    },
    dispose() {
      win.removeEventListener("keydown", onKey);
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
    if (NUMBER_KEY.test(c.key)) top.append(keyHint(c.key));
    const buy = button("hud-action hud-offer-buy", `shop-buy-${c.key}`, () =>
      options.onShop({ type: "buy", item: c.item }),
    );
    buy.textContent = c.action;
    buy.disabled = c.state !== "buy";
    item.append(
      top,
      text(el("div", "hud-offer-name"), c.name),
      text(el("div", "hud-offer-text"), c.description),
      buy,
    );
    return item;
  }

  function ownedRow(o: HudOwned): HTMLElement {
    const row = el("li", "hud-owned", `shop-owned-${o.slot}`);
    row.dataset.rarity = o.rarity;
    const about = el("div", "hud-owned-about");
    // The row has room for a line, so the full text shows on hover.
    about.title = `${o.name}: ${o.description}`;
    about.append(
      text(el("span", "hud-owned-name"), o.name),
      text(el("span", "hud-owned-text"), o.description),
    );
    const sell = button("hud-action hud-action-quiet hud-owned-sell", `shop-sell-${o.slot}`, () =>
      options.onShop({ type: "sell", slot: o.slot }),
    );
    sell.textContent = o.sell;
    row.append(about, sell);
    return row;
  }
}

/** A small key cap, such as `1` or `Enter`, that says which key does the same. */
function keyHint(key: string): HTMLElement {
  const hint = text(el("kbd", "hud-key"), key);
  hint.setAttribute("aria-hidden", "true");
  return hint;
}

/**
 * A button that takes the mouse, without the press reaching the game. A click with the mouse
 * (`detail` counts its clicks; a press from the keyboard has 0) gives the focus back, so the shop's
 * Enter continues after it.
 */
function button(className: string, testId: string, onClick: () => void): HTMLButtonElement {
  const b = el("button", className, testId);
  b.type = "button";
  b.addEventListener("click", (e) => {
    if (e.detail > 0) b.blur();
    onClick();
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
