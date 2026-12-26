import { CareerError } from "../api";
import type { EventId } from "../tour/types";
import type { Career, Money, MoneyKind, MoneyLine } from "../types";

/**
 * The player's account. Everything that is paid goes through `pay`, which refuses what isn't there, or
 * through `charge`, which takes what is and writes down the rest as a debt. So the account can't fall
 * below 0, and nothing is free for whoever has spent it all. The next money that comes in pays the debt,
 * and a day at work brings more than a week costs, so nobody is ever stuck with one.
 */

/** Movements that are kept to be looked at. */
export const MONEY_LINES = 60;

export const NO_MONEY: Money = Object.freeze({ account: 0, debt: 0, lines: [], season: {} });
/** What an 18-year-old has put aside. */
export const FIRST_MONEY = 150;

export const DAY_WAGE = 110;
/** Rent, food and the rest of life, every week. */
export const LIVING = 90;

/** Puts `amount` in, in whole pounds. What is owed is paid from it. */
export function receive(career: Career, kind: MoneyKind, amount: number, event?: EventId): Career {
  return settleDebt(move(career, kind, Math.round(amount), event));
}

function settleDebt(career: Career): Career {
  const { account, debt } = career.money;
  const paid = Math.min(account, debt);
  if (paid === 0) return career;
  const next = move(career, "debt", -paid);
  return { ...next, money: { ...next.money, debt: debt - paid } };
}

export function canPay({ money }: Pick<Career, "money">, amount: number): boolean {
  return money.account >= Math.round(amount);
}

/** Takes `amount` out. Throws when it isn't there: ask `canPay` first. */
export function pay(career: Career, kind: MoneyKind, amount: number, event?: EventId): Career {
  if (!canPay(career, amount)) throw new CareerError(`£${amount} for ${kind} isn't in the account`);
  return move(career, kind, -Math.round(amount), event);
}

/** Takes `amount`, or as much of it as there is. The rest is owed. */
export function charge(career: Career, kind: MoneyKind, amount: number): Career {
  const whole = Math.round(amount);
  const paid = Math.min(career.money.account, whole);
  const next = move(career, kind, -paid);
  return { ...next, money: { ...next.money, debt: next.money.debt + whole - paid } };
}

function move(career: Career, kind: MoneyKind, amount: number, event?: EventId): Career {
  if (amount === 0) return career;
  const { account, lines, season } = career.money;
  const { season: year, week } = career.world;
  const line: MoneyLine = {
    season: year,
    week,
    kind,
    amount,
    ...(event === undefined ? {} : { event }),
  };
  return {
    ...career,
    money: {
      ...career.money,
      account: account + amount,
      lines: [...lines, line].slice(-MONEY_LINES),
      season: { ...season, [kind]: (season[kind] ?? 0) + amount },
    },
  };
}

/** Tax on a season's prize and sponsors' money, by how much of it there is. */
const TAX_BANDS: readonly { readonly over: number; readonly rate: number }[] = [
  { over: 50_000, rate: 0.4 },
  { over: 12_000, rate: 0.2 },
];

/** The tax on a season's earnings of `income`. */
export function taxOn(income: number): number {
  let left = income;
  let tax = 0;
  for (const { over, rate } of TAX_BANDS) {
    tax += Math.max(0, left - over) * rate;
    left = Math.min(left, over);
  }
  return Math.round(tax);
}

/** Puts earnings in and takes their tax off at once, before anything that is owed. */
export function earn(
  career: Career,
  kind: "prize" | "sponsor" | "bonus",
  amount: number,
  event?: EventId,
): Career {
  const { prize = 0, sponsor = 0, bonus = 0 } = career.money.season;
  const before = prize + sponsor + bonus;
  const whole = Math.round(amount);
  const tax = taxOn(before + whole) - taxOn(before);
  return settleDebt(pay(move(career, kind, whole, event), "tax", tax, event));
}
