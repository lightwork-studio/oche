import { describe, expect, it } from "vitest";
import { apart, linearOf, seenBy, VISIONS } from "../../testing/colour-vision";
import {
  type BoardSkin,
  CLASSIC_SKIN,
  FINAL_SKIN,
  HARBOUR_SKIN,
  LODGE_SKIN,
  safeSkin,
  TOUR_SKIN,
} from "./skins";

const SKINS: readonly (readonly [string, BoardSkin])[] = [
  ["the classic board", CLASSIC_SKIN],
  ["the Harbour Bar's", HARBOUR_SKIN],
  ["the Ski Lodge's", LODGE_SKIN],
  ["the League Final's", FINAL_SKIN],
];

/** The tour's halls all have the one board, in the colours every board has. */
const TOUR = [["the tour's", TOUR_SKIN]] as const;

/** The WCAG relative luminance of a colour in linear light. */
function luminance([r, g, b]: readonly [number, number, number]): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast of two colours, as somebody with `vision` sees them. */
function contrast(a: number, b: number, vision: (typeof VISIONS)[number] = "normal"): number {
  const [hi = 0, lo = 0] = [a, b]
    .map((hex) => luminance(seenBy(vision, linearOf(hex))))
    .sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const SAFE = [...SKINS, ...TOUR].map(
  ([name, skin]) => [`${name}, colour-blind safe,`, safeSkin(skin)] as const,
);

describe.each([...SKINS, ...TOUR, ...SAFE])("%s skin", (_, skin) => {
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
  for (const skins of [SKINS, SAFE.slice(0, SKINS.length)]) {
    const rings = skins.map(([, s]) => `${s.rings.a}/${s.rings.b}`);
    expect(new Set(rings).size).toBe(skins.length);
  }
});

describe.each(SAFE)("%s rings", (_, skin) => {
  it.each(VISIONS)("stand apart from each other and from the beds beside them, seen as %s", (v) => {
    const { rings, singles } = skin;
    expect(apart(v, rings.a, rings.b)).toBeGreaterThanOrEqual(30);
    // What lies beside the rings: dark singles at `a`, light ones at `b`.
    expect(apart(v, rings.a, singles.dark)).toBeGreaterThanOrEqual(24);
    expect(apart(v, rings.b, singles.light)).toBeGreaterThanOrEqual(30);
    expect(contrast(rings.a, singles.dark, v)).toBeGreaterThanOrEqual(2.75);
    expect(contrast(rings.b, singles.light, v)).toBeGreaterThanOrEqual(2.75);
  });
});

it("repaints only the boards whose own rings are too close for somebody", () => {
  const close = (skin: BoardSkin): boolean =>
    VISIONS.some((v) => apart(v, skin.rings.a, skin.rings.b) < 30);
  expect(SKINS.map(([, skin]) => close(skin))).toEqual([true, false, false, false]);
  expect(close(TOUR_SKIN)).toBe(true);
  for (const [, skin] of [...SKINS, ...TOUR]) expect(safeSkin(skin) === skin).toBe(!close(skin));
});
