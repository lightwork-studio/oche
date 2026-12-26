import { describe, expect, it } from "vitest";
import { leagueNights, ROOM } from "./league-night";

describe("the balance on league night at skill 3", { timeout: 300_000 }, () => {
  const nights = leagueNights(3, 200);

  it.each(nights.stretches)("plays the runs from %i", (from) => nights.play(from));

  it("lets it reach leg 8 in about half of its runs or more", () => {
    const rate = nights.report().legs[7]?.reached.rate;
    expect(rate).toBeGreaterThanOrEqual(0.5 - ROOM);
  });
});
