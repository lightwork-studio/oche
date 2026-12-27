import { describe, expect, it } from "vitest";
import { ranking } from "../ranking/ranking";
import { addPlayer, changePlayer, createWorld } from "../world/create";
import { livingById, personOf } from "../world/find";
import { comesBack, enterAll, PLAYER } from "../world/fixtures";
import type { Card, World } from "../world/types";
import type { TourApi } from "./api";
import { calendar, planOf } from "./calendar";
import { groupTables } from "./draws";
import {
  checkEntry,
  checkLeave,
  clearLapsed,
  enterEvent,
  leaveEvent,
  openEntries,
} from "./entries";
import { drawOf, playOn, playWeek, simulateDue, takeResult } from "./play";
import type { EventId, MatchResult } from "./types";

const WORLD = addPlayer(createWorld("player"), PLAYER);

/** The world with the player's card, ranking money or strength changed. */
function withPlayer(world: World, change: { card?: Card | null; average?: number; age?: number }) {
  const people = world.people.map((p) => (p.id === world.playerId ? { ...p, ...change } : p));
  // Somebody else gives their card, so that there are 128.
  const last = ranking(world, "world").at(-1)?.person;
  const swapped = change.card
    ? people.map((p) => (p.id === last ? { ...p, card: null } : p))
    : people;
  return { ...world, people: swapped };
}

function toWeek(world: World, week: number): World {
  let now = world;
  while (now.week < week) now = playWeek(now);
  return now;
}

const win: MatchResult = { score: [6, 2], legs: [6, 2], averages: [101.234, 88.8] };
const lose: MatchResult = { score: [1, 6], legs: [1, 6], averages: [70, 95] };

/** Plays on with the player winning, or losing, all of their matches this week. */
function playWith(world: World, result: MatchResult): World {
  const { week } = world;
  let now = world;
  while (now.week === week) now = now.due === null ? playOn(now) : takeResult(now, result);
  return now;
}

const why = (world: World, event: EventId): string => {
  const check = checkEntry(world, event);
  return check.ok ? check.route : check.why;
};

describe("entering", () => {
  const third = toWeek(WORLD, 3);

  it("is open to anybody for opens, the series and the pub, but not on the same days", () => {
    expect(why(third, "1:open-03")).toBe("field");
    expect(why(third, "1:challenge-01")).toBe("field");
    expect(why(third, "1:pub-03")).toBe("field");
    const entered = enterEvent(third, "1:challenge-02");
    expect(entered.entries).toEqual(["1:challenge-02"]);
    expect(checkEntry(entered, "1:challenge-02")).toEqual({
      ok: true,
      route: "field",
      entered: true,
    });
    // Both are on the Saturday.
    expect(why(entered, "1:open-03")).toBe("same-days");
    expect(() => enterEvent(entered, "1:open-03")).toThrow("same-days");
    const left = leaveEvent(entered, "1:challenge-02");
    expect(left.entries).toEqual([]);
    expect(why(left, "1:open-03")).toBe("field");
  });

  it("needs a card for the tour, and is closed to one below it", () => {
    expect(why(third, "1:floor-01")).toBe("needs-card");
    expect(why(third, "1:seaside")).toBe("needs-card");
    const holder = withPlayer(third, { card: { since: 1, until: 2 } });
    expect(why(holder, "1:floor-01")).toBe("field");
    expect(why(holder, "1:open-03")).toBe("has-card");
    expect(why(holder, "1:challenge-01")).toBe("has-card");
    // On £0 the way into the bigger events is through their qualifiers.
    expect(why(holder, "1:continental-01")).toBe("qualifier");
    expect(why(holder, "1:winter-masters")).toBe("qualifier");
    expect(why(holder, "1:seaside")).toBe("not-qualified");
    expect(why(holder, "1:thursday-01")).toBe("not-invited");
  });

  it("knows ages, times and worlds without a player", () => {
    expect(why(withPlayer(third, { age: 25 }), "1:next-01")).toBe("too-old");
    expect(why(third, "1:next-01")).toBe("field");
    expect(why(third, "1:school-first-1")).toBe("started");
    expect(why(createWorld("nobody"), "1:open-03")).toBe("no-player");
  });

  it("covers the whole School, and drops what is left once a card is won", () => {
    const entered = enterEvent(WORLD, "1:school-final-1");
    expect(entered.entries).toHaveLength(7);
    expect(checkEntry(WORLD, "1:school-final-1")).toMatchObject({ route: "qualifier" });
    let now = playWith(entered, win);
    // They got through on the first day, so the next two were off.
    expect(now.entries.every((id) => id.includes("school-final"))).toBe(true);
    now = playWith(now, win);
    expect(personOf(now, now.playerId as number).card).toEqual({ since: 1, until: 2 });
    expect(now.entries).toEqual([]);
    // Only one day of it: they were in the final at once.
    const days = now.draws.filter((d) => d.field.includes(now.playerId as number));
    expect(days.filter((d) => d.kind === "school-final")).toHaveLength(1);
  });

  it("goes nowhere for somebody who loses it all", () => {
    let now = playWith(enterEvent(WORLD, "1:school-first-1"), lose);
    const first = now.draws.filter((d) => d.field.includes(now.playerId as number));
    expect(first).toHaveLength(3);
    now = playWith(now, lose);
    expect(personOf(now, now.playerId as number).card).toBeNull();
    expect(now.entries).toEqual([]);
  });

  it("takes a holder through a qualifier, or not", () => {
    const eighth = toWeek(withPlayer(third, { card: { since: 1, until: 2 } }), 8);
    const entered = enterEvent(eighth, "1:continental-01-qualifier");
    expect(entered.entries).toEqual(["1:continental-01"]);
    const through = playWith(entered, win);
    const id = entered.playerId as number;
    expect(drawOf(through, "1:continental-01")?.field).toContain(id);
    expect(through.results.find((r) => r.id === "1:continental-01")?.winner).toBe(id);
    const out = playWith(entered, lose);
    expect(drawOf(out, "1:continental-01")?.field).not.toContain(id);
    expect(out.entries).toEqual([]);
  });

  it("drops all that isn't for card holders the moment a card is won", () => {
    let now = WORLD;
    for (const id of [
      "1:school-first-1",
      "1:pub-06",
      "1:open-05",
      "1:next-04",
      "1:challenge-05",
      "2:challenge-01",
      "2:open-05",
      // Closed as long as they have no card, but a holder may hope for it.
      "2:school-first-1",
    ]) {
      now = enterEvent(now, id);
    }
    const card = (w: World) => personOf(w, w.playerId as number).card;
    while (card(now) === null) now = now.due === null ? playOn(now) : takeResult(now, win);
    expect(now.week).toBe(2);
    expect(now.entries).toEqual([]);
    // Nothing they have played: of the School only its days to come.
    const days = now.lapsed.filter((id) => id.startsWith("1:school-"));
    const over = now.results.map((r) => r.id);
    expect(days).toEqual(
      [1, 2, 3, 4].map((day) => `1:school-final-${day}`).filter((id) => !over.includes(id)),
    );
    expect(now.lapsed.filter((id) => !days.includes(id)).sort()).toEqual([
      "1:challenge-05",
      "1:next-04",
      "1:open-05",
      "1:pub-06",
      "2:challenge-01",
      "2:open-05",
      ...calendar(2)
        .flatMap((p) => (p.kind.startsWith("school-") ? [p.id] : []))
        .sort(),
    ]);
    // They stay until they are seen to, but not for longer than a year.
    expect(comesBack(now)).toBe(true);
    expect(clearLapsed(now)).toEqual({ ...now, lapsed: [] });
    const second = toWeek(playWeek(toWeek(playWeek(now), 52)), 2);
    expect(second.season).toBe(2);
    expect(second.lapsed).toEqual(now.lapsed);
    expect(comesBack(second)).toBe(true);
    const third = playWeek(toWeek(second, 52));
    expect(third.lapsed.every((id) => id.startsWith("2:"))).toBe(true);
    expect(third.lapsed.length).toBeGreaterThan(0);
    expect(comesBack(third)).toBe(true);
  });

  it("drops what an older player, or one who lost their card, can't play in the new year", () => {
    const december = (change: Parameters<typeof withPlayer>[1]) =>
      withPlayer(toWeek(WORLD, 52), change);
    const old = enterEvent(enterEvent(december({ age: 24 }), "2:next-01"), "2:open-03");
    expect(playWeek(old)).toMatchObject({ entries: ["2:open-03"], lapsed: ["2:next-01"] });
    const young = enterEvent(december({ age: 20 }), "2:next-01");
    expect(playWeek(young)).toMatchObject({ entries: ["2:next-01"], lapsed: [] });

    const holder = (until: number) =>
      ["2:floor-01", "2:winter-masters"].reduce(
        enterEvent,
        december({ card: { since: 1, until } }),
      );
    expect(playWeek(holder(2)).entries).toEqual(["2:floor-01", "2:winter-masters"]);
    const without = playWeek(holder(1));
    expect(personOf(without, without.playerId as number).card).toBeNull();
    expect(without).toMatchObject({ entries: [], lapsed: ["2:floor-01", "2:winter-masters"] });
  });

  /** The world with the player having won what somebody else has. */
  function inPlaceOf(world: World, person: number): World {
    const results = world.results.map((r) => ({
      ...r,
      payments: r.payments.map(
        ([id, sum]) => [id === person ? (world.playerId as number) : id, sum] as const,
      ),
    }));
    return { ...world, results };
  }

  it("covers next January's whole School also for those who skip its first stage for now", () => {
    const december = toWeek(WORLD, 52);
    // Among the best 16 of the Chalkboard Series, but not one of the two who get a card.
    const series = ranking(december, "challenge").map((l) => l.person);
    const exempt = inPlaceOf(december, series[9] as number);
    expect(why(exempt, "2:school-first-1")).toBe("skips-this");
    const entered = enterEvent(exempt, "2:school-final-1");
    const days = calendar(2).flatMap((p) => (p.kind.startsWith("school-") ? [p.id] : []));
    expect(days).toHaveLength(7);
    expect([...entered.entries].sort()).toEqual([...days].sort());

    // Who still skips it has nothing to be paid back: they play the final stage.
    const still = playWeek(entered);
    const final = days.filter((id) => id.includes("school-final"));
    expect([...still.entries].sort()).toEqual(final);
    expect(still.lapsed).toEqual([]);

    // Who doesn't any more plays the first stage.
    const not = playWeek({ ...entered, results: december.results });
    expect([...not.entries].sort()).toEqual([...days].sort());
    expect(not.lapsed).toEqual([]);
    expect(playOn(not).due?.event).toBe("2:school-first-1");
  });

  it("lapse where the event begins without a place for the player", () => {
    const best = ranking(third, "world")[0]?.person as number;
    const holder = inPlaceOf(withPlayer(third, { card: personOf(third, best).card }), best);
    const id = holder.playerId as number;
    const invited = ["1:thursday-01", "1:seaside", "2:thursday-01"].reduce(enterEvent, holder);
    const nextYear = invited.entries.filter((e) => e.startsWith("2:"));
    expect(nextYear).toHaveLength(17);
    expect(invited.entries).toHaveLength(35);
    // By the first night they have lost all of their money's worth.
    const poor = (world: World): World => ({
      ...world,
      results: world.results.map((r) => ({
        ...r,
        payments: r.payments.filter(([person]) => person !== id),
      })),
    });
    const fifth = poor(toWeek(invited, 5));
    expect(fifth.lapsed).toEqual([]);
    const without = playWeek(fifth);
    expect(without.thursday.some((s) => s.person === id)).toBe(false);
    // Next season's nights stay entered.
    expect(without.entries.filter((e) => e.includes("thursday"))).toEqual(nextYear);
    expect(without.lapsed).toHaveLength(17);
    expect(without.lapsed.every((e) => e.includes("thursday"))).toBe(true);
    expect(checkLeave(without, "1:thursday-07")).toEqual({ ok: false, why: "not-entered" });
    expect(comesBack(without)).toBe(true);

    // The same for a single event.
    const summer = playWeek(toWeek(without, 30));
    expect(summer.entries).toEqual(nextYear);
    expect(summer.lapsed.at(-1)).toBe("1:seaside");
  });

  it("lists what is open in the next weeks", () => {
    const open = openEntries(third, 2).map((e) => e.id);
    expect(open).toContain("1:open-04");
    expect(open).toContain("1:challenge-03");
    expect(open).not.toContain("1:winter-masters");
    expect(open).not.toContain("1:open-06");
  });

  it("leaves the player out of what they haven't entered", () => {
    let now = WORLD;
    for (let i = 0; i < 52; i++) {
      now = playWeek(now);
      for (const d of [...now.draws, ...now.running]) {
        expect(d.field).not.toContain(now.playerId);
      }
    }
  });
});

describe("leaving", () => {
  it("is possible until an event has begun, or its qualifier", () => {
    const eighth = toWeek(withPlayer(toWeek(WORLD, 3), { card: { since: 1, until: 2 } }), 8);
    const entered = enterEvent(eighth, "1:continental-01");
    expect(checkLeave(eighth, "1:continental-01")).toEqual({ ok: false, why: "not-entered" });
    expect(leaveEvent(eighth, "1:continental-01")).toEqual(eighth);
    expect(checkLeave(entered, "1:continental-01")).toEqual({ ok: true });
    expect(leaveEvent(entered, "1:continental-01-qualifier").entries).toEqual([]);

    const qualifying = playOn(entered);
    expect(qualifying.due?.event).toBe("1:continental-01-qualifier");
    expect(checkLeave(qualifying, "1:continental-01")).toEqual({ ok: false, why: "started" });
    expect(() => leaveEvent(qualifying, "1:continental-01")).toThrow("started");
  });

  it("isn't possible any more once the invitational has begun", () => {
    // The best of the ranking as the player: they are invited.
    const start = createWorld("invited");
    const id = ranking(start, "world")[0]?.person as number;
    const fifth = toWeek({ ...start, playerId: id }, 5);
    let now = enterEvent(fifth, "1:thursday-01");
    expect(now.entries).toHaveLength(17);
    expect(checkLeave(now, "1:thursday-07")).toEqual({ ok: true });
    expect(leaveEvent(now, "1:thursday-07").entries).toEqual([]);

    while (now.due === null) now = playOn(now);
    expect(now.due.event).toBe("1:thursday-01");
    expect(checkLeave(now, "1:thursday-01")).toEqual({ ok: false, why: "started" });
    expect(checkLeave(now, "1:thursday-02")).toEqual({ ok: false, why: "whole-season" });
    now = playWeek(now);
    expect(checkLeave(now, "1:thursday-final")).toEqual({ ok: false, why: "whole-season" });
    expect(() => leaveEvent(now, "1:thursday-07")).toThrow("whole-season");
    // Eight every night, to the end.
    while (now.week < 22) {
      now = playWeek(now);
      const last = now.draws.filter((d) => d.kind === "thursday").at(-1);
      expect(last?.field).toHaveLength(8);
      expect(last?.field).toContain(id);
    }
    expect(now.thursday).toHaveLength(8);
    // Who isn't among the best four has played their nights: the last one hasn't lapsed.
    const thursday = now.thursday.map((s) => ({ ...s, points: s.person === id ? 0 : 20 }));
    const after = playWeek({ ...now, thursday });
    expect(drawOf(after, "1:thursday-final")?.field).not.toContain(id);
    expect(after).toMatchObject({ entries: [], lapsed: [] });
  });
});

describe("the player's match", () => {
  const entered = enterEvent(toWeek(WORLD, 4), "1:open-04");
  const due = playOn(entered);

  it("waits with an opponent and who throws first", () => {
    expect(due.due).toMatchObject({ event: "1:open-04", round: 0 });
    const match = due.running.find((d) => d.id === "1:open-04")?.rounds[0]?.matches;
    const own = match?.[due.due?.match ?? -1];
    expect([own?.a, own?.b].sort()).toEqual([due.due?.opponent, due.playerId].sort());
    // Everybody else in the round has played.
    expect(match?.filter((m) => m.result === null)).toHaveLength(1);
  });

  it("takes its result from the player's side", () => {
    const after = takeResult(due, win);
    const own = (drawOf(after, "1:open-04")?.rounds[0]?.matches ?? [])[due.due?.match ?? -1];
    const side = due.due?.playerIsA ? 0 : 1;
    expect(own?.result?.score[side]).toBe(6);
    expect(own?.result?.averages[side]).toBe(101.23);
    expect(after.due).toBeNull();
    expect(playOn(after).due?.round).toBe(1);
    expect(playOn(takeResult(due, lose)).due).toBeNull();
  });

  it("takes shorter matches than the real one, but no impossible ones", () => {
    const short: MatchResult = { score: [2, 0], legs: [2, 0], averages: [90, 80] };
    expect(playOn(takeResult(due, short)).due?.round).toBe(1);
    const bad: readonly MatchResult[] = [
      { ...win, score: [3, 3], legs: [3, 3] },
      { ...win, score: [-1, 2] },
      { ...win, score: [2.5, 2], legs: [2.5, 2] },
      { ...win, legs: [5, 2] },
      { ...win, averages: [Number.NaN, 3] },
      { ...win, averages: [200, 3] },
      // More legs than the sets could have, and more of either than any match.
      { ...win, score: [6, 2], legs: [6, 100] },
      { ...win, score: [3, 1], legs: [5, 6] },
      { ...win, score: [200, 199], legs: [200, 199] },
      { ...win, score: [22, 20], legs: [22, 20] },
    ];
    for (const result of bad) expect(() => takeResult(due, result)).toThrow(RangeError);
    // What isn't even the right kind of thing.
    const { score, legs, averages } = win;
    for (const nonsense of [
      null,
      undefined,
      {},
      { ...win, score: [6, 2, 0] },
      { ...win, legs: [6, 2, 0] },
      { ...win, averages: [90, 80, 70] },
      { score, legs },
      { score, averages },
      { legs, averages },
      { ...win, averages: ["90", "80"] },
    ]) {
      expect(() => takeResult(due, nonsense as unknown as MatchResult)).toThrow(RangeError);
    }
    // Sets of best of five and of best of three, and a last set that went on.
    for (const [sets, all] of [
      [
        [3, 1],
        [10, 7],
      ],
      [
        [2, 1],
        [5, 3],
      ],
      [
        [3, 2],
        [14, 13],
      ],
    ] as const) {
      expect(takeResult(due, { ...win, score: sets, legs: all }).due).toBeNull();
    }
    expect(() => takeResult(entered, win)).toThrow("no match");
  });

  it("changes no other match of the round, however it ends", () => {
    const others = (w: World) =>
      w.running.concat(w.draws).find((d) => d.id === "1:open-04")?.rounds[0]?.matches;
    const [a, b] = [others(takeResult(due, win)), others(takeResult(due, lose))];
    const changed = a?.filter((m, i) => JSON.stringify(m) !== JSON.stringify(b?.[i]));
    expect(changed).toHaveLength(1);
  });

  it("leaves the player's form to the career", () => {
    const set = changePlayer(entered, { form: 2.5 });
    const rival = due.due?.opponent as number;
    const after = playWeek(set);
    expect(after.draws.some((d) => d.field.includes(set.playerId as number))).toBe(true);
    expect(personOf(after, set.playerId as number).form).toBe(2.5);
    expect(personOf(after, rival).form).not.toBe(personOf(set, rival).form);
  });

  it("is simulated the same whether it is asked for or the week just goes by", () => {
    let now = entered;
    while (now.week === 4) now = now.due === null ? playOn(now) : simulateDue(now);
    expect(now).toEqual(playWeek(entered));
  });

  it("goes by the strength the career gives the player", () => {
    const won = (average: number): number => {
      let wins = 0;
      let now = changePlayer(WORLD, { average });
      for (let i = 0; i < 20; i++) {
        now = playWeek(enterAll(now));
        for (const r of now.results) if (r.winner === now.playerId) wins++;
      }
      return wins;
    };
    expect(won(99)).toBeGreaterThan(won(60) + 3);
  });
});

describe("tables that count legs", () => {
  it("treat a short match like the real one it stands for", () => {
    // A holder who is in the Group of Four by right: they won the Seaside Classic.
    const holder = withPlayer(toWeek(WORLD, 3), { card: { since: 1, until: 2 } });
    const id = holder.playerId as number;
    const week46 = toWeek(holder, 46);
    const seaside = week46.results.find((r) => r.id === "1:seaside");
    const results = week46.results.map((r) => (r === seaside ? { ...r, winner: id } : r));
    const entered = enterEvent({ ...week46, results }, "1:groups");
    const groupAfter = (result: MatchResult) => {
      let now = entered;
      while (now.due === null || now.due.event !== "1:groups") now = playOn(now);
      now = takeResult(now, result);
      const draw = now.running.find((d) => d.id === "1:groups");
      if (draw === undefined) throw new Error("no group stage");
      return groupTables(planOf(draw.id), draw).find((t) => t.some((s) => s.person === id));
    };
    const of = (a: number, b: number): MatchResult => ({ ...win, score: [a, b], legs: [a, b] });
    // Best of 9 in reality.
    expect(planOf("1:groups").rounds[0]?.length).toEqual({ legs: 5 });
    expect(groupAfter(of(3, 0))).toEqual(groupAfter(of(5, 0)));
    expect(groupAfter(of(4, 0))).toEqual(groupAfter(of(5, 0)));
    expect(groupAfter(of(5, 4))).not.toEqual(groupAfter(of(5, 0)));
    expect(groupAfter(of(3, 0))?.find((s) => s.person === id)).toMatchObject({
      points: 2,
      legs: 5,
    });
  });
});

describe("the pub league", () => {
  it("has the player in its first team, and finds a champion in spring", () => {
    expect(WORLD.pub.teams[0]?.members).toContain(WORLD.playerId);
    const spring = toWeek(WORLD, 11);
    expect(spring.pub.champions).not.toBeNull();
    expect(spring.pub.teams.every((t) => t.played === 14)).toBe(true);
    const sum = (key: "for" | "against") => spring.pub.teams.reduce((n, t) => n + t[key], 0);
    expect(sum("for")).toBe(sum("against"));
    // The player's team goes on under its name in autumn.
    const autumn = toWeek(spring, 40);
    expect(autumn.pub).toMatchObject({ season: 1, champions: null });
    expect(autumn.pub.teams[0]?.name).toBe(WORLD.pub.teams[0]?.name);
    expect(autumn.pub.teams[0]?.members).toContain(WORLD.playerId);
  });

  it("puts them into the side when they enter a night", () => {
    const third = toWeek(WORLD, 3);
    const due = playOn(enterEvent(third, "1:pub-03"));
    expect(due.due?.event).toBe("1:pub-03");
    const rival = personOf(due, due.due?.opponent as number);
    expect(rival.average).toBeLessThan(58);
  });
});

it("offers the functions the others were promised", async () => {
  const api = {
    ...(await import("../world/create")),
    ...(await import("../world/find")),
    ...(await import("../world/save")),
    ...(await import("../ranking/ranking")),
    calendar,
    checkEntry,
    checkLeave,
    enterEvent,
    leaveEvent,
    clearLapsed,
    playOn,
    playWeek,
    takeResult,
    simulateDue,
    drawOf,
  } satisfies TourApi;
  expect(livingById(api.createWorld("api").people).size).toBe(400);
});
