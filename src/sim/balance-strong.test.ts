import { describe, expect, it } from "vitest";
import { leagueNights, ROOM } from "./league-night";

describe("the balance on league night at skill 5", { timeout: 300_000 }, () => {
  const nights = leagueNights(5, 400);

  it.each(nights.stretches)("plays the runs from %i", (from) => nights.play(from));

  it("lets it win about 25 to 35 runs in 100", () => {
    const { rate } = nights.report().won;
    // The limit is close: 2,000 other runs won 20.2%, so a fresh sample of 400 is under 18% about one time in
    // seven. When this turns red, play a larger sample before changing anything (docs/balance/README.md).
    expect(rate).toBeGreaterThanOrEqual(0.25 - ROOM);
    expect(rate).toBeLessThanOrEqual(0.35 + ROOM);
  });
});
