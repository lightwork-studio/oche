import type { ShopAction } from "../core/run/shop";
import { type Control, isKey, keyLabel, pickOf } from "../platform/bindings";
import type { MenuPress } from "../platform/controls";
import { count } from "./count";
import { type Click, createDoublePress } from "./double-press";
import type { FocusLayer } from "./focus";
import type {
  HudOwned,
  HudPrice,
  HudRaise,
  HudSet,
  HudShop,
  HudShopCard,
  HudTrait,
} from "./hud-model";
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
 * - The player's upgrades, one row per slot, each with its level and traits, a button that raises it to
 *   the next level for its price, and, well apart from that, one that pawns it for the gold it shows; then the
 *   free slots. While the pointer or the focus is on Raise, the row says what the next level does.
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
 * settings are open over the shop), the shop's keys do nothing.
 *
 * **Presses by accident.** The second press of a double click doesn't buy, pawn or reroll once more, nor does
 * that of a key or a gamepad's button (`double-press.ts`). A press can move what is under the pointer: a card
 * gets smaller as it is sold, and the rows move up when one is pawned. So however often the player clicks at one
 * place without a stop, only what they clicked first can happen. On a focused button a second press does nothing
 * at all, since the focus may be on another one by then: what was bought can be sold out. Once the player has
 * moved the focus themselves, a press is one they mean. Only Raise hears every press, for as many levels of its
 * own upgrade, and it stays where it is at the top level and when the gold is gone, so no press meant for it
 * reaches Pawn. Pawning, which can't be taken back, asks first: the button turns red and says so, and forgets it
 * once the player goes elsewhere.
 *
 * A press on the shop never reaches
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
  const reroll = button("hud-action hud-action-quiet", "shop-reroll", (press) =>
    act({ type: "reroll" }, press),
  );
  const leave = button("hud-action", "shop-continue", (press) => {
    if (press === "focus" ? pressed.againOnFocus("onward") : pressed.again("onward", press)) return;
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
  const isSecond = (what: string, press?: Press): boolean =>
    press === "focus" ? pressed.againOnFocus(what) : pressed.again(what, press);
  /** Does what a press asks for: of a button, or without one of a key of the thing's own. */
  const act = (action: ShopAction, press?: Press, what = JSON.stringify(action)): void => {
    const ignored =
      action.type === "raise" && press !== undefined
        ? pressed.strays(what, press)
        : isSecond(what, press);
    if (ignored) return;
    unask();
    if (!options.onShop(action)) pressed.forget();
  };
  /** Puts the Pawn button that asks whether the player is sure back to how it was. */
  let unask = (): void => {};
  /** The player has moved on, so the next press is one they mean, on whatever it is. */
  const moved = (): void => {
    pressed.forget();
    unask();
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
    if (e.key === "Tab") moved();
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
      unask = () => {};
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
        if (MOVES.has(press)) moved();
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
    const buy = button("hud-action hud-offer-buy", `shop-buy-${c.key}`, (press) =>
      act({ type: "buy", item: c.item }, press),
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
    // The row has room for a few lines of it, so the full text shows on hover.
    about.title = `${o.name}: ${o.description}`;
    const line = el("div", "hud-owned-line");
    line.append(text(el("span", "hud-owned-name"), o.name));
    if (o.level !== null) {
      const levels = el("span", "hud-owned-now-next");
      levels.append(text(el("span", "hud-owned-level"), o.level));
      if (o.raise?.next != null) {
        levels.append(text(el("span", "hud-owned-level hud-owned-next"), o.raise.next.level));
      }
      line.append(levels);
    }
    // What it does now and what the next level does are in one place, so the row keeps its height.
    const texts = el("div", "hud-owned-now-next");
    texts.append(text(el("div", "hud-owned-text"), o.description));
    about.append(line, texts);
    if (o.raise !== null || o.traits.length > 0) {
      const tags = traitTags(o.traits);
      if (o.raise !== null) tags.prepend(raiseButton(o, o.raise, texts));
      about.append(tags);
    }
    row.append(about, sellButton(o));
    return row;
  }

  /** The button that raises `o`. Off, it still takes the focus, so that doesn't go to Pawn. */
  function raiseButton(o: HudOwned, raise: HudRaise, texts: HTMLElement): HTMLElement {
    const b = button("hud-action hud-owned-raise", `shop-raise-${o.slot}`, (press) => {
      if (raise.enabled) act({ type: "raise", id: o.id }, press);
    });
    fill(b, raise);
    if (!raise.enabled) b.setAttribute("aria-disabled", "true");
    if (raise.next === null) {
      b.dataset.top = "";
      return b;
    }
    const next = text(el("div", "hud-owned-text hud-owned-next"), raise.next.description);
    next.id = `shop-next-${o.slot}`;
    b.setAttribute("aria-describedby", next.id);
    texts.append(next);
    return b;
  }

  /** The button that pawns `o`, once it is pressed again. */
  function sellButton(o: HudOwned): HTMLElement {
    const quiet = "hud-action hud-action-quiet hud-owned-sell";
    const action: ShopAction = { type: "sell", slot: o.slot };
    // Another upgrade can be in the slot by the next press.
    const what = `sell ${o.slot} ${o.id}`;
    const sell = button(quiet, `shop-sell-${o.slot}`, (press) => {
      if (sell.dataset.sure !== undefined) {
        act(action, press, what);
        return;
      }
      if (isSecond(what, press)) return;
      unask();
      sell.dataset.sure = "";
      sell.className = "hud-action hud-action-danger hud-owned-sell";
      fill(sell, o.sellSure);
      unask = () => {
        unask = () => {};
        delete sell.dataset.sure;
        sell.className = quiet;
        fill(sell, o.sell);
      };
    });
    fill(sell, o.sell);
    sell.addEventListener("pointerleave", () => {
      if (sell.dataset.sure !== undefined) unask();
    });
    return sell;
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

/** How a button was pressed: with a click of the mouse, or as it had the focus. */
type Press = Click | "focus";

/**
 * A button that takes the mouse, without the press reaching the game. A click with the mouse
 * (`detail` counts its clicks; a press from the keyboard has 0) gives the focus back, so the shop's
 * Enter continues after it. `onPress` is told which it was.
 */
function button(
  className: string,
  testId: string,
  onPress: (press: Press) => void,
): HTMLButtonElement {
  const b = el("button", className, testId);
  b.type = "button";
  b.addEventListener("click", (e) => {
    if (e.detail > 0) b.blur();
    onPress(e.detail > 0 ? { count: e.detail, x: e.clientX, y: e.clientY } : "focus");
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
