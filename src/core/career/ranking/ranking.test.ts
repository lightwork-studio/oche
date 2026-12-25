import { describe, expect, it } from "vitest";
import { planOf, WEEKS, weekIndex } from "../tour/calendar";
import { loserOf } from "../tour/draws";
import { playWeek } from "../tour/play";
import { createWorld } from "../world/create";
import { livingById, personOf } from "../world/find";
import { CARDS } from "../world/people";
import type { EventResult, PersonId, World } from "../world/types";
import { SAFE_PLACES } from "./cards";
import { defended, ranking } from "./ranking";

const START = createWorld("ranking");

function weeks(world: World, count: number): World {
  let now = world;
  for (let i = 0; i < count; i++) now = playWeek(now);
  return now;
}

const moneyOf = (world: World, id: PersonId): number =>
  ranking(world, "world").find((l) => l.person === id)?.money ?? 0;

const LONG = [
  "floor",
  "continental",
  "winter-masters",
  "open-draw",
  "seaside",
  "double-in",
  "continental-finals",
  "groups",
  "floor-finals",
  "world",
  "qualifier",
];

/** The World Ranking added up by hand: two years of what counts, from the first day of the card. */
function byHand(world: World): Map<PersonId, number> {
  const money = new Map<PersonId, number>();
  const now = weekIndex(world.season, world.week);
  for (const p of livingById(world.people).values()) {
    if (p.card === null) continue;
    const from = Math.max(now - 104, weekIndex(p.card.since, 1));
    const counted = world.results.filter(
      (r) => LONG.includes(r.kind) && r.at >= from && !r.uncounted?.includes(p.id),
    );
    const all = counted.flatMap((r) => r.payments.filter(([id]) => id === p.id));
    money.set(
      p.id,
      all.reduce((sum, [, amount]) => sum + amount, 0),
    );
  }
  return money;
}

describe("the World Ranking", () => {
  it("is the prize money of two years, best first, for everybody with a card", () => {
    const world = weeks(START, 30);
    const lines = ranking(world, "world");
    expect(lines).toHaveLength(128);
    expect(lines.map((l) => l.place)).toEqual(lines.map((_, i) => i + 1));
    const hand = byHand(world);
    for (const line of lines) expect(line.money).toBe(hand.get(line.person));
    const money = lines.map((l) => l.money);
    expect(money).toEqual([...money].sort((a, b) => b - a));
  });

  it("drops money at the end of the week it was won in two years before", () => {
    const before = weeks(START, 29);
    expect(before.week).toBe(30);
    // The Seaside Matchplay of two seasons ago is in week 30.
    const old = before.results.find((r) => r.id === "-1:seaside") as EventResult;
    const winner = old.winner as PersonId;
    const [won] = old.payments.filter(([id]) => id === winner).map(([, amount]) => amount);
    const falls = defended(before, winner, "world", 1);
    expect(falls).toContainEqual({ event: "-1:seaside", money: won, season: 1, week: 30 });
    const after = playWeek(before);
    const new30 = after.results
      .filter((r) => r.at === weekIndex(1, 30) && LONG.includes(r.kind))
      .flatMap((r) => r.payments.filter(([id]) => id === winner))
      .reduce((sum, [, amount]) => sum + amount, 0);
    expect(moneyOf(after, winner)).toBe(moneyOf(before, winner) - (won ?? 0) + new30);
    expect(after.results.some((r) => r.id === "-1:seaside")).toBe(false);
  });

  it("says all that somebody defends in the next two years", () => {
    const world = weeks(START, 10);
    for (const { person, money } of ranking(world, "world").slice(0, 80)) {
      const all = defended(world, person, "world", 104);
      expect(all.reduce((sum, d) => sum + d.money, 0)).toBe(money);
      const at = all.map((d) => weekIndex(d.season, d.week));
      expect(at).toEqual([...at].sort((a, b) => a - b));
      expect(Math.min(...at, 1e9)).toBeGreaterThanOrEqual(weekIndex(world.season, world.week));
    }
  });

  it("starts a new card at nothing, whatever was won before", () => {
    const world = weeks(START, 2);
    const fresh = [...livingById(world.people).values()].filter((p) => p.card?.since === 1);
    expect(fresh.length).toBeGreaterThan(20);
    for (const p of fresh) {
      expect(p.card).toEqual({ since: 1, until: 2 });
      expect(moneyOf(world, p.id)).toBe(0);
    }
    expect(fresh.some((p) => p.earned > 0)).toBe(true);
  });

  it("doesn't count what a seed of a Continental event gets for losing at once", () => {
    const world = weeks(START, 8);
    const result = world.results.find((r) => r.id === "1:continental-01") as EventResult;
    const draw = world.draws.find((d) => d.id === "1:continental-01");
    const seeds = draw?.field.slice(0, 16) ?? [];
    const out = draw?.rounds[1]?.matches.map(loserOf).filter((id) => seeds.includes(id as number));
    expect(out?.length).toBeGreaterThan(0);
    expect([...(result.uncounted ?? [])].sort()).toEqual([...(out ?? [])].sort());
    const [seed] = out as PersonId[];
    expect(result.payments).toContainEqual([seed, planOf(result.id).rounds[1]?.loser]);
    const without = { ...world, results: world.results.filter((r) => r !== result) };
    expect(moneyOf(world, seed as PersonId)).toBe(moneyOf(without, seed as PersonId));
  });

  it("doesn't count invitations", () => {
    const world = weeks(START, 22);
    const nights = world.results.filter((r) => r.kind.startsWith("thursday"));
    // Sixteen nights and the last one of this season, and what is left of the season before.
    expect(nights.length).toBeGreaterThanOrEqual(17);
    const without = { ...world, results: world.results.filter((r) => !nights.includes(r)) };
    expect(ranking(world, "world")).toEqual(ranking(without, "world"));
  });
});

describe("the one-year lists", () => {
  it("count their own events of the last 52 weeks", () => {
    const world = weeks(START, 30);
    const now = weekIndex(world.season, world.week);
    for (const [name, kinds] of [
      ["tour", ["floor", "continental"]],
      ["floor", ["floor"]],
      ["continental", ["continental"]],
      ["challenge", ["challenge"]],
      ["next", ["next"]],
    ] as const) {
      const results = world.results.filter(
        (r) => (kinds as readonly string[]).includes(r.kind) && r.at >= now - WEEKS,
      );
      const lines = ranking(world, name);
      expect(lines.length).toBeGreaterThan(30);
      for (const { person, money } of lines) {
        const sum = results
          .filter((r) => !r.uncounted?.includes(person))
          .flatMap((r) => r.payments.filter(([id]) => id === person))
          .reduce((s, [, amount]) => s + amount, 0);
        expect(money).toBe(sum);
      }
    }
  });
});

describe("cards at the turn of the year", () => {
  const last = weeks(START, 51);
  // The ranking after the World Championship, before the year turns.
  const next = playWeek(last);
  const place = new Map(
    next.people.flatMap((p) => {
      const line = p.seasons.at(-1);
      return line?.season === 1 && line.place !== null ? [[p.id, line.place] as const] : [];
    }),
  );
  const was = (id: PersonId) => personOf(last, id).card;

  it("stay with the top 64, and with those in their first year", () => {
    let kept = 0;
    let lost = 0;
    for (const [id, at] of place) {
      const p = personOf(next, id);
      if (p.retired !== null) continue;
      const card = was(id);
      if (at <= SAFE_PLACES) {
        expect(p.card).toEqual({ since: card?.since, until: 2 });
        kept++;
      } else if ((card?.until ?? 0) > 1) expect(p.card).toEqual(card);
      else if (p.card === null) lost++;
      // Only by winning a new one in a series, and then from nothing.
      else expect(p.card).toEqual({ since: 2, until: 3 });
    }
    expect(kept).toBeGreaterThan(55);
    expect(lost).toBeGreaterThan(5);
  });

  it("come from the two series, two each", () => {
    const fresh = [...livingById(next.people).values()].filter((p) => p.card?.since === 2);
    expect(fresh).toHaveLength(4);
    const seasonOf = (name: "challenge" | "next") =>
      ranking({ ...last, results: next.results }, name).map((l) => l.person);
    const best = seasonOf("challenge")
      .filter((id) => was(id) === null)
      .slice(0, 6);
    expect(fresh.filter((p) => best.includes(p.id)).length).toBeGreaterThanOrEqual(2);
  });

  it("come from the series only as far as there are any left", () => {
    // Nobody's card ends, and hardly anybody is old enough to stop.
    const people = last.people.map((p) =>
      p.card === null ? p : { ...p, age: 25, card: { since: 1, until: 2 } },
    );
    const holders = (world: World) =>
      [...livingById(world.people).values()].filter((p) => p.card !== null);
    const full = playWeek({ ...last, people });
    const stayed = holders(full).filter((p) => p.card?.since === 1).length;
    expect(stayed).toBeGreaterThan(CARDS - 4);
    expect(holders(full)).toHaveLength(CARDS);
  });

  it("come from the School for its finalists and then by points", () => {
    const after = weeks(next, 2);
    const days = after.results.filter((r) => r.kind === "school-final" && r.id.startsWith("2:"));
    expect(days).toHaveLength(4);
    for (const { winner, finalist } of days) {
      expect(personOf(after, winner as PersonId).card).toEqual({ since: 2, until: 3 });
      expect(personOf(after, finalist as PersonId).card).toEqual({ since: 2, until: 3 });
    }
    const table = after.school.final.map((s) => ({ ...s, card: personOf(after, s.person).card }));
    const finalists = new Set(days.flatMap((d) => [d.winner, d.finalist]));
    const byPoints = table.filter((s) => !finalists.has(s.person));
    const worstIn = Math.min(...byPoints.filter((s) => s.card !== null).map((s) => s.points));
    const bestOut = Math.max(...byPoints.filter((s) => s.card === null).map((s) => s.points));
    expect(worstIn).toBeGreaterThanOrEqual(bestOut);
    expect(byPoints.filter((s) => s.card !== null).length).toBeGreaterThan(8);
    // Who had just lost a card skipped the first stage.
    const justLost = [...place.keys()].filter((id) => {
      const p = personOf(next, id);
      return p.retired === null && p.card === null;
    });
    expect(justLost.length).toBeGreaterThan(5);
    for (const id of justLost) {
      expect(after.school.first.some((s) => s.person === id)).toBe(false);
      expect(after.school.final.some((s) => s.person === id)).toBe(true);
    }
  });
});
