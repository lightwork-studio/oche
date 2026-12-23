import { describe, expect, it } from "vitest";
import { createRng } from "../core/rng";
import { fitLine, type Observation } from "./regression";

describe("the fit", () => {
  it("finds what each column is worth, with what the others add taken out", () => {
    // Column 0 is always on and worth 40. Column 2 mostly comes with column 1, so column 2 looks
    // worth about 12 where it is really worth 3.
    const rng = createRng("fit");
    const seen: Observation[] = Array.from({ length: 20_000 }, () => {
      const one = rng.next() < 0.5;
      const two = rng.next() < (one ? 0.9 : 0.1);
      const chance = 40 + (one ? 12 : 0) + (two ? 3 : 0);
      return {
        y: rng.next() * 100 < chance ? 100 : 0,
        on: [0, ...(one ? [1] : []), ...(two ? [2] : [])],
      };
    });
    const fit = fitLine(seen, 3);
    for (const [column, worth] of [40, 12, 3].entries()) {
      const { value = Number.NaN, standardError = Number.NaN } = fit[column] ?? {};
      expect(Math.abs(value - worth), `column ${column}`).toBeLessThan(3 * standardError);
      expect(standardError).toBeLessThan(1.5);
    }
  });

  it("gives standard errors that are the scatter of the estimate itself", () => {
    const estimates = Array.from({ length: 300 }, (_, k) => {
      const rng = createRng(`scatter-${k}`);
      const seen = Array.from({ length: 200 }, (): Observation => {
        const on = rng.next() < 0.3;
        // A lopsided chance, where a single variance for all would be wrong.
        return { y: rng.next() < (on ? 0.95 : 0.5) ? 100 : 0, on: on ? [0, 1] : [0] };
      });
      return fitLine(seen, 2)[1] ?? { value: Number.NaN, standardError: Number.NaN };
    });
    const mean = estimates.reduce((s, e) => s + e.value, 0) / estimates.length;
    const scatter = Math.sqrt(
      estimates.reduce((s, e) => s + (e.value - mean) ** 2, 0) / estimates.length,
    );
    const claimed = estimates.reduce((s, e) => s + e.standardError, 0) / estimates.length;
    expect(mean).toBeCloseTo(45, -1);
    expect(claimed / scatter).toBeGreaterThan(0.85);
    expect(claimed / scatter).toBeLessThan(1.15);
  });

  it("gives nothing for a column it can't tell: too rare, or the same as others together", () => {
    const seen = Array.from({ length: 100 }, (_, i): Observation => {
      const half = i % 2 === 0;
      return { y: half ? 1 : 0, on: [0, ...(half ? [1] : [2]), ...(i < 3 ? [3] : [])] };
    });
    const fit = fitLine(seen, 5);
    expect(fit[0]).not.toBeNull();
    expect(fit[1]).not.toBeNull();
    // Columns 1 and 2 make up column 0, so once two of the three are known the last says nothing.
    expect(fit[2]).toBeNull();
    expect(fit[3]).toBeNull();
    expect(fit[4]).toBeNull();
  });
});
