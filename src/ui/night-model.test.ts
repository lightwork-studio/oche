import { describe, expect, it } from "vitest";
import { TIERS } from "../core/content/tiers";
import { factorOf, nightOf } from "./night-model";

describe("the night of a new run on screen", () => {
  it("offers every tier, with the picked one marked and what it does", () => {
    const night = nightOf("tuesday", true);
    expect(night.tiers).toEqual([
      { id: "tuesday", name: "Tuesday Night", picked: true },
      { id: "thursday", name: "Thursday Night", picked: false },
      { id: "saturday", name: "Saturday Night", picked: false },
    ]);
    expect(night.lines).toEqual([
      "Opponents score 18% less",
      "Hazards build up 1 level less",
      "2 spare legs",
    ]);
    for (const { id, about } of TIERS) expect(nightOf(id, true).about).toBe(about);
  });

  it("says what the night and the hints make of the run score together", () => {
    const factor = (tier: string, hints: boolean) => nightOf(tier, hints).factor;
    expect(factor("tuesday", true)).toBe("Run score ×1");
    expect(factor("tuesday", false)).toBe("Run score ×1.25");
    expect(factor("thursday", true)).toBe("Run score ×1.5");
    expect(factor("thursday", false)).toBe("Run score ×1.875");
    expect(factor("saturday", false)).toBe("Run score ×3.125");
    expect(nightOf("tuesday", false).hints).toEqual({
      on: false,
      label: "Checkout and points hints",
      note: "Off: ×1.25",
    });
  });

  it("reads a factor without needless zeros", () => {
    expect([1, 1.5, 1.875, 2 / 3].map(factorOf)).toEqual(["×1", "×1.5", "×1.875", "×0.667"]);
  });
});
