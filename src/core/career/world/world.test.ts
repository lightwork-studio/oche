import { describe, expect, it } from "vitest";
import { ranking } from "../ranking/ranking";
import { calendar, planOf, sessionsOf, weekIndex } from "../tour/calendar";
import { playOn, playWeek } from "../tour/play";
import type { EventDraw, EventKind } from "../tour/types";
import { addPlayer, createWorld, emptyWorld } from "./create";
import { livingById, personOf } from "./find";
import { busyWeek, isSame, PLAYER } from "./fixtures";
import { CARDS } from "./people";
import type { World } from "./types";

const START = createWorld("the tour");

/** Every change to a world has to make a new one. A frozen world throws if one is changed. */
function freeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) freeze(inner);
  }
  return value;
}

function weeks(world: World, count: number, each: (world: World) => World = (w) => w): World {
  let now = world;
  for (let i = 0; i < count; i++) now = each(playWeek(now));
  return now;
}

const cardsIn = (world: World): number =>
  [...livingById(world.people).values()].filter((p) => p.card !== null).length;

/** The draws of events that ended in the week before, which is when they are all still there. */
function lastWeeksDraws(world: World): readonly EventDraw[] {
  const last = weekIndex(world.season, world.week) - 1;
  const ended = new Set(world.results.filter((r) => r.at === last).map((r) => r.id));
  return world.draws.filter((d) => ended.has(d.id));
}

describe("a world", () => {
  it("starts at the first week of season 1, with two seasons behind it", () => {
    expect(START).toMatchObject({ season: 1, week: 1, session: 0, due: null, playerId: null });
    expect(ranking(START, "world")[0]?.money).toBeGreaterThan(1_000_000);
    expect(createWorld("the tour")).toEqual(START);
    expect(createWorld("another").people).not.toEqual(START.people);
  });

  it("repeats ten seasons exactly, also through JSON at any week", () => {
    const player = addPlayer(START, PLAYER);
    let plain = player;
    let saved = player;
    let week = 0;
    for (let i = 0; i < 520; i++) {
      plain = busyWeek(plain);
      const reload = (w: World): World =>
        week++ % 20 === 0 ? (JSON.parse(JSON.stringify(w)) as World) : w;
      saved = busyWeek(reload(saved), reload);
      if (i % 52 === 51) expect(isSame(saved, plain), `season ${i / 52}`).toBe(true);
    }
    expect(plain.season).toBe(11);
    // They had a career in it.
    expect(personOf(plain, plain.playerId ?? 0).earned).toBeGreaterThan(100_000);
  }, 60_000);

  it("never changes the world it is given", () => {
    let world = freeze(addPlayer(START, PLAYER));
    for (let i = 0; i < 53; i++) world = freeze(busyWeek(world, freeze));
    expect(world.season).toBe(2);
  }, 60_000);

  it("always has 128 cards once the School is over", () => {
    let world = START;
    for (let season = 1; season <= 10; season++) {
      world = weeks(world, 1);
      expect(cardsIn(world)).toBeLessThan(CARDS);
      world = weeks(world, 51, (w) => {
        if (w.week > 2) expect(cardsIn(w)).toBe(CARDS);
        return w;
      });
    }
  }, 60_000);

  it("fills every field, and pays all of its prize money", () => {
    const played = new Set<string>();
    weeks(START, 104, (world) => {
      const results = new Map(world.results.map((r) => [r.id, r]));
      for (const draw of lastWeeksDraws(world)) {
        const plan = planOf(draw.id);
        played.add(draw.id);
        // The School's first stage takes who comes, and its final stage loses those with a card.
        if (!plan.kind.startsWith("school")) expect(draw.field, draw.id).toHaveLength(plan.size);
        if (draw.id.endsWith("school-final-1")) expect(draw.field).toHaveLength(128);
        expect(new Set(draw.field).size).toBe(draw.field.length);
        const paid = results.get(draw.id)?.payments ?? [];
        expect(
          paid.reduce((sum, [, amount]) => sum + amount, 0),
          draw.id,
        ).toBe(plan.total);
      }
      return world;
    });
    expect(played.size).toBe(calendar(1).length + calendar(2).length);
  }, 60_000);

  it("never has somebody play in two events on one day", () => {
    let world = addPlayer(START, PLAYER);
    for (let week = 1; week <= 52; week++) {
      const before = world;
      world = busyWeek(world);
      const busy = new Map<string, string>();
      const draws = [...world.draws, ...world.running];
      for (const { plan, round } of sessionsOf(1, week)) {
        const day = plan.rounds[round]?.day;
        const matches = draws.find((d) => d.id === plan.id)?.rounds[round]?.matches;
        // The last week's draws of the season are there as well: nothing is thrown away unseen.
        expect(matches, plan.id).toBeDefined();
        for (const id of (matches ?? []).flatMap((m) => [m.a, m.b])) {
          if (id === null) continue;
          const where = busy.get(`${day}|${id}`) ?? plan.id;
          expect(where).toBe(plan.id);
          busy.set(`${day}|${id}`, plan.id);
        }
      }
      expect(before.week).toBe(week);
    }
  }, 60_000);

  it("stands still while the player's match is due", () => {
    let world = addPlayer(START, PLAYER);
    while (world.due === null) world = busyWeekStart(world);
    expect(() => playOn(world)).toThrow("due");
  });
});

function busyWeekStart(world: World): World {
  let seen: World | null = null;
  const next = busyWeek(world, (w) => {
    seen ??= w;
    return w;
  });
  return seen ?? next;
}

describe("the level of the tour", () => {
  // Several worlds, since a single one may have a great player more or less.
  const worlds = ["one", "two", "three", "four", "five", "six"].map((s) => createWorld(s));
  /** More of them, for what differs much from world to world. */
  const many = [...worlds, ...Array.from({ length: 12 }, (_, i) => createWorld(`more ${i}`))];
  /** The same worlds after so many weeks, played on from where they were seen last. */
  const seen = new Map<number, readonly World[]>([[0, worlds]]);
  function playedOn(count: number, from = 0): readonly World[] {
    const known = seen.get(count) ?? (seen.get(from) ?? worlds).map((w) => weeks(w, count - from));
    seen.set(count, known);
    return known;
  }
  const mean = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0) / list.length;
  const moneyAt = (world: World, place: number): number =>
    ranking(world, "world")[place - 1]?.money ?? 0;

  it("pays the places of the World Ranking about what they get in reality", () => {
    // After two seasons, as a career finds it. The amounts are those of the start of 2026.
    for (const [place, real] of [
      [8, 568_000],
      [16, 447_750],
      [32, 303_500],
      [64, 94_750],
    ] as const) {
      const all = many.map((w) => moneyAt(w, place));
      expect(mean(all) / real, `place ${place}`).toBeGreaterThan(0.7);
      expect(mean(all) / real, `place ${place}`).toBeLessThan(1.3);
      // One great player more or less moves a single world by more: by a tenth or so, as a rule.
      const off = all.map((money) => (money - mean(all)) / real);
      expect(Math.sqrt(mean(off.map((x) => x * x))), `place ${place}`).toBeLessThan(0.18);
    }
  });

  it("rises with the bigger purses, and then stays where it is", () => {
    const start = worlds;
    const later = playedOn(104);
    const muchLater = playedOn(416, 104);
    for (const place of [8, 16, 32, 64]) {
      const at = (list: readonly World[]): number => mean(list.map((w) => moneyAt(w, place)));
      expect(at(later) / at(start)).toBeGreaterThan(1.05);
      expect(at(later) / at(start)).toBeLessThan(1.6);
      expect(at(muchLater) / at(later)).toBeGreaterThan(0.8);
      expect(at(muchLater) / at(later)).toBeLessThan(1.25);
    }
  }, 60_000);

  it("has the averages that belong to each place", () => {
    const later = playedOn(104);
    const averagesIn = (list: readonly World[], from: number, to: number): number[] =>
      list.flatMap((w) =>
        ranking(w, "world")
          .filter((l) => l.place >= from && l.place <= to)
          .map((l) => personOf(w, l.person).average),
      );
    // The best is one person a world, 2.3 more or less than the mean, so it takes more worlds.
    const best = mean(averagesIn([...many, ...later], 1, 1));
    expect(best).toBeGreaterThan(99);
    expect(best).toBeLessThan(102.5);
    for (const list of [worlds, later]) {
      const averages = (from: number, to: number): number[] => averagesIn(list, from, to);
      for (const [from, to, low, high] of [
        [2, 16, 94, 99],
        [17, 64, 89, 95],
        [65, 128, 84, 91],
      ] as const) {
        const band = averages(from, to);
        expect(mean(band)).toBeGreaterThan(low);
        expect(mean(band)).toBeLessThan(high);
        // Form, age and luck put some a little outside.
        const near = band.filter((x) => x > low - 2 && x < high + 2);
        expect(near.length / band.length).toBeGreaterThan(0.85);
      }
    }
  }, 60_000);

  it("has the right levels below the tour", () => {
    const fields = new Map<EventKind, number[]>();
    weeks(worlds[0] as World, 52, (world) => {
      for (const draw of lastWeeksDraws(world)) {
        const levels = draw.field.map((id) => personOf(world, id).average);
        fields.set(draw.kind, [...(fields.get(draw.kind) ?? []), ...levels]);
      }
      return world;
    });
    const middle = (kind: EventKind): number[] => {
      const sorted = (fields.get(kind) ?? []).sort((a, b) => a - b);
      return [0.15, 0.85].map((q) => sorted[Math.floor(q * sorted.length)] ?? 0);
    };
    expect(middle("pub")[0]).toBeGreaterThan(30);
    expect(middle("pub")[1]).toBeLessThan(52);
    expect(middle("open")[0]).toBeGreaterThan(38);
    expect(middle("open")[1]).toBeLessThan(75);
    expect(middle("challenge")[0]).toBeGreaterThan(70);
    expect(middle("challenge")[1]).toBeLessThan(90);
  }, 60_000);

  it("has about half its cards in new hands after ten seasons", () => {
    const holders = (w: World): Set<number> => new Set(ranking(w, "world").map((l) => l.person));
    for (const [i, world] of worlds.slice(0, 2).entries()) {
      const first = holders(weeks(world, 2));
      const last = holders(weeks(playedOn(416, 104)[i] as World, 106));
      const still = [...last].filter((id) => first.has(id)).length;
      expect(still / CARDS).toBeGreaterThan(0.3);
      expect(still / CARDS).toBeLessThan(0.7);
    }
  }, 60_000);

  it("plays a season in well under three seconds", () => {
    let best = Number.POSITIVE_INFINITY;
    // The best of three, since the computer may be busy.
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      weeks(START, 52);
      best = Math.min(best, performance.now() - start);
    }
    expect(best).toBeLessThan(3000);
  }, 60_000);

  it("starts empty before its first season", () => {
    expect(emptyWorld("x")).toMatchObject({ season: -1, week: 1, results: [], draws: [] });
  });
});
