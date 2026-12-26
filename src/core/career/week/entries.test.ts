import { beforeAll, describe, expect, it } from "vitest";
import { CareerError } from "../api";
import { CAREER as api, TOUR } from "../game";
import { evenAttributes } from "../player/attributes";
import { DIFFICULTIES, DIFFICULTY_TABLE } from "../player/hand";
import { decodeCareer, encodeCareer } from "../save/save";
import { atHome, inWeek, newPlayer, withCard } from "../testing/careers";
import { quietly } from "../testing/manager";
import { beforeOpen, justEnough, wonWhenReady } from "../testing/opens";
import { calendar, groupOf, planOf } from "../tour/calendar";
import type { Activity, Career, Message } from "../types";
import type { World } from "../world/types";
import { accept, nextPubNight } from "./entries";
import { hasSlotsFor } from "./events";
import { KEPT_MESSAGES } from "./messages";
import { endWeek, settled } from "./week";

/** At home in week 6 with a card and £5,000: the first trip to the floor, Monday and Tuesday. */
let pro: Career;
/** The same without a card, in week 3: the first trip of the Chalkboard Series. */
let amateur: Career;
beforeAll(() => {
  const begun = api.create(newPlayer("entries"));
  pro = withCard(inWeek(atHome(begun, 5000), 6));
  amateur = inWeek(atHome(begun, 5000), 3);
});

const [MONDAY, TUESDAY] = ["1:floor-01", "1:floor-02"] as const;
/** Steps on until `until`, and fails when that takes more steps than it can. */
function stepUntil(
  from: Career,
  until: (career: Career) => boolean,
  step: (career: Career) => Career,
  most: number,
): Career {
  let career = from;
  for (let steps = 0; !until(career); steps++) {
    if (steps === most) {
      const { season, week } = career.world;
      throw new Error(`still not there after ${most} steps, in week ${week} of season ${season}`);
    }
    career = step(career);
  }
  return career;
}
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

  const openOf = (size: number) => {
    const open = calendar(1).find((p) => p.kind === "open" && p.size === size);
    if (open === undefined) throw new Error(`no open of ${size}`);
    return open;
  };

  it.each([
    [32, 48],
    [64, 54],
    [128, 61],
  ])(
    "is worth it at %i players from an average of %i on, or what the difficulty makes of it",
    (size, needed) => {
      for (const difficulty of DIFFICULTIES) {
        const there = beforeOpen(api.setOptions(begun, { difficulty }), openOf(size));
        expect(tipIn(there).event.plan.size).toBe(size);
        const [ready, less] = justEnough(there, (c) => tipIn(c).ready);
        expect(tipIn(less).ready).toBe(false);
        const { opponents } = DIFFICULTY_TABLE[difficulty];
        expect(api.strength(ready).average, difficulty).toBeCloseTo(needed * opponents, 1);
      }
    },
  );

  it("is worth it where the first match there is won about one time in three", () => {
    // On few matches, so the bounds are wide: chance alone moves 60 of them by 4 either way.
    for (const size of [32, 64, 128]) {
      const { won } = wonWhenReady(api, size, "professional", 60, "one in three");
      expect(won, String(size)).toBeGreaterThan(10);
      expect(won, String(size)).toBeLessThan(30);
    }
  }, 120_000);

  it("isn't worth it for somebody who is too tired to throw like that", () => {
    const [ready] = justEnough(beforeOpen(begun, openOf(32)), (c) => tipIn(c).ready);
    expect(tipIn({ ...ready, freshness: 60 }).ready).toBe(true);
    expect(tipIn({ ...ready, freshness: 5 }).ready).toBe(false);
  });

  it("says when the pub league has a break, from the current week on at every moment of it", () => {
    const [plans, plays] = (["plan", "playing"] as const).map((stage) =>
      [9, 10, 11, 30, 34, 35, 36].map((w) => {
        const career = inWeek(begun, w);
        return tipIn({ ...career, week: { ...career.week, stage } }).pubRests;
      }),
    );
    expect(plans).toEqual([false, false, true, true, true, false, false]);
    expect(plays).toEqual(plans);
    expect([10, 11, 38].map((w) => nextPubNight(inWeek(begun, w))?.week)).toEqual([10, 38, 38]);
    expect(nextPubNight(inWeek(begun, 49))).toMatchObject({ season: 2, week: 3 });
  });

  it("is pointed out to nobody who has found it, can't pay for it or has a card", () => {
    const rich = { ...begun, money: { ...begun.money, account: 9000 } };
    const { plan } = tipIn(rich).event;
    // In one, they need no pointing to the next, whatever they could pay.
    expect(api.openTip(api.enter(rich, plan.id))).toBeNull();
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

  it("begins in the week after the last night, and is over in the week of the next one", () => {
    const last = inWeek(begun, 10);
    const over = { ...last, week: { ...last.week, stage: "playing" as const } };
    expect([last, over].map((c) => tipIn(c).asks)).toEqual([false, false]);
    const night = inWeek(begun, 11);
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
    // Before the break there is nothing to turn down.
    const early = inWeek(begun, 9);
    expect(api.turnDownOpens(early)).toBe(early);
  });

  it("points past an open the week has no slots for", () => {
    const { plan } = tipIn(begun).event;
    const there = beforeOpen(begun, plan);
    expect(tipIn(there).event.plan.id).toBe(plan.id);
    let full = there;
    for (let slot = 0; slot < 5; slot++) {
      full = api.setSlot(full, slot, { do: "train", drill: "clock" }, "week");
    }
    full = api.finishDrill(api.startDrill(full, 4), null);
    expect(api.previewEvent(full, plan.id)).toMatchObject({ ok: false, why: "slots" });
    expect(tipIn(full).event.plan.week).toBeGreaterThan(plan.week);
  });
});

describe("the question about the opens", () => {
  let begun: Career;
  beforeAll(() => {
    // Ready for any open, with the first plan and money for every trip.
    const start = api.create(newPlayer("asked"));
    const money = { ...start.money, account: 9000 };
    begun = { ...start, attributes: evenAttributes(70), money };
  });
  const about = (career: Career) => career.messages.filter((m) => m.cause.type === "opens-ready");
  /** The seasons whose opens the inbox has asked about. */
  const seasons = (career: Career) =>
    career.messages.flatMap(({ cause }) =>
      cause.type === "opens-ready" ? [planOf(cause.event).season] : [],
    );
  /** Plays on without the opens until the inbox asks about them. */
  const untilAsked = (from: Career, most = 100): Career =>
    stepUntil(
      from,
      (career) => {
        const waits = api.waiting(career);
        return waits.kind === "message" && waits.message.cause.type === "opens-ready";
      },
      (career) => {
        const waits = api.waiting(career);
        if (waits.kind === "match") return api.takeOn(career, "simulate");
        if (waits.kind !== "message") return api.goToNextEvent(career);
        const last = api.viewMessage(career, waits.message).choices.at(-1);
        return api.answer(career, waits.message.id, last?.id ?? "");
      },
      most,
    );
  const answered = (career: Career, choice: string): Career =>
    api.answer(career, about(career).at(-1)?.id ?? 0, choice);

  it("stops the way to the next event, and names an open that can be played", () => {
    const asked = untilAsked(begun);
    const [message] = about(asked);
    if (message?.cause.type !== "opens-ready") throw new Error("nobody asked");
    expect(api.waiting(asked)).toEqual({ kind: "message", message });
    expect(api.goToNextEvent(asked)).toBe(asked);
    expect(decodeCareer(encodeCareer(asked))).toEqual(asked);
    expect(message.cause.event).toBe(api.openTip(asked)?.event.plan.id);
    expect(api.openTip(asked)).toMatchObject({ ready: true, justTold: true });
    const { title, text, choices } = api.viewMessage(asked, message);
    expect(text).toContain(planOf(message.cause.event).name);
    expect(`${title} ${text}`).toContain("could win a match");
    expect(choices.map((c) => c.id)).toEqual(["go", "later"]);
  });

  it("comes once a season", () => {
    const first = untilAsked(begun);
    const later = answered(first, "later");
    expect(later.plan).toEqual(first.plan);
    expect(api.waiting(later).kind).not.toBe("message");
    const second = untilAsked(later);
    expect(seasons(second)).toEqual([1, 2]);
    const next = { ...later, world: { ...later.world, week: later.world.week + 1 } };
    expect(api.openTip(next)?.justTold).toBe(false);
  }, 60_000);

  it("counts a no in the league's break for all of it, like the one in the office", () => {
    const asked = untilAsked(begun);
    const at = (week: number, from = asked): Career => {
      const { season } = from.world;
      return {
        ...inWeek(from, week),
        messages: from.messages.map((m) => ({ ...m, season, week })),
      };
    };
    const rests = at(12);
    // Nobody asks twice in one week, whatever the answer is.
    expect(api.openTip(rests)).toMatchObject({ justTold: true, asks: false });
    const no = answered(rests, "later");
    expect(no.noOpensUntil).toBe(api.turnDownOpens(rests).noOpensUntil);
    for (const week of [13, 20, 33]) expect(api.openTip(inWeek(no, week))?.asks).toBe(false);
    expect(api.openTip(inWeek(rests, 13))?.asks).toBe(true);
    // While the league plays, a no has nothing to do with the next break.
    const early = answered(at(5), "later");
    expect(early.noOpensUntil).toBeUndefined();
    expect(api.openTip(inWeek(early, 12))?.asks).toBe(true);
  });

  it("is the only message of a week that keeps the office from asking", () => {
    const rests = { ...inWeek(begun, 12), messages: [] };
    const { season, week } = rests.world;
    const told = (cause: Message["cause"]): Career => ({
      ...rests,
      messages: [{ id: 1, season, week, cause, read: false, answer: null }],
    });
    const event = api.openTip(rests)?.event.plan.id ?? "";
    expect(api.openTip(told({ type: "in-debt", debt: 40 }))).toMatchObject({
      justTold: false,
      asks: true,
    });
    expect(api.openTip(told({ type: "opens-ready", event }))).toMatchObject({
      justTold: true,
      asks: false,
    });
  });

  it("waits for the league to be back when the player has said no in the office", () => {
    const no = api.turnDownOpens(inWeek(begun, 12));
    const next = (from: Career): Career => {
      const { season, week } = from.world;
      return endWeek(TOUR, inWeek(from, week + 1), { season, week });
    };
    expect(about(next(inWeek(begun, 12)))).toHaveLength(1);
    expect(about(next(no))).toEqual([]);
    expect(about(next(inWeek(no, 37)))).toHaveLength(1);
  });

  it("comes once a season, also when more is told than the inbox keeps", () => {
    const busy = api.setPlan(begun, { enter: ["pub", "challenge", "next"] });
    const first = untilAsked(busy);
    const second = untilAsked(answered(first, "later"), 400);
    expect(second.nextMessage - first.nextMessage).toBeGreaterThan(KEPT_MESSAGES);
    expect(second.messages).toHaveLength(KEPT_MESSAGES);
    expect(seasons(first)).toEqual([1]);
    expect(seasons(second).at(-1)).toBe(2);
    expect(decodeCareer(encodeCareer(second))).toEqual(second);
  }, 60_000);

  /** Becomes ready at the end of the year, and is asked in week 52 about next season's opens. */
  const askedInDecember = (): Career => {
    const weak = quietly(
      api,
      { ...begun, attributes: evenAttributes(15) },
      (c) => c.world.week === 51,
    );
    const { attributes, money } = begun;
    const first = untilAsked({ ...weak, attributes, money: { ...weak.money, ...money } });
    expect(first.world).toMatchObject({ season: 1, week: 52 });
    expect(seasons(first)).toEqual([2]);
    return first;
  };

  it("comes once for the season of the open it names, also over the turn of the year", () => {
    const second = untilAsked(answered(askedInDecember(), "later"));
    expect(seasons(second).at(-1)).toBe(3);
  }, 60_000);

  it("stays in the inbox for all of the season it names, however much is told in it", () => {
    const first = answered(askedInDecember(), "later");
    const january = stepUntil(first, (c) => c.world.season === 2, api.goOn, 50);
    const busy = api.setPlan(january, { enter: ["pub", "challenge", "next", "qualifier"] });
    const second = untilAsked(busy, 400);
    expect(second.nextMessage - busy.nextMessage).toBeGreaterThan(KEPT_MESSAGES);
    expect(seasons(second).at(-1)).toBe(3);
  }, 60_000);

  it("puts the opens in the plan, also when the one it named is gone or too dear by then", () => {
    const asked = untilAsked(begun);
    const go = answered(asked, "go");
    expect(go.plan.enter).toEqual(["pub", "open"]);
    expect(go.world.entries.some((id) => planOf(id).kind === "open")).toBe(true);
    expect(api.openTip(go)).toBeNull();
    const poor = { ...asked, money: { ...asked.money, account: 0 } };
    const gone = inWeek(asked, asked.world.week + 5);
    const playing = { ...asked, week: { ...asked.week, stage: "playing" as const } };
    // In a week that is under way, the plan enters nothing before the next one.
    expect(answered(playing, "go").world.entries).toEqual(playing.world.entries);
    const drilling = api.startDrill(
      api.setSlot(asked, 0, { do: "train", drill: "clock" }, "week"),
      0,
    );
    expect(answered(gone, "go").plan.enter).toEqual(["pub", "open"]);
    for (const career of [poor, playing, drilling]) {
      const after = answered(career, "go");
      expect(after.plan.enter).toEqual(["pub", "open"]);
      expect(decodeCareer(encodeCareer(after))).toEqual(after);
    }
  });

  it("comes to nobody who isn't ready, can't pay, has the opens in the plan or is in one", () => {
    const { event } = api.openTip(begun) ?? {};
    if (event === undefined) throw new Error("no open to point to");
    const settledIn = (career: Career): Career => {
      const { season, week } = career.world;
      return endWeek(
        TOUR,
        { ...career, world: { ...career.world, week: week + 1 } },
        { season, week },
      );
    };
    expect(about(settledIn(begun))).toHaveLength(1);
    for (const career of [
      { ...begun, attributes: evenAttributes(15) },
      { ...begun, money: { ...begun.money, account: 0 } },
      api.setPlan(begun, { enter: ["pub", "open"] }),
      api.enter(begun, api.openTip(inWeek(begun, 3))?.event.plan.id ?? ""),
      withCard(begun),
    ]) {
      expect(about(settledIn(career))).toEqual([]);
    }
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
  /** Among the best 16 of the Chalkboard Series, but not of the two who get a card, with the School entered. */
  function exempt(): {
    readonly free: Career;
    readonly entered: Career;
    readonly results: World["results"];
  } {
    // In week 52 the inbox may ask about next season's opens first.
    const december = quietly(
      api,
      atHome(amateur, 5000),
      (c) => c.world.week === 52 && api.waiting(c).kind === "week",
    );
    const { world } = december;
    const tenth = TOUR.ranking(world, "challenge")[9]?.person;
    const results = world.results.map((r) => ({
      ...r,
      payments: r.payments.map(
        ([id, sum]) => [id === tenth ? (world.playerId ?? id) : id, sum] as const,
      ),
    }));
    const rich = atHome({ ...december, world: { ...world, results } }, 5000);
    return { free: rich, entered: api.enter(rich, FINAL), results: world.results };
  }
  const toJanuary = (from: Career): Career =>
    stepUntil(from, (c) => c.world.season > 1, api.goOn, 50);
  const fees = (career: Career): readonly number[] =>
    career.money.lines.filter((l) => l.event?.startsWith("2:school")).map((l) => l.amount);

  it("is in a plan with the School, though only its final stage is open to them", () => {
    // Before the School, and five weeks before the pub league is back.
    const free = inWeek(exempt().free, 50);
    expect(api.previewEvent(free, FIRST)).toMatchObject({ ok: false, why: "entry" });
    expect(api.previewEvent(free, FINAL).ok).toBe(true);
    const planned: Career = { ...free, plan: { ...free.plan, enter: ["pub", "school-first"] } };
    expect(api.emptyBreak({ ...free, plan: { ...free.plan, enter: ["pub"] } })).not.toBeNull();
    expect(api.emptyBreak(planned)).toBeNull();
    // A week later the plan enters it.
    const { entries } = api.setPlan(inWeek(free, 51), { enter: ["school-first"] }).world;
    expect(entries).toContain(FINAL);
    // One they have left stays left.
    expect(api.emptyBreak({ ...planned, declined: [FINAL] })).not.toBeNull();
  });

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
      const invited = (career: Career): number =>
        career.messages.filter(({ cause }) => cause.type === "invitation" && cause.event === draw)
          .length;
      const there = stepUntil(
        from,
        (c) => c.world.week >= 10 || invited(c) > 0,
        (c) => (api.waiting(c).kind === "match" ? api.takeOn(c, "simulate") : api.goOn(c)),
        200,
      );
      return invited(there);
    };
    const start = inWeek(pro, 5);
    expect(asked(start)).toBe(1);
    expect(asked(api.leave(api.enter(start, draw), draw))).toBe(0);
  });

  it("to the School isn't repeated to somebody who has just left it", () => {
    const asked = (from: Career): boolean => {
      const there = stepUntil(from, (c) => c.world.week >= 50, api.goOn, 50);
      return there.messages.some((m) => m.cause.type === "school");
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
