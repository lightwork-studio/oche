import { describe, expect, it } from "vitest";
import { createPicture } from "./picture";

describe("the picture on the canvas", () => {
  it("has to be drawn once, and again only when what it shows is another", () => {
    const picture = createPicture();
    const state = { darts: 1 };
    expect(picture.needs(0, state, false)).toBe(true);
    expect(picture.needs(0, state, false)).toBe(false);
    expect(picture.needs(1, state, false)).toBe(true);
    expect(picture.needs(1, state, false)).toBe(false);
    // Another state that reads the same is still another.
    expect(picture.needs(1, { darts: 1 }, false)).toBe(true);
    expect(picture.needs(1, state, true)).toBe(true);
  });

  it("has to be drawn again once it was lost", () => {
    const picture = createPicture();
    picture.needs(0);
    picture.lose();
    expect(picture.needs(0)).toBe(true);
    expect(picture.needs(0)).toBe(false);
  });
});
