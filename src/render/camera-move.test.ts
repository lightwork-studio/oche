import { describe, expect, it } from "vitest";
import {
  CAMERA_AT_REST,
  type CameraState,
  letGo,
  PUSH,
  type Punch,
  punchIn,
  pushBy,
  pushIn,
  SKIP_MS,
  skip,
  stepCamera,
  type Zoom,
  zoomOf,
} from "./camera-move";

const STEP = 1000 / 60;
const PUNCH: Punch = { by: 1.4, ms: 150, holdMs: 500, homeMs: 400 };
const AT = { x: 100, y: -60 };

function later(state: CameraState, ms: number): CameraState {
  let next = state;
  for (let t = 0; t < ms - 1e-9; t += STEP) next = stepCamera(next, STEP);
  return next;
}

/** Where a board point appears, in board millimetres of the resting picture. */
function seen(zoom: Zoom | null, p: { x: number; y: number }): { x: number; y: number } {
  if (zoom === null) return p;
  const { by, about } = zoom;
  return { x: about.x + (p.x - about.x) * by, y: about.y + (p.y - about.y) * by };
}

describe("the camera's moves", () => {
  it("is at rest until something happens", () => {
    expect(zoomOf(CAMERA_AT_REST)).toBeNull();
    expect(stepCamera(CAMERA_AT_REST, 5000)).toBe(CAMERA_AT_REST);
  });

  it("punches in on the dart, holds, and goes home by itself", () => {
    const start = punchIn(CAMERA_AT_REST, AT, PUNCH);
    const held = zoomOf(later(start, 200));
    expect(held?.by).toBeCloseTo(1.4, 9);
    expect(held?.about.x).toBeCloseTo(AT.x, 9);
    expect(held?.about.y).toBeCloseTo(AT.y, 9);
    // More than half of the way in the first third of the time: it lands hard.
    expect(zoomOf(later(start, 50))?.by).toBeGreaterThan(1.2);
    expect(zoomOf(later(start, 600))?.by).toBeCloseTo(1.4, 9);
    expect(zoomOf(later(start, 1150))).toBeNull();
    expect(later(start, 1150)).toEqual(CAMERA_AT_REST);
  });

  it("pushes in slowly for as long as the finish is on, and lets go when it isn't", () => {
    let state = pushIn(CAMERA_AT_REST, AT);
    // Asked on every step, it is still one move.
    for (let t = 0; t < PUSH.ms / 2; t += STEP) state = pushIn(stepCamera(state, STEP), AT);
    const half = zoomOf(state)?.by ?? 0;
    expect(half).toBeCloseTo(1 + (PUSH.by - 1) / 2, 2);
    expect(zoomOf(later(state, 60_000))?.by).toBeCloseTo(PUSH.by, 9);
    const back = letGo(state);
    expect(zoomOf(back)?.by).toBeCloseTo(half, 9);
    expect(zoomOf(later(back, PUSH.homeMs + STEP))).toBeNull();
  });

  it("turns the push-in to another double when the finish changes, without a jump", () => {
    const first = later(pushIn(CAMERA_AT_REST, AT), 2000);
    const other = { x: 10, y: 160 };
    const turned = pushIn(first, other);
    expect(turned).not.toBe(first);
    expect(pushIn(turned, other)).toBe(turned);
    expect(zoomOf(turned)).toEqual(zoomOf(first));
    const there = zoomOf(later(turned, PUSH.ms));
    expect(there?.about.x).toBeCloseTo(other.x, 9);
    expect(there?.about.y).toBeCloseTo(other.y, 9);
  });

  it("pushes in less where the hand has less room, and not at all from 4:3 on", () => {
    expect(pushBy(16 / 9)).toBe(PUSH.by);
    expect(pushBy(3 / 2)).toBe(PUSH.by);
    expect(pushBy(1.42)).toBeGreaterThan(1.02);
    expect(pushBy(1.42)).toBeLessThan(PUSH.by - 0.02);
    for (const aspect of [4 / 3, 1, 2 / 3]) {
      expect(pushBy(aspect)).toBe(1);
      expect(pushIn(CAMERA_AT_REST, AT, pushBy(aspect))).toEqual(CAMERA_AT_REST);
    }
    // A window made narrower on the way sends the camera home, softly.
    const pushed = later(pushIn(CAMERA_AT_REST, AT), 3000);
    const back = pushIn(pushed, AT, 1);
    expect(zoomOf(back)).toEqual(zoomOf(pushed));
    expect(zoomOf(later(back, PUSH.homeMs + STEP))).toBeNull();
  });

  it("goes from the push-in straight into a punch-in, and isn't pushed out of it", () => {
    const pushed = later(pushIn(CAMERA_AT_REST, AT), 3000);
    const other = { x: -40, y: 90 };
    const punched = punchIn(pushed, other, PUNCH);
    expect(zoomOf(punched)).toEqual(zoomOf(pushed));
    expect(pushIn(punched, AT)).toBe(punched);
    expect(letGo(punched)).toBe(punched);
    expect(zoomOf(later(punched, 200))?.about.x).toBeCloseTo(other.x, 9);
  });

  it("is home in a moment when the player plays on, from a punch-in but not from a push-in", () => {
    const punched = later(punchIn(CAMERA_AT_REST, AT, PUNCH), 300);
    expect(zoomOf(later(skip(punched), SKIP_MS + STEP))).toBeNull();
    // Clicking all the time doesn't hold it up.
    let state = punched;
    for (let t = 0; t < SKIP_MS + STEP; t += STEP) state = stepCamera(skip(state), STEP);
    expect(zoomOf(state)).toBeNull();
    const pushed = later(pushIn(CAMERA_AT_REST, AT), 1000);
    expect(skip(pushed)).toBe(pushed);
    expect(skip(CAMERA_AT_REST)).toBe(CAMERA_AT_REST);
  });

  it("never jumps, whatever follows on what", () => {
    const corners = [
      { x: -800, y: 450 },
      { x: 800, y: -450 },
    ];
    let state = pushIn(CAMERA_AT_REST, AT);
    let last = zoomOf(state);
    let most = 0;
    for (let i = 0; i < 400; i++) {
      if (i === 100) state = punchIn(state, { x: 0, y: 100 }, PUNCH);
      if (i === 120) state = skip(state);
      if (i === 125) state = pushIn(letGo(state), AT);
      if (i === 260) state = letGo(state);
      state = stepCamera(state, STEP);
      const zoom = zoomOf(state);
      for (const corner of corners) {
        const [a, b] = [seen(last, corner), seen(zoom, corner)];
        most = Math.max(most, Math.hypot(a.x - b.x, a.y - b.y));
      }
      last = zoom;
    }
    // The punch itself moves a corner of the picture this far in its first step, and nothing more.
    expect(most).toBeLessThan(130);
    expect(most).toBeGreaterThan(20);
  });

  it("only ever shows a part of the resting picture, never what is beyond its edges", () => {
    let state = pushIn(CAMERA_AT_REST, { x: 0, y: 166 });
    for (let i = 0; i < 300; i++) {
      if (i === 90) state = punchIn(state, { x: 160, y: -50 }, PUNCH);
      state = stepCamera(state, STEP);
      const zoom = zoomOf(state);
      for (const edge of [-895, 895]) {
        expect(Math.abs(seen(zoom, { x: edge, y: 0 }).x)).toBeGreaterThanOrEqual(895 - 1e-9);
      }
      for (const edge of [-504, 504]) {
        expect(Math.abs(seen(zoom, { x: 0, y: edge }).y)).toBeGreaterThanOrEqual(504 - 1e-9);
      }
    }
  });
});
