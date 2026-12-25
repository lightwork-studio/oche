import { describe, expect, it } from "vitest";
import { ranking } from "../ranking/ranking";
import { createWorld } from "../world/create";
import { livingById, personOf } from "../world/find";
import { countryOf } from "../world/names";
import type { PersonId, World } from "../world/types";
import { PUB_AUTUMN, PUB_SPRING, planOf } from "./calendar";
import { byStanding, loserOf } from "./draws";
import { drawOf, playWeek } from "./play";
import { fixtures, SIDE, TEAMS } from "./pub";
import type { EventDraw } from "./types";

/** What single events do, looked at one by one in a season without a player. */

const START = createWorld("events");

function toWeek(world: World, week: number): World {
  let now = world;
  while (now.week < week) now = playWeek(now);
  return now;
}

const fifth = toWeek(START, 5);
const drawIn = (world: World, id: string): EventDraw => drawOf(world, id) as EventDraw;

describe("the invitational", () => {
  it("gives 5, 3 and 2 points for a night, and nothing for losing at once", () => {
    const after = playWeek(fifth);
    const [quarters, semis, final] = drawIn(after, "1:thursday-01").rounds;
    const { winner, finalist } = after.results.find((r) => r.id === "1:thursday-01") ?? {};
    const points = (id: PersonId | null | undefined) =>
      after.thursday.find((s) => s.person === id)?.points;
    expect(points(winner)).toBe(5);
    expect(points(finalist)).toBe(3);
    expect(semis?.matches.map((m) => points(loserOf(m)))).toEqual([2, 2]);
    expect(quarters?.matches.map((m) => points(loserOf(m)))).toEqual([0, 0, 0, 0]);
    expect(final?.matches).toHaveLength(1);
    // The nights add up.
    const second = playWeek(after);
    expect(second.thursday.reduce((sum, s) => sum + s.points, 0)).toBe(24);
  });

  it("pays the best four what they win on the last night, and the others by the table", () => {
    const before = toWeek(START, 22);
    const table = [...before.thursday].sort(byStanding).map((s) => s.person);
    const after = playWeek(before);
    const draw = drawIn(after, "1:thursday-final");
    expect([...draw.field].sort()).toEqual(table.slice(0, 4).sort());
    // First against fourth, second against third.
    expect(draw.rounds[0]?.matches.map((m) => [m.a, m.b])).toEqual([
      [table[0], table[3]],
      [table[1], table[2]],
    ]);
    const result = after.results.find((r) => r.id === "1:thursday-final");
    const paid = new Map(result?.payments);
    expect(paid.size).toBe(8);
    expect(paid.get(result?.winner as number)).toBe(275_000);
    expect(paid.get(result?.finalist as number)).toBe(125_000);
    expect(draw.rounds[0]?.matches.map((m) => paid.get(loserOf(m) as number))).toEqual([
      85_000, 85_000,
    ]);
    expect(table.slice(4).map((id) => paid.get(id))).toEqual([75_000, 70_000, 65_000, 60_000]);
  });
});

describe("a floor event", () => {
  it("seeds the best 32 of those who came, in the order of the World Ranking", () => {
    const sixth = toWeek(fifth, 6);
    const draw = drawIn(playWeek(sixth), "1:floor-01");
    const here = new Set(draw.field);
    const best = ranking(sixth, "world")
      .map((l) => l.person)
      .filter((id) => here.has(id));
    expect(draw.seeds).toBe(32);
    expect(draw.field.slice(0, 32)).toEqual(best.slice(0, 32));
  });
});

describe("the qualifier of the World Championship", () => {
  it("has people meet those from near their home", () => {
    const after = playWeek(toWeek(START, 49));
    const draw = drawIn(after, "1:world-qualifier");
    const regionOf = (id: PersonId) => countryOf(personOf(after, id).country).region;
    const regions = draw.field.map(regionOf);
    const changes = regions.filter((r, i) => i > 0 && r !== regions[i - 1]).length;
    expect(changes).toBe(new Set(regions).size - 1);
    const first = draw.rounds[0]?.matches ?? [];
    const away = first.filter((m) => regionOf(m.a as number) !== regionOf(m.b as number));
    expect(first).toHaveLength(96);
    // Only where one region ends and the next begins.
    expect(away.length).toBeLessThan(8);
  });
});

describe("the pub league", () => {
  it("has everybody meet everybody twice, once at home and once away", () => {
    const nights = PUB_AUTUMN.length + PUB_SPRING.length;
    const met = new Map<string, number>();
    for (let night = 0; night < nights; night++) {
      const pairs = fixtures(night);
      expect([...pairs.flat()].sort()).toEqual(Array.from({ length: TEAMS }, (_, i) => i));
      for (const [home, away] of pairs) {
        met.set(`${home}-${away}`, (met.get(`${home}-${away}`) ?? 0) + 1);
      }
    }
    expect(met.size).toBe(TEAMS * (TEAMS - 1));
    expect(new Set(met.values())).toEqual(new Set([1]));
  });

  it("finds players also where nobody is of its level, and those with a card last", () => {
    const third = toWeek(START, 3);
    const nobody = third.pub.teams.map((t) => ({ ...t, members: [] }));
    const people = third.people.map((p) => ({ ...p, average: Math.max(p.average, 70) }));
    const world = { ...third, people, pub: { ...third.pub, teams: nobody } };
    const field = drawIn(playWeek(world), "1:pub-03").field;
    expect(new Set(field).size).toBe(TEAMS * SIDE);
    const living = livingById(people);
    for (const id of field) expect(living.get(id)?.card).toBeNull();

    // Hardly anybody without a card: then those with one help out.
    const cards = people.map((p) =>
      p.card === null && p.id % 20 !== 0 ? { ...p, card: { since: 1, until: 2 } } : p,
    );
    const few = drawIn(playWeek({ ...world, people: cards }), "1:pub-03").field;
    expect(new Set(few).size).toBe(TEAMS * SIDE);
    expect(few.every((id) => living.has(id))).toBe(true);
    const without = [...livingById(cards).values()].filter((p) => p.card === null);
    expect(without.length).toBeGreaterThan(5);
    for (const { id } of without) expect(few).toContain(id);
    expect(planOf("1:pub-03").size).toBe(TEAMS * SIDE);
  });
});
