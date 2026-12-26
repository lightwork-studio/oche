import { describe, expect, it } from "vitest";
import { RELOAD_ADVICE_MS, watchPicture } from "./lost-picture";

describe("the picture", () => {
  it("is gone until the graphics card gives it back, and then still gone after a while", () => {
    const events = new EventTarget();
    let time = 5_000;
    const picture = watchPicture(events, true, () => time);
    const fire = (type: string): boolean => events.dispatchEvent(new Event(type));
    expect(picture.lost()).toBeNull();
    fire("webglcontextlost");
    expect(picture.lost()).toBe("gone");
    time += RELOAD_ADVICE_MS - 1;
    // Lost once more before it came back, it has been gone all the time.
    fire("webglcontextlost");
    expect(picture.lost()).toBe("gone");
    time += 1;
    expect(picture.lost()).toBe("still-gone");
    fire("webglcontextrestored");
    expect(picture.lost()).toBeNull();
    fire("webglcontextlost");
    expect(picture.lost()).toBe("gone");
    fire("webglcontextrestored");
    picture.dispose();
    fire("webglcontextlost");
    expect(picture.lost()).toBeNull();
  });

  it("never asks for a reload where the player has none", () => {
    const events = new EventTarget();
    let time = 0;
    const picture = watchPicture(events, false, () => time);
    events.dispatchEvent(new Event("webglcontextlost"));
    time += 10 * RELOAD_ADVICE_MS;
    expect(picture.lost()).toBe("gone");
  });
});
