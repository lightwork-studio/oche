import { expect, it } from "vitest";
import { apart, deltaE, labOf, linearOf, seenBy } from "./colour-vision";

it("measures distances as the published test pairs of CIEDE2000 say", () => {
  // Sharma, Wu and Dalal (2005), table 1: pairs that catch the usual mistakes.
  for (const [a, b, distance] of [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, -1, 2], [50, 0, 0], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ] as const) {
    expect(deltaE(a, b)).toBeCloseTo(distance, 3);
  }
});

it("knows the screen's white, and leaves greys grey for everybody", () => {
  const [l, a, b] = labOf(linearOf("#ffffff"));
  expect([l, a, b].map((v) => Math.round(v * 10) / 10 + 0)).toEqual([100, 0, 0]);
  for (const vision of ["protan", "deutan", "tritan"] as const) {
    const [r, g, bl] = seenBy(vision, linearOf(0x808080));
    expect(Math.max(r, g, bl) - Math.min(r, g, bl)).toBeLessThan(0.001);
  }
});

it("mixes up what each kind mixes up", () => {
  // An olive and an orange-red of one lightness, and a blue and a green.
  expect(apart("normal", "#b0563c", "#6f7a2a")).toBeGreaterThan(30);
  expect(apart("deutan", "#b0563c", "#6f7a2a")).toBeLessThan(10);
  expect(apart("tritan", "#2f7fa0", "#2f8a72")).toBeLessThan(10);
  expect(apart("protan", "#2f7fa0", "#2f8a72")).toBeGreaterThan(10);
});
