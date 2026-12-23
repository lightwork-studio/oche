import { describe, expect, it } from "vitest";
import {
  DEFAULT_SEED,
  findScenario,
  SCENARIO_NAME,
  scenarios,
  shotAtMs,
  shotSeeds,
} from "./registry";

describe("scenario registry", () => {
  it("starts with the default board", () => {
    expect(scenarios[0]?.name).toBe("board-default");
  });

  it("uses unique names that are safe in a URL and a file name", () => {
    const names = scenarios.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(name).toMatch(SCENARIO_NAME);
    }
  });

  it("uses shot seeds that are safe in a URL and a file name", () => {
    for (const scenario of scenarios) {
      for (const seed of shotSeeds(scenario)) {
        expect(seed).toMatch(/^[A-Za-z0-9_-]+$/);
      }
    }
  });

  it("captures every scenario at a valid moment", () => {
    for (const scenario of scenarios) {
      expect(Number.isFinite(shotAtMs(scenario))).toBe(true);
      expect(shotAtMs(scenario)).toBeGreaterThanOrEqual(0);
    }
    expect(shotAtMs({ name: "x", description: "x", load: async () => never() })).toBe(0);
    expect(
      shotAtMs({ name: "x", description: "x", shotAtMs: 750, load: async () => never() }),
    ).toBe(750);
  });

  it("gives every scenario a description and a loadable scene", async () => {
    for (const scenario of scenarios) {
      expect(scenario.description.trim()).not.toBe("");
      expect(typeof (await scenario.load())).toBe("function");
    }
    // The first load of each brings in its scene's code, which takes a while on a busy machine.
  }, 60_000);

  it("finds scenarios by exact name only", () => {
    expect(findScenario("board-default")?.name).toBe("board-default");
    expect(findScenario("Placeholder")).toBeUndefined();
    expect(findScenario("")).toBeUndefined();
  });

  it("falls back to the default seed when a scenario names none", () => {
    expect(shotSeeds({ name: "x", description: "x", load: async () => () => never() })).toEqual([
      DEFAULT_SEED,
    ]);
    expect(
      shotSeeds({ name: "x", description: "x", shotSeeds: ["a", "b"], load: async () => never() }),
    ).toEqual(["a", "b"]);
  });
});

function never(): never {
  throw new Error("not called");
}
