import { money, signedMoney, weekDates } from "./format";
import type { CareerSource, Offer } from "./source";

/** The money page: what is there, where it came from, and what can be had for it. */
export interface MoneyView {
  readonly balance: string;
  /** What the last weeks came to. */
  readonly line: string;
  readonly ledger: readonly {
    readonly when: string;
    readonly what: string;
    readonly amount: string;
    readonly tone: "in" | "out";
  }[];
  readonly offers: readonly OfferRow[];
}

export interface OfferRow {
  readonly id: string;
  readonly name: string;
  readonly text: string;
  readonly price: string;
  readonly button: string;
  readonly can: boolean;
  readonly owned: boolean;
  /** Why not, or "". */
  readonly why: string;
}

export function moneyOf(source: CareerSource): MoneyView | null {
  const { you } = source;
  if (you === null) return null;
  const sum = you.ledger.reduce((all, l) => all + l.amount, 0);
  return {
    balance: money(you.balance),
    line:
      you.ledger.length === 0
        ? "Nothing has come in, and nothing has gone out."
        : `${signedMoney(sum)} over the weeks below.`,
    ledger: [...you.ledger]
      .sort((a, b) => b.season - a.season || b.week - a.week)
      .map((l) => ({
        when: weekDates(l.week),
        what: l.what,
        amount: signedMoney(l.amount),
        tone: l.amount < 0 ? "out" : "in",
      })),
    offers: you.offers.map((offer) => offerRow(offer, you.balance)),
  };
}

function offerRow(offer: Offer, balance: number): OfferRow {
  const { id, name, text, price, terms, owned } = offer;
  const short = price !== null && price > balance;
  const why = owned ? "" : (offer.why ?? (short ? `${money((price ?? 0) - balance)} short.` : ""));
  return {
    id,
    name,
    text,
    price: [price === null ? null : money(price), terms].filter((t) => t !== null).join(", "),
    button: owned ? "Yours" : price === null ? "Sign" : "Buy",
    can: !owned && why === "",
    owned,
    why,
  };
}
