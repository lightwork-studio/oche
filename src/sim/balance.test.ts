import { describe, expect, it } from "vitest";
import type { SimArgs } from "./batch";
import type { SkillReport } from "./report";
import { simulate } from "./simulate";

/**
 * The balance's targets on league night, over a sample small enough for the test suite. The large
 * reports are in `docs/balance/`; this fails when a change to the game takes a target well away. So the
 * limits here leave room for what a sample of this size can be off by: a rate of 0.3 over 300 runs has a
 * standard error of 2.6 points, and one of a half 2.9. They leave nearly two of those.
 */
const RUNS = 300;
const ROOM = 0.05;

function thursday(skill: number): SkillReport {
  const args: SimArgs = {
    runs: RUNS,
    skills: [skill],
    seed: "balance",
    probes: 0,
    profile: "full",
    tier: "thursday",
  };
  const [report] = simulate(args).skills;
  if (report === undefined) throw new Error("no report");
  return report;
}

describe("the balance on league night", { timeout: 300_000 }, () => {
  it("lets skill 3 reach leg 8 in about half of its runs or more", () => {
    const reached = thursday(3).legs[7]?.reached;
    expect(reached?.runs).toBe(RUNS);
    expect(reached?.rate).toBeGreaterThanOrEqual(0.5 - ROOM);
  });

  it("lets skill 5 win about 25 to 35 runs in 100", () => {
    const { rate } = thursday(5).won;
    expect(rate).toBeGreaterThanOrEqual(0.25 - ROOM);
    expect(rate).toBeLessThanOrEqual(0.35 + ROOM);
  });
});
