import { describe, expect, it } from "vitest";
import type { Career } from "../../core/career/types";
import { DRILLS } from "../../core/career/types";
import { sampleSource } from "../../scenarios/career/sample";
import { messagesOf, officeOf, usesOf } from "./office-model";
import type { CareerSource } from "./source";

const pub = sampleSource("pub");
const tour = sampleSource("tour");
const at = (source: CareerSource, career: Career): CareerSource => ({ ...source, career });

describe("the week's page", () => {
  it("keeps the days of its events until the week is over, and says when they are done", () => {
    const planned = officeOf(tour).rows.filter((r) => r.kind === "event");
    expect(planned.length).toBeGreaterThan(0);
    const { week } = tour.career.world;
    let career = tour.api.goOn(tour.career);
    let seen = 0;
    while (career.world.week === week) {
      const { rows } = officeOf(at(tour, career));
      expect(rows.reduce((sum, r) => sum + r.span, 0)).toBe(5);
      expect(rows.filter((r) => r.kind === "event").map((r) => [r.what, r.span])).toEqual(
        planned.map((r) => [r.what, r.span]),
      );
      // Whatever isn't an event has been done by now: nothing is promised that never happens.
      for (const row of rows) if (row.kind !== "event") expect(row.done, row.what).toBe(true);
      if (career.world.due !== null) {
        const due = tour.api.due(career)?.event.id;
        expect(rows.find((r) => r.event === due)?.done).toBe(false);
      }
      seen++;
      career =
        career.world.due === null ? tour.api.goOn(career) : tour.api.takeOn(career, "simulate");
    }
    expect(seen).toBeGreaterThan(1);
  });

  it("tells a beginner how to change it, and everybody what a week gives back", () => {
    expect(officeOf(pub).hint).toContain("Press a line");
    expect(officeOf(tour).hint).toBeNull();
    for (const [physio, back] of [
      [false, 15],
      [true, 23],
    ] as const) {
      const career = { ...tour.career, belongings: { ...tour.career.belongings, physio } };
      expect(officeOf(at(tour, career)).freshness.text).toContain(`gives ${back} back`);
    }
  });
});

describe("playing on", () => {
  it("names the tournament it really stops at, and in how many weeks", () => {
    for (const source of [pub, tour, sampleSource("after")]) {
      const { skip } = officeOf(source);
      const there = source.api.goToNextEvent(source.career);
      const weeks =
        (there.world.season - source.career.world.season) * 52 +
        there.world.week -
        source.career.world.week;
      const due = source.api.due(there);
      if (weeks === 0) expect(skip).toBeNull();
      else if (due !== null) {
        expect(skip).toContain(due.event.name);
        expect(skip).toMatch(new RegExp(`, in ${weeks} weeks?$`));
      } else expect(skip).toContain("wants an answer");
    }
  });

  it("passes the weeks without anything, and counts them", () => {
    // Nothing is entered but one event, some weeks from now.
    const { season, week } = pub.career.world;
    const event = pub.tour.calendar(season).find((p) => p.kind === "open" && p.week > week + 1);
    if (event === undefined) throw new Error("no open is left");
    const idle = {
      ...pub.career,
      money: { ...pub.career.money, account: 1000 },
      messages: [],
      plan: { ...pub.career.plan, enter: [] },
      world: { ...pub.career.world, entries: [] },
      week: { ...pub.career.week, booked: [] },
    };
    const { skip } = officeOf(at(pub, pub.api.enter(idle, event.id)));
    expect(skip).toBe(`${event.name}, in ${event.week - week} weeks`);
  });
});

describe("the way to the tour", () => {
  it("stands in the office until there has been a card", () => {
    const { way } = officeOf(pub);
    expect(way?.steps.map((s) => s.now)).toEqual([true, false, false, false]);
    expect(way?.text).toMatch(/£\d/);
    expect(way?.text).toContain("without a card");
    expect(officeOf(tour).way).toBeNull();
  });
});

describe("messages", () => {
  it("say what was paid back when entries lapse with a card", () => {
    const [first] = pub.career.messages;
    const events = [pub.career.world.entries[0] ?? ""];
    if (first === undefined) throw new Error("no messages");
    const lapsed = {
      ...first,
      read: false,
      cause: { type: "lapsed", events, refund: 125 },
    } as const;
    const [row] = messagesOf(at(pub, { ...pub.career, messages: [lapsed] }));
    expect(row).toMatchObject({ read: false, asks: false });
    expect(row?.text).toContain("£125");
  });

  it("say which season they are from once that is over", () => {
    const [first] = tour.career.messages;
    if (first === undefined) throw new Error("no messages");
    const messages = [
      { ...first, id: 1, season: 2, week: 11 },
      { ...first, id: 2, season: 3, week: 11 },
    ];
    const rows = messagesOf(at(tour, { ...tour.career, messages }));
    const [old, now] = [1, 2].map((id) => rows.find((r) => r.id === id)?.when ?? "");
    expect(old).not.toBe(now);
    expect(old).toMatch(/season 2/i);
    expect(now).not.toMatch(/season/i);
  });
});

describe("a week with a drill at the board", () => {
  const { api } = pub;
  const days = Array(5).fill({ do: "train", drill: "clock" });
  const entered = { ...pub.career, world: { ...pub.career.world, entries: [] } };
  const week = api.setPlan(entered, { thisWeek: days });
  const rowsOf = (career: Career) => officeOf(at(pub, career)).rows;

  it("has one drill to go on with, and no other to begin", () => {
    expect(rowsOf(week).map((r) => r.drill)).toEqual(Array(5).fill("play"));
    const waits = api.startDrill(week, 1);
    const rows = rowsOf(waits);
    expect(rows.map((r) => r.drill)).toEqual([null, "waits", null, null, null]);
    expect(rows.map((r) => r.free)).toEqual([true, false, true, true, true]);
    expect(rows[1]?.detail).toBe("Waits at the board");
    const over = rowsOf(api.finishDrill(waits, null));
    expect(over.map((r) => r.drill)).toEqual(["play", null, "play", "play", "play"]);
  });

  it("says why a day before it can't get harder", () => {
    const rests = api.setSlot(week, 0, { do: "rest" }, "week");
    const uses = usesOf(at(pub, api.startDrill(rests, 1)), 0);
    expect(uses.find((u) => u.id === "clock")).toMatchObject({ ok: false });
    expect(uses.find((u) => u.id === "clock")?.text).toMatch(/practised for a later day/);
    expect(uses.find((u) => u.id === "rest")?.ok).toBe(true);
    // For every week, all of it is there.
    expect(usesOf(at(pub, api.startDrill(rests, 1))).every((u) => u.ok)).toBe(true);
  });
});

describe("what a slot can be used for", () => {
  it("says for each drill what it brings, and for a day at work what it pays", () => {
    const uses = usesOf(pub);
    for (const drill of DRILLS) {
      const { gains } = pub.api.previewSlot(pub.career, { do: "train", drill });
      const text = uses.find((u) => u.id === drill)?.text ?? "";
      const most = Math.max(...Object.values(gains));
      expect(text, drill).toContain(`+${most.toFixed(1)}`);
    }
    const { money } = pub.api.previewSlot(pub.career, { do: "work" });
    expect(uses.find((u) => u.id === "work")?.text).toBe(`+£${money}`);
  });
});
