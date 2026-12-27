import { beforeAll, describe, expect, it } from "vitest";
import { CareerError } from "../api";
import { CAREER as api, TOUR } from "../game";
import { evenAttributes } from "../player/attributes";
import { atHome, inWeek, newPlayer, withCard } from "../testing/careers";
import { weekIndex } from "../tour/calendar";
import type { Activity, Career, Contract, MessageCause } from "../types";
import type { EventResult } from "../world/types";
import { charge, pay, receive } from "./money";
import { formOf } from "./self";
import { endWeek, settled } from "./week";

/** At home in week 30, where no pub plays, with nothing entered. */
let home: Career;
beforeAll(() => {
  home = inWeek(atHome(api.create(newPlayer("weeks"))), 30);
});

const all = (activity: Activity): readonly Activity[] => Array.from({ length: 5 }, () => activity);
const REST: Activity = { do: "rest" };
const WORK: Activity = { do: "work" };
const CLOCK: Activity = { do: "train", drill: "clock" };

const living = (career: Career, activity: Activity): Career =>
  api.setPlan(career, { standing: all(activity) });
const withMoney = (career: Career, account: number): Career => ({
  ...career,
  money: { ...career.money, account },
});
/** Goes on for `weeks`, and answers every question with its last choice, which changes nothing. */
function weeks(from: Career, count: number): Career {
  let career = from;
  for (let done = 0; done < count; ) {
    const waits = api.waiting(career);
    if (waits.kind === "message") {
      const { id } = waits.message;
      const last = api.viewMessage(career, waits.message).choices.at(-1);
      career = api.answer(career, id, last?.id ?? "");
    } else {
      const { week } = career.world;
      career = api.goOn(career);
      if (career.world.week !== week) done++;
    }
  }
  return career;
}
const causes = (career: Career, type: MessageCause["type"]): readonly MessageCause[] =>
  career.messages.map((m) => m.cause).filter((c) => c.type === type);

describe("the room, the coach and the physio", () => {
  const COACH = { level: 1, attribute: "steadiness" } as const;
  const hire = { type: "coach", coach: COACH } as const;
  const dismiss = { type: "coach", coach: null } as const;

  it("count and cost from the week after they were asked for, until the end of one", () => {
    const start = living(home, CLOCK);
    expect(api.previewPurchase(start, hire)).toMatchObject({ from: "next-week", weekly: 60 });
    const hired = api.buy(start, hire);
    expect(hired.belongings).toMatchObject({ coach: null, next: { coach: COACH } });
    expect(api.previewSlot(hired, CLOCK)).toEqual(api.previewSlot(start, CLOCK));
    expect(api.previewPurchase(hired, hire)).toMatchObject({ ok: false, why: "same" });

    const first = weeks(hired, 1);
    expect(first.belongings).toMatchObject({ coach: COACH, next: null });
    expect(first.lastWeek?.money.map((l) => l.kind)).toEqual(["living"]);

    // Dismissed on Monday, the coach still works that week, and is paid for it.
    const dismissed = api.buy(first, dismiss);
    expect(api.previewSlot(dismissed, CLOCK)).toEqual(api.previewSlot(first, CLOCK));
    const second = weeks(dismissed, 1);
    expect(second.lastWeek?.money.map((l) => [l.kind, l.amount])).toEqual([
      ["living", -90],
      ["coach", -60],
    ]);
    expect(second.belongings).toMatchObject({ coach: null, next: null });
  });

  it("can't be used without the weekly cost by changing them after the training", () => {
    const from = living(home, CLOCK);
    const cost = (career: Career): number => 1000 - career.money.account;
    let clever = from;
    for (let i = 0; i < 4; i++) clever = weeks(api.buy(api.buy(clever, hire), dismiss), 1);
    const honest = weeks(from, 4);
    expect(clever.attributes).toEqual(honest.attributes);
    expect(cost(clever)).toBe(cost(honest));

    // The room of one's own as well: it brings nothing before a week that is paid for.
    const owned = { ...from.belongings, owned: ["room-home", "room-own"] };
    const own = api.buy({ ...from, belongings: owned }, { type: "room", room: "own" });
    expect(api.previewSlot(own, CLOCK)).toEqual(api.previewSlot(from, CLOCK));
    expect(cost(weeks(own, 2))).toBe(cost(weeks(from, 2)) + 60);
  });

  it("a physio helps in the weeks that are paid for, and in no other", () => {
    const tired = (career: Career): Career => ({ ...career, freshness: 20 });
    const fresher = (career: Career): number =>
      weeks(tired(career), 1).freshness - weeks(tired(without), 1).freshness;
    const without = living(home, WORK);
    const paid = (career: Career): number =>
      weeks(career, 1).lastWeek?.money.find((l) => l.kind === "physio")?.amount ?? 0;
    const hired = api.buy(without, { type: "physio", physio: true });
    expect([fresher(hired), paid(hired)]).toEqual([0, 0]);
    const working = { ...weeks(hired, 1), freshness: 20 };
    expect([fresher(working), paid(working)]).toEqual([8, -90]);
    const dismissed = api.buy(working, { type: "physio", physio: false });
    expect([fresher(dismissed), paid(dismissed)]).toEqual([8, -90]);
    const alone = weeks(dismissed, 1);
    expect([fresher(alone), paid(alone)]).toEqual([0, 0]);
  });

  it("go when they can't be paid, and the week that was used is owed", () => {
    const working = weeks(api.buy(living(home, REST), hire), 1);
    const broke = weeks(withMoney(working, 100), 1);
    expect(broke.money).toMatchObject({ account: 0, debt: 50 });
    expect(broke.belongings.coach).toBeNull();
    expect(causes(broke, "gave-up")).toEqual([{ type: "gave-up", what: "coach" }]);
    // Somebody who had dismissed them already doesn't need to be told.
    const quiet = weeks(api.buy(withMoney(working, 100), dismiss), 1);
    expect(quiet.money.debt).toBe(50);
    expect(causes(quiet, "gave-up")).toEqual([]);
  });
});

describe("what can't be paid", () => {
  it("is owed, and comes off the next money there is", () => {
    const poor = withMoney(home, 50);
    const owing = charge(poor, "living", 90);
    expect(owing.money).toMatchObject({ account: 0, debt: 40 });
    const some = receive(owing, "work", 30);
    expect(some.money).toMatchObject({ account: 0, debt: 10 });
    const free = receive(some, "refund", 100);
    expect(free.money).toMatchObject({ account: 90, debt: 0 });
    expect(free.money.season).toMatchObject({ living: -50, work: 30, refund: 100, debt: -40 });
    expect(() => pay(poor, "gear", 51)).toThrow(CareerError);
  });

  it("can't be hidden from in bookings", () => {
    // Six weeks of rest from £700, with everything put into events that are left again.
    const resting = living(withMoney(inWeek(withCard(home), 10), 700), REST);
    const plain = weeks(resting, 6);
    expect(plain.money).toMatchObject({ account: 160, debt: 0 });
    let hiding = resting;
    const events = ["1:floor-13", "1:floor-15", "1:floor-17"];
    for (const event of events) hiding = api.enter(hiding, event);
    expect(hiding.money.account).toBe(700 - 3 * 185);
    hiding = weeks(hiding, 6);
    for (const event of events) hiding = api.leave(hiding, event);
    expect(hiding.money).toMatchObject({ account: 160, debt: 0 });
  });

  it("is what the bank said it was, also once there is more", () => {
    const poor = { ...inWeek(withMoney(home, 20), 26), plan: { ...home.plan, enter: [] } };
    const short = api.setPlan(poor, { enter: ["open"] });
    const message = short.messages.find((m) => m.cause.type === "short-of-money");
    if (message === undefined) throw new Error("the bank hasn't written");
    expect(message.cause).toMatchObject({ account: 20 });
    const { text } = api.viewMessage(short, message);
    expect(text).toContain("You have £20.");
    expect(api.viewMessage(withMoney(short, 5000), message).text).toBe(text);
  });

  it("makes the bank write, now and then, with a way out", () => {
    const start = living(withMoney(home, 50), REST);
    const owing = weeks(start, 10);
    expect(owing.money).toMatchObject({ account: 0, debt: 850 });
    expect(causes(owing, "in-debt")).toEqual([{ type: "in-debt", debt: 40 }]);

    // There is always time left to train and to rest.
    const message = owing.messages.find((m) => m.cause.type === "in-debt");
    if (message === undefined) throw new Error("the bank hasn't written");
    const offered = (days: number): readonly string[] => {
      const standing = home.plan.standing.map((_, i) => (i < days ? WORK : CLOCK));
      const busy = { ...owing, plan: { ...owing.plan, standing } };
      return api.viewMessage(busy, message).choices.map((c) => c.id);
    };
    expect([0, 2, 3, 5].map(offered)).toEqual([
      ["work", "skip"],
      ["work", "skip"],
      ["skip"],
      ["skip"],
    ]);

    const jobless = { ...start, belongings: { ...start.belongings, job: false } };
    const asked = api.goOn(jobless);
    const waits = api.waiting(asked);
    if (waits.kind !== "message") throw new Error("the bank hasn't written");
    expect(api.viewMessage(asked, waits.message).choices.map((c) => c.id)).toEqual(["job", "skip"]);
    const back = api.answer(asked, waits.message.id, "job");
    expect(back.belongings.job).toBe(true);
    expect(back.plan.standing.filter((a) => a.do === "work")).toHaveLength(1);
    // One day a week pays for the rest of it, and for what is owed.
    expect(weeks(back, 3).money).toMatchObject({ account: 20, debt: 0 });
  });
});

describe("the question about the job", () => {
  const open = (career: Career): number =>
    career.messages.filter((m) => m.cause.type === "job" && m.answer === null).length;
  /** Somebody in the last week of a season, with £10,000 and a card that is a moment old. */
  const won = (): Career => {
    const last = withMoney(inWeek(home, 52), 10_000);
    return settled(TOUR, last, withCard(last).world);
  };
  const newYear = (career: Career): Career => {
    const { season, week } = career.world;
    return endWeek(
      TOUR,
      { ...career, world: { ...career.world, season: 2, week: 1 } },
      { season, week },
    );
  };
  const answer = (career: Career, choice: string): Career => {
    const asked = career.messages.find((m) => m.cause.type === "job" && m.answer === null);
    return api.answer(career, asked?.id ?? 0, choice);
  };

  it("is asked once at a time, and only while there is a job", () => {
    expect(open(won())).toBe(1);
    // The money would be a reason of its own, but the first question still waits.
    expect(open(newYear(won()))).toBe(1);
    expect(causes(newYear(answer(won(), "keep")), "job")).toEqual([
      { type: "job", why: "card" },
      { type: "job", why: "money" },
    ]);
    const left = answer(won(), "leave");
    expect(left.belongings.job).toBe(false);
    expect(causes(newYear(left), "job")).toEqual([{ type: "job", why: "card" }]);
  });

  it("is gone when the job is given up another way", () => {
    const asked = newYear(won());
    const quit = api.buy(asked, { type: "job", job: false });
    expect([open(asked), open(quit)]).toEqual([1, 0]);
    // Nothing else goes with it.
    expect(quit.messages).toEqual(asked.messages.filter((m) => m.cause.type !== "job"));
    expect(open(api.buy(asked, { type: "travel", travel: "comfortable" }))).toBe(1);
  });
});

describe("a sponsor", () => {
  const contract = (more: Partial<Contract>): Contract => ({
    id: 1,
    sponsor: "Gannet Cabs",
    monthly: 400,
    goal: { kind: "matches-won", target: 2 },
    bonus: 1200,
    progress: 0,
    reached: false,
    paid: false,
    weeks: 0,
    runs: 26,
    ...more,
  });
  /** Ends the week, and says what the sponsor paid in it. */
  const paidIn = (career: Career): readonly [Career, readonly number[]] => {
    const { season, week } = career.world;
    const next = endWeek(
      TOUR,
      { ...career, world: { ...career.world, week: week + 1 } },
      { season, week },
    );
    const lines = next.lastWeek?.money.filter((l) => l.kind === "sponsor" || l.kind === "bonus");
    return [next, lines?.map((l) => l.amount) ?? []];
  };

  it("pays every fourth week, and the bonus once", () => {
    let career: Career = { ...home, contracts: [contract({ progress: 2, reached: true })] };
    const paid: (readonly number[])[] = [];
    for (let i = 0; i < 8; i++) {
      const [next, lines] = paidIn(career);
      career = next;
      paid.push(lines);
    }
    expect(paid).toEqual([[1200], [], [], [400], [], [], [], [400]]);
    expect(causes(career, "sponsor-goal")).toHaveLength(1);
  });

  it("is gone when the contract is over", () => {
    const last = { ...home, contracts: [contract({ weeks: 24 }), contract({ id: 2, weeks: 3 })] };
    const [one] = paidIn(last);
    expect(one.contracts.map((c) => c.weeks)).toEqual([25, 4]);
    expect(causes(one, "sponsor-over")).toEqual([]);
    const [two] = paidIn(one);
    expect(two.contracts.map((c) => c.id)).toEqual([2]);
    expect(causes(two, "sponsor-over")).toEqual([
      { type: "sponsor-over", sponsor: "Gannet Cabs", reached: false },
    ]);
  });
});

describe("news", () => {
  it("of a draw comes once for an event, and never for a league night", () => {
    // A player of this strength goes through a round or two of an open.
    const strong = { ...home, attributes: evenAttributes(99) };
    let career = api.goOn(api.enter(strong, "1:open-30"));
    let matches = 0;
    while (career.world.due !== null) {
      expect(causes(career, "draw")).toMatchObject([{ event: "1:open-30" }]);
      career = api.goOn(api.takeOn(career, "simulate"));
      matches++;
    }
    expect(matches).toBeGreaterThan(1);
    const pub = api.goOn(api.enter(inWeek(home, 38), "1:pub-38"));
    expect(pub.world.due).not.toBeNull();
    expect(causes(pub, "draw")).toEqual([]);
  });

  it("of a place in the ranking comes with a better one, and not for standing on £0", () => {
    const card = withCard(home);
    // Everybody with a card has a place, also with nothing won yet.
    expect(TOUR.ranking(card.world, "world").some((l) => l.person === card.world.playerId)).toBe(
      true,
    );
    const quiet = weeks(card, 1);
    expect(quiet.bests.place).toBeNull();
    expect(causes(quiet, "ranking-mark")).toEqual([]);

    const winner = won(card, 200_000);
    const place = TOUR.ranking(winner.world, "world").find(
      (l) => l.person === winner.world.playerId,
    )?.place;
    if (place === undefined || place > 64) throw new Error("that should be a good place");
    const news = weeks(winner, 1);
    expect(news.bests.place).toBeLessThanOrEqual(64);
    expect(causes(news, "ranking-mark")).toHaveLength(1);
    // Neither the same mark again, nor a worse one.
    expect(causes(weeks(news, 1), "ranking-mark")).toHaveLength(1);
    const against = (best: number): Career =>
      weeks({ ...winner, bests: { ...winner.bests, place: best } }, 1);
    expect(causes(against(1), "ranking-mark")).toEqual([]);
    expect(against(1).bests.place).toBe(1);
    // Better than ever, but among the same number as before.
    const now = news.bests.place ?? 0;
    expect(causes(against(now + 1), "ranking-mark")).toEqual([]);
    expect(against(now + 1).bests.place).toBe(now);
  });

  /** The career with a floor event of this season won for `money`. */
  function won(career: Career, money: number): Career {
    const { world } = career;
    const player = world.playerId ?? 0;
    const result: EventResult = {
      id: "1:floor-01",
      kind: "floor",
      at: weekIndex(1, 6),
      winner: player,
      finalist: 1,
      through: [],
      payments: [[player, money]],
    };
    return { ...career, world: { ...world, results: [...world.results, result] } };
  }
});

it("teaches something in every match, by what it asked for", () => {
  const due = api.goOn(api.enter(inWeek(home, 38), "1:pub-38"));
  const after = api.takeOn(due, "simulate");
  expect(after.attributes.grouping).toBeGreaterThan(due.attributes.grouping);
  expect(after.attributes.steadiness).toBeGreaterThan(due.attributes.steadiness);
});

it("does work and rest as they are planned", () => {
  const working = weeks(living(home, WORK), 1);
  expect(working.money.account).toBe(1000 + 5 * 110 - 90);
});

it("never has a form of minus nothing, which a save would lose", () => {
  expect(formOf(-0.004)).toBe(0);
});
