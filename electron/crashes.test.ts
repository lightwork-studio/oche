import { describe, expect, it } from "vitest";
import { createCrashes, FORGET_CRASH_MS } from "./crashes";

describe("a page that crashes", () => {
  it("starts over once, and again only when the game ran well for a while in between", () => {
    let time = 1_000;
    const mayStartOver = createCrashes(() => time);
    expect(mayStartOver()).toBe(true);
    time += FORGET_CRASH_MS;
    expect(mayStartOver()).toBe(true);
    time += FORGET_CRASH_MS;
    expect(mayStartOver()).toBe(true);
    time += FORGET_CRASH_MS - 1;
    expect(mayStartOver()).toBe(false);
  });

  it("ends the game with two crashes right after each other", () => {
    const mayStartOver = createCrashes(() => 0);
    expect([mayStartOver(), mayStartOver()]).toEqual([true, false]);
  });
});
