import { beforeAll, describe, expect, it } from "vitest";
import { CareerError } from "../api";
import { CAREER as api, TOUR } from "../game";
import { atHome, inWeek, newPlayer, withCard } from "../testing/careers";
import { planOf } from "../tour/calendar";
import type { Activity, Career } from "../types";
import { accept } from "./entries";
import { hasSlotsFor } from "./events";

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
    expect(api.previewLeave(entered, MONDAY)).toEqual({ ok: true, refund: 185 });
    const left = api.leave(entered, MONDAY);
    expect(account(left)).toBe(5000);
    expect(left.week.booked).toEqual([]);
    expect(api.previewLeave(left, MONDAY)).toEqual({ ok: false, refund: 0 });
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
      expect(api.previewLeave(playing, event)).toEqual({ ok: false, refund: 0 });
      expect(() => api.leave(playing, event)).toThrow(CareerError);
    }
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
