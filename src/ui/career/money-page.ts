import { button, el, text } from "../menu-parts";
import { type MoneyRow, moneyOf } from "./money-model";
import type { PageMaker } from "./page";
import { box, heading, label, line } from "./parts";

/** The money: the account on paper, and what can be had for it. */
export const moneyPage: PageMaker<"money"> = (hands) => {
  const element = el("div", "career-money", "career-money");
  return {
    element,
    title: "Money",
    draw() {
      const view = moneyOf(hands.source());
      const season = el("div", "career-sums", "career-money-season");
      season.append(...view.season.map((r) => sum(r)));
      const ledger = el("div", "career-ledger", "career-ledger");
      ledger.append(...view.ledger.map((r) => sum(r, r.when)));
      const pages = el("div", "career-account-pages hud-scrolls career-fades");
      pages.tabIndex = 0;
      pages.setAttribute("role", "region");
      pages.setAttribute("aria-label", "The account");
      pages.append(season, label("The last weeks"), ledger);
      const offers = el("div", "career-offers", "career-offers");
      view.offers.forEach((offer, i) => {
        const b = button(
          "hud-action hud-action-quiet career-buy",
          `career-buy-${i}`,
          offer.button,
          () => {
            if (offer.can) hands.change((c) => hands.source().api.buy(c, offer.purchase));
          },
        );
        // It keeps the focus, so that all of the list can be read with the keys.
        if (!offer.can) b.setAttribute("aria-disabled", "true");
        // "Hire" alone says neither whom, nor for what, nor why not.
        const id = (part: string): string => `career-offer-${i}-${part}`;
        b.setAttribute("aria-label", offer.label);
        b.setAttribute("aria-describedby", `${id("price")} ${id("text")}`);
        const item = el("div", "career-offer", `career-offer-${i}`);
        const part = (name: string, words: string): HTMLElement => {
          const span = text(el("span", `career-offer-${name}`), words);
          span.id = id(name);
          return span;
        };
        item.append(
          text(el("span", "career-offer-name"), offer.name),
          part("price", offer.price),
          part("text", offer.why === "" ? offer.text : `${offer.text} ${offer.why}`),
          b,
        );
        offers.append(item);
      });
      element.replaceChildren(
        box(
          "hud-cardstock career-sheet career-account",
          box(
            "career-sheet-top",
            heading("The account"),
            text(el("span", "career-big", "career-account"), view.balance),
          ),
          ...(view.debt === null ? [] : [line(view.debt, "career-debt", "career-debt")]),
          line(view.line),
          pages,
        ),
        box(
          "career-money-side hud-scrolls career-fades",
          label("Who pays"),
          ...(view.contracts.length === 0
            ? [line("Nobody has asked to be on your shirt. Yet.")]
            : view.contracts.map((c) =>
                box(
                  "career-contract",
                  text(el("div", "career-offer-name"), c.sponsor),
                  line(`${c.pays}, ${c.left}`),
                  line(c.goal),
                ),
              )),
          label("What it buys"),
          offers,
        ),
      );
    },
    first: () => element.querySelector<HTMLElement>(".career-account-pages"),
  };
};

function sum(row: MoneyRow, when = ""): HTMLElement {
  const item = el("div", "career-sum");
  item.dataset.tone = row.tone;
  item.append(
    text(el("span", "career-sum-what"), row.what),
    ...(when === "" ? [] : [text(el("span", "career-sum-when"), when)]),
    text(el("span", "career-sum-amount"), row.amount),
  );
  return item;
}
