import { describe, expect, it } from "vitest";
import { createFrameLog, LOOK_BACK_MS } from "./frame-meter";

describe("the frame log", () => {
  it("has nothing to say before there are two frames", () => {
    const log = createFrameLog();
    expect(log.times()).toBeNull();
    log.add(100, 1);
    expect(log.times()).toBeNull();
  });

  it("tells an even 50 frames a second from the same with one long frame in it", () => {
    const even = createFrameLog();
    for (let i = 0; i <= 50; i++) even.add(i * 20, 2);
    expect(even.times()).toEqual({ fps: 50, mean: 20, longest: 20, work: 2 });

    const stutter = createFrameLog();
    for (let i = 0; i <= 45; i++) stutter.add(i * 20, 2);
    stutter.add(1000, 11.2);
    expect(stutter.times()).toEqual({
      fps: 46,
      mean: 1000 / 46,
      longest: 100,
      work: expect.closeTo((46 * 2 + 11.2) / 47, 9),
    });
  });

  it("forgets what is longer ago than it looks back", () => {
    const log = createFrameLog();
    log.add(0, 50);
    log.add(900, 50);
    for (let at = 1000; at <= 1000 + LOOK_BACK_MS; at += 10) log.add(at, 1);
    expect(log.times()).toEqual({ fps: 100, mean: 10, longest: 10, work: 1 });
  });
});
