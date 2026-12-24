import { describe, expect, it } from "vitest";
import { createFirstTimes, type FirstTime, HINT_MS } from "./first-times";

function setUp(before: readonly FirstTime[] = []) {
  const known = new Set<FirstTime>(before);
  const marked: FirstTime[] = [];
  const times = createFirstTimes({
    seen: (what) => known.has(what),
    mark(what) {
      known.add(what);
      marked.push(what);
    },
  });
  const step = (
    at: { hazard?: boolean; bust?: boolean; taken?: boolean; on?: boolean } = {},
    dtMs = 10,
  ): FirstTime | null => {
    times.step(dtMs, {
      hazard: at.hazard ?? false,
      bust: at.bust ?? false,
      taken: () => at.taken ?? false,
      on: () => at.on ?? true,
    });
    return times.hint;
  };
  const wait = (shop: boolean, on = true): FirstTime | null => {
    times.wait({ shop: () => shop, on: () => on });
    return times.hint;
  };
  return { times, marked, step, wait };
}

describe("the hints of the first runs", () => {
  it("say what a hazard is once, for a while", () => {
    const { step, marked } = setUp();
    expect(step()).toBeNull();
    expect(step({ hazard: true })).toBe("hazard");
    expect(marked).toEqual(["hazard"]);
    expect(step({ hazard: true }, HINT_MS - 1)).toBe("hazard");
    expect(step({ hazard: true }, 1)).toBeNull();
    expect(step({ hazard: true })).toBeNull();
    expect(marked).toEqual(["hazard"]);
  });

  it("say what a bust is at the first, and the hazard's waits for it", () => {
    const { step, marked } = setUp();
    expect(step({ hazard: true, bust: true })).toBe("bust");
    step({ hazard: true }, HINT_MS);
    expect(step({ hazard: true })).toBe("hazard");
    expect(marked).toEqual(["bust", "hazard"]);
  });

  it("wait for their place beside the board, and lose no time while they do", () => {
    const { step, marked } = setUp();
    expect(step({ bust: true, taken: true })).toBeNull();
    expect(marked).toEqual([]);
    expect(step({ taken: true })).toBeNull();
    expect(step()).toBe("bust");
    expect(step({ taken: true }, HINT_MS * 2)).toBe("bust");
    expect(step({}, HINT_MS)).toBeNull();
  });

  it("explain the shop through the first visit to it", () => {
    const { wait, step, marked } = setUp();
    expect(wait(false)).toBeNull();
    expect(wait(true)).toBe("shop");
    expect(wait(true)).toBe("shop");
    expect(step()).toBeNull();
    expect(wait(true)).toBeNull();
    expect(marked).toEqual(["shop"]);
  });

  it("leave the shop's hint behind at the next screen, and a leg's at the shop", () => {
    const { wait, step } = setUp();
    wait(true);
    expect(wait(false)).toBeNull();
    expect(step({ bust: true })).toBe("bust");
    expect(wait(false)).toBeNull();
  });

  it("stay quiet in a run without hints, and keep for the next one with them", () => {
    const { step, wait, marked } = setUp();
    expect(step({ bust: true, on: false })).toBeNull();
    expect(step({ hazard: true, on: false })).toBeNull();
    expect(wait(true, false)).toBeNull();
    expect(marked).toEqual([]);
    expect(step({ bust: true })).toBe("bust");
  });

  it("say nothing they have said before", () => {
    const { step, wait } = setUp(["shop", "hazard", "bust"]);
    expect(step({ hazard: true, bust: true })).toBeNull();
    expect(wait(true)).toBeNull();
  });

  it("don't carry over into the next leg", () => {
    const { step, wait, marked } = setUp(["shop"]);
    expect(step({ bust: true, taken: true })).toBeNull();
    expect(wait(false)).toBeNull();
    expect(step()).toBeNull();
    expect(marked).toEqual([]);
  });

  it("are gone with the run", () => {
    const { times, step } = setUp();
    step({ bust: true });
    times.clear();
    expect(times.hint).toBeNull();
  });
});
