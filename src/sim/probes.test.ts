import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { PROBES, playProbe, probeOf, probeSeed } from "./probes";

function variant(probe: string, id: string) {
  const found = probeOf(probe).variants.find((v) => v.id === id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
}

describe("the probes", { timeout: 60_000 }, () => {
  it("name only upgrades, twists and legs the game has", () => {
    for (const probe of PROBES) {
      expect(PLACEHOLDER_LADDER.legs[probe.leg]).toBeDefined();
      const ids = new Set(probe.variants.map((v) => v.id));
      expect(ids.size).toBe(probe.variants.length);
      for (const v of probe.variants) {
        for (const id of v.upgrades) expect(GAME_CONTENT.get(id).kind).toBe("upgrade");
        if (v.card !== undefined) expect(GAME_CONTENT.get(v.card.twist).kind).toBe("twist");
      }
      for (const [a, b] of [
        ...probe.compare,
        ...(probe.ratios ?? []).flatMap((r) => [r.numerator, r.denominator]),
      ]) {
        expect(ids.has(a) && ids.has(b)).toBe(true);
      }
    }
  });

  it("play the probe's leg with the variant's card and upgrades", () => {
    const probe = probeOf("short-leg");
    const seed = probeSeed("probe-test", probe, 0);
    const short = playProbe(probe, variant("short-leg", "riskier-301"), seed, 3);
    expect(short).toMatchObject({ leg: 3, risk: "riskier", twist: "short-leg", startScore: 301 });
    const safe = playProbe(probe, variant("short-leg", "safer-501"), seed, 3);
    expect(safe).toMatchObject({ leg: 3, risk: "safer", twist: "bounty-segment", startScore: 501 });
    expect(short.hazards).toEqual(safe.hazards);

    const held = playProbe(probeOf("top-shelf"), variant("top-shelf", "top-shelf-only"), seed, 3);
    expect(held.upgrades).toEqual(["top-shelf-only"]);
  });

  it("pair up: an upgrade that only pays gold changes no dart, only the gold", () => {
    const probe = probeOf("happy-hour-economy");
    for (let i = 0; i < 3; i++) {
      const seed = probeSeed("pairs", probe, i);
      const plain = playProbe(probe, variant(probe.id, "happy-hour"), seed, 4);
      const tab = playProbe(probe, variant(probe.id, "happy-hour+tab-runner"), seed, 4);
      expect(tab.darts).toEqual(plain.darts);
      expect(tab.scored).toEqual(plain.scored);
      expect(tab.won).toBe(plain.won);
      expect(tab.earned).toBeGreaterThanOrEqual(plain.earned);
    }
  });
});
