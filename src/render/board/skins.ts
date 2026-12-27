import type { FaceColour } from "./layout";

/** The colours of the treble, double and bull. */
export interface Rings {
  readonly a: number;
  readonly b: number;
}

/**
 * How a board looks: one paint per venue. A skin changes colours only. The rings, wires and
 * numbers stay where the core's geometry puts them.
 *
 * Every skin keeps the board readable: each ring stands off the single beds beside it by at least
 * 3:1, the singles off each other by 7:1 and the numbers off the board's body by 7:1
 * (`skins.test.ts`).
 */
export interface BoardSkin {
  /** The single beds: the dark ones and the light ones. */
  readonly singles: { readonly dark: number; readonly light: number };
  /**
   * The treble, double and bull colours, all in one place so a palette can swap them.
   * `a` is the classic red: the rings beside the dark singles, and the bull. `b` is the classic
   * green: the rings beside the light singles, and the outer bull.
   */
  readonly rings: Rings;
  /**
   * The rings with the colour-blind safe palette on. Left out where the skin's own do for every kind of
   * colour blindness (`skins.test.ts` measures them).
   */
  readonly safeRings?: Rings;
  readonly wire: number;
  /** The surround the numbers sit on, and the board's edge. */
  readonly body: number;
  readonly numbers: number;
}

const skin = (s: BoardSkin): BoardSkin =>
  Object.freeze({ ...s, singles: Object.freeze(s.singles), rings: Object.freeze(s.rings) });

/** The Back Room: the pub classic, black, cream, red and green. */
export const CLASSIC_SKIN = skin({
  singles: { dark: 0x181614, light: 0xe6d6b0 },
  rings: { a: 0xbf392d, b: 0x17765a },
  // Red and green are the pair most often mixed up. Orange and blue are not.
  safeRings: { a: 0xdb7020, b: 0x2c5cad },
  wire: 0xa9adb3,
  body: 0x121212,
  numbers: 0xece5d6,
});

/** The Harbour Bar: tarred navy and sailcloth, with buoy orange and sea teal. */
export const HARBOUR_SKIN = skin({
  singles: { dark: 0x101c28, light: 0xe2dcc4 },
  rings: { a: 0xd8622a, b: 0x0b6f80 },
  wire: 0xc2a15e,
  body: 0x0d1822,
  numbers: 0xf2ead2,
});

/** The Ski Lodge: smoked larch and birch, with berry red and glacier blue. */
export const LODGE_SKIN = skin({
  singles: { dark: 0x22140d, light: 0xefe2c8 },
  rings: { a: 0xd03a48, b: 0x2563a0 },
  wire: 0xb9c3cc,
  body: 0x1c120c,
  numbers: 0xf4ecdc,
});

/** The League Final: the show board, black and cream with gold and claret. */
export const FINAL_SKIN = skin({
  singles: { dark: 0x131017, light: 0xf2e4c2 },
  rings: { a: 0xd99a22, b: 0x9c1f3a },
  wire: 0xd8b45a,
  body: 0x100b14,
  numbers: 0xf6d68a,
});

/** The tour's board, the same in every hall a career plays in: black and cream, red and green, new. */
export const TOUR_SKIN = skin({
  singles: { dark: 0x151413, light: 0xeadcb8 },
  rings: { a: 0xc23a2e, b: 0x14745a },
  safeRings: { a: 0xdb7020, b: 0x2c5cad },
  wire: 0xb4b8be,
  body: 0x111111,
  numbers: 0xf1ebdd,
});

/** `skin` as it is painted with the colour-blind safe palette on. The singles and the numbers stay. */
export function safeSkin(skin: BoardSkin): BoardSkin {
  return skin.safeRings === undefined ? skin : { ...skin, rings: skin.safeRings };
}

/** The colour `skin` paints each kind of face patch in. */
export function faceTones(skin: BoardSkin): Readonly<Record<FaceColour, number>> {
  return {
    singleDark: skin.singles.dark,
    singleLight: skin.singles.light,
    ringRed: skin.rings.a,
    ringGreen: skin.rings.b,
  };
}
