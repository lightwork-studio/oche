import { describe, expect, it } from "vitest";
import { createRng } from "../../rng";
import { planOf } from "./calendar";
import { bracketOrder, drawNext, groupTables, legsAhead, startDraw, winnerOf } from "./draws";
import type { DrawRound, EventDraw, MatchResult } from "./types";

const people = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
const result = (a: number, b: number): MatchResult => ({
  score: [a, b],
  legs: [a, b],
  averages: [90, 90],
});

/** Plays a draw to its end. The lower ID always wins. */
function playOut(id: string, field: number[], seeds: number): EventDraw {
  const plan = planOf(id);
  let draw = startDraw(plan, field, seeds, createRng("draw"));
  for (let i = 0; i < plan.rounds.length; i++) {
    const rounds = draw.rounds.map((r, n): DrawRound => {
      if (n !== i) return r;
      const matches = r.matches.map((m) =>
        m.a === null || m.b === null
          ? m
          : { ...m, result: m.a < m.b ? result(6, 3) : result(3, 6) },
      );
      return { ...r, matches };
    });
    draw = drawNext(plan, { ...draw, rounds }, i, createRng(`next|${i}`));
  }
  return draw;
}

const sizes = (draw: EventDraw): number[] => draw.rounds.map((r) => r.matches.length);
const winnersOf = (draw: EventDraw) => draw.rounds.at(-1)?.matches.map(winnerOf);

describe("brackets", () => {
  it("keep the best apart", () => {
    expect(bracketOrder(8)).toEqual([0, 7, 3, 4, 1, 6, 2, 5]);
  });

  it("bring the seeds together only at the end", () => {
    const draw = playOut("1:floor-finals", people(64), 64);
    expect(sizes(draw)).toEqual([32, 16, 8, 4, 2, 1]);
    // Everybody won as they were seeded, so the best four are in the semi-finals.
    const semis = draw.rounds[4]?.matches.map((m) => [m.a, m.b]);
    expect(semis).toEqual([
      [1, 4],
      [2, 3],
    ]);
    expect(winnersOf(draw)).toEqual([1]);
  });

  it("keep the 32 seeds of a floor event apart until the last 32", () => {
    const draw = playOut("1:floor-01", people(128), 32);
    for (const round of [0, 1]) {
      for (const { a, b } of draw.rounds[round]?.matches ?? []) {
        expect([a, b].filter((id) => (id ?? 99) <= 32).length).toBeLessThan(2);
      }
    }
    expect(draw.rounds[5]?.matches.map((m) => [m.a, m.b])).toEqual([
      [1, 4],
      [2, 3],
    ]);
  });

  it("give a bye where players are missing", () => {
    const draw = playOut("1:winter-masters-qualifier", people(104), 0);
    expect(sizes(draw)).toEqual([64, 32, 16, 8]);
    const byes = draw.rounds[0]?.matches.filter((m) => m.a === null || m.b === null);
    expect(byes).toHaveLength(24);
    expect(winnersOf(draw)?.filter((id) => id !== null)).toHaveLength(8);
  });

  it("let the sixteen seeds of a Continental event wait for round two", () => {
    const draw = playOut("1:continental-01", people(48), 16);
    expect(sizes(draw)).toEqual([16, 16, 8, 4, 2, 1]);
    const first = draw.rounds[0]?.matches.flatMap((m) => [m.a, m.b]) ?? [];
    expect(Math.min(...(first as number[]))).toBe(17);
    expect(draw.rounds[1]?.matches.map((m) => m.a).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual(
      people(16),
    );
    // Where all seeds win, the best meet as late as they can.
    expect(draw.rounds[3]?.matches.map((m) => [m.a, m.b])).toEqual([
      [1, 8],
      [4, 5],
      [2, 7],
      [3, 6],
    ]);
    expect(draw.rounds[4]?.matches.map((m) => [m.a, m.b])).toEqual([
      [1, 4],
      [2, 3],
    ]);
  });

  it("draw the Open Draw anew each round, and the better enter later", () => {
    const draw = playOut("1:open-draw", people(160), 0);
    expect(sizes(draw)).toEqual([32, 32, 32, 32, 16, 8, 4, 2, 1]);
    const inRound = (n: number) => draw.rounds[n]?.matches.flatMap((m) => [m.a, m.b]) ?? [];
    expect(inRound(0)).not.toContain(96);
    expect(inRound(1)).toContain(65);
    expect(inRound(2)).not.toContain(1);
    expect(inRound(3)).toContain(1);
    expect(winnersOf(draw)).toEqual([1]);
  });
});

describe("the group stage", () => {
  it("lets everybody meet everybody, and two of four go on", () => {
    const plan = planOf("1:groups");
    const draw = playOut("1:groups", people(32), 8);
    expect(sizes(draw)).toEqual([16, 16, 16, 8, 4, 2, 1]);
    for (let g = 0; g < 8; g++) {
      const group = draw.field.slice(4 * g, 4 * g + 4);
      expect(group[0]).toBe(g + 1);
      const pairs = draw.rounds
        .slice(0, 3)
        .flatMap((r) => r.matches)
        .filter((m) => group.includes(m.a as number))
        .map((m) => [m.a, m.b].sort().join("-"));
      expect(new Set(pairs).size).toBe(6);
      const table = groupTables(plan, draw)[g] ?? [];
      expect(table.map((s) => s.points)).toEqual([6, 4, 2, 0]);
      expect(table[0]?.person).toBe(g + 1);
    }
    const last16 = draw.rounds[3]?.matches ?? [];
    // Winners of groups meet seconds of other groups.
    for (const { a, b } of last16) {
      const groupOf = (id: number | null) => Math.floor(draw.field.indexOf(id as number) / 4);
      expect(groupOf(a)).not.toBe(groupOf(b));
      expect(a).toBeLessThanOrEqual(8);
    }
  });

  it("keeps the first of its groups apart as their seeds, and two of a group until the final", () => {
    const draw = playOut("1:groups", people(32), 8);
    const groupOf = (id: number | null) => Math.floor(draw.field.indexOf(id as number) / 4);
    const pairs = (round: number) => draw.rounds[round]?.matches.map((m) => [m.a, m.b]);
    expect(pairs(4)).toEqual([
      [1, 8],
      [4, 5],
      [2, 7],
      [3, 6],
    ]);
    expect(pairs(5)).toEqual([
      [1, 4],
      [2, 3],
    ]);
    const last16 = draw.rounds[3]?.matches ?? [];
    const half = (id: number | null) =>
      last16.findIndex((m) => m.a === id || m.b === id) < 4 ? 0 : 1;
    expect(new Set(last16.map((m) => m.b)).size).toBe(8);
    for (const first of last16.map((m) => m.a)) {
      const second = last16.map((m) => m.b).find((id) => groupOf(id) === groupOf(first)) ?? null;
      expect(second).not.toBeNull();
      expect(half(second)).toBe(1 - half(first));
    }
  });

  it("counts legs as if every match had been as long as the real one", () => {
    // First to 5 in reality. 3-0 in a first to 3 is as clear as 5-0.
    expect(legsAhead(result(5, 0), 5)).toBe(5);
    expect(legsAhead(result(3, 0), 5)).toBe(5);
    expect(legsAhead(result(4, 2), 6)).toBe(3);
    expect(legsAhead(result(2, 4), 6)).toBe(-3);
    // A win is never worth nothing.
    expect(legsAhead(result(5, 4), 5)).toBe(1);
    expect(legsAhead(result(20, 19), 5)).toBe(1);
  });
});
