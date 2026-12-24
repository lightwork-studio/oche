import { afterEach, describe, expect, it, vi } from "vitest";
import { startRealtimeLoop } from "../render/loop";
import { createPicture } from "../render/picture";
import type { SceneView } from "../render/view";
import { createFrameLog, LOOK_BACK_MS, meterText } from "./frame-meter";

/**
 * Plays `ms` of the real loop on a display of `hz`, with a scene that draws only after a step, like
 * the game, and gives what the read-out makes of it. Each picture takes the game 3 ms.
 */
function play(hz: number, ms: number, missed: (turn: number) => boolean = () => false) {
  const display: { next?: (now: number) => void } = {};
  vi.stubGlobal("requestAnimationFrame", (fn: (now: number) => void) => {
    display.next = fn;
    return 1;
  });
  let clock = 0;
  vi.stubGlobal("performance", { now: () => clock });
  const picture = createPicture();
  let steps = 0;
  let drawn = 0;
  const view: SceneView = {
    update: () => steps++,
    render(again = false) {
      if (!picture.needs(steps) && !again) return false;
      drawn++;
      clock += 3;
      return true;
    },
    resize() {},
    dispose() {},
  };
  const log = createFrameLog();
  startRealtimeLoop(view, null, log);
  for (let turn = 0; (turn * 1000) / hz <= ms; turn++) {
    if (!missed(turn)) display.next?.((turn * 1000) / hz);
  }
  return { times: log.times(), drawn };
}

describe("the frame log, behind the real loop", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads 60 on a 144 Hz display, not 144, and its work isn't averaged down", () => {
    const { times, drawn } = play(144, 4000);
    expect(drawn).toBeLessThan(245);
    expect(times?.fps).toBeCloseTo(60, 0);
    expect(times?.asked).toBeCloseTo(144, 0);
    expect(times?.work).toBeCloseTo(3, 9);
    // A new picture comes with every second or third turn of the display.
    expect(times?.longest).toBeCloseTo(3000 / 144, 6);
  });

  it("reads 60 on a 60 Hz display", () => {
    const { times } = play(60, 4000);
    expect(times?.fps).toBeCloseTo(60, 0);
    expect(times?.asked).toBeCloseTo(60, 0);
    expect(times?.longest).toBeLessThan(34);
  });

  it("reads below 60 on a 144 Hz display when the PC manages only every third turn", () => {
    const { times } = play(144, 4000, (turn) => turn % 3 !== 0);
    expect(times?.fps).toBeCloseTo(48, 0);
  });
});

describe("the frame log", () => {
  it("has nothing to say before two pictures were drawn", () => {
    const log = createFrameLog();
    expect(log.times()).toBeNull();
    log.frame(100, 1, true);
    log.frame(120, 1, false);
    expect(log.times()).toBeNull();
  });

  it("shows one long frame among even ones", () => {
    const log = createFrameLog();
    for (let i = 0; i <= 45; i++) log.frame(i * 20, 2, true);
    log.frame(1000, 11.2, true);
    expect(log.times()).toEqual({
      fps: 46,
      mean: 1000 / 46,
      longest: 100,
      work: expect.closeTo((46 * 2 + 11.2) / 47, 9),
      asked: 46,
    });
  });

  it("forgets what is longer ago than it looks back", () => {
    const log = createFrameLog();
    log.frame(0, 50, true);
    log.frame(900, 50, true);
    for (let at = 1000; at <= 1000 + LOOK_BACK_MS; at += 10) log.frame(at, 1, true);
    expect(log.times()).toEqual({ fps: 100, mean: 10, longest: 10, work: 1, asked: 100 });
    // A pause: the loop goes on and nothing is drawn.
    for (let at = 7000; at <= 12_100; at += 10) log.frame(at, 0.1, false);
    expect(log.times()).toBeNull();
  });
});

describe("the read-out", () => {
  it("says what full speed is, and leaves out what it can't know", () => {
    const times = { fps: 59.8, mean: 16.7, longest: 20.83, work: 1.74, asked: 143.9 };
    expect(meterText(times, { width: 1920, height: 1080 }, 912.4)).toBe(
      [
        "60 fps, 60 is full speed · asked for 144 a second",
        "16.7 ms a picture, longest 20.8 ms · 1.7 ms of work each",
        "1920 × 1080 pixels · first picture after 0.91 s",
      ].join("\n"),
    );
    // Without VSync the same picture is drawn over and over, so 60 is no measure.
    const free = { fps: 583.2, mean: 1.71, longest: 4.12, work: 0.9, asked: 583.2 };
    expect(meterText(free, { width: 1920, height: 1080 }, 912.4, false).split("\n")[0]).toBe(
      "583 fps, VSync off · asked for 583 a second",
    );
    expect(meterText(null, null, null)).toBe(
      "No new pictures\n0 × 0 pixels · first picture after –",
    );
  });
});
