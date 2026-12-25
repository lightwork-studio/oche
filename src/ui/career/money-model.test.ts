import { describe, expect, it } from "vitest";
import type { Career } from "../../core/career/types";
import { sampleSource } from "../../scenarios/career/sample";
import { moneyOf } from "./money-model";
import { gainsText } from "./office-model";

const pub = sampleSource("pub");
const tour = sampleSource("tour");
const offers = (career: Career = tour.career) => moneyOf({ ...tour, career }).offers;

describe("the shop", () => {
  it("says what darts take as well as what they bring", () => {
    expect(gainsText({ grouping: 2, nerve: -4, steadiness: -0.9 })).toBe(
      "Grouping +2.0, Steadiness −0.9, Nerve −4.0",
    );
    const worse = offers().filter(
      ({ purchase }) =>
        purchase.type === "gear" &&
        Object.values(tour.api.previewPurchase(tour.career, purchase).brings).some((n) => n < 0),
    );
    expect(worse.length).toBeGreaterThan(0);
    for (const { text } of worse) expect(text).toMatch(/−\d/);
  });

  it("says that comfortable travel makes every trip dearer", () => {
    const cheap = { ...tour.career.belongings, travel: "cheap" as const };
    const row = offers({ ...tour.career, belongings: cheap }).find(
      ({ purchase }) => purchase.type === "travel" && purchase.travel === "comfortable",
    );
    expect(row?.price).toBe("+60% a trip");
    expect(row?.text).toContain("60% more");
  });

  it("has the weekly price of everything that is paid by the week", () => {
    let weekly = 0;
    for (const { purchase, price, button } of offers()) {
      const preview = tour.api.previewPurchase(tour.career, purchase);
      if (preview.weekly === 0 || button === "In use") continue;
      weekly++;
      expect(price).toContain(`£${preview.weekly.toLocaleString("en-GB")} a week`);
    }
    expect(weekly).toBeGreaterThan(0);
  });

  it("says whom a coach works for", () => {
    const why = (level: number): string | undefined =>
      moneyOf(pub).offers.find(
        ({ purchase }) => purchase.type === "coach" && purchase.coach?.level === level,
      )?.why;
    expect(why(2)).toContain("Circuit Card");
    expect(why(3)).toContain("top 64");
  });
});

describe("the ledger", () => {
  it("says which season a movement is from once that is over", () => {
    const line = { week: 11, kind: "work", amount: 100 } as const;
    const lines = [
      { ...line, season: 2 },
      { ...line, season: 3 },
    ];
    const { ledger } = moneyOf({
      ...tour,
      career: { ...tour.career, money: { ...tour.career.money, lines } },
    });
    expect(ledger.map(({ when }) => /season 2/i.test(when))).toEqual([false, true]);
  });
});
