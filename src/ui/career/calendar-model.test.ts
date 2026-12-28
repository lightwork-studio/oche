import { describe, expect, it } from "vitest";
import { TOUR } from "../../core/career/game";
import { sameDays, weekIndex } from "../../core/career/tour/calendar";
import type { EventKind } from "../../core/career/tour/types";
import type { Career } from "../../core/career/types";
import { enterPlanned } from "../../core/career/week/entries";
import { schoolCost } from "../../core/career/week/events";
import { playOn } from "../../scenarios/career/play-on";
import { sampleSource } from "../../scenarios/career/sample";
import {
  automaticOf,
  type CalendarEvent,
  eventOf,
  eventsOf,
  LANES,
  type MonthSheet,
  monthNow,
  monthOf,
  monthsOf,
  sheetOf,
} from "./calendar-model";
import { nextOn } from "./month-sheet";
import { type CareerSource, calendarIn, drawIn } from "./source";

const pub = sampleSource("pub");
const tour = sampleSource("tour");
const broke = sampleSource("broke");
const at = (source: CareerSource, career: Career): CareerSource => ({ ...source, career });

/** What the calendar says of every event of the season, or only of what is for the player. */
const seasonOf = (source: CareerSource, onlyYours = false): readonly CalendarEvent[] =>
  eventsOf(source, calendarIn(source), onlyYours);

/** The next event of a kind from this week on. */
function nextOf(source: CareerSource, kind: EventKind) {
  const { week } = source.career.world;
  const plan = calendarIn(source).find((p) => p.kind === kind && p.week >= week);
  if (plan === undefined) throw new Error(`no ${kind} is left this season`);
  return plan;
}

describe("what is entered by itself", () => {
  it("is on show for everything the player could play, and can be switched off and on", () => {
    const before = automaticOf(pub);
    const nights = before.find((r) => r.id === "pub");
    expect(nights?.on).toBe(true);
    expect(before.map((r) => r.id)).toContain("challenge");
    // Nobody without a card is asked about the tour's own events.
    for (const id of ["floor", "world", "thursday"])
      expect(before.map((r) => r.id)).not.toContain(id);

    const off = pub.api.setPlan(pub.career, { enter: nights?.next ?? [] });
    const after = automaticOf(at(pub, off));
    expect(after.filter((r) => r.on !== before.find(({ id }) => id === r.id)?.on)).toMatchObject([
      { id: "pub", on: false },
    ]);
    const on = pub.api.setPlan(off, { enter: after.find((r) => r.id === "pub")?.next ?? [] });
    expect([...on.plan.enter].sort()).toEqual([...pub.career.plan.enter].sort());
  });

  it("is said of an event before it happens", () => {
    const rows = seasonOf(pub);
    const soon = rows.filter((r) => r.says === "By itself");
    expect(soon.length).toBeGreaterThan(0);
    for (const { event } of soon) expect(eventOf(pub, event)?.text).toContain("by itself");
    const off = pub.api.setPlan(pub.career, { enter: [] });
    expect(seasonOf(at(pub, off)).some((r) => r.says === "By itself")).toBe(false);
  });
});

describe("the way through a qualifier", () => {
  it("is said while it is played, and after going out or getting through", {
    timeout: 30_000,
  }, () => {
    const said = new Set<string>();
    for (const career of playOn(tour, 30)) {
      if (said.size === 3) break;
      const source = at(tour, career);
      for (const plan of calendarIn(source)) {
        if (plan.week !== career.world.week || drawIn(source, plan.id) !== null) continue;
        const qualifier = calendarIn(source).find((p) => p.feeds === plan.id);
        if (qualifier === undefined) continue;
        const own = career.matches.filter((m) => m.event === qualifier.id);
        const due = career.world.due?.event === qualifier.id;
        if (!due && own.length === 0) continue;
        const over = career.world.results.some(({ id }) => id === qualifier.id);
        const stands = own.some((m) => !m.won) ? "out" : over ? "through" : "playing";
        const words = { out: "You went out", through: "You're through", playing: "You're playing" };
        const row = seasonOf(source).find((r) => r.event === plan.id);
        if (row?.state !== "entered") continue;
        expect(eventOf(source, plan.id)?.text, plan.name).toContain(words[stands]);
        const says = { out: "Out", through: "Entered", playing: "In the qualifier" };
        expect(row.says, plan.name).toBe(says[stands]);
        if (stands === "out") expect(["closed", "major"], plan.name).toContain(row.look);
        else expect(row.look, plan.name).toBe("entered");
        said.add(stands);
      }
    }
    expect([...said].sort()).toEqual(["out", "playing", "through"]);
  });
});

describe("a week that has begun", () => {
  it("offers nothing to enter that starts in it", () => {
    const { season, week } = pub.career.world;
    const rich = {
      ...pub.career,
      money: { ...pub.career.money, account: 5000 },
      plan: { ...pub.career.plan, enter: [] },
      world: { ...pub.career.world, entries: [] },
      week: { ...pub.career.week, booked: [] },
    };
    const open = calendarIn(pub).find((p) => p.week === week && eventOf(at(pub, rich), p.id)?.can);
    if (open === undefined) throw new Error(`nothing to enter in season ${season}, week ${week}`);
    const begun = at(pub, { ...rich, week: { ...rich.week, stage: "playing" } });
    const view = eventOf(begun, open.id);
    expect(view).toMatchObject({ action: null, button: null });
    expect(view?.text).toContain("too late");
    const row = seasonOf(begun).find((r) => r.event === open.id);
    expect(row?.says).toBe("Too late");
  });
});

describe("the money for the School", () => {
  /** An autumn week with so much in the bank, and nothing entered yet. */
  const autumn = (week: number, account: number): CareerSource =>
    at(pub, {
      ...pub.career,
      money: { ...pub.career.money, account },
      plan: { ...pub.career.plan, enter: ["open", "school-first"] },
      world: { ...pub.career.world, week, entries: [] },
      week: { ...pub.career.week, booked: [] },
    });

  it("is kept back from what is entered by itself, which the calendar says", {
    timeout: 30_000,
  }, () => {
    const fee = schoolCost(pub.career);
    let [kept, entered] = [0, 0];
    for (let week = 20; week <= 45; week++) {
      for (const account of [fee - 100, fee + 1000]) {
        const source = autumn(week, account);
        const soon = calendarIn(source).filter(
          (p) => p.kind === "open" && p.week >= week && p.week < week + 4,
        );
        const [plan] = soon;
        if (plan === undefined || !pub.api.previewEvent(source.career, plan.id).ok) continue;
        const says = seasonOf(source).find((r) => r.event === plan.id)?.says;
        const text = eventOf(source, plan.id)?.text ?? "";
        // What the standing plan then really does.
        const { entries } = enterPlanned(TOUR, source.career).world;
        if (entries.includes(plan.id)) {
          entered++;
          expect(says, `week ${week}`).toBe("By itself");
          expect(text.includes("School's fee"), `week ${week}`).toBe(week >= 26 || plan.week >= 29);
        } else {
          kept++;
          expect(says, `week ${week}`).toBe("Saving up");
          expect(text, `week ${week}`).toContain("kept for the School");
        }
      }
    }
    expect(kept).toBeGreaterThan(0);
    expect(entered).toBeGreaterThan(0);
  });
});

describe("withdrawing", () => {
  it("is offered for exactly as long as the career allows it, in the event's own week too", () => {
    let offered = 0;
    for (const source of [pub, tour]) {
      for (const event of source.career.world.entries) {
        const view = eventOf(source, event);
        if (view === null) continue;
        const allowed = source.api.previewLeave(source.career, event).ok;
        expect(view.action === "leave", view.name).toBe(allowed);
        const plan = calendarIn(source).find((p) => p.id === event);
        if (allowed && plan?.week === source.career.world.week) offered++;
      }
    }
    expect(offered).toBeGreaterThan(0);
  });
});

describe("what can't be left any more", () => {
  it("says why instead of offering it", () => {
    const night = pub.career.world.entries.find((id) => eventOf(pub, id)?.action === "leave") ?? "";
    for (const [why, words] of [
      ["started", "too late"],
      ["whole-season", "to the end"],
    ] as const) {
      const api = { ...pub.api, previewLeave: () => ({ ok: false, refund: 0, why }) };
      const view = eventOf({ ...pub, api }, night);
      expect(view).toMatchObject({ action: null, button: null });
      expect(view?.text).toContain(words);
      expect(view?.cost).not.toContain("withdraw");
    }
  });
});

describe("a qualifier on its way", () => {
  it("is what the player plays this week, once it is too late to withdraw", () => {
    const by = (route: string) =>
      tour.career.world.entries.find((id) => {
        const { entry } = tour.api.previewEvent(tour.career, id);
        return entry.ok && entry.route === route;
      }) ?? "";
    const says = (event: string) => {
      const why = "started" as const;
      const api = { ...tour.api, previewLeave: () => ({ ok: false, refund: 0, why }) };
      return eventOf({ ...tour, api }, event)?.text;
    };
    expect(says(by("qualifier"))).toMatch(
      /^You play the qualifier (this week|in \d+ weeks?)\. It's too late to withdraw\.$/,
    );
    expect(says(by("field"))).toBe("You're in. It's too late to withdraw.");
  });
});

describe("an event the player has left", () => {
  it("stays left, and says so, whatever is entered by itself", () => {
    const night = pub.career.world.entries.find((id) => eventOf(pub, id)?.action === "leave") ?? "";
    expect(eventOf(pub, night)?.action).toBe("leave");
    const left = pub.api.leave(pub.career, night);
    const view = eventOf(at(pub, left), night);
    expect(view).toMatchObject({ state: "open", action: "enter" });
    expect(view?.text).not.toContain("by itself");
    const next = pub.api.goOn(left);
    expect(next.world.entries).not.toContain(night);
  });
});

describe("what is for the player", () => {
  it("only has events of the player's own among those being played", () => {
    const mine = sampleSource("match");
    const { world } = mine.career;
    const you = world.playerId ?? -1;
    const played = seasonOf(mine).filter((r) => r.state === "now");
    expect(played.length).toBeGreaterThan(0);
    const listed = (source: CareerSource) => seasonOf(source, true).map((r) => r.event);
    for (const { event } of played) expect(listed(mine)).toContain(event);

    // The same week for somebody who isn't in any of it.
    const running = world.running.map((d) => ({
      ...d,
      field: d.field.map((id) => (id === you ? -1 : id)),
    }));
    const without = at(mine, { ...mine.career, world: { ...world, running, entries: [] } });
    expect(drawIn(without, played[0]?.event ?? "")?.field).not.toContain(you);
    for (const { event } of played) expect(listed(without)).not.toContain(event);
  });
});

describe("an event for others only, on the days of one the player is in", () => {
  it("isn't listed as one for the player, and says whom it is for", () => {
    const floors = calendarIn(pub).filter((p) => p.kind === "floor");
    const clash = floors.filter(({ id }) => {
      const { entry } = pub.api.previewEvent(pub.career, id);
      return !entry.ok && entry.why === "same-days";
    });
    expect(clash.length).toBeGreaterThan(0);
    const listed = seasonOf(pub, true).map((r) => r.event);
    for (const { id } of clash) {
      expect(listed).not.toContain(id);
      expect(eventOf(pub, id)?.text).toContain("Circuit Card");
    }
  });
});

describe("what an event takes", () => {
  it("is what was paid once it is entered, whatever a trip costs by now", () => {
    const { id } = nextOf(pub, "challenge");
    const rich = { ...pub.career, money: { ...pub.career.money, account: 5000 } };
    const entered = pub.api.enter(rich, id);
    const paid = entered.week.booked.find((b) => b.event === id)?.paid ?? 0;
    expect(paid).toBeGreaterThan(0);
    const dearer = pub.api.buy(entered, { type: "travel", travel: "comfortable" });
    expect(dearer.week.booked).toEqual(entered.week.booked);
    expect(eventOf(at(pub, dearer), id)?.cost).toContain(`£${paid} paid, and back`);
  });

  it("is only given back in part while something else needs the same trip", () => {
    const night = pub.career.world.entries.find((id) => eventOf(pub, id)?.action === "leave") ?? "";
    const booked = [{ event: night, paid: 90, travel: 60, way: "cheap", shares: false }] as const;
    const source = at(pub, { ...pub.career, week: { ...pub.career.week, booked } });
    const api = { ...pub.api, previewLeave: () => ({ ok: true, refund: 30, why: null }) };
    const cost = eventOf({ ...source, api }, night)?.cost;
    expect(cost).toContain("£90 paid. If you withdraw, £30 comes back");
    expect(cost).toContain("something else");
    expect(cost).not.toContain("and back");
  });

  it("gives nothing back for the rest of a School that has begun", () => {
    const day = pub.tour.calendar(2).find((p) => p.kind === "school-first")?.id ?? "";
    const rich = { ...pub.career, money: { ...pub.career.money, account: 5000 } };
    const source = at(pub, pub.api.enter(rich, day));
    expect(eventOf(source, day)?.cost).toMatch(/^£\d+ paid, and back if you withdraw/);
    const api = { ...pub.api, previewLeave: () => ({ ok: true, refund: 0, why: null }) };
    const cost = eventOf({ ...source, api }, day)?.cost;
    expect(cost).toMatch(
      /^£\d+ paid for all its days\. The School has begun, so nothing comes back/,
    );
    expect(cost).not.toContain("trip");
  });

  it("says how tired it makes, before and after entering", () => {
    const { id } = nextOf(pub, "challenge");
    const rich = { ...pub.career, money: { ...pub.career.money, account: 5000 } };
    expect(eventOf(at(pub, rich), id)?.cost).toMatch(/about \d+ freshness/);
    expect(eventOf(at(pub, pub.api.enter(rich, id)), id)?.cost).toMatch(/about \d+ freshness/);
  });

  it("says that the School is entered with all its days", () => {
    const day = pub.tour.calendar(2).find((p) => p.kind === "school-first");
    const view = eventOf(pub, day?.id ?? "");
    expect(view?.text).toContain("all its days");
    // It is next season's, which is what the letter about it leads to.
    expect(view).toMatchObject({ state: "open" });
  });
});

/** The tour player's whole season, worked out once: it takes a while. */
const tourSheets: readonly MonthSheet[] = Array.from({ length: 12 }, (_, month) =>
  sheetOf(tour, { season: tour.career.world.season, month }),
);
const sheetIn = (month: number): MonthSheet => {
  const sheet = tourSheets[month];
  if (sheet === undefined) throw new Error(`no month ${month}`);
  return sheet;
};
const tourEvents = seasonOf(tour);
const pubEvents = seasonOf(pub);

describe("a month's sheet", () => {
  it("has whole weeks from Monday to Sunday, and every day of the season once as its own", () => {
    const own = tourSheets.map(({ weeks }) =>
      weeks.flatMap(({ days }) => days.filter(({ isOther }) => !isOther).map(({ day }) => day)),
    );
    const lengths = own.map((days) => days.length);
    // The season has 52 weeks, so it ends on the 30th of December.
    expect(lengths).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 30]);
    for (const days of own) expect(days).toEqual(days.map((_, i) => i + 1));
    // As in the picture it was drawn from: the 1st of March is a Thursday in week 9.
    const march = sheetIn(2).weeks;
    expect(march.map(({ week }) => week)).toEqual([9, 10, 11, 12, 13]);
    expect(march[0]?.days.map(({ day }) => day)).toEqual([26, 27, 28, 1, 2, 3, 4]);
  });

  it("shows every event of the season, on a line of its own and without one over another", () => {
    const shown = new Set<string>();
    for (const { weeks, events } of tourSheets) {
      for (const { bars, label } of weeks) {
        for (const bar of bars) {
          shown.add(events[bar.at]?.event ?? "");
          // The style has room for no more than this.
          expect(bar.lane, label).toBeLessThan(LANES);
          for (const other of bars) {
            if (other === bar || other.lane !== bar.lane) continue;
            expect(other.from > bar.to || other.to < bar.from, label).toBe(true);
          }
        }
      }
    }
    const all = calendarIn(tour).filter(({ kind }) => kind !== "qualifier");
    expect([...shown].sort()).toEqual(all.map(({ id }) => id).sort());
  });

  it("puts an event on the days it is played", () => {
    const { weeks, events } = sheetIn(2);
    const at = events.findIndex(({ name }) => name === "The Open Draw");
    const week = weeks.find(({ bars }) => bars.some((b) => b.at === at));
    expect(week?.week).toBe(10);
    const bar = week?.bars.find((b) => b.at === at);
    expect(week?.days.slice(bar?.from, (bar?.to ?? 0) + 1).map(({ day }) => day)).toEqual([
      9, 10, 11,
    ]);
    expect(events[at]?.label).toMatch(/^The Open Draw, 9–11 March, a major, ./);
  });

  it("carries the World Championship on from week to week", () => {
    const { weeks, events } = sheetIn(11);
    const at = events.findIndex(({ name }) => name === "The World Championship");
    const bars = weeks.flatMap(({ week, bars }) =>
      bars
        .filter((b) => b.at === at)
        .map(({ from, to, begins, ends }) => ({ week, from, to, begins, ends })),
    );
    expect(bars).toEqual([
      { week: 50, from: 1, to: 6, begins: true, ends: false },
      { week: 51, from: 0, to: 6, begins: false, ends: false },
      { week: 52, from: 0, to: 5, begins: false, ends: true },
    ]);
  });

  it("marks the months with a major", () => {
    const months = monthsOf(tour).filter(({ major }) => major);
    expect(months.map(({ name }) => name)).toEqual([
      "January",
      "March",
      "July",
      "October",
      "November",
      "December",
    ]);
  });

  it("of the next season says so, and has no week of this one marked", () => {
    const day = pub.tour.calendar(2).find((p) => p.kind === "school-first");
    if (day === undefined) throw new Error("there is no School next season");
    expect(monthOf(day)).toEqual({ season: 2, month: 0 });
    const next = sheetOf(pub, monthOf(day));
    expect(next.title).toBe("Season 2, January");
    expect(next.events.map(({ event }) => event)).toContain(day.id);
    expect(next.weeks.some(({ isNow }) => isNow)).toBe(false);
    expect(sheetOf(pub, monthNow(pub)).title).toBeNull();
  });
});

describe("today on the sheet", () => {
  const todays = (source: CareerSource) =>
    sheetOf(source, monthNow(source)).weeks.flatMap(({ week, isNow, days }) =>
      days.flatMap(({ isToday }, day) => (isToday ? [{ week, isNow, day }] : [])),
    );

  it("is Monday while the week is planned, and the day of the match that is due", () => {
    const { week } = pub.career.world;
    expect(todays(pub)).toEqual([{ week, isNow: true, day: 0 }]);
    const { due } = sampleSource("match").career.world;
    const open = calendarIn(pub).find((p) => p.kind === "open" && p.week === week);
    if (due === null || open === undefined) throw new Error("no match, or no open this week");
    const world = { ...pub.career.world, due: { ...due, event: open.id, round: 0 } };
    expect(todays(at(pub, { ...pub.career, world }))).toEqual([{ week, isNow: true, day: 5 }]);
  });

  it("stays on the day of the last match until the week is over", () => {
    const { world, week, matches } = pub.career;
    const open = calendarIn(pub).find((p) => p.kind === "open" && p.week === world.week);
    const line = {
      ...matches.at(-1),
      season: world.season,
      week: world.week,
      event: open?.id ?? "",
      round: open?.rounds[0]?.name ?? "",
    } as Career["matches"][number];
    const played: Career = {
      ...pub.career,
      matches: [...matches, line],
      week: { ...week, stage: "playing" },
      world: { ...world, due: null },
    };
    expect(todays(at(pub, played))).toEqual([{ week: world.week, isNow: true, day: 5 }]);
  });
});

describe("how an event looks on the sheet", () => {
  it("tells apart what the player is in, can enter, can't and what is over", () => {
    const all = [...pubEvents, ...tourEvents];
    for (const { state, look, major } of all) {
      if (state === "over" || state === "entered") expect(look).toBe(state);
      if (state === "closed") expect(look).toBe(major ? "major" : "closed");
    }
    const looks = new Set(all.map(({ look }) => look));
    expect([...looks].sort()).toEqual(["closed", "entered", "major", "open", "over"]);
  });

  it("only is that of an open one where the button to enter works", () => {
    const source = at(pub, { ...pub.career, money: { ...pub.career.money, account: 0 } });
    const events = seasonOf(source).filter(({ state }) => state === "open");
    expect(events.filter(({ look }) => look === "blocked").length).toBeGreaterThan(0);
    for (const { event, look, name } of events) {
      expect(look === "open", name).toBe(eventOf(source, event)?.can);
    }
  });

  it("isn't that of an open one while its days are taken by one the player is in", () => {
    const rich = { ...pub.career, money: { ...pub.career.money, account: 100_000_00 } };
    const open = calendarIn(pub).find((p) => p.kind === "open" && p.week > 14);
    const lookIn = (career: Career) =>
      new Map(seasonOf(at(pub, career)).map((e) => [e.event, e] as const));
    const [before, after] = [lookIn(rich), lookIn(pub.api.enter(rich, open?.id ?? ""))];
    expect(after.get(open?.id ?? "")?.look).toBe("entered");
    const taken = [...after.values()].filter(
      ({ event, look }) => look === "blocked" && before.get(event)?.look === "open",
    );
    expect(taken.map(({ says }) => says)).toContain("Same days");
  });

  it("stays that of a major the player can't get into, on the days of one they are in", () => {
    const major = calendarIn(pub).find((p) => p.name === "The Open Draw");
    const open = calendarIn(pub).find((p) => p.kind === "open" && p.week === major?.week);
    const rich = { ...pub.career, money: { ...pub.career.money, account: 100_000_00 } };
    const source = at(pub, pub.api.enter(rich, open?.id ?? ""));
    const { entry } = pub.api.previewEvent(source.career, major?.id ?? "");
    expect(entry).toMatchObject({ ok: false, why: "same-days" });
    const said = seasonOf(source).find(({ event }) => event === major?.id);
    expect(said).toMatchObject({ look: "major", says: "Card only" });
    expect(seasonOf(source, true).map(({ event }) => event)).not.toContain(major?.id);
  });

  it("never asks for a card where nobody with one may play, also while the player is at an event", {
    timeout: 30_000,
  }, () => {
    const rich = { ...pub.career, money: { ...pub.career.money, account: 100_000_00 } };
    const series = calendarIn(pub).filter((p) => p.kind === "challenge" && p.week >= 9);
    const trip = series.filter(({ week }) => week === series[0]?.week);
    const open = calendarIn(pub).find((p) => p.kind === "open" && p.week === trip[0]?.week);
    const entered = trip.reduce((career, { id }) => pub.api.enter(career, id), rich);
    if (open === undefined) throw new Error("no open on a day of the series");
    const same = trip.find((p) => sameDays(p, open))?.id ?? "";
    const isBlocked = (career: Career): void => {
      const source = at(pub, career);
      const blocked = { look: "blocked", says: "Same days" };
      expect(eventsOf(source, [open])).toMatchObject([blocked]);
      expect(eventsOf(source, [open], true)).toMatchObject([blocked]);
    };
    let seen = 0;
    for (const career of playOn(at(pub, entered), 6)) {
      const { world } = career;
      const draw = world.running.find(({ id }) => id === same);
      if (draw === undefined || drawIn(at(pub, career), open.id) !== null) continue;
      isBlocked(career);
      // And once it is over, before the open begins.
      const last = world.results.at(-1);
      if (last === undefined) throw new Error("nothing has been played");
      const over = { ...last, id: same, at: weekIndex(world.season, world.week) };
      const running = world.running.filter((d) => d !== draw);
      const [draws, results] = [
        [...world.draws, draw],
        [...world.results, over],
      ];
      const entries = world.entries.filter((id) => id !== same);
      const after = { ...career, world: { ...world, due: null, running, draws, results, entries } };
      const { entry } = pub.api.previewEvent(after, open.id);
      expect(entry).toMatchObject({ ok: false, why: "needs-card" });
      isBlocked(after);
      seen++;
    }
    expect(seen).toBeGreaterThan(0);
  });

  it("says that somebody in no team has no place on a pub night, not that the day is taken", () => {
    const { world } = pub.career;
    const teams = world.pub.teams.map((team) => ({
      ...team,
      members: team.members.filter((id) => id !== world.playerId),
    }));
    const career = {
      ...pub.career,
      world: { ...world, entries: [], pub: { ...world.pub, teams } },
    };
    const source = at(pub, career);
    const { id } = nextOf(source, "pub");
    expect(pub.api.previewEvent(career, id).entry).toMatchObject({ ok: false, why: "needs-card" });
    const said = seasonOf(source).find(({ event }) => event === id);
    expect(said).toMatchObject({ look: "closed", says: "Not qualified" });
    expect(eventOf(source, id)?.text).toBe("You're in none of the league's teams.");
  });

  it("follows the player through the School, and says who isn't in its final stage", {
    timeout: 60_000,
  }, () => {
    const rests = sampleSource("break");
    const { world } = rests.career;
    // The autumn is left out. The World Championship goes on into the last week, so it begins before that.
    const week = nextOf(rests, "world").week - 1;
    const late = { ...rests.career, world: { ...world, week } };
    const finalsOf = (career: Career): readonly CalendarEvent[] => {
      const source = at(rests, career);
      const plans = calendarIn(source).filter((p) => p.kind === "school-final");
      return eventsOf(source, plans);
    };
    const rich = { ...late, money: { ...late.money, account: 100_000_00, debt: 0 } };
    let lost: Career | undefined;
    for (const career of playOn(at(rests, rich), 10)) {
      if (career.world.season === world.season) continue;
      lost = career;
      if (career.world.week === 2) break;
      for (const { look } of finalsOf(career)) expect(look).toBe("entered");
    }
    if (lost?.world.week !== 2) throw new Error("the School never came");
    expect(lost.world.entries.filter((id) => id.includes("school-final"))).toHaveLength(4);
    expect(finalsOf(lost)).toHaveLength(4);
    for (const said of finalsOf(lost)) {
      expect(said).toMatchObject({ look: "closed", says: "Out" });
      expect(eventOf(at(rests, lost), said.event)?.text).toContain("the first stage");
    }

    // The same week for somebody who came through.
    const results = lost.world.results.map((r) =>
      r.id === `${lost.world.season}:school-first-3`
        ? { ...r, through: [world.playerId ?? -1, ...r.through] }
        : r,
    );
    const through = { ...lost, world: { ...lost.world, results } };
    for (const said of finalsOf(through)) {
      expect(said).toMatchObject({ look: "entered", says: "Entered" });
      expect(eventOf(at(rests, through), said.event)?.text).toContain("You're in. It starts");
    }

    const stayed = { ...lost, world: { ...lost.world, entries: [] } };
    for (const said of finalsOf(stayed)) {
      expect(said).toMatchObject({ look: "closed", says: "Not qualified" });
      expect(eventOf(at(rests, stayed), said.event)?.text).toContain("the first stage");
    }
  });

  it("leads to what is only blocked before what isn't for the player", () => {
    const { events, now } = sheetOf(broke, monthNow(broke));
    expect(events.map(({ look }) => look)).not.toContain("open");
    expect(events.map(({ look }) => look)).not.toContain("entered");
    expect(events[now]?.look).toBe("blocked");
  });

  it("is over once it has been played to its end, also while its week goes on", {
    timeout: 30_000,
  }, () => {
    let seen = 0;
    for (const career of playOn(tour, 12)) {
      const { world } = career;
      const source = at(tour, career);
      const done = calendarIn(source).filter(
        (p) =>
          p.kind !== "qualifier" &&
          p.week === world.week &&
          world.results.some(({ id }) => id === p.id),
      );
      for (const event of eventsOf(source, done)) {
        expect(event, event.name).toMatchObject({ state: "over", look: "over" });
        expect(event.says, event.name).toMatch(/^Over/);
        expect(eventOf(source, event.event)?.past, event.name).not.toBeNull();
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it("is that of one the player is in while they play it", () => {
    const mine = sampleSource("match");
    const event = mine.career.world.due?.event;
    expect(seasonOf(mine).find((e) => e.event === event)?.look).toBe("entered");
  });

  it("has a short name for every event of a single day", () => {
    for (const { rounds, id } of calendarIn(tour)) {
      if (rounds[0]?.day !== rounds.at(-1)?.day) continue;
      const event = tourEvents.find((e) => e.event === id);
      if (event === undefined) continue;
      expect(event.short.length, event.name).toBeLessThanOrEqual(13);
      expect(event.tiny.length, event.name).toBeLessThanOrEqual(7);
    }
  });
});

describe("the arrows on the sheet", () => {
  it("lead to every event of every month from the first one, and back", () => {
    for (const sheet of tourSheets) {
      const reach = (from: number): number => {
        const reached = new Set([from]);
        for (const at of reached) {
          for (const way of ["up", "down", "left", "right"] as const) {
            const next = nextOn(sheet, at, way);
            if (next !== null) reached.add(next);
          }
        }
        return reached.size;
      };
      expect(sheet.events.length).toBeGreaterThan(0);
      expect(reach(0)).toBe(sheet.events.length);
      expect(reach(sheet.events.length - 1)).toBe(sheet.events.length);
    }
  });

  it("go through a week and to the weeks beside it, and end at the edges", () => {
    const sheet = sheetIn(2);
    const { events } = sheet;
    const from = (name: string) => events.findIndex((e) => e.name === name);
    const go = (name: string, way: Parameters<typeof nextOn>[2]): string | null => {
      const next = nextOn(sheet, from(name), way);
      return next === null ? null : (events[next]?.name ?? "");
    };
    expect(go("The Open Draw", "down")).toBe("Boathouse Open");
    expect(go("Boathouse Open", "up")).toBe("The Open Draw");
    expect(go("The Open Draw", "right")).toBe("Boathouse Open");
    expect(go("Boathouse Open", "right")).toBeNull();
    expect(go("Floor Event 7", "right")).toBe("Floor Event 8");
    expect(go("Floor Event 7", "left")).toBeNull();
    expect(go("Floor Event 7", "down")).not.toBeNull();
    expect(go("Quayside Open", "down")).toBeNull();
  });
});

describe("what is on the same days", () => {
  it("is said where the player could play it, or is in it", () => {
    const sameDays = (source: CareerSource, event: string) =>
      eventOf(source, event)?.facts.find(({ label }) => label === "Same days")?.value ?? null;
    const series = calendarIn(pub).filter((p) => p.kind === "challenge" && p.week > 14);
    const trip = series.filter(({ week }) => week === series[0]?.week);
    const open = calendarIn(pub).find((p) => p.kind === "open" && p.week === series[0]?.week);
    // Friday, Saturday and Sunday, and the open is on Saturday.
    expect(trip.map(({ id }) => sameDays(pub, id))).toEqual([null, open?.name, null]);
    expect(sameDays(pub, open?.id ?? "")).toBe(trip[1]?.name);
    // What is only for others isn't in the way.
    const tours = calendarIn(pub)
      .filter((p) => p.kind === "continental")
      .map(({ name }) => name);
    for (const { event } of pubEvents.filter(({ state }) => state === "open").slice(0, 8)) {
      for (const name of tours) expect(sameDays(pub, event) ?? "").not.toContain(name);
    }
  });
});
