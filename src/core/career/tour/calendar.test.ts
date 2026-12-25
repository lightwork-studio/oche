import { describe, expect, it } from "vitest";
import {
  calendar,
  daysOf,
  eventOf,
  planOf,
  sameDays,
  sessionsOf,
  WEEKS,
  weekIndex,
  weekOf,
} from "./calendar";
import type { EventKind, EventPlan } from "./types";

const season = calendar(1);
const of = (kind: EventKind): EventPlan[] => season.filter((e) => e.kind === kind);

describe("the calendar", () => {
  it("has the events of the real tour, as often as there", () => {
    const counts = Object.fromEntries(
      [...new Set(season.map((e) => e.kind))].map((kind) => [kind, of(kind).length]),
    );
    expect(counts).toEqual({
      floor: 34,
      continental: 15,
      challenge: 24,
      next: 24,
      "school-first": 3,
      "school-final": 4,
      // For the Continental Tour, the Winter Masters, the Group of Four and the World Championship.
      qualifier: 18,
      "winter-masters": 1,
      "open-draw": 1,
      seaside: 1,
      "double-in": 1,
      "continental-finals": 1,
      groups: 1,
      "floor-finals": 1,
      world: 1,
      thursday: 16,
      "thursday-final": 1,
      open: 47,
      pub: 14,
    });
  });

  it("names every event, each once", () => {
    const names = season.filter((e) => e.kind !== "pub").map((e) => e.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.join()).not.toContain("undefined");
    expect(new Set(season.map((e) => e.id)).size).toBe(season.length);
  });

  it("pays what the real tour pays", () => {
    const paid = (kind: EventKind): number[] => {
      const plan = of(kind)[0] as EventPlan;
      return [plan.winner, ...plan.rounds.map((r) => r.loser).reverse()];
    };
    expect(paid("world")).toEqual([
      1_000_000, 400_000, 200_000, 100_000, 60_000, 35_000, 25_000, 15_000,
    ]);
    expect(paid("seaside")).toEqual([225_000, 125_000, 65_000, 35_000, 22_500, 12_500]);
    expect(paid("double-in")).toEqual([150_000, 80_000, 50_000, 35_000, 20_000, 7500]);
    expect(paid("floor")).toEqual([15_000, 10_000, 6500, 4000, 3000, 2000, 1250, 0]);
    expect(paid("continental")).toEqual([35_000, 15_000, 10_000, 8000, 5000, 3500, 2000]);
    const totals = season.filter((e) => e.ranking).map((e) => e.total);
    // 19.05 million a year: the majors, 15 Continental and 34 Floor events.
    expect(totals.reduce((a, b) => a + b, 0)).toBe(19_050_000);
  });

  it("paid less in the seasons before the career", () => {
    expect(planOf("-1:world").winner).toBe(500_000);
    expect(planOf("0:world").winner).toBe(1_000_000);
    expect(planOf("0:floor-01").total).toBe(120_000);
    expect(planOf("1:floor-01").total).toBe(150_000);
  });

  it("fits every round into the 52 weeks, in order", () => {
    let rounds = 0;
    for (let week = 1; week <= WEEKS; week++) {
      const sessions = sessionsOf(1, week);
      rounds += sessions.length;
      const days = sessions.map(({ plan, round }) => plan.rounds[round]?.day ?? -1);
      expect(days).toEqual([...days].sort((a, b) => a - b));
    }
    expect(rounds).toBe(season.reduce((sum, e) => sum + e.rounds.length, 0));
    const seen = new Map<string, number>();
    for (let week = 1; week <= WEEKS; week++) {
      for (const { plan, round } of sessionsOf(1, week)) {
        expect(round).toBe(seen.get(plan.id) ?? 0);
        seen.set(plan.id, round + 1);
      }
    }
  });

  it("keeps the events of card holders off each other's days", () => {
    const tour = season.filter((e) => e.ranking || e.kind.startsWith("thursday"));
    for (const [i, a] of tour.entries()) {
      for (const b of tour.slice(i + 1)) {
        expect(sameDays(a, b), `${a.name} and ${b.name}`).toBe(false);
      }
    }
  });

  it("has nothing else on the days of a qualifier, so that entering an event is enough", () => {
    for (const plan of of("qualifier")) {
      const others = season.filter((e) => e !== plan && sameDays(e, plan));
      expect(others.map((e) => e.name)).toEqual([]);
    }
  });

  it("knows an event of any season without working that season out", () => {
    for (const s of [-1, 0, 1, 77]) {
      for (const { id, kind } of calendar(s)) {
        expect(eventOf(id)).toMatchObject({ season: s, like: { kind } });
      }
    }
    for (const id of ["", "1", "1:", "1:nothing", "01:floor-01", "-0:floor-01", "+1:floor-01"]) {
      expect(eventOf(id), id).toBeNull();
    }
    expect(eventOf("10000:floor-01")).toBeNull();
  });

  it("takes one to four days for an event, but for the World Championship", () => {
    for (const plan of season) {
      const days = daysOf(plan).length;
      expect(days).toBeGreaterThan(0);
      expect(days).toBeLessThanOrEqual(plan.kind === "world" ? 7 : 4);
    }
  });

  it("counts weeks through the seasons", () => {
    expect(weekIndex(2, 1) - weekIndex(1, 52)).toBe(1);
    for (const at of [-52, -1, 0, 51, 52, 700]) {
      const { season: s, week } = weekOf(at);
      expect(weekIndex(s, week)).toBe(at);
    }
    expect(() => planOf("1:nothing")).toThrow(RangeError);
    expect(() => planOf("nothing")).toThrow(RangeError);
  });
});
