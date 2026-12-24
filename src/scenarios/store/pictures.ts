import { TRAILER_CARDS } from "./trailer";

/**
 * The pictures of the store page, made from the game's own rooms, darts, people and lettering. Each is
 * the scenario `store-art` with its name as the seed, in a window of its size (`art.ts`).
 * `pnpm store:shots` writes them all. docs/store/README.md says what Steam wants of each.
 *
 * This file has no imports from the game, since the script reads it in Node.
 */
export interface StorePicture {
  readonly name: string;
  /** In pixels, as Steam asks for it. */
  readonly width: number;
  readonly height: number;
  readonly scene: StoreScene;
  /** Where the camera stands, for a scene with a room. */
  readonly camera?: Camera;
  /** The game's name on it, or null on the pictures Steam wants without any words. */
  readonly title: Title | null;
  /**
   * How far down from the top it is dark, as a share of the height, in a picture so tall that it shows where
   * the hall's valance ends. The game never looks that high.
   */
  readonly dark?: number;
  /** How bright it is, from 0 to 1. Full when left out. */
  readonly light?: number;
  /** Nothing behind the title, for a PNG with a see-through ground. */
  readonly clear?: true;
  /** What it is for: Steam's store page, a draft that wasn't chosen, or the trailer. */
  readonly use: "store" | "draft" | "trailer";
  /** The capsules, which are committed in docs/store/capsules/. The rest goes to a folder git ignores. */
  readonly committed?: true;
}

/**
 * - `hall`: the League Final on a big night, seen from the middle of the crowd.
 * - `throw`: a dart on its way to the board in the Back Room, from right behind it.
 * - `regulars`: the whole cast, side by side.
 * - `sign`: the name and nothing else.
 * - `card`: a line of the trailer on the kit's wood.
 */
export type StoreScene = "hall" | "throw" | "regulars" | "sign" | "card";

/** A place in the room, in metres: right of the board's centre, over it, and out from its face. */
export type Place = readonly [x: number, y: number, z: number];

export interface Camera {
  readonly eye: Place;
  /** The vertical field of view, in degrees. */
  readonly fov: number;
  /** Where the board's centre is in the picture, from 0,0 at the top left to 1,1. */
  readonly board: readonly [x: number, y: number];
}

export interface Title {
  /** Where its middle is, from 0,0 at the top left of the picture to 1,1. */
  readonly x: number;
  readonly y: number;
  /** How wide it is, as a share of the picture's width. Another name keeps its place, in other letters. */
  readonly width: number;
}

/** In the crowd, a little left of the board and under it, so the arms rise against the light. */
const IN_THE_CROWD: Place = [-0.35, -0.25, 1.9];

export const STORE_PICTURES: readonly StorePicture[] = [
  {
    name: "main-capsule",
    width: 1232,
    height: 706,
    scene: "hall",
    camera: { eye: IN_THE_CROWD, fov: 33, board: [0.77, 0.42] },
    title: { x: 0.27, y: 0.29, width: 0.46 },
    use: "store",
    committed: true,
  },
  {
    name: "header-capsule",
    width: 920,
    height: 430,
    scene: "hall",
    camera: { eye: IN_THE_CROWD, fov: 29, board: [0.78, 0.45] },
    title: { x: 0.26, y: 0.36, width: 0.45 },
    use: "store",
    committed: true,
  },
  {
    name: "small-capsule",
    width: 462,
    height: 174,
    scene: "hall",
    camera: { eye: IN_THE_CROWD, fov: 23, board: [0.93, 0.5] },
    title: { x: 0.425, y: 0.46, width: 0.8 },
    use: "store",
    committed: true,
  },
  {
    name: "vertical-capsule",
    width: 748,
    height: 896,
    scene: "hall",
    camera: { eye: [0, -0.3, 1.95], fov: 40, board: [0.5, 0.56] },
    title: { x: 0.5, y: 0.155, width: 0.86 },
    dark: 0.17,
    use: "store",
    committed: true,
  },
  {
    name: "library-capsule",
    width: 600,
    height: 900,
    scene: "hall",
    camera: { eye: [0, -0.3, 1.95], fov: 42, board: [0.5, 0.52] },
    title: { x: 0.5, y: 0.13, width: 0.87 },
    dark: 0.15,
    use: "store",
    committed: true,
  },
  {
    name: "library-header",
    width: 920,
    height: 430,
    scene: "hall",
    camera: { eye: IN_THE_CROWD, fov: 29, board: [0.78, 0.45] },
    title: { x: 0.26, y: 0.36, width: 0.45 },
    use: "store",
  },
  {
    name: "library-hero",
    width: 3840,
    height: 1240,
    scene: "hall",
    camera: { eye: [0, -0.1, 2.3], fov: 19, board: [0.5, 0.45] },
    title: null,
    use: "store",
  },
  {
    name: "library-logo",
    width: 1280,
    height: 480,
    scene: "sign",
    // Small enough that its shadow ends inside the picture too.
    title: { x: 0.5, y: 0.46, width: 0.8 },
    clear: true,
    use: "store",
  },
  {
    name: "page-background",
    width: 1438,
    height: 810,
    scene: "hall",
    camera: { eye: [0, -0.1, 2.3], fov: 27, board: [0.5, 0.45] },
    title: null,
    light: 0.3,
    use: "store",
  },
  {
    name: "draft-throw",
    width: 1232,
    height: 706,
    scene: "throw",
    camera: { eye: [0.35, -0.16, 0.85], fov: 38, board: [0.74, 0.42] },
    title: { x: 0.265, y: 0.24, width: 0.45 },
    use: "draft",
  },
  {
    name: "draft-regulars",
    width: 1232,
    height: 706,
    scene: "regulars",
    title: { x: 0.5, y: 0.48, width: 0.4 },
    use: "draft",
  },
  ...TRAILER_CARDS.map(
    ({ name }): StorePicture => ({
      name,
      width: 1920,
      height: 1080,
      scene: "card",
      title: null,
      use: "trailer",
    }),
  ),
  {
    name: "trailer-end",
    width: 1920,
    height: 1080,
    scene: "hall",
    camera: { eye: IN_THE_CROWD, fov: 33, board: [0.77, 0.42] },
    title: { x: 0.27, y: 0.29, width: 0.46 },
    use: "trailer",
  },
];

export function storePicture(name: string): StorePicture {
  const picture = STORE_PICTURES.find((p) => p.name === name);
  if (picture === undefined) {
    const known = STORE_PICTURES.map((p) => p.name).join(", ");
    throw new RangeError(`no store picture "${name}" (known: ${known})`);
  }
  return picture;
}
