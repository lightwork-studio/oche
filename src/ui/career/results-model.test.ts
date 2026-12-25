import { describe, expect, it } from "vitest";
import type { EventKind } from "../../core/career/tour/types";
import type { Career, MatchLine, MoneyLine } from "../../core/career/types";
import { sampleSource } from "../../scenarios/career/sample";
import { endedSince, eventResultOf, lastEvents, matchResultOf } from "./results-model";
import { type CareerSource, calendarIn } from "./source";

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

  it("says nothing of winnings where there were none", () => {
    const view = resultOf(finished("floor", false, [paid("event", -200), paid("refund", 200)]));
    expect(view?.money).toBe("£0");
    expect(view?.kept).toBe("It paid nothing and cost nothing.");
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

  it("are found over several weeks, each once", () => {
    const before = career.world;
    let later = career;
    for (let i = 0; i < 60 && later.world.week < before.week + 4; i++) {
      const waiting = after.api.waiting(later);
      if (waiting.kind === "match") later = after.api.takeOn(later, "simulate");
      else if (waiting.kind === "message") {
        const [choice] = after.api.viewMessage(later, waiting.message).choices;
        later = after.api.answer(later, waiting.message.id, choice?.id ?? "");
      } else later = after.api.goOn(later);
    }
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
