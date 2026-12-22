import type { CrowdArea } from "../venue";

/**
 * Where the front of the crowd stands at every venue: right in front of the player, below the board,
 * with their backs to them. It is the one place in view in every shape of window. The middle is
 * lower than the sides, so nobody's head comes near what is round the board.
 */
export const FRONT_ROW: readonly CrowdArea[] = [
  { name: "the front row's left", min: [-0.8, 0, 0.55], max: [-0.36, 1.62, 1.22] },
  { name: "the front row, left of the middle", min: [-0.36, 0, 0.6], max: [-0.2, 1.5, 1.22] },
  { name: "the front row's middle", min: [-0.2, 0, 0.62], max: [0.2, 1.436, 0.78] },
  { name: "the second row's middle", min: [-0.2, 0, 0.78], max: [0.2, 1.458, 1] },
  { name: "the third row's middle", min: [-0.2, 0, 1], max: [0.2, 1.488, 1.22] },
  { name: "the front row, right of the middle", min: [0.2, 0, 0.6], max: [0.36, 1.5, 1.22] },
  { name: "the front row's right", min: [0.36, 0, 0.55], max: [0.8, 1.62, 1.22] },
];
