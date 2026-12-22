import { describe, expect, it } from "vitest";
import { type BoardSkin, CLASSIC_SKIN, FINAL_SKIN, HARBOUR_SKIN, LODGE_SKIN } from "./skins";

const SKINS: readonly (readonly [string, BoardSkin])[] = [
  ["the classic board", CLASSIC_SKIN],
  ["the Harbour Bar's", HARBOUR_SKIN],
  ["the Ski Lodge's", LODGE_SKIN],
  ["the League Final's", FINAL_SKIN],
];

/** The WCAG relative luminance of an sRGB colour. */
function luminance(hex: number): number {
  const [r = 0, g = 0, b = 0] = [hex >> 16, (hex >> 8) & 255, hex & 255].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: number, b: number): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe.each(SKINS)("%s skin", (_, skin) => {
  it("sets each ring off the single beds beside it", () => {
    // `a` lies between dark singles, `b` between light ones.
    expect(contrast(skin.rings.a, skin.singles.dark)).toBeGreaterThanOrEqual(3);
    expect(contrast(skin.rings.b, skin.singles.light)).toBeGreaterThanOrEqual(3);
  });

  it("sets the two bulls and the outer bull's singles apart", () => {
    expect(contrast(skin.rings.b, skin.singles.light)).toBeGreaterThanOrEqual(3);
    expect(skin.rings.a).not.toBe(skin.rings.b);
  });

  it("sets the singles off each other and the numbers off the body", () => {
    expect(contrast(skin.singles.light, skin.singles.dark)).toBeGreaterThanOrEqual(7);
    expect(contrast(skin.numbers, skin.body)).toBeGreaterThanOrEqual(7);
  });
});

it("paints every board differently", () => {
  const rings = SKINS.map(([, s]) => `${s.rings.a}/${s.rings.b}`);
  expect(new Set(rings).size).toBe(SKINS.length);
});
