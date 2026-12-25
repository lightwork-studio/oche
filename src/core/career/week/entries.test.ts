import { beforeAll, describe, expect, it } from "vitest";
import { CareerError } from "../api";
import { CAREER as api, TOUR } from "../game";
import { atHome, inWeek, newPlayer, withCard } from "../testing/careers";
import { planOf } from "../tour/calendar";
import type { Activity, Career } from "../types";
import { accept } from "./entries";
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
    // Nor for somebody who goes home after the first week.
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
