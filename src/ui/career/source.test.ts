import { describe, expect, it } from "vitest";
import type { DrawRound, EventDraw, EventKind } from "../../core/career/tour/types";
import { sampleSource } from "../../scenarios/career/sample";
import { calendarIn, isDoneWith } from "./source";

const tour = sampleSource("tour");
const YOU = tour.career.world.playerId ?? 0;
const [A, B, C] = [90_001, 90_002, 90_003];

/** A round with these matches: two people, and the score where it was played. */
function round(
  kind: DrawRound["kind"],
  ...matches: readonly (readonly [number, number, (readonly [number, number])?])[]
): DrawRound {
  return {
    kind,
    matches: matches.map(([a, b, score]) => ({
      a,
      b,
      result: score === undefined ? null : { score, legs: score, averages: [80, 80] },
    })),
  };
}

/** Whether the player is done with an event that has got this far. */
function done(kind: EventKind, field: readonly number[], ...rounds: DrawRound[]): boolean {
  const plan = calendarIn(tour).find((p) => p.kind === kind);
  if (plan === undefined) throw new Error(`no ${kind} this season`);
  const { career } = tour;
  const draw: EventDraw = { id: plan.id, kind, field, seeds: 0, rounds };
  const results = career.world.results.filter(({ id }) => id !== plan.id);
  const world = { ...career.world, results, running: [draw] };
  return isDoneWith({ ...tour, career: { ...career, world, matches: [] } }, plan);
}

const FIELD = [YOU, A, B, C];
const LOST = [1, 5] as const;
const WON = [5, 1] as const;

describe("an event being played", () => {
  it("is over for the player with the match they lose", () => {
    expect(done("floor", FIELD, round("tree", [YOU, A], [B, C]))).toBe(false);
    expect(done("floor", FIELD, round("tree", [YOU, A, WON], [B, C]))).toBe(false);
    expect(done("floor", FIELD, round("tree", [YOU, A, LOST], [B, C]))).toBe(true);
    expect(done("floor", FIELD, round("tree", [A, YOU, WON], [B, C]))).toBe(true);
    expect(done("floor", [A, B, C], round("tree", [A, B], [C, A]))).toBe(true);
  });

  it("isn't for a seed who hasn't come in yet", () => {
    expect(done("continental", FIELD, round("tree", [A, B, WON]))).toBe(false);
  });

  it("goes on in a table after a defeat, until the table is over without the player", () => {
    const table = round("group", [YOU, A, LOST], [B, C, WON], [YOU, B, LOST], [A, C, WON]);
    expect(done("groups", FIELD, table)).toBe(false);
    expect(done("groups", FIELD, table, table)).toBe(false);
    expect(done("groups", FIELD, table, round("tree", [A, B]))).toBe(true);
    expect(done("groups", FIELD, table, round("tree", [A, B, WON]), round("tree", [A, C]))).toBe(
      true,
    );
    // Through as one of the first two, defeats or not.
    expect(done("groups", FIELD, table, round("tree", [A, YOU]))).toBe(false);
    expect(done("groups", FIELD, table, round("tree", [A, YOU, WON]))).toBe(true);
  });

  it("goes on in a night for teams after the player's own match", () => {
    expect(done("pub", FIELD, round("team", [YOU, A, LOST], [B, C]))).toBe(false);
    expect(done("pub", FIELD, round("team", [YOU, A, WON], [B, C]))).toBe(false);
  });
});
