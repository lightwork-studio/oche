import { describe, expect, it } from "vitest";
import { calledWith } from "../../core/career/names/show";
import type { Career } from "../../core/career/types";
import { sampleSource } from "../../scenarios/career/sample";
import { moneyOf, type OfferRow } from "./money-model";
import { stripOf } from "./office-model";

const pub = sampleSource("pub");
const tour = sampleSource("tour");
const offers = (career: Career = tour.career) => moneyOf({ ...tour, career }).offers;

describe("the shop", () => {
  it("says what darts take as well as what they bring", () => {
    const said = (id: string) =>
      moneyOf(pub).offers.find(({ purchase }) => purchase.type === "gear" && purchase.gear === id);
    expect(said("weight-19")?.text).toMatch(/ Rhythm \+3\.0, Steadiness −0\.6\.$/);
    expect(said("grip-smooth")?.text).toMatch(/ Grouping \+1\.0, Nerve −6\.0\.$/);
    const worse = offers().filter(
      ({ purchase }) =>
        purchase.type === "gear" &&
        Object.values(tour.api.previewPurchase(tour.career, purchase).brings).some((n) => n < 0),
    );
    expect(worse.length).toBeGreaterThan(0);
    // It ends like a sentence, since the reason why not may stand after it.
    for (const { text } of worse) expect(text).toMatch(/−\d\.\d\.$/);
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

  it("has the old hand come from the pub league by the name it goes by", () => {
    const hand = (name?: string) => {
      const events = new Map(name === undefined ? [] : [["pub", name]]);
      const source = { ...pub, called: calledWith({ events, careers: [] }) };
      const row = moneyOf(source).offers.find(
        ({ purchase }) => purchase.type === "coach" && purchase.coach?.level === 1,
      );
      expect(row?.label).toContain(`: ${row?.name}, for `);
      return row?.name;
    };
    expect(hand()).toBe("An old hand from the league");
    expect(hand("The Example Nights")).toBe("An old hand from the Example Nights");
    // As text, whatever it looks like.
    expect(hand("Example $& Nights")).toBe("An old hand from Example $& Nights");
  });
});

describe("rooms, coaches and the physio", () => {
  const rich = { ...tour.career, money: { ...tour.career.money, account: 90_000 } };
  const find = (career: Career, name: (offer: OfferRow) => boolean) => offers(career).find(name);

  it("say that they come with the next week, before and after they are taken", () => {
    const isIt = ({ purchase }: OfferRow): boolean =>
      purchase.type === "coach" && purchase.coach?.level === 2;
    const offer = offers(rich).find((o) => isIt(o) && o.can);
    if (offer === undefined) throw new Error("no coach to hire");
    expect(offer.text).toContain("From next week on.");
    const hired = tour.api.buy(rich, offer.purchase);
    const same = JSON.stringify(offer.purchase);
    const after = find(hired, ({ purchase }) => JSON.stringify(purchase) === same);
    expect(after).toMatchObject({ button: "From next week", can: false });
    const there = {
      ...hired,
      belongings: { ...hired.belongings, ...hired.belongings.next, next: null },
    };
    expect(find(there, ({ purchase }) => JSON.stringify(purchase) === same)?.button).toBe("In use");
  });

  it("say of a physio who was hired or sent away when that begins", () => {
    const { api } = tour;
    const said = (career: Career) =>
      offers(career)
        .filter(({ purchase }) => purchase.type === "physio")
        .map(({ name, button, can }) => [name, button, can]);
    const nextWeek = (career: Career): Career => ({
      ...career,
      belongings: { ...career.belongings, ...career.belongings.next, next: null },
    });
    const without = { ...rich, belongings: { ...rich.belongings, physio: false, next: null } };
    expect(said(without)).toEqual([["A physio", "Hire", true]]);
    const hired = api.buy(without, { type: "physio", physio: true });
    const goodbye = ["No physio", "Say goodbye", true];
    expect(said(hired)).toEqual([["A physio", "From next week", false], goodbye]);
    const here = nextWeek(hired);
    expect(said(here)).toEqual([["A physio", "In use", false], goodbye]);
    const left = api.buy(here, { type: "physio", physio: false });
    expect(said(left)).toEqual([
      ["A physio", "Hire", true],
      ["No physio", "From next week", false],
    ]);
    expect(said(nextWeek(left))).toEqual(said(without));
  });
});

describe("a debt", () => {
  it("stands on the page and in the bar until it is paid", () => {
    const owing = { ...pub.career, money: { ...pub.career.money, account: 0, debt: 40 } };
    expect(moneyOf({ ...pub, career: owing }).debt).toContain("£40");
    expect(stripOf({ ...pub, career: owing })).toMatchObject({
      balanceLabel: "You owe",
      balance: "£40",
    });
    expect(moneyOf(pub).debt).toBeNull();
    expect(stripOf(pub).balanceLabel).toBe("In the bank");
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
