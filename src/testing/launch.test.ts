import { describe, expect, it } from "vitest";
import { DEFAULT_SEED } from "../scenarios/registry";
import { parseLaunchParams } from "./launch";

describe("parseLaunchParams", () => {
  it("reads the scenario and the seed", () => {
    expect(parseLaunchParams("?scenario=placeholder&seed=abc-42")).toEqual({
      scenario: "placeholder",
      seed: "abc-42",
    });
  });

  it("starts the normal game with the default seed when the URL names nothing", () => {
    expect(parseLaunchParams("")).toEqual({ scenario: null, seed: DEFAULT_SEED });
  });

  it("falls back to the default seed for an empty seed", () => {
    expect(parseLaunchParams("?scenario=placeholder&seed=")).toEqual({
      scenario: "placeholder",
      seed: DEFAULT_SEED,
    });
  });

  it("keeps an empty scenario name, so it fails as unknown instead of loading the game", () => {
    expect(parseLaunchParams("?scenario=").scenario).toBe("");
  });

  it("decodes encoded values", () => {
    expect(parseLaunchParams("?seed=daily%202026-12-21").seed).toBe("daily 2026-12-21");
  });
});
