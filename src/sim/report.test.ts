import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import type { Ladder } from "../core/content/ladder";
import { upgradeRows } from "./report";
import type { LegLog, RunLog } from "./run";

/** A ladder of three legs: the matching only reads how many legs it has. */
const LADDER: Ladder = {
  id: "three",
  venues: [{ id: "bar", name: "Bar" }],
  legs: [0, 1, 2].map(() => ({
    venue: "bar",
    strength: { average: 40, checkoutRate: 0.2 },
  })),
};

/** A run's legs from `[won, holds the upgrade]` pairs, in ladder order. */
function run(seed: string, legs: readonly (readonly [boolean, boolean])[]): RunLog {
  const logs = legs.map(
    ([won, holds], leg): LegLog => ({
      leg,
      won,
      risk: null,
      twist: null,
      opponent: "regular",
      quirk: null,
      hazards: [],
      upgrades: holds ? ["fat-wire"] : [],
      levels: {},
      goldStart: 0,
      earned: 0,
      purse: 0,
      goldEnd: 0,
      darts: [0, 0],
      scored: [0, 0],
      startScore: 501,
      deadEndVisits: 0,
      deadEndAtLoss: null,
      timedOut: 0,
    }),
  );
  const status = logs.length === 3 && logs.every((l) => l.won) ? "won" : "lost";
  return {
    seed,
    skill: 3,
    status,
    legs: logs,
    shops: [],
    bought: [],
    score: 0,
    total: 0,
    spares: 0,
  };
}

const W = true;
const L = false;

/**
 * Three runs hold Fat Wire: two from leg 2 (one won, one lost on leg 2) and one bought late, from
 * leg 3, which won. Four runs never hold it at the leg in question.
 */
const RUNS: RunLog[] = [
  run("a", [
    [W, L],
    [W, W],
    [W, W],
  ]),
  run("b", [
    [W, L],
    [L, W],
  ]),
  run("c", [
    [W, L],
    [W, L],
    [W, L],
  ]),
  run("d", [
    [W, L],
    [L, L],
  ]),
  run("e", [[L, L]]),
  run("f", [
    [W, L],
    [W, L],
    [L, L],
  ]),
  run("g", [
    [W, L],
    [W, L],
    [W, W],
  ]),
];

describe("an upgrade's pick-to-win", () => {
  const row = upgradeRows(
    RUNS,
    RUNS.flatMap((r) => r.legs),
    LADDER,
    GAME_CONTENT,
  ).find((u) => u.id === "fat-wire");

  it("is matched to the leg each holder first held it, against runs there without it", () => {
    // Raw: a, b and g held it, and a and g won.
    expect(row?.pickToWin).toEqual({ n: 3, won: 2, rate: 0.6667 });
    // Runs at leg 2 without it: c (won), d, f, g (won): 1/2. At leg 3 without it: c (won), f: 1/2.
    // So every holder's baseline is 1/2. A baseline over every run that never held it (c to f:
    // 1/4), or over every run that reached the leg (2/5 at leg 2), would come out differently.
    expect(row?.matchedRuns).toEqual({ n: 3, won: 2, rate: 0.6667 });
    expect(row?.expectedWin).toBe(0.5);
    expect(row?.pickLift).toBeCloseTo(4 / 3, 3);
    expect(row?.firstLeg).toBeCloseTo(7 / 3, 3);
    // Legs won by the same baseline runs: at leg 2 c 3, d 1, f 2, g 3; at leg 3 c 3, f 2.
    expect(row?.legsWon.mean).toBeCloseTo(7 / 3, 3);
    expect(row?.expectedLegsWon).toBeCloseTo((2.25 + 2.25 + 2.5) / 3, 3);
  });

  it("has its leg lift and held win rate over the same legs", () => {
    // Legs held: a's legs 2 and 3 (won), b's leg 2 (lost), g's leg 3 (won).
    expect(row?.held).toEqual({ n: 4, won: 3, rate: 0.75 });
    // Without it, leg 2 is won 3/4 (c, d lost, f, g) and leg 3 1/2 (c, f lost).
    expect(row?.expected).toBe(0.625);
    expect(row?.lift).toBe(1.2);
  });
});
