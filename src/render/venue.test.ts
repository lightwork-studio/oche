import { describe, expect, it } from "vitest";
import { surfaceZAt, WALL_Z } from "./venue";

const BOARD = 0.226;

describe("where a dart sticks in the venue", () => {
  it("sticks in the board face anywhere on the board, surround included", () => {
    expect(surfaceZAt(0, 0, BOARD)).toBe(0);
    expect(surfaceZAt(0, 0.2, BOARD)).toBe(0);
    expect(surfaceZAt(-0.15, -0.15, BOARD)).toBe(0);
  });

  it("sticks in the cabinet's back panel just off the board", () => {
    const z = surfaceZAt(0.25, -0.15, BOARD);
    expect(z).toBeLessThan(0);
    expect(z).toBeGreaterThan(WALL_Z);
  });

  it("sticks in the front of the frame, ahead of the board face", () => {
    expect(surfaceZAt(0.295, 0, BOARD)).toBeGreaterThan(0);
  });

  it("sticks in an open door, which comes further forward away from its hinge", () => {
    const near = surfaceZAt(-0.32, 0, BOARD);
    const far = surfaceZAt(-0.45, 0, BOARD);
    expect(near).toBeGreaterThan(surfaceZAt(0.295, 0, BOARD));
    expect(far).toBeGreaterThan(near);
  });

  it("sticks in the wall everywhere else", () => {
    expect(surfaceZAt(0, 0.6, BOARD)).toBe(WALL_Z);
    expect(surfaceZAt(0.9, 0, BOARD)).toBe(WALL_Z);
    expect(surfaceZAt(-0.4, -0.5, BOARD)).toBe(WALL_Z);
  });
});
