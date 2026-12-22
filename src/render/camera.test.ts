import { describe, expect, it } from "vitest";
import {
  BASE_FOV_DEG,
  FRAME_HALF_WIDTH,
  MAX_FOV_DEG,
  opponentReleasePoint,
  RELEASE_INSET,
  RELEASE_POINT,
  releasePoint,
  verticalFovDeg,
} from "./camera";
import { OCHE_DISTANCE } from "./venue";

const halfWidthShown = (aspect: number, fovDeg: number, distance: number): number =>
  distance * Math.tan((fovDeg * Math.PI) / 360) * aspect;

describe("the view from the oche", () => {
  it("uses the base field of view in a landscape window", () => {
    for (const aspect of [16 / 9, 4 / 3, 21 / 9, 1]) {
      expect(verticalFovDeg(aspect, OCHE_DISTANCE)).toBe(BASE_FOV_DEG);
    }
  });

  it("widens in a narrow window so the board and its cabinet stay in view", () => {
    for (const aspect of [0.7, 9 / 16, 0.4, 0.25]) {
      const fov = verticalFovDeg(aspect, OCHE_DISTANCE);
      expect(fov).toBeGreaterThan(BASE_FOV_DEG);
      expect(halfWidthShown(aspect, fov, OCHE_DISTANCE)).toBeCloseTo(FRAME_HALF_WIDTH, 9);
    }
  });

  it("shows the frame in every window shape, up to the widest view it allows", () => {
    for (let aspect = 0.2; aspect <= 4; aspect += 0.05) {
      const fov = verticalFovDeg(aspect, OCHE_DISTANCE);
      expect(fov).toBeLessThanOrEqual(MAX_FOV_DEG);
      expect(halfWidthShown(aspect, fov, OCHE_DISTANCE)).toBeGreaterThanOrEqual(
        FRAME_HALF_WIDTH - 1e-9,
      );
    }
    expect(verticalFovDeg(0.001, OCHE_DISTANCE)).toBe(MAX_FOV_DEG);
  });

  it("falls back to the base view for a window with no size", () => {
    expect(verticalFovDeg(0, OCHE_DISTANCE)).toBe(BASE_FOV_DEG);
    expect(verticalFovDeg(Number.NaN, OCHE_DISTANCE)).toBe(BASE_FOV_DEG);
  });

  /** Where the release point appears, from -1 to 1 across the view on each axis. */
  const onScreen = (aspect: number) => {
    const fov = verticalFovDeg(aspect, OCHE_DISTANCE);
    const p = releasePoint(aspect, fov);
    const halfHeight = -p.z * Math.tan((fov * Math.PI) / 360);
    return { x: p.x / (halfHeight * aspect), y: p.y / halfHeight, point: p };
  };

  it("releases the dart low and to the right, inside a landscape view", () => {
    for (const aspect of [16 / 9, 4 / 3, 21 / 9]) {
      const { x, y, point } = onScreen(aspect);
      expect(point).toEqual(RELEASE_POINT);
      expect(x).toBeGreaterThan(0.2);
      expect(x).toBeLessThan(0.8);
      expect(y).toBeLessThan(-0.2);
      expect(y).toBeGreaterThan(-0.8);
    }
  });

  it("moves the release point in with the edge of a narrow view, so the dart starts on screen", () => {
    for (const aspect of [0.78, 0.6, 9 / 16, 0.4, 0.25]) {
      const { x, y, point } = onScreen(aspect);
      expect(point.x).toBeLessThan(RELEASE_POINT.x);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThanOrEqual(RELEASE_INSET + 1e-9);
      expect(y).toBeLessThan(0);
      expect(y).toBeGreaterThanOrEqual(-RELEASE_INSET - 1e-9);
    }
  });

  it("brings an opponent's dart in from the left, from outside the view", () => {
    for (const aspect of [21 / 9, 16 / 9, 4 / 3, 0.6, 0.4]) {
      const fov = verticalFovDeg(aspect, OCHE_DISTANCE);
      const p = opponentReleasePoint(aspect, fov);
      const halfWidth = -p.z * Math.tan((fov * Math.PI) / 360) * aspect;
      expect(p.x / halfWidth).toBeLessThan(-1);
      expect(p.x / halfWidth).toBeGreaterThan(-1.5);
      expect(p.y).toBe(releasePoint(aspect, fov).y);
    }
  });
});
