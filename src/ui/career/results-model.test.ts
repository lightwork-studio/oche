import { describe, expect, it } from "vitest";
import type { EventKind } from "../../core/career/tour/types";
import type { Career, MatchLine, MoneyLine } from "../../core/career/types";
import { playOn } from "../../scenarios/career/play-on";
import { sampleSource } from "../../scenarios/career/sample";
import { endedSince, eventResultOf, lastEvents, matchResultOf } from "./results-model";
import { type CareerSource, calendarIn, planIn } from "./source";

const after = sampleSource("after");
const at = (career: Career): CareerSource => ({ ...after, career });

/** The career after an event of a kind in which the player won the last match there was, or lost it. */
function finished(kind: EventKind, won = true, lines: readonly MoneyLine[] = []): CareerSource {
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
  return at({
    ...career,
    events: [{ event: plan.id, matches: [match], place: [100, 90], over: true }],
    money: { ...career.money, lines: lines.map((l) => ({ ...l, event: plan.id })) },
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
  it("counts only prize money as won, and takes a refund off the costs", () => {
    const view = resultOf(
      finished("floor", false, [
        paid("event", -200),
        paid("refund", 150),
        paid("prize", 1000),
        paid("tax", -200),
      ]),
    );
    expect(view?.money).toBe("£1,000");
    expect(view?.kept).toContain("£250 went on");
    expect(view?.kept).toContain("+£750");
  });

  it("leaves out what the week costs anyway", () => {
    const source = finished("floor", false, [paid("event", -200)]);
    const { money } = source.career;
    const lines = [...money.lines, paid("living", -90), paid("coach", -500)];
    const view = resultOf(at({ ...source.career, money: { ...money, lines } }));
    expect(view?.kept).toBe("£200 went on it.");
  });

  it("says nothing of winnings where there were none", () => {
    const view = resultOf(finished("floor", false, [paid("event", -200), paid("refund", 200)]));
    expect(view?.money).toBe("£0");
    expect(view?.kept).toBe("It paid nothing and cost nothing.");
  });
});

describe("the money of a qualifier", () => {
  /** What is paid for it is booked under the event it leads to. */
  const through = (won: boolean, more: readonly MoneyLine[]) => {
    const source = finished("qualifier", won, more);
    const { money } = source.career;
    const main = planIn(source, source.career.events[0]?.event ?? "")?.feeds ?? "";
    const lines = [...money.lines, { ...paid("event", -256), event: main }];
    return resultOf(at({ ...source.career, money: { ...money, lines } }));
  };

  it("counts what the way there took for whoever goes out", () => {
    expect(through(false, [])).toMatchObject({ money: "£0", kept: "£256 went on it." });
    const prized = through(false, [paid("prize", 1000), paid("tax", -100)]);
    expect(prized?.money).toBe("£1,000");
    expect(prized?.kept).toContain("£356 went on");
    expect(prized?.kept).toContain("+£644");
  });

  it("is settled with the event itself for whoever gets through", () => {
    const view = through(true, []);
    expect(view?.won).toBe(true);
    expect(view?.kept).toMatch(/^The way there is settled with .+\.$/);
    expect(view?.kept).not.toContain("nothing");
  });
});

describe("the money of a School day", () => {
  it("has the fee that was booked with another day, and only its own prize", () => {
    const source = finished("school-final", false);
    const { money } = source.career;
    const first = calendarIn(source).find((p) => p.kind === "school-first")?.id ?? "";
    const lines = [{ ...paid("event", -640), event: first }];
    const view = resultOf(at({ ...source.career, money: { ...money, lines } }));
    expect(view).toMatchObject({ money: "£0", kept: "£640 went on all its days so far." });
  });
});

describe("the events that have ended", () => {
  const { career } = after;
  const events = lastEvents(after);

  it("are all of them, also when the career keeps the reports of the last two only", () => {
    expect(events.length).toBeGreaterThan(1);
    const [first = ""] = events;
    const forgot = at({ ...career, events: career.events.filter((e) => e.event !== first) });
    expect(lastEvents(forgot)).toEqual(events);
    const [whole, rest] = [eventResultOf(after, first), eventResultOf(forgot, first)];
    expect(rest).toMatchObject({ title: whole?.title, money: whole?.money, path: whole?.path });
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
