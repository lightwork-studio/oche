import { describe, expect, it } from "vitest";
import {
  DRAW_BACK_MM,
  FOLLOW_THROUGH_MM,
  HAND_MS,
  HAND_START,
  type HandCue,
  type HandState,
  handPose,
  stepHand,
} from "./hand-motion";

const STEP = 1000 / 60;
/** Dropped this far, the hand is off screen in every window (`hand-view.test.ts`). */
const OUT_OF_VIEW = 0.8;
const AIMING: HandCue = { yours: true, phase: "aiming", released: false, more: true };
const RELEASE: HandCue = { yours: true, phase: "flight", released: true, more: true };
const FLIGHT: HandCue = { ...RELEASE, released: false };
const THEIRS: HandCue = { ...AIMING, yours: false };

function run(state: HandState, cue: HandCue, ms: number): HandState {
  let next = state;
  for (let t = 0; t < ms - 1e-6; t += STEP) next = stepHand(next, cue, STEP);
  return next;
}

const ready = run(HAND_START, AIMING, 1000);

describe("the player's hand", () => {
  it("starts out of view, brings a dart up, holds it still, then draws it back a little", () => {
    expect(handPose(HAND_START)).toMatchObject({ retreat: 1, holding: false });
    const up = run(HAND_START, AIMING, HAND_MS.raise + 3 * STEP);
    expect(handPose(up)).toMatchObject({ retreat: 0, back: 0, holding: true });
    expect(handPose(ready).back).toBeCloseTo(DRAW_BACK_MM, 9);
    expect(handPose(ready)).toMatchObject({ retreat: 0, holding: true });
  });

  it("opens on the step the dart leaves, then follows through past the release point", () => {
    const released = stepHand(ready, RELEASE, STEP);
    // It starts from where it was: nothing jumps, but the dart is gone.
    expect(handPose(released)).toEqual({ ...handPose(ready), holding: false });
    const through = run(released, FLIGHT, HAND_MS.snap + STEP);
    expect(handPose(through).back).toBeCloseTo(-FOLLOW_THROUGH_MM, 9);
    expect(handPose(through).flick).toBeGreaterThan(0.3);
  });

  it("drops out of view for the next dart and is back with it soon after the dart lands", () => {
    let state = stepHand(ready, RELEASE, STEP);
    let gone = false;
    for (let t = 0; t < 260; t += STEP) {
      state = stepHand(state, FLIGHT, STEP);
      const pose = handPose(state);
      // It never comes back with a dart without having left the view.
      if (pose.retreat > OUT_OF_VIEW) gone = true;
      if (pose.holding) expect(gone).toBe(true);
    }
    expect(gone).toBe(true);
    state = run(state, AIMING, 170);
    expect(handPose(state).holding).toBe(true);
    expect(handPose(state).retreat).toBeLessThan(0.05);
  });

  it("throws at once when the player clicks while it is still fetching a dart", () => {
    const fetching = run(stepHand(ready, RELEASE, STEP), FLIGHT, 260);
    expect(handPose(fetching).retreat).toBeGreaterThan(0.2);
    const released = stepHand(fetching, RELEASE, STEP);
    expect(released.clip).toBe("throw");
    expect(handPose(released).holding).toBe(false);
    expect(handPose(run(released, FLIGHT, HAND_MS.snap + STEP)).retreat).toBeCloseTo(0, 9);
  });

  it("leaves after the visit's last dart, and stays away for the opponent's visit", () => {
    const last = { ...FLIGHT, more: false };
    const after = run(stepHand(ready, { ...RELEASE, more: false }, STEP), last, 400);
    expect(handPose(after)).toMatchObject({ retreat: 1, holding: false });
    expect(handPose(run(after, THEIRS, 5000)).retreat).toBe(1);
    // A pause menu or a lost turn takes a hand with a dart away too, and it comes back from there.
    const leaving = run(ready, THEIRS, 50);
    const part = handPose(leaving).retreat;
    expect(part).toBeGreaterThan(0);
    expect(handPose(stepHand(leaving, AIMING, STEP)).retreat).toBeGreaterThan(0);
    expect(handPose(run(leaving, AIMING, 400)).retreat).toBeCloseTo(0, 9);
  });

  it("never jumps from one step to the next while it is in view", () => {
    let state = HAND_START;
    let before = handPose(state);
    const script: [HandCue, number][] = [
      [AIMING, 900],
      [RELEASE, STEP],
      [FLIGHT, 250],
      [AIMING, 60],
      [RELEASE, STEP],
      [FLIGHT, 250],
      [THEIRS, 60],
      [AIMING, 600],
    ];
    for (const [cue, ms] of script) {
      for (let t = 0; t < ms - 1e-6; t += STEP) {
        state = stepHand(state, cue, STEP);
        const pose = handPose(state);
        const hidden = pose.retreat > OUT_OF_VIEW && before.retreat > OUT_OF_VIEW;
        if (!hidden) {
          expect(Math.abs(pose.retreat - before.retreat)).toBeLessThan(0.7);
          expect(Math.abs(pose.flick - before.flick)).toBeLessThan(0.5);
        }
        before = pose;
      }
    }
  });

  it("with reduced motion only opens and closes, in place, or is gone", () => {
    let state = HAND_START;
    const seen = new Set<string>();
    const script: [HandCue, number][] = [
      [AIMING, 900],
      [RELEASE, STEP],
      [FLIGHT, 250],
      [AIMING, 400],
      [THEIRS, 300],
    ];
    for (const [cue, ms] of script) {
      for (let t = 0; t < ms - 1e-6; t += STEP) {
        state = stepHand(state, cue, STEP);
        const pose = handPose(state, true);
        expect(pose).toMatchObject({ back: 0, flick: 0 });
        seen.add(`${pose.retreat} ${pose.holding}`);
      }
    }
    expect([...seen].sort()).toEqual(["0 false", "0 true", "1 false"]);
  });
});
