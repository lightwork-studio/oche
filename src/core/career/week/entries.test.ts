import { beforeAll, describe, expect, it } from "vitest";
import { CareerError } from "../api";
import { CAREER as api, TOUR } from "../game";
import { evenAttributes } from "../player/attributes";
import { atHome, inWeek, newPlayer, withCard } from "../testing/careers";
import { quietly } from "../testing/manager";
import { calendar, groupOf, planOf } from "../tour/calendar";
import type { Activity, Career } from "../types";
import type { World } from "../world/types";
import { accept, nextPubNight } from "./entries";
import { hasSlotsFor } from "./events";
import { endWeek, settled } from "./week";

/** At home in week 6 with a card and £5,000: the first trip to the floor, Monday and Tuesday. */
let pro: Career;
/** The same without a card, in week 3: the first trip of the Challenge Series. */
let amateur: Career;
beforeAll(() => {
  const begun = api.create(newPlayer("entries"));
  pro = withCard(inWeek(atHome(begun, 5000), 6));
  amateur = inWeek(atHome(begun, 5000), 3);
});

const [MONDAY, TUESDAY] = ["1:floor-01", "1:floor-02"] as const;
const account = (career: Career): number => career.money.account;

describe("leaving an event", () => {
  it("gives back what it cost, and says so before", () => {
    const entered = api.enter(pro, MONDAY);
    expect(account(entered)).toBe(5000 - 185);
    expect(api.previewLeave(entered, MONDAY)).toEqual({ ok: true, refund: 185, why: null });
    const left = api.leave(entered, MONDAY);
    expect(account(left)).toBe(5000);
    expect(left.week.booked).toEqual([]);
    const gone = { ok: false, refund: 0, why: "not-entered" };
    expect(api.previewLeave(left, MONDAY)).toEqual(gone);
  });

  it("keeps the way there paid for as long as anything is played there", () => {
    // Two days cost one way and two nights, however they are entered and left.
    const both = api.enter(api.enter(pro, MONDAY), TUESDAY);
    expect(account(both)).toBe(5000 - 260);
    const oneLeft = api.leave(both, MONDAY);
    expect(account(oneLeft)).toBe(5000 - 185);
    const again = api.enter(oneLeft, MONDAY);
    expect(account(again)).toBe(5000 - 260);
    let round = again;
    for (const day of [MONDAY, TUESDAY, MONDAY]) {
      round = api.enter(api.leave(round, day), day);
      expect(account(round)).toBe(5000 - 260);
    }
    expect(account(api.leave(api.leave(round, TUESDAY), MONDAY))).toBe(5000);
    expect(account(api.leave(api.leave(round, MONDAY), TUESDAY))).toBe(5000);
  });

  it("works by a qualifier's ID as by the event's own", () => {
    const [event, qualifier] = ["1:continental-01", "1:continental-01-qualifier"];
    for (const [into, out] of [
      [event, qualifier],
      [qualifier, event],
      [qualifier, qualifier],
    ] as const) {
      const entered = api.enter(pro, into);
      expect(entered.world.entries).toContain(event);
      expect(entered.week.booked).toMatchObject([{ event, paid: 160 }]);
      expect(account(api.leave(entered, out))).toBe(5000);
    }
  });

  it("is over once it or its qualifier has begun", () => {
    for (const event of [MONDAY, "1:continental-01"]) {
      const entered = api.enter(pro, event);
      const week = { ...entered.week, stage: "playing" } as const;
      const at = planOf(event).week;
      const playing = { ...entered, week, world: { ...entered.world, week: at } };
      expect(api.previewLeave(playing, event)).toEqual({ ok: false, refund: 0, why: "started" });
      expect(() => api.leave(playing, event)).toThrow(CareerError);
    }
  });
});

describe("an event that was left", () => {
  const [OPEN, NEXT_OPEN] = ["1:open-04", "1:open-05"];
  /** Somebody whose plan goes to the opens, with the next ones entered. */
  const going = (): Career => api.setPlan(amateur, { enter: ["pub", "open"] });

  it("stays left, whatever the standing plan would like", () => {
    const planned = going();
    expect(planned.world.entries).toEqual(expect.arrayContaining([OPEN, NEXT_OPEN]));
    const left = api.leave(planned, OPEN);
    expect(left.declined).toEqual([OPEN]);
    // Neither at once nor when the next week opens, and the money stays where it is.
    expect(api.setPlan(left, { enter: ["pub", "open"] }).world.entries).not.toContain(OPEN);
    let next = left;
    while (next.world.week === left.world.week) {
      next = next.world.due === null ? api.goOn(next) : api.takeOn(next, "simulate");
    }
    expect(next.world.entries).not.toContain(OPEN);
    expect(next.world.entries).toContain(NEXT_OPEN);
    expect(next.money.lines.filter((l) => l.event === OPEN).map((l) => l.kind)).toEqual([
      "event",
      "refund",
    ]);
    expect(next.declined).toEqual([OPEN]);
  });

  it("is entered again by hand, and forgotten once it is over", () => {
    const left = api.leave(going(), OPEN);
    const back = api.enter(left, OPEN);
    expect(back.world.entries).toContain(OPEN);
    expect(back.declined).toEqual([]);
    const { season, week } = left.world;
    const later = { ...left, world: { ...left.world, week: week + 2 } };
    expect(endWeek(TOUR, later, { season, week: week + 1 }).declined).toEqual([]);
  });

  it("is the whole School when one of its days is", () => {
    const december = inWeek(amateur, 51);
    const planned = api.setPlan(december, { enter: ["school-first"] });
    const days = planned.world.entries.length;
    expect(days).toBeGreaterThan(1);
    const left = api.leave(planned, "2:school-first-2");
    expect(left.world.entries).toEqual([]);
    expect(api.setPlan(left, { enter: ["school-first"] }).world.entries).toEqual([]);
    expect(api.enter(left, "2:school-first-1")).toMatchObject({ declined: [] });
  });
});

describe("the way to the opens", () => {
  let begun: Career;
  beforeAll(() => {
    begun = api.create(newPlayer("opens"));
  });
  const kinds = ({ world }: Career) => new Set(world.entries.map((id) => planOf(id).kind));
  const good = (career: Career): Career => ({ ...career, attributes: evenAttributes(60) });
  const tipIn = (career: Career) => {
    const tip = api.openTip(career);
    if (tip === null) throw new Error("no open to point to");
    return tip;
  };

  it("begins with a player whose plan enters the pub league alone, and is told of the next open", () => {
    expect(begun.plan.enter).toEqual(["pub"]);
    expect([...kinds(begun)]).toEqual(["pub"]);
    const { event, ready, pubRests } = tipIn(begun);
    const opens = calendar(1).filter((p) => p.kind === "open");
    expect(event.plan.week).toBe(Math.min(...opens.map((p) => p.week)));
    expect(event).toEqual(api.previewEvent(begun, event.plan.id));
    expect([ready, pubRests]).toEqual([false, false]);
  });

  it("is worth it for somebody who throws as well as the weaker ones there", () => {
    expect(tipIn(good(begun)).ready).toBe(true);
  });

  it("says when the pub league has a break", () => {
    expect([9, 11, 30, 36].map((w) => tipIn(inWeek(begun, w)).pubRests)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it("is pointed out to nobody who has found it, can't pay for it or has a card", () => {
    const { plan } = tipIn(begun).event;
    expect(api.openTip(api.enter(begun, plan.id))).toBeNull();
    const planned = api.setPlan(begun, { enter: [...begun.plan.enter, "open"] });
    expect(kinds(planned)).toEqual(new Set(["pub", "open"]));
    expect(api.openTip(planned)).toBeNull();
    expect(api.openTip(atHome(begun, 0))).toBeNull();
    expect(api.openTip(withCard(begun))).toBeNull();
    // One they have left isn't the next one any more.
    const left = api.leave(api.enter(begun, plan.id), plan.id);
    expect(tipIn(left).event.plan.id).not.toBe(plan.id);
  });

  it("is asked about once the league rests and nothing is entered until it is back", () => {
    expect([9, 11, 30, 36].map((w) => tipIn(inWeek(begun, w)).asks)).toEqual([
      false,
      true,
      true,
      false,
    ]);
    const rests = atHome(inWeek(begun, 12), 2000);
    const soon = calendar(1).find((p) => p.kind === "challenge" && p.week > 13 && p.week < 30);
    expect(tipIn(api.enter(rests, soon?.id ?? "")).asks).toBe(false);
    // The School is long after the league is back.
    const school = calendar(2).find((p) => p.kind === "school-first")?.id ?? "";
    const later = api.enter(rests, school);
    expect(later.world.entries).toContain(school);
    expect(tipIn(later).asks).toBe(true);
  });

  describe("with a plan that enters something before the league is back", () => {
    const planned = (career: Career, ...enter: Career["plan"]["enter"]): Career => ({
      ...career,
      plan: { ...career.plan, enter },
    });
    const asksIn = (career: Career, weeks: readonly number[]) =>
      weeks.map((w) => tipIn(inWeek(career, w)).asks);
    const breakWeeks = Array.from({ length: 24 }, (_, i) => i + 11);

    it("isn't asked about, however far ahead that is", () => {
      const rich = atHome(begun, 5000);
      expect(asksIn(planned(rich, "pub"), breakWeeks)).toEqual(breakWeeks.map(() => true));
      expect(asksIn(planned(rich, "pub", "challenge"), breakWeeks)).toEqual(
        breakWeeks.map(() => false),
      );
      expect(api.emptyBreak(inWeek(planned(rich, "pub", "challenge"), 11))).toBeNull();
    });

    it("is asked about where the player has left all of that or can't pay for it", () => {
      const plan = planned(atHome(begun, 5000), "pub", "challenge");
      const trips = calendar(1).filter((p) => p.kind === "challenge");
      const left = { ...plan, declined: trips.map((p) => p.id) };
      expect(asksIn(left, [11, 20])).toEqual([true, true]);
      // The Floor Events are for those with a card.
      expect(asksIn(planned(plan, "pub", "floor"), [11, 20])).toEqual([true, true]);
      const cheap = tipIn(inWeek(plan, 11)).event.total;
      const dear = api.previewEvent(inWeek(plan, 11), trips.find((p) => p.week > 11)?.id ?? "");
      expect(dear.total).toBeGreaterThan(cheap);
      const poor = { ...plan, money: { ...plan.money, account: cheap } };
      expect(asksIn(poor, [11, 20])).toEqual([true, true]);
    });

    it("isn't asked about before the Card School either, which comes before the league", () => {
      const december = inWeek(atHome(begun, 5000), 49);
      expect(tipIn(planned(december, "pub")).asks).toBe(true);
      const school = planned(december, "pub", "school-first");
      expect(tipIn(school).asks).toBe(false);
      const first = calendar(2).find((p) => p.kind === "school-first")?.id ?? "";
      expect(tipIn({ ...school, declined: [first] }).asks).toBe(true);
    });

    it("is asked about where the money for that is put aside for the School", () => {
      const plan = planned(begun, "pub", "challenge", "school-first");
      const week = 28;
      const trip = calendar(1).find((p) => p.kind === "challenge" && p.week > week)?.id ?? "";
      const { total } = api.previewEvent(inWeek(atHome(begun, 5000), week), trip);
      const with_ = (account: number) =>
        inWeek({ ...plan, money: { ...plan.money, account } }, week);
      expect(tipIn(with_(total)).asks).toBe(true);
      expect(tipIn(with_(total + 5000)).asks).toBe(false);
    });
  });

  it("says what the next open costs while the league rests and there is no money for one", () => {
    const poor = inWeek(atHome(begun, 0), 12);
    const { event } = tipIn(inWeek(atHome(begun, 1000), 12));
    const back = calendar(1).find((p) => p.kind === "pub" && p.week > 12);
    expect(api.openTip(poor)).toBeNull();
    expect(api.emptyBreak(poor)).toMatchObject({ back, tooDear: { why: "money" } });
    expect(api.emptyBreak(poor)?.tooDear?.plan).toEqual(event.plan);
    // With the money for one of them, that one is there to be entered.
    expect(api.emptyBreak(inWeek(atHome(begun, 1000), 12))).toEqual({ back, tooDear: null });
    expect(api.emptyBreak(inWeek(atHome(begun, 0), 9))).toBeNull();
    // With a card it isn't the money that keeps them away.
    expect(api.emptyBreak(withCard(poor))).toEqual({ back, tooDear: null });
    // Nothing is too dear while there is one they can pay for, also when that isn't the next.
    const opens = calendar(1).filter((p) => p.kind === "open" && p.week > 10 && p.week < 34);
    const priced = opens.map(({ id, week }) => ({ week, ...api.previewEvent(poor, id) }));
    const at = priced.findIndex((p, i) => p.total > (priced[i + 1]?.total ?? p.total));
    const [dear, cheaper] = priced.slice(at, at + 2);
    const able = inWeek(atHome(begun, cheaper?.total ?? 0), dear?.week ?? 0);
    expect(api.emptyBreak(able)).toMatchObject({ tooDear: null });
    expect(tipIn(able).event.plan.id).not.toBe(dear?.plan.id);
  });

  it("begins with the end of the last night, and is over on the day of the next one", () => {
    const last = inWeek(begun, 10);
    const night = { ...last, week: { ...last.week, stage: "playing" as const } };
    expect(tipIn(last).asks).toBe(false);
    expect(tipIn(night).asks).toBe(true);
    const back = calendar(1).find((p) => p.kind === "pub" && p.week > 10);
    expect(nextPubNight(night)).toEqual(back);
    expect(nextPubNight(inWeek(begun, back?.week ?? 0))).toEqual(back);
    const no = api.turnDownOpens(night);
    for (const week of [11, 20, 33]) expect(tipIn(inWeek(no, week)).asks).toBe(false);
  });

  it("can be turned down for that break, and is asked about again in the next one", () => {
    const no = api.turnDownOpens(inWeek(begun, 11));
    expect([11, 20, 33].map((w) => tipIn(inWeek(no, w)).asks)).toEqual([false, false, false]);
    // It is still there to be entered.
    expect(tipIn(no)).toMatchObject({ pubRests: true, event: { ok: true } });
    const later = { ...no, world: { ...no.world, season: 2 } };
    expect(tipIn(inWeek(later, 11)).asks).toBe(true);
  });
});

describe("an entry that lapses", () => {
  const told = (c: Career) => c.messages.map((m) => m.cause).filter((c) => c.type === "lapsed");
  const refunds = (c: Career): number =>
    c.money.lines.reduce((sum, l) => (l.kind === "refund" ? sum + l.amount : sum), 0);
  /** The career after the tour has dropped these entries, as it does when a card is won. */
  const without = (career: Career, gone: readonly string[]): Career => {
    const entries = career.world.entries.filter((id) => !gone.includes(id));
    return settled(TOUR, career, { ...career.world, entries, lapsed: gone });
  };

  it("is paid back like one that is left, and the player is told", () => {
    // Two days of one trip, and an open.
    const [first, second, open] = ["1:challenge-04", "1:challenge-05", "1:open-10"];
    let career = inWeek(amateur, 6);
    for (const event of [first, second, open]) career = api.enter(career, event);
    const paid = account(amateur) - account(career);

    const none = without(career, [first, second, open]);
    expect(told(none)).toEqual([{ type: "lapsed", events: [first, second, open], refund: paid }]);
    expect(refunds(none)).toBe(paid);
    expect(account(none)).toBe(account(amateur));
    expect([none.week.booked, none.world.lapsed]).toEqual([[], []]);
    // Once: nothing is left to be paid back.
    expect(account(settled(TOUR, none, none.world))).toBe(account(none));

    // The way to the trip stays paid for as long as one of its days is played.
    const some = without(career, [first]);
    expect(refunds(some)).toBe(api.previewLeave(career, first).refund);
    expect(some.week.booked.map((b) => b.event)).toEqual([second, open]);
  });

  it("is paid back again when it was entered again", () => {
    const open = "1:open-10";
    let career = inWeek(amateur, 6);
    for (const times of [1, 2]) {
      const entered = api.enter(career, open);
      const paid = account(career) - account(entered);
      expect(paid).toBeGreaterThan(0);
      career = without(entered, [open]);
      expect([refunds(career), account(career)]).toEqual([times * paid, account(amateur)]);
    }
    expect(told(career)).toHaveLength(2);
  });

  it("gives nothing back for the School's last days once the first have been played", () => {
    const december = inWeek(amateur, 51);
    const school = api.enter(december, "2:school-first-2");
    // It is booked under its first day, whichever it was entered by.
    expect(school.week.booked).toMatchObject([{ event: "2:school-first-1", paid: 820 }]);
    const days = school.world.entries;
    const [won, still] = [days.slice(0, 2), days.slice(2)];
    const world = { ...school.world, season: 2, week: 1, entries: still };
    const played = { ...school, world };
    const card = without(played, still);
    expect(won).toContain("2:school-first-1");
    expect([told(card), refunds(card), card.world.lapsed]).toEqual([[], 0, []]);
    // Nor for somebody who goes home after the first week. It stays booked under the day it began with.
    const over = settled(TOUR, { ...played, world: { ...world, entries: days } }, world);
    expect(over.week.booked).toEqual(school.week.booked);
    const later = { ...played, world: { ...world, week: 2 } };
    const last = days.at(-1) ?? "";
    expect(api.previewLeave(later, last)).toEqual({ ok: true, refund: 0, why: null });
    expect(account(api.leave(later, last))).toBe(account(school));
  });

  it("gives back the School's whole fee when it is next season's", () => {
    const school = api.enter(inWeek(amateur, 51), "2:school-first-1");
    const card = without(school, school.world.entries);
    expect(told(card)).toMatchObject([{ events: ["2:school-first-1"], refund: 820 }]);
    expect(account(card)).toBe(account(amateur));
    expect(card.week.booked).toEqual([]);
  });
});

describe("an event that begins without a place for the player", () => {
  it("is paid back in its own week, and its nights are all gone", () => {
    // Nobody without prize money is in either field.
    for (const [event, week, days] of [
      ["1:seaside", 30, 1],
      ["1:thursday-01", 5, 17],
    ] as const) {
      const at = inWeek({ ...pro, world: { ...pro.world, thursday: [] } }, week);
      const entries = calendar(1).flatMap((p) =>
        p.id === event || (groupOf(p) !== null && groupOf(p) === groupOf(planOf(event)))
          ? [p.id]
          : [],
      );
      expect(entries).toHaveLength(days);
      const way = { travel: 100, way: "cheap", shares: false } as const;
      let career: Career = {
        ...at,
        world: { ...at.world, entries },
        week: { ...at.week, booked: [{ event, paid: 180, ...way }] },
      };
      while (career.world.week === week && career.week.booked.length > 0) career = api.goOn(career);
      const back = career.money.lines.filter((l) => l.kind === "refund");
      expect(back).toMatchObject([{ event, amount: 180, season: 1, week }]);
      expect(career.messages.map((m) => m.cause)).toContainEqual({
        type: "lapsed",
        events: [event],
        refund: 180,
      });
      expect(career.world).toMatchObject({ entries: [], lapsed: [] });
    }
  });
});

describe("next season's School for somebody who would skip its first stage", () => {
  const [FIRST, FINAL] = ["2:school-first-1", "2:school-final-1"];
  /** Among the best 16 of the Challenge Series, but not of the two who get a card, with the School entered. */
  function exempt(): { readonly entered: Career; readonly results: World["results"] } {
    const december = quietly(api, atHome(amateur, 5000), (c) => c.world.week === 52);
    const { world } = december;
    const tenth = TOUR.ranking(world, "challenge")[9]?.person;
    const results = world.results.map((r) => ({
      ...r,
      payments: r.payments.map(
        ([id, sum]) => [id === tenth ? (world.playerId ?? id) : id, sum] as const,
      ),
    }));
    const rich = atHome({ ...december, world: { ...world, results } }, 5000);
    return { entered: api.enter(rich, FINAL), results: world.results };
  }
  const toJanuary = (from: Career): Career => {
    let career = from;
    while (career.world.season === 1) career = api.goOn(career);
    return career;
  };
  const fees = (career: Career): readonly number[] =>
    career.money.lines.filter((l) => l.event?.startsWith("2:school")).map((l) => l.amount);

  it("is paid for once, whether they still skip it or not", () => {
    const { entered, results } = exempt();
    expect(TOUR.checkEntry(entered.world, FIRST)).toMatchObject({ ok: false, why: "skips-this" });
    expect(entered.world.entries).toHaveLength(7);
    expect(entered.week.booked).toMatchObject([{ event: FIRST, paid: 820 }]);

    const still = toJanuary(entered);
    expect(still.world.entries).toHaveLength(4);
    expect(still.week.booked).toMatchObject([{ event: FINAL, paid: 820 }]);
    const not = toJanuary({ ...entered, world: { ...entered.world, results } });
    expect(not.world.entries).toHaveLength(7);
    expect(not.week.booked).toMatchObject([{ event: FIRST, paid: 820 }]);
    for (const january of [still, not]) {
      expect(fees(january)).toEqual([-820]);
      expect(january.messages.some((m) => m.cause.type === "lapsed")).toBe(false);
      // The plan doesn't enter it again.
      expect(fees(api.setPlan(january, { enter: ["school-first"] }))).toEqual([-820]);
    }

    // In the week of the final stage: only for those who play it, the School has begun.
    const later = (career: Career): Career => ({
      ...career,
      world: { ...career.world, week: planOf(FINAL).week },
    });
    expect(api.previewLeave(later(still), FINAL)).toEqual({ ok: true, refund: 820, why: null });
    expect(api.previewLeave(later(not), FINAL)).toEqual({ ok: true, refund: 0, why: null });
  }, 30_000);
});

describe("the School that has begun", () => {
  it("gives nothing back, from the first dart of its first day", () => {
    const [first, final] = ["1:school-first-1", "1:school-final-1"];
    const school = api.enter(atHome(api.create(newPlayer("free school")), 1500), first);
    expect(account(school)).toBe(1500 - 820);
    // While the week is only planned, all of it comes back.
    expect(api.previewLeave(school, final)).toEqual({ ok: true, refund: 820, why: null });
    let playing = api.goOn(school);
    expect(playing.world.due?.event).toBe(first);
    // Out of the first day, with others to come in the same week and in the next.
    while (playing.world.due?.event === first) playing = api.takeOn(playing, "simulate");
    expect(playing.week.stage).toBe("playing");
    expect(playing.world.week).toBe(1);
    expect(api.previewLeave(playing, final)).toEqual({ ok: true, refund: 0, why: null });
    const left = api.leave(playing, final);
    expect(account(left)).toBe(account(playing));
    expect(left.week.booked).toEqual([]);
  });
});

describe("the way there", () => {
  const travelling = (career: Career, travel: "cheap" | "comfortable"): Career =>
    api.buy(career, { type: "travel", travel });

  it("is travelled as it was paid for", () => {
    const tired = (career: Career): number => {
      const resting = Array.from({ length: 5 }, (): Activity => ({ do: "rest" }));
      const start = { ...api.setPlan(career, { thisWeek: resting }), freshness: 20 };
      const { freshness } = api.goOn(start);
      // Three days of rest before the two on the floor.
      return freshness - (20 + 3 * 20);
    };
    const cheap = api.enter(api.enter(pro, MONDAY), TUESDAY);
    expect(tired(cheap)).toBe(-5);
    expect(tired(travelling(cheap, "comfortable"))).toBe(-5);
    const comfortable = api.enter(travelling(pro, "comfortable"), MONDAY);
    expect(account(comfortable)).toBe(5000 - 176 - 120);
    expect(tired(comfortable) - 20).toBe(-2);
    expect(tired(travelling(comfortable, "cheap")) - 20).toBe(-2);
  });

  it("is the same for everything on one trip", () => {
    const cheap = travelling(api.enter(pro, MONDAY), "comfortable");
    expect(api.previewEvent(cheap, TUESDAY)).toMatchObject({
      cost: { travel: 0, hotel: 75 },
      freshness: api.previewEvent(pro, TUESDAY).freshness,
    });
    const second = api.enter(cheap, TUESDAY).week.booked.at(-1);
    expect(second).toMatchObject({ way: "cheap", shares: true });
  });
});

describe("a week's slots", () => {
  const days = (career: Career, events: readonly string[]): boolean =>
    hasSlotsFor(TOUR, career, events.map(planOf));

  it("hold only as many days of events as there are", () => {
    const open = "1:open-03";
    const challenge = ["1:challenge-01", "1:challenge-02", "1:challenge-03"];
    expect(days(amateur, challenge)).toBe(true);
    expect(days(amateur, [...challenge, "1:pub-03"])).toBe(true);
    const full = [...challenge, "1:pub-03", "1:floor-01"];
    // Another week's day is another week's slot.
    expect(days(amateur, full)).toBe(true);
    const slot = (n: number) => ({
      slot: n,
      activity: { do: "rest" } as const,
      factor: 1,
      gains: {},
    });
    const worked = (n: number): Career => ({
      ...amateur,
      week: { ...amateur.week, done: Array.from({ length: n }, (_, i) => slot(i)) },
    });
    expect(days(worked(2), challenge)).toBe(true);
    expect(days(worked(3), challenge)).toBe(false);
    expect(api.previewEvent(worked(4), open)).toMatchObject({ ok: true });
    expect(api.previewEvent(worked(5), open)).toMatchObject({ ok: false, why: "slots" });
    expect(() => api.enter(worked(5), open)).toThrow(CareerError);
  });

  it("don't hold an event over the slot of a drill at the board", () => {
    const training = api.setSlot(amateur, 4, { do: "train", drill: "clock" }, "week");
    const drilling = api.startDrill(training, 4);
    expect(api.previewEvent(training, "1:open-03").ok).toBe(true);
    expect(api.previewEvent(drilling, "1:open-03")).toMatchObject({ ok: false, why: "slots" });
    expect(() => api.enter(drilling, "1:open-03")).toThrow(CareerError);
    // The slot is free again for nobody: the drill has it.
    const { done } = api.finishDrill(drilling, null).week;
    expect(done.map((d) => d.slot)).toEqual([4]);
  });
});

describe("an invitation", () => {
  const [draw, open, later] = ["1:open-draw", "1:open-10", "1:open-12"];

  it("that is taken makes smaller events leave its days, and nothing else", () => {
    const planned = api.enter(api.enter(inWeek(amateur, 10), open), later);
    const invited = withCard(planned);
    expect(api.previewEvent(invited, draw)).toMatchObject({ ok: false, why: "entry" });
    const going = accept(TOUR, invited, draw);
    expect(going.world.entries).toEqual([later, draw]);
    expect(going.week.booked.map((b) => b.event)).toEqual([later, draw]);
    // The open's money is back, and the Circuit pays for the rest.
    expect(account(going) - account(invited)).toBe(planned.week.booked[0]?.paid);
  });

  it("doesn't come for an event the player has just left", () => {
    const asked = (from: Career): number => {
      let career = from;
      while (career.world.week < 10) {
        career =
          api.waiting(career).kind === "match" ? api.takeOn(career, "simulate") : api.goOn(career);
        const invited = career.messages.filter(
          ({ cause }) => cause.type === "invitation" && cause.event === draw,
        );
        if (invited.length > 0) return invited.length;
      }
      return 0;
    };
    const start = inWeek(pro, 5);
    expect(asked(start)).toBe(1);
    expect(asked(api.leave(api.enter(start, draw), draw))).toBe(0);
  });

  it("to the School isn't repeated to somebody who has just left it", () => {
    const asked = (from: Career): boolean => {
      let career = from;
      while (career.world.week < 50) career = api.goOn(career);
      return career.messages.some((m) => m.cause.type === "school");
    };
    const start = inWeek(amateur, 49);
    expect(asked(start)).toBe(true);
    const day = "2:school-first-1";
    expect(asked(api.leave(api.enter(start, day), day))).toBe(false);
  });

  it("to a place that has gone leaves everything as it was", () => {
    const planned = api.enter(inWeek(amateur, 10), open);
    expect(accept(TOUR, planned, "1:world")).toBe(planned);
  });
});

it("refuses events there aren't with a CareerError", () => {
  for (const act of [api.previewEvent, api.previewLeave, api.enter, api.leave]) {
    for (const id of ["", "1:nothing-01", "nothing", "1:floor-99"]) {
      expect(() => act(pro, id), id).toThrow(CareerError);
    }
  }
  expect(() => api.leave(pro, MONDAY)).toThrow(CareerError);
});
