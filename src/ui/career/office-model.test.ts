import { describe, expect, it } from "vitest";
import { evenAttributes } from "../../core/career/player/attributes";
import { atHome, inWeek } from "../../core/career/testing/careers";
import type { Career } from "../../core/career/types";
import { DRILLS } from "../../core/career/types";
import { playOn } from "../../scenarios/career/play-on";
import { sampleSource } from "../../scenarios/career/sample";
import { automaticOf } from "./calendar-model";
import { startingPlayer } from "./create-model";
import { dateOf, money } from "./format";
import { messagesOf, officeOf, usesOf } from "./office-model";
import { type CareerSource, calendarIn } from "./source";
import { trainingOf } from "./training-model";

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

  it("has an event done only when nothing of it is left to play", { timeout: 30_000 }, () => {
    const steps = [...playOn(tour, 10)];
    const kinds = new Set<string>();
    steps.forEach((career, i) => {
      if (career.week.stage === "plan") return;
      const { season, week } = career.world;
      const ahead = steps.slice(i + 1);
      for (const row of officeOf(at(tour, career)).rows) {
        if (row.event === null) continue;
        const plan = calendarIn(at(tour, career)).find(({ id }) => id === row.event);
        const played = (c: Career): number => c.matches.filter((m) => m.event === row.event).length;
        const plays = ahead.some((c) => c.world.season === season && played(c) > played(career));
        expect(row.done && plays, `season ${season}, week ${week}: ${row.what}`).toBe(false);
        kinds.add(`${plan?.kind} ${row.done ? "done" : "due"}`);
        // Out of its qualifier is out of the event, too.
        const qualifier = calendarIn(at(tour, career)).find((p) => p.feeds === row.event);
        if (career.matches.some((m) => m.event === qualifier?.id && !m.won)) {
          expect(row.done, `out of the way to ${row.what}`).toBe(true);
          kinds.add("out on the way");
        }
      }
    });
    expect([...kinds]).toContain("out on the way");
    for (const kind of ["qualifier", "floor", "continental"]) {
      expect([...kinds]).toContain(`${kind} due`);
      expect([...kinds]).toContain(`${kind} done`);
    }
  });

  it("tells a beginner how to change it, and everybody what a week gives back", () => {
    expect(officeOf(pub).hint).toContain("Press a line");
    expect(officeOf(tour).hint).toBeNull();
  });

  it("says what this week really gives back, with a physio who comes and goes with the week", () => {
    const { api } = pub;
    const quiet = { ...atHome(pub.career, 5000), messages: [], freshness: 20 };
    const says = (career: Career) =>
      Number(/gives (\d+) back/.exec(officeOf(at(pub, career)).freshness.text)?.[1]);
    const nextWeek = (career: Career) => [...playOn(at(pub, career), 1)].at(-1) ?? career;
    /** What a week brings more than the same one without a physio. */
    const more = (career: Career) => {
      const { belongings } = career;
      const without = { ...career, belongings: { ...belongings, physio: false, next: null } };
      return nextWeek(career).freshness - nextWeek(without).freshness;
    };
    const hired = api.buy(quiet, { type: "physio", physio: true });
    expect([says(hired), more(hired)]).toEqual([15, 0]);
    const here = nextWeek(hired);
    expect([says(here), more(here)]).toEqual([23, 8]);
    const left = api.buy(here, { type: "physio", physio: false });
    expect([says(left), more(left)]).toEqual([23, 8]);
    expect(says(nextWeek(left))).toBe(15);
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

describe("the next open", () => {
  /** A career that has just begun, with the pub league alone. */
  const begun = pub.api.create(startingPlayer("an open"));
  const quiet = (week: number): Career => ({ ...inWeek(atHome(begun, 500), week), messages: [] });
  const tipOf = (career: Career) => officeOf(at(pub, career)).tip;

  it("stands there from the start with its name, its week and what it costs", () => {
    const tip = tipOf(begun);
    const { event } = pub.api.openTip(begun) ?? {};
    expect(tip).toMatchObject({ event: event?.plan.id, name: event?.plan.name, asks: null });
    // The entry and the way there.
    expect(event?.cost.entry).toBeGreaterThan(0);
    expect(event?.cost.travel).toBeGreaterThan(0);
    expect(tip?.price).toBe(money(event?.total ?? 0));
    expect(tip?.text).toBe(`In 2 weeks, 20 January. ${money(event?.total ?? 0)} with the trip.`);
    expect(tip?.chance).toContain("It will be hard");
    const good = { ...begun, attributes: evenAttributes(60) };
    expect(tipOf(good)?.chance).toBe("You could win a match there.");
  });

  it("is the next thing to do in the league's break, until it is entered or turned down", () => {
    const rests = quiet(12);
    const tip = tipOf(rests);
    const back = calendarIn(at(pub, rests)).find((p) => p.kind === "pub" && p.week > 12);
    // Its nights are on Tuesdays.
    const { day, month } = dateOf(back?.week ?? 0, 1);
    expect(tip?.asks).toBe(`The pub league rests until ${day} ${month}`);
    expect(tipOf(pub.api.turnDownOpens(rests))).toMatchObject({ event: tip?.event, asks: null });
    expect(tipOf(pub.api.enter(rests, tip?.event ?? ""))).toBeNull();
  });

  it("is where playing on stops, and the office says so before", { timeout: 30_000 }, () => {
    const career = { ...quiet(9), plan: { ...begun.plan, enter: [] } };
    const there = pub.api.goToNextEvent(career);
    const weeks = there.world.week - career.world.week;
    expect(pub.api.openTip(there)?.asks).toBe(true);
    expect(officeOf(at(pub, career)).skip).toBe(
      `The pub league's break, in ${weeks} ${weeks === 1 ? "week" : "weeks"}`,
    );
    expect(officeOf(at(pub, pub.api.turnDownOpens(there))).skip).toBe(
      "Nothing in the next 13 weeks",
    );
    // It doesn't stop for the same break again.
    expect(officeOf(at(pub, there)).skip).toBe("Nothing in the next 13 weeks");
  });

  it("says why there is none without the money, and when there is one to pay for", () => {
    const rests = quiet(12);
    const jobless = { ...rests, belongings: { ...rests.belongings, job: false } };
    const poor = { ...jobless, money: { ...rests.money, account: 0, debt: 0 } };
    const { tip, tooDear } = officeOf(at(pub, poor));
    const { total = 0, plan } = pub.api.emptyBreak(poor)?.tooDear ?? {};
    expect(tip).toBeNull();
    expect(tooDear).toContain(`${plan?.name}, but it costs ${money(total)} with the trip`);
    expect(tooDear).toMatch(/^The pub league rests until \d+ \w+\./);
    expect(officeOf(at(pub, rests)).tooDear).toBeNull();
    // At work every day there soon is.
    const standing = rests.plan.standing.map(() => ({ do: "work" }) as const);
    const works = {
      ...poor,
      belongings: { ...rests.belongings, job: true },
      plan: { ...rests.plan, standing },
    };
    const there = pub.api.goToNextEvent(works);
    expect(pub.api.openTip(there)?.asks).toBe(true);
    const weeks = there.world.week - 12;
    expect(officeOf(at(pub, works)).skip).toBe(
      `The next open you can pay for, in ${weeks} ${weeks === 1 ? "week" : "weeks"}`,
    );
  });

  it("doesn't stop a player whose plan has something to play in the break", {
    timeout: 60_000,
  }, () => {
    const start = quiet(11);
    let career: Career = {
      ...start,
      money: { ...start.money, account: 5000 },
      plan: { ...start.plan, enter: ["pub", "challenge"] },
    };
    const played = new Set<number>();
    while (career.world.season === 1 && career.world.week < 38) {
      const { skip, tip } = officeOf(at(pub, career));
      expect(tip?.asks ?? null, `week ${career.world.week}`).toBeNull();
      if (skip !== null) expect(skip).not.toMatch(/break|pay for/);
      career = pub.api.goToNextEvent(career);
      for (let waits = pub.api.waiting(career); waits.kind !== "week"; ) {
        if (waits.kind === "message") {
          // Nobody is talked into anything, the opens neither.
          const no = pub.api.viewMessage(career, waits.message).choices.at(-1);
          career = pub.api.answer(career, waits.message.id, no?.id ?? "");
        } else {
          played.add(career.world.week);
          career = pub.api.takeOn(career, "simulate");
        }
        waits = pub.api.waiting(career);
      }
    }
    expect([...played].filter((week) => week < 38)).toEqual([15, 21, 27, 33, 37]);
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

  it("isn't there for somebody who once had a card and lost it", () => {
    const [last] = tour.career.history;
    if (last === undefined) throw new Error("no season is over");
    const history = (card: boolean) =>
      officeOf(at(pub, { ...pub.career, history: [{ ...last, card }] })).way;
    expect(history(false)).not.toBeNull();
    expect(history(true)).toBeNull();
  });

  it("says at the School how its days give out cards", () => {
    const day = calendarIn(pub).find(({ kind }) => kind === "school-first");
    const world = { ...pub.career.world, week: 1, entries: [day?.id ?? ""] };
    const { way } = officeOf(at(pub, { ...pub.career, world }));
    expect(way?.steps.map((s) => s.now)).toEqual([false, true, false, false]);
    expect(way?.text).toMatch(/^The first stage/);
    expect(way?.text).toContain("both finalists");
    expect(way?.text).toContain("points");
  });
});

describe("a job given up in the shop", () => {
  it("leaves no question about it, and no days at work", () => {
    const { season, week } = pub.career.world;
    const asked = {
      ...pub.career,
      belongings: { ...pub.career.belongings, job: true },
      plan: { ...pub.career.plan, standing: Array.from({ length: 5 }, () => ({ do: "work" })) },
      messages: [
        { id: 1, season, week, cause: { type: "job", why: "money" }, read: false, answer: null },
      ],
    } as const satisfies Career;
    expect(officeOf(at(pub, asked)).goOn.to).toBe("message");
    expect(trainingOf(at(pub, asked)).standing.map((s) => s.detail)).toContain("Work");
    const free = at(pub, pub.api.buy(asked, { type: "job", job: false }));
    expect(messagesOf(free).filter((m) => m.asks)).toEqual([]);
    expect(officeOf(free).goOn.to).not.toBe("message");
    for (const { detail } of trainingOf(free).standing) expect(detail).toBe("Rest");
  });
});

describe("the question whether to enter the opens", () => {
  const asked = sampleSource("opens");
  const question = messagesOf(asked).find((m) => m.asks);
  const answered = (choice: string) =>
    at(asked, asked.api.answer(asked.career, question?.id ?? 0, choice));

  it("waits in the office before anything else, about the open the office points to", () => {
    const { goOn, skip, tip } = officeOf(asked);
    expect(goOn.to).toBe("message");
    expect(skip).toBeNull();
    expect(question).toMatchObject({ asks: true, event: tip?.event });
    expect(question?.text).toContain(tip?.name);
    expect(question?.choices).toHaveLength(2);
  });

  it("puts them in the plan with a yes, and changes nothing with a no", () => {
    const opens = (source: CareerSource) => automaticOf(source).find(({ id }) => id === "open")?.on;
    const [go, later] = [answered("go"), answered("later")];
    expect([opens(asked), opens(go), opens(later)]).toEqual([false, true, false]);
    expect(officeOf(go).tip).toBeNull();
    expect(officeOf(go).goOn.to).not.toBe("message");
    expect(officeOf(later).tip).toEqual(officeOf(asked).tip);
    expect(later.career.world).toEqual(asked.career.world);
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
