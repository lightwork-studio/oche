import { describe, expect, it } from "vitest";
import { decodeCareer, encodeCareer } from "../../core/career/save/save";
import type { EventKind } from "../../core/career/tour/types";
import type { Career, EventMoney, MatchLine, MoneyLine } from "../../core/career/types";
import { inShort } from "../../core/career/week/matches";
import { playOn } from "../../scenarios/career/play-on";
import { sampleSource } from "../../scenarios/career/sample";
import { money } from "./format";
import { endedSince, eventResultOf, lastEvents, matchResultOf } from "./results-model";
import { type CareerSource, calendarIn, planIn } from "./source";

const after = sampleSource("after");
const pub = sampleSource("pub");
const at = (career: Career): CareerSource => ({ ...after, career });

/**
 * The career after an event of a kind in which the player won the last match there was, or lost it. The
 * report has its `sums`, and nothing about money without any: older saves have such ones.
 */
function finished(kind: EventKind, won = true, sums?: Partial<EventMoney>): CareerSource {
  const { career } = after;
  const plan = calendarIn(after).find((p) => p.kind === kind);
  const line = career.events.flatMap((e) => e.matches).at(-1);
  if (plan === undefined || line === undefined) throw new Error(`no ${kind} this season`);
  const match: MatchLine = {
    ...line,
    event: plan.id,
    kind,
    round: plan.rounds.at(-1)?.name ?? "",
    won,
  };
  const { world } = career;
  return at({
    ...career,
    // The first one of its kind may be over in the sample, with money for the player.
    world: { ...world, results: world.results.filter(({ id }) => id !== plan.id) },
    events: [
      {
        event: plan.id,
        matches: [match],
        place: [100, 90],
        over: true,
        ...(sums === undefined ? {} : { money: { paid: 0, prize: 0, tax: 0, ...sums } }),
      },
    ],
    money: { ...career.money, lines: [] },
  });
}
/** The same with these lines in the account, for the event that is over where they name none. */
function withLines(source: CareerSource, lines: readonly MoneyLine[]): CareerSource {
  const { career } = source;
  const event = career.events[0]?.event ?? "";
  return at({
    ...career,
    money: { ...career.money, lines: lines.map((l) => ({ event, ...l })) },
  });
}
const resultOf = (source: CareerSource) =>
  eventResultOf(source, source.career.events[0]?.event ?? "");
const paid = (kind: MoneyLine["kind"], amount: number): MoneyLine => ({
  season: 3,
  week: 11,
  kind,
  amount,
});

describe("the last match of an event", () => {
  it("makes a champion only where there is one winner", () => {
    for (const kind of ["floor", "open", "challenge", "open-draw", "world"] as const) {
      const source = finished(kind);
      expect(resultOf(source), kind).toMatchObject({ title: "Champion", won: true });
      expect(matchResultOf(source)?.title, kind).toBe("Champion");
      expect(resultOf(finished(kind, false)), kind).toMatchObject({ won: false });
      expect(resultOf(finished(kind, false))?.title, kind).not.toBe("Champion");
    }
    const others = ["pub", "qualifier", "school-first", "school-final", "thursday"] as const;
    for (const kind of others) {
      const source = finished(kind);
      const titles = [resultOf(source)?.title, matchResultOf(source)?.title];
      expect(titles, kind).not.toContain("Champion");
      expect(titles[0], kind).toBe(titles[1]);
    }
  });

  it("promises a champion nothing that might still come", () => {
    const won = matchResultOf(finished("floor"))?.notes ?? [];
    expect(won.join(" ")).toContain("That's you.");
    expect(won.join(" ")).not.toContain("whatever comes next");
  });
});

describe("the money of an event", () => {
  it("is the prize, and what the trip and the tax left of it", () => {
    const view = resultOf(finished("floor", false, { paid: 50, prize: 1000, tax: 200 }));
    expect(view?.money).toBe("£1,000");
    expect(view?.kept).toContain("£250 went on");
    expect(view?.kept).toContain("+£750");
  });

  it("says nothing of winnings where there were none", () => {
    const lost = resultOf(finished("floor", false, { paid: 200 }));
    expect(lost).toMatchObject({ money: "£0", kept: "£200 went on it." });
    const free = resultOf(finished("pub", false, {}));
    expect(free).toMatchObject({ money: "£0", kept: "It paid nothing and cost nothing." });
  });

  it("is known however long ago it was entered, also from a save", { timeout: 60_000 }, () => {
    const tour = sampleSource("tour");
    const { api } = tour;
    // The plan enters what is in the coming four weeks. The player can look further ahead.
    const far = calendarIn(tour)
      .filter((p) => p.kind === "floor" && p.week >= tour.career.world.week + 8)
      .find((p) => api.previewEvent(tour.career, p.id).ok);
    if (far === undefined) throw new Error("there is nothing to enter");
    const { total } = api.previewEvent(tour.career, far.id);
    expect(total).toBeGreaterThan(0);
    let career = api.enter(tour.career, far.id);
    for (const next of playOn({ ...tour, career }, far.week - career.world.week + 1)) career = next;
    career = decodeCareer(encodeCareer(career));
    const { lines } = career.money;
    expect(lines.some((l) => l.event === far.id && l.kind === "event")).toBe(false);
    const report = career.events.find((e) => e.event === far.id);
    expect(report).toMatchObject({ over: true, money: { paid: total } });
    const prize = report?.money?.prize ?? 0;
    const tax = report?.money?.tax ?? 0;
    expect(career.season.prize).toBeGreaterThanOrEqual(prize);
    const view = eventResultOf({ ...tour, career }, far.id);
    expect(view?.kept).toContain(`${money(total + tax)} went on`);
  });
});

describe("the money in a report", () => {
  it("is what the event really paid, and what the tax took of it", { timeout: 60_000 }, () => {
    const tour = sampleSource("tour");
    let prized = 0;
    for (const { world, events, money: account } of playOn(tour, 6)) {
      for (const { event, over, money: sums } of events) {
        const result = world.results.find(({ id }) => id === event);
        if (!over || sums === undefined || result === undefined) continue;
        const own = result.payments.filter(([who]) => who === world.playerId);
        expect(sums.prize, event).toBe(own.reduce((sum, [, n]) => sum + n, 0));
        const tax = account.lines.filter((l) => l.event === event && l.kind === "tax");
        expect(sums.tax, event).toBe(tax.reduce((sum, l) => sum - l.amount, 0));
        if (sums.prize > 0 && sums.tax > 0) prized++;
      }
    }
    expect(prized).toBeGreaterThan(0);
  });
});

describe("a week that ends several events", () => {
  it("has a report on each of them, whenever they were entered", { timeout: 60_000 }, () => {
    const { career: begun, api } = pub;
    const { week } = begun.world;
    // Three days of one trip. The player has thought twice about each of them.
    const trip = calendarIn(pub).filter((p) => p.kind === "challenge" && p.week > week + 9);
    const days = trip.filter((p) => p.week === trip[0]?.week).map(({ id }) => id);
    expect(days).toHaveLength(3);
    let career: Career = { ...begun, money: { ...begun.money, account: 3000 } };
    for (const id of days) career = api.enter(api.leave(api.enter(career, id), id), id);
    const { booked } = career.week;
    const weeks = (trip[0]?.week ?? 0) - week + 1;
    for (const next of playOn({ ...pub, career }, weeks)) career = next;
    career = decodeCareer(encodeCareer(career));
    // The account has forgotten them all, so that only their reports know.
    const lines = career.money.lines.filter(
      ({ event }) => event === undefined || !days.includes(event),
    );
    const over = { ...pub, career: { ...career, money: { ...career.money, lines } } };
    expect(lastEvents(over)).toEqual(days);
    for (const id of days) {
      const { paid: cost = 0 } = booked.find((b) => b.event === id) ?? {};
      expect(cost).toBeGreaterThan(0);
      expect(career.events.find((e) => e.event === id)?.money?.paid, id).toBe(cost);
      expect(eventResultOf(over, id)?.kept, id).toContain(`${money(cost)} went on`);
    }
  });
});

describe("the money of an event whose report says nothing about it", () => {
  const paidOut = withLines(finished("floor", false), [paid("event", -200), paid("refund", 150)]);

  it("comes from the account while its lines are there, without what the week costs", () => {
    const { lines } = paidOut.career.money;
    const { event: _, ...rent } = { ...paid("living", -90), event: "" };
    const { career } = paidOut;
    const view = resultOf(
      at({ ...career, money: { ...career.money, lines: [...lines, rent, paid("coach", -500)] } }),
    );
    expect(view?.kept).toBe("£50 went on it.");
  });

  it("says nothing of the cost once they are gone", () => {
    expect(resultOf(finished("floor", false))?.kept).toBe("It paid nothing.");
    // The refund alone doesn't tell what was paid.
    const half = withLines(finished("floor", false), [paid("refund", 150)]);
    expect(resultOf(half)?.kept).toBe("It paid nothing.");
  });

  it("says nothing of it where the player left and came back, and the first entry is forgotten", () => {
    // Paid 564 and got it back, and paid it once more. The first line is gone.
    const lines = [paid("refund", 564), paid("event", -564), paid("tax", -200)];
    expect(resultOf(withLines(finished("floor", false), lines))?.kept).toBe("It paid nothing.");
    const all = withLines(finished("floor", false), [paid("event", -564), ...lines]);
    expect(resultOf(all)?.kept).toBe("£764 went on it.");
  });

  it("still has the prize, which the event itself knows", () => {
    const { career } = finished("floor", false);
    const { world } = career;
    const [event = ""] = career.events.map((e) => e.event);
    const own = after.career.world.results.find(({ id }) => id === event);
    if (own === undefined || world.playerId === null) throw new Error("it isn't over yet");
    const results = [{ ...own, payments: [[world.playerId, 1250] as const] }];
    expect(resultOf(at({ ...career, world: { ...world, results } }))).toMatchObject({
      money: "£1,250",
      kept: "Before tax, and before what it took to get there.",
    });
  });
});

describe("the money of a qualifier", () => {
  it("counts what the way there took for whoever goes out", () => {
    const out = resultOf(finished("qualifier", false, { paid: 256 }));
    expect(out).toMatchObject({ money: "£0", kept: "£256 went on it." });
    // Without a report it is in the account, booked under the event it leads to.
    const source = finished("qualifier", false);
    const main = planIn(source, source.career.events[0]?.event ?? "")?.feeds ?? "";
    const old = resultOf(withLines(source, [{ ...paid("event", -256), event: main }]));
    expect(old).toMatchObject({ money: "£0", kept: "£256 went on it." });
  });

  it("is settled with the event itself for whoever gets through", () => {
    const view = resultOf(finished("qualifier", true, { paid: 256 }));
    expect(view?.won).toBe(true);
    expect(view?.kept).toMatch(/^The way there is settled with .+\.$/);
    expect(view?.kept).not.toContain("nothing");
  });
});

describe("the money of events that are entered as one", () => {
  it("is one fee for all days of the School", () => {
    const day = resultOf(finished("school-final", false, { paid: 640 }));
    expect(day).toMatchObject({ money: "£0", kept: "£640 went on all its days." });
    const source = finished("school-final", false);
    const first = calendarIn(source).find((p) => p.kind === "school-first")?.id ?? "";
    const old = resultOf(withLines(source, [{ ...paid("event", -640), event: first }]));
    expect(old).toMatchObject({ money: "£0", kept: "£640 went on all its days." });
  });

  it("is each Thursday night's own, whatever the others brought", () => {
    const others = calendarIn(after)
      .filter((p) => p.kind === "thursday")
      .slice(1, 4)
      .map((p) => ({ ...paid("tax", -4000), event: p.id }));
    const won = withLines(finished("thursday", true, { prize: 10_000, tax: 4000 }), others);
    expect(resultOf(won)).toMatchObject({
      money: "£10,000",
      kept: "£4,000 went on tax: +£6,000 in the end.",
    });
    const lost = withLines(finished("thursday", false, {}), others);
    expect(resultOf(lost)?.kept).toBe("It paid nothing and cost nothing.");
  });
});

describe("the events that have ended", () => {
  const { career } = after;
  const events = lastEvents(after);

  it("are all of them, also those the career only keeps in short", () => {
    expect(events.length).toBeGreaterThan(1);
    const [first = ""] = events;
    const short = at({
      ...career,
      events: career.events.filter((e) => e.event !== first),
      past: [...career.past, ...career.events.filter((e) => e.event === first).map(inShort)],
    });
    expect(lastEvents(short)).toEqual(events);
    expect(eventResultOf(after, first)?.path.length).toBeGreaterThan(0);
    expect(eventResultOf(short, first)).toEqual(eventResultOf(after, first));
  });

  it("are found over several weeks, each once", { timeout: 30_000 }, () => {
    const before = career.world;
    let later = career;
    for (const next of playOn(after, 4)) later = next;
    expect(later.world.week).toBe(before.week + 4);
    const all = endedSince(at(later), { season: before.season, week: before.week - 1 });
    expect(new Set(all).size).toBe(all.length);
    for (const event of events) expect(all).toContain(event);
    const own = new Set(later.matches.filter((m) => m.week >= before.week - 1).map((m) => m.event));
    const over = later.world.results.map((r) => r.id);
    for (const event of own) if (over.includes(event)) expect(all).toContain(event);
    for (const event of all) expect(eventResultOf(at(later), event)).not.toBeNull();
  });
});
