import { describe, expect, it } from "vitest";
import v1Groups from "../../core/career/save/fixtures/career-v1-groups.save?raw";
import v1Tour from "../../core/career/save/fixtures/career-v1-tour.save?raw";
import { decodeCareer } from "../../core/career/save/save";
import type { Career, PastEvent } from "../../core/career/types";
import { sampleSource } from "../../scenarios/career/sample";
import { eventOf, eventsOf, sheetOf } from "./calendar-model";
import { wordsOn } from "./month-sheet";
import { pastOf, seasonsIn, shortResultOf } from "./past-event";
import { type CareerSource, calendarIn, planIn, qualifierIn } from "./source";

const after = sampleSource("after");
const { career } = after;
const at = (changed: Partial<Career>): CareerSource => ({
  ...after,
  career: { ...career, ...changed },
});
const plan = (event: string) => {
  const found = planIn(after, event);
  if (found === null) throw new Error(`no ${event}`);
  return found;
};
const figureIn = (source: CareerSource, event: string, label: string): string | undefined =>
  pastOf(source, plan(event)).figures.find((f) => f.label === label)?.value;

/** The career with an event in short, whatever it had of it. */
const withPast = (event: PastEvent, more: Partial<Career> = {}): CareerSource =>
  at({
    events: career.events.filter((e) => e.event !== event.event),
    past: [...career.past.filter((e) => e.event !== event.event), event],
    ...more,
  });
const SHORT: PastEvent = {
  event: "2:floor-03",
  over: true,
  round: "Last 32",
  won: false,
  place: [80, 74],
  money: { paid: 250, prize: 3000, tax: 500 },
};

describe("an event the player was in", () => {
  it("has every match of this season, though it is only kept in short", () => {
    const { world, matches, past } = career;
    const own = past.filter(({ event }) => plan(event).season === world.season);
    expect(own.length).toBeGreaterThan(3);
    for (const { event, round } of own) {
      const lines = matches.filter((m) => m.event === event);
      const view = pastOf(after, plan(event));
      expect(
        view.matches.map((m) => [m.round, m.s180]),
        event,
      ).toEqual(lines.map((m) => [m.round, String(m.s180)]));
      expect(view.matches.at(-1)?.round).toBe(round);
      expect(view.notes, event).toEqual([]);
    }
  });

  it("has its money and what it did to the ranking", () => {
    const source = withPast(SHORT);
    const { figures, title } = pastOf(source, plan(SHORT.event));
    expect(title).toBe("Out in the last 32");
    expect(figures).toEqual([
      { label: "Prize money", value: "£3,000" },
      { label: "Tax", value: "−£500" },
      { label: "Entry and trip", value: "−£250" },
      { label: "What was left", value: "+£2,250" },
      { label: "World Ranking", value: "80th → 74th ▲6" },
    ]);
  });

  it("says that an earlier season's matches aren't kept", () => {
    const { matches, notes } = pastOf(withPast(SHORT), plan(SHORT.event));
    expect(matches).toEqual([]);
    expect(notes).toEqual([expect.stringContaining("only how far you got")]);
  });

  it("says what nobody wrote down, and never makes a nought of it", () => {
    const { place: _, money: __, ...old } = SHORT;
    const source = withPast(old, {
      world: { ...career.world, results: [] },
      money: { ...career.money, lines: [] },
    });
    const { figures, notes } = pastOf(source, plan(old.event));
    expect(figures.map((f) => f.value)).toEqual(Array(5).fill("Not known"));
    expect(notes.join(" ")).toContain("Not all of this was written down");
    expect(eventOf(source, old.event)?.text).toBe("Out in the last 32.");
  });

  it("has no sum of its own on a day of the School, whose fee is for all of them", () => {
    const day = calendarIn(after).find((p) => p.kind === "school-final")?.id ?? "";
    const source = withPast({ ...SHORT, event: day });
    expect(figureIn(source, day, "Entry and trip, all days")).toBe("−£250");
    expect(figureIn(source, day, "What was left")).toBeUndefined();
  });

  it("says so where they went out in its qualifier", () => {
    const played = new Set([...career.past, ...career.events].map((e) => e.event));
    const main = calendarIn(after).find((p) => qualifierIn(after, p) !== null && !played.has(p.id));
    const qualifier = main === undefined ? null : qualifierIn(after, main);
    if (main === undefined || qualifier === null) throw new Error("there is no qualifier");
    const round = "Qualifying round 1";
    expect(qualifier.rounds[0]?.name).toBe(round);
    const source = withPast({ ...SHORT, event: qualifier.id, round });
    expect(pastOf(source, main).title).toBe(`Out in ${round.toLowerCase()}`);
    expect(shortResultOf(source, main)).toMatchObject({ yours: true, text: "Qualifier" });
  });

  it("is won, or lost in words of its own", () => {
    const of = (event: string, round: string, won: boolean) => {
      const source = withPast({ ...SHORT, event, round, won });
      return [shortResultOf(source, plan(event))?.text, pastOf(source, plan(event)).title];
    };
    expect(of("2:floor-03", "Final", true)).toEqual(["Won", "Champion"]);
    expect(of("2:floor-03", "Final", false)).toEqual(["Final", "Beaten in the final"]);
    expect(of("2:floor-03", "Semi-finals", false)).toEqual(["Semis", "Out in the semi-finals"]);
    expect(of("2:groups", "Group stage 3", true)).toEqual(["Groups", "Out in the group stage"]);
    expect(of("2:pub-03", "League night", true)).toEqual(["Won", "Your match is won"]);
    expect(of("2:pub-03", "League night", false)).toEqual(["Lost", "Your match is lost"]);
  });
});

describe("an event without the player", () => {
  const over = eventsOf(after, calendarIn(after)).filter(
    ({ state, result }) => state === "over" && result?.yours !== true,
  );

  it("says who won, and nothing of the player", () => {
    const won = over.filter(({ result }) => result !== null);
    expect(won.length).toBeGreaterThan(5);
    for (const { event, says } of won) {
      const id = career.world.results.find((r) => r.id === event)?.winner;
      const { first, last } = career.world.people.find((p) => p.id === id) ?? {};
      expect(says).toBe(`Over, won by ${first} ${last}`);
      const view = pastOf(after, plan(event));
      expect(view.title).toBeNull();
      expect(view.winner).toContain(`Won by ${first} ${last}, who beat `);
      expect(view.figures).toEqual([]);
    }
  });

  it("isn't one the player was in where only their place in the table was paid", () => {
    const night = plan("3:thursday-final");
    const [winner = 0, finalist = 0] = career.world.people
      .map((p) => p.id)
      .filter((id) => id !== career.world.playerId);
    const paid = (amount: number) => ({
      id: night.id,
      kind: night.kind,
      at: 0,
      winner,
      finalist,
      through: [],
      payments: [[career.world.playerId ?? 0, amount] as const],
    });
    const paying = (amount: number): CareerSource =>
      at({ world: { ...career.world, results: [...career.world.results, paid(amount)] } });
    const source = paying(75_000);
    expect(shortResultOf(source, night)?.yours).toBe(false);
    expect(pastOf(source, night)).toMatchObject({
      title: null,
      notes: ["You didn't reach the last night. Your place in the table paid £75,000."],
    });
    // Whoever lost its semi-final was there, and is paid more.
    expect(pastOf(paying(85_000), night).title).toBe("Out in the semi-finals");
  });

  it("has nobody who wins a league night alone", () => {
    const nights = over.filter(({ event }) => plan(event).kind === "pub");
    expect(nights.length).toBeGreaterThan(0);
    for (const { event, result, says } of nights) {
      expect([result, says]).toEqual([null, "Over"]);
      expect(eventOf(after, event)?.text).toContain("league night");
    }
  });

  it("still knows who won a title once the result is forgotten, and says so of the others", () => {
    const { world } = career;
    const forgot = at({ world: { ...world, results: [] } });
    const played = new Set(career.past.map((e) => e.event));
    const title = world.titles.find(
      (t) => t.season === 1 && t.kind === "floor" && !played.has(t.id),
    );
    expect(shortResultOf(forgot, plan(title?.id ?? ""))?.says).toMatch(/^won by /);
    expect(pastOf(forgot, plan("1:thursday-01")).winner).toBe("Nobody has written down who won.");
  });
});

describe("the calendar of an earlier season", () => {
  it("goes back as far as there is something, and can show only what was the player's", () => {
    expect(seasonsIn(after, 3)).toEqual([1, 2, 3]);
    expect(seasonsIn(sampleSource("pub"), 1)).toEqual([1]);
    const months = Array.from({ length: 12 }, (_, month) =>
      sheetOf(after, { season: 2, month }, true).events.map(({ event }) => event),
    );
    const mine = new Set(months.flat());
    const own = career.past
      .map(({ event }) => plan(event))
      .filter((p) => p.season === 2 && p.kind !== "qualifier");
    expect(own.length).toBeGreaterThan(20);
    for (const { id } of own) expect(mine).toContain(id);
    expect(mine.size).toBeLessThan(calendarIn(after).length / 2);
  });

  it("can be picked whatever is kept of it, and as far as a letter leads", () => {
    const in15 = at({ past: [], world: { ...career.world, season: 15 } });
    expect(seasonsIn(in15, 15)).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(seasonsIn(in15, 3)[0]).toBe(3);
    expect(seasonsIn(in15, 16).at(-1)).toBe(16);
  });
});

describe("a career from before the calendar looked back", () => {
  const old: CareerSource = { ...after, career: decodeCareer(v1Tour) };
  const { world, history, past, events } = old.career;
  const reported = new Set([...past, ...events].map((e) => e.event));
  const you = world.playerId;

  it("still has the events whose results say that the player was there", () => {
    const paid = world.results.filter(
      (r) => !reported.has(r.id) && r.payments.some(([who]) => who === you),
    );
    expect(paid.length).toBeGreaterThan(3);
    for (const { id, kind } of paid) {
      const { title, notes } = pastOf(old, plan(id));
      expect(title, id).not.toBeNull();
      expect(notes.length, id).toBeGreaterThan(0);
      if (kind !== "qualifier") expect(shortResultOf(old, plan(id))?.yours, id).toBe(true);
    }
  });

  it("still has the player's titles", () => {
    const titles = world.titles.filter((t) => t.winner === you && !reported.has(t.id));
    expect(titles.length).toBeGreaterThan(0);
    for (const { id } of titles) {
      expect(shortResultOf(old, plan(id)), id).toMatchObject({ yours: true, text: "Won" });
      expect(pastOf(old, plan(id)).title, id).toBe("Champion");
    }
  });

  it("says that it doesn't know of the others, and only where that is so", () => {
    expect(history.length).toBe(2);
    const unknown = (source: CareerSource, season: number) =>
      after.tour
        .calendar(season)
        .filter((p) => p.kind !== "qualifier")
        .map((p) => pastOf(source, p))
        .filter((view) => view.title === null)
        .map((view) => view.notes);
    for (const season of [1, 2]) {
      const notes = unknown(old, season);
      expect(notes.length).toBeGreaterThan(0);
      for (const n of notes) expect(n).toEqual([expect.stringContaining("Whether you were in it")]);
      for (const n of unknown(after, season)) expect(n).toEqual([]);
    }
  });

  it("knows a School day that was a season's best as won", () => {
    const day = after.tour.calendar(1).find((p) => p.kind === "school-first");
    if (day === undefined) throw new Error("there is no School");
    const best = { event: day.id, kind: day.kind, round: "Winner", left: 0 };
    const source: CareerSource = {
      ...old,
      career: { ...old.career, history: history.map((h) => (h.season === 1 ? { ...h, best } : h)) },
    };
    expect(pastOf(source, day).title).toBe("You're through");
    expect(shortResultOf(source, day)?.text).toBe("Through");
  });

  it("misses nothing in an event that counts for no ranking and has all else", () => {
    const groups: CareerSource = { ...after, career: decodeCareer(v1Groups) };
    const view = pastOf(groups, plan("1:open-42"));
    expect(view.figures.map((f) => f.value)).not.toContain("Not known");
    expect(view.notes).toEqual([]);
  });
});

describe("the words on a bar", () => {
  const [event] = eventsOf(after, [plan("3:floor-03")]);
  if (event === undefined) throw new Error("nothing on the sheet");
  const words = (text: string, brief: string | null, days: number, on = event) =>
    wordsOn({ ...on, result: { yours: brief !== null, text, brief, says: "" } }, days);

  it("are as much of the name and the result as a day has room for", () => {
    expect(words("Won", "Won", 1).long).toEqual({ name: "Floor 3", result: "Won" });
    expect(words("Last 32", "L32", 1).long).toEqual({ name: "Floor 3", result: "Last 32" });
    const series = { ...event, short: "Chalkboard 24", tiny: "Ch. 24" };
    expect(words("Quarters", "QF", 1, series).long).toEqual({ name: "Ch. 24", result: "QF" });
    // Where there is hardly any, how the player did counts more than the name.
    expect(words("Quarters", "QF", 1, series).less).toEqual({ name: "", result: "QF" });
  });

  it("keep the player's result on a bar of several days, before the name", () => {
    const open = { ...event, name: "Foundry Open", short: "Foundry", tiny: "Open" };
    expect(words("Last 32", "L32", 2, open)).toEqual({
      long: { name: "Foundry Open", result: "Last 32" },
      less: { name: "Foundry", result: "L32" },
    });
    const long = {
      ...event,
      name: "Winter Masters",
      short: "Winter Masters",
      tiny: "Winter Masters",
    };
    expect(words("Last 32", "L32", 2, long).less).toEqual({ name: "", result: "L32" });
  });

  it("leave out a winner whose name is too long, and not the event's", () => {
    expect(words("Montgomery-Wim", null, 1)).toEqual({
      long: { name: "Floor 3", result: "" },
      less: { name: "Fl. 3", result: "" },
    });
    expect(words("Montgomery-Wim", null, 3).long).toEqual({
      name: "Floor Event 3",
      result: "Montgomery-Wim",
    });
  });
});
