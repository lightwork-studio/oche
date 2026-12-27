import { EYE_HEIGHT } from "../camera";
import { BOARD_CENTRE_HEIGHT, type HallId, OCHE_DISTANCE, type RoomId } from "../venue";
import type { FanfareStyle } from "./fanfare";
import { FIGURE, type Headwear } from "./figure";

/**
 * Who stands where at each venue, what they wear and what light catches them.
 *
 * The view from the oche is narrow, and the board, the HUD and the player's hand take most of it.
 * What is left in every window is the strip under the board, so most of the crowd stands there with
 * its back to the player. A place is given by where the top of the head shows against the board's
 * plane, from the board's centre in metres, which is how it is judged on screen, and by how far out
 * from the board it is. People are drawn smaller than life, as the hand is (`hand/hand-view.ts`):
 * at life size two heads would fill the strip.
 */
export interface Place {
  /** Where the top of a bare head shows against the board's plane, from its centre. */
  readonly x: number;
  readonly y: number;
  /** How far out from the board's face they stand, in metres. */
  readonly z: number;
  /** Their size against life. */
  readonly size: number;
  /** How far they are turned to their right, in radians. 0 faces the wall the board is on. */
  readonly facing?: number;
  /** Who it is, when it matters. Otherwise the venue's own mix decides. */
  readonly wears?: Headwear | "nothing";
  /** Whether they are seen down to the floor, so they need legs to stand on. Nobody else has any. */
  readonly whole?: boolean;
  /** The colour of their clothes, when it matters. Otherwise it is one of the venue's. */
  readonly clothes?: number;
}

export interface Rim {
  readonly colour: number;
  /** Where the light comes from, in the view: right, up and towards the player. */
  readonly from: readonly [number, number, number];
  readonly strength: number;
}

export interface Crowd {
  readonly places: readonly Place[];
  /** The headwear people have here, each as often as it is named. */
  readonly wears: readonly (Headwear | "nothing")[];
  /** The colours of their clothes in full light. They are seen against it, so little shows. */
  readonly clothes: readonly number[];
  /** The light over the board, and the room's second light. */
  readonly rims: readonly [Rim, Rim];
  readonly fanfare: FanfareStyle;
}

/** The size of a place's figure and where its shoulders are, in the world. */
export function standAt({ x, y, z, size }: Place): readonly [x: number, y: number, z: number] {
  const near = (OCHE_DISTANCE - z) / OCHE_DISTANCE;
  const crown = EYE_HEIGHT + (BOARD_CENTRE_HEIGHT + y - EYE_HEIGHT) * near;
  return [x * near, crown - FIGURE.crown * size, z];
}

/** Places side by side from `from` to `to`. `y` is given for each, from left to right. */
function row(
  from: number,
  to: number,
  z: number,
  size: number,
  ys: readonly number[],
): readonly Place[] {
  return ys.map((y, i) => ({
    x: from + ((to - from) * i) / Math.max(1, ys.length - 1),
    y,
    z,
    // Nobody is quite as tall as the next one.
    size: size * (1 + 0.05 * Math.sin(i * 2.7 + from * 9)),
    facing: -0.25 * (from + ((to - from) * i) / Math.max(1, ys.length - 1)),
  }));
}

const LAMP: Rim = { colour: 0xffc27a, from: [0, 0.75, -0.65], strength: 1.5 };

/** The hall in front of a big stage, in the light that its screens throw back. */
const stageCrowd = (light: number, clothes: readonly number[]): Crowd => ({
  places: [
    ...row(
      -0.92,
      0.92,
      0.66,
      0.25,
      [
        -0.385, -0.38, -0.39, -0.395, -0.4, -0.41, -0.425, -0.43, -0.43, -0.43, -0.425, -0.41, -0.4,
        -0.395, -0.39, -0.38, -0.385,
      ],
    ),
    ...row(
      -0.86,
      0.86,
      0.9,
      0.25,
      [
        -0.43, -0.435, -0.44, -0.445, -0.45, -0.455, -0.455, -0.455, -0.45, -0.445, -0.44, -0.435,
        -0.43,
      ],
    ),
    ...row(
      -0.9,
      0.9,
      1.14,
      0.25,
      [-0.48, -0.485, -0.49, -0.49, -0.495, -0.495, -0.49, -0.49, -0.485, -0.48],
    ),
  ],
  wears: ["nothing", "nothing", "long-hair", "bun", "curls", "trilby"],
  clothes,
  rims: [
    { colour: 0xffe2b4, from: [0, 0.8, -0.6], strength: 1.3 },
    { colour: light, from: [0.85, 0.35, 0.05], strength: 0.8 },
  ],
  fanfare: "confetti",
});

const HALL_SHIRTS = [0x2f6b56, 0x8f2f36, 0xd49a35, 0x28455e] as const;

const HALL_CROWDS: Readonly<Record<HallId, Crowd>> = {
  // A working day: a few who wait for their own match, and the ones at the other boards.
  "sports-hall": {
    places: [
      { x: -0.125, y: -0.45, z: 0.85, size: 0.33, facing: 0.15, wears: "flat-cap" },
      { x: 0.13, y: -0.455, z: 0.86, size: 0.32, facing: -0.2, wears: "nothing" },
      // The players on the next boards, each in the shirt of another club.
      ...[-4.1, -2.35, -1.75, 1.9, 2.5, 4.3].map((x, i) => ({
        clothes: HALL_SHIRTS[i % HALL_SHIRTS.length] ?? HALL_SHIRTS[0],
        x: (x * OCHE_DISTANCE) / (OCHE_DISTANCE + 3.7),
        y: -0.012 - 0.014 * (i % 3),
        z: -3.7,
        size: 1.05,
        whole: true,
        facing: (x < 0 ? 0.25 : -0.25) * ((i % 2) * 2 - 1),
      })),
      { x: 0.005, y: -0.47, z: 0.95, size: 0.32, facing: 0.3, wears: "bun" },
    ],
    wears: ["nothing", "nothing", "curls", "long-hair"],
    clothes: HALL_SHIRTS,
    rims: [LAMP, { colour: 0xcff4e4, from: [0.3, 0.9, 0.2], strength: 0.7 }],
    fanfare: "beer-mats",
  },
  "stage-tour": stageCrowd(0x4f8cff, [0x24304a, 0x3a2f4a, 0x4a3a2a, 0x2e3440]),
  "stage-thursday": stageCrowd(0xff5cc4, [0x3a2450, 0x24304a, 0x4a1d38, 0x2e3440]),
  "stage-seaside": stageCrowd(0xffa060, [0x1f4a52, 0x6a3a2a, 0x5a5236, 0x2e4048]),
  "stage-world": stageCrowd(0x4fe09c, [0x1f3a30, 0x4a3a1c, 0x3a1c24, 0x2a2e3a]),
};

export const CROWDS: Readonly<Record<RoomId, Crowd>> = {
  // The regulars: a handful, on their own stools, and they all know each other.
  "back-room": {
    places: [
      { x: -0.4, y: -0.39, z: 0.85, size: 0.36, facing: 0.35, wears: "flat-cap" },
      { x: -0.255, y: -0.425, z: 0.95, size: 0.35, facing: -0.2, wears: "nothing" },
      { x: 0.02, y: -0.45, z: 0.9, size: 0.34, facing: 0.1, wears: "bun" },
      { x: 0.165, y: -0.44, z: 0.8, size: 0.35, facing: -0.15, wears: "trilby" },
      { x: 0.63, y: -0.325, z: 0.75, size: 0.38, facing: -0.7, wears: "flat-cap" },
      { x: 0.79, y: -0.285, z: 0.8, size: 0.39, facing: -0.9, wears: "curls" },
    ],
    wears: ["nothing"],
    clothes: [0x6b4a2e, 0x4e5a3a, 0x7a2f2a, 0x3c4654],
    rims: [LAMP, { colour: 0xff7a2e, from: [0.9, 0.3, 0.1], strength: 0.5 }],
    fanfare: "beer-mats",
  },
  // Dockers off the late shift, shoulder to shoulder along the bar.
  "harbour-bar": {
    places: [
      ...row(-0.44, 0.27, 0.8, 0.36, [-0.395, -0.415, -0.415, -0.425, -0.43, -0.425]),
      ...row(-0.36, 0.2, 1.05, 0.34, [-0.45, -0.46, -0.47, -0.46]),
      { x: 0.6, y: -0.36, z: 0.75, size: 0.42, facing: -0.6 },
      { x: 0.76, y: -0.3, z: 0.7, size: 0.44, facing: -0.75 },
      { x: 0.89, y: -0.36, z: 0.85, size: 0.44, facing: -0.85 },
    ],
    wears: ["docker-hat", "docker-hat", "docker-hat", "flat-cap", "nothing", "long-hair"],
    clothes: [0x1f3f52, 0x2a4a48, 0xb5562c, 0x5a6066, 0xb09a5a],
    rims: [LAMP, { colour: 0x58b0c8, from: [-0.9, 0.35, 0.05], strength: 0.7 }],
    fanfare: "signal-flags",
  },
  // The last cabin up the mountain is full, and everybody still has their hat on.
  "ski-lodge": {
    places: [
      ...row(-0.45, 0.3, 0.8, 0.36, [-0.38, -0.44, -0.44, -0.43, -0.44, -0.42]),
      ...row(-0.37, 0.2, 1.05, 0.33, [-0.455, -0.465, -0.47, -0.455]),
      { x: 0.62, y: -0.37, z: 0.75, size: 0.42, facing: -0.6 },
      { x: 0.76, y: -0.34, z: 0.7, size: 0.42, facing: -0.7 },
      { x: 0.89, y: -0.37, z: 0.85, size: 0.44, facing: -0.85 },
    ],
    wears: ["bobble-hat", "bobble-hat", "docker-hat", "nothing", "long-hair", "bun"],
    clothes: [0xa8323a, 0x2c5f94, 0xc99a3a, 0x3f6b52, 0xcfc2a4],
    rims: [LAMP, { colour: 0x7db8f0, from: [0.9, 0.3, 0.05], strength: 0.75 }],
    fanfare: "snow",
  },
  // A dark hall, full to the doors: row behind row, and only the light on their heads.
  "league-final": {
    places: [
      ...row(
        -0.88,
        0.88,
        0.72,
        0.27,
        [
          -0.36, -0.375, -0.37, -0.385, -0.39, -0.405, -0.42, -0.43, -0.425, -0.43, -0.415, -0.41,
          -0.385, -0.385, -0.37, -0.375, -0.36,
        ],
      ),
      ...row(
        -0.83,
        0.83,
        0.94,
        0.27,
        [
          -0.42, -0.43, -0.435, -0.44, -0.445, -0.45, -0.45, -0.45, -0.45, -0.445, -0.44, -0.435,
          -0.43, -0.42,
        ],
      ),
      ...row(
        -0.86,
        0.86,
        1.14,
        0.27,
        [-0.475, -0.48, -0.485, -0.49, -0.49, -0.49, -0.49, -0.485, -0.48, -0.475],
      ),
    ],
    wears: ["nothing", "nothing", "long-hair", "bun", "curls", "flat-cap", "trilby"],
    clothes: [0x3a2436, 0x2a2a46, 0x4a1d28, 0x2e3440],
    rims: [
      { colour: 0xffd9a0, from: [0, 0.8, -0.6], strength: 1.4 },
      { colour: 0x8a5cff, from: [0.85, 0.35, 0.05], strength: 0.8 },
    ],
    fanfare: "confetti",
  },
  ...HALL_CROWDS,
};
