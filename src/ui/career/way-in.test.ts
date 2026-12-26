import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onDemand } from "./on-demand";
import { createWayIn } from "./way-in";

/** A way in whose code arrives, or fails to, when the test says so. */
function wayIn() {
  const fetches: { arrive: () => void; fail: () => void }[] = [];
  const code = onDemand(
    () =>
      new Promise<string>((resolve, reject) => {
        fetches.push({ arrive: () => resolve("career"), fail: () => reject(new Error("offline")) });
      }),
  );
  const states: string[] = [];
  const went = { times: 0 };
  const way = createWayIn({
    code,
    go: () => went.times++,
    onChange: (state) => states.push(state),
  });
  /** Has the fetch end, and everybody hear of it. */
  const end = async (n: number, how: "arrive" | "fail"): Promise<void> => {
    fetches[n]?.[how]();
    await new Promise((r) => setTimeout(r));
  };
  return { way, states, went, fetches, end };
}

describe("the way into the career", () => {
  const logged = vi.fn();
  beforeEach(() => {
    logged.mockClear();
    vi.spyOn(console, "error").mockImplementation(logged);
  });
  afterEach(() => vi.restoreAllMocks());

  it("is open at once where the code is there", async () => {
    let went = 0;
    createWayIn({ go: () => went++, onChange() {} }).press();
    expect(went).toBe(1);

    const { way, states, went: ahead, fetches, end } = wayIn();
    way.ahead();
    await end(0, "arrive");
    expect(ahead.times).toBe(0);
    way.press();
    expect(ahead.times).toBe(1);
    expect(states).toEqual([]);
    way.ahead();
    expect(fetches).toHaveLength(1);
  });

  it("waits for what is on its way already, and goes in once however often it is pressed", async () => {
    const { way, states, went, fetches, end } = wayIn();
    way.ahead();
    way.press();
    way.press();
    expect(way.state).toBe("waiting");
    expect(went.times).toBe(0);
    await end(0, "arrive");
    expect(went.times).toBe(1);
    expect(fetches).toHaveLength(1);
    expect(states).toEqual(["waiting", "ready"]);
  });

  it("takes nobody along who has gone on to something else", async () => {
    const { way, went, end } = wayIn();
    way.press();
    expect(way.leave()).toBe(true);
    expect(way.leave()).toBe(false);
    await end(0, "arrive");
    expect(went.times).toBe(0);
    way.press();
    expect(went.times).toBe(1);
  });

  it("goes in once for somebody who left and came back while it loads", async () => {
    const { way, went, end } = wayIn();
    way.press();
    way.leave();
    way.press();
    await end(0, "arrive");
    expect(went.times).toBe(1);
  });

  it("says nothing when it fails ahead of time, and tries again with the press", async () => {
    const { way, states, went, fetches, end } = wayIn();
    way.ahead();
    await end(0, "fail");
    expect(states).toEqual([]);
    expect(logged).not.toHaveBeenCalled();
    way.press();
    expect(fetches).toHaveLength(2);
    await end(1, "arrive");
    expect(went.times).toBe(1);
  });

  it("says so when it fails with somebody waiting, until they try again or leave", async () => {
    const { way, states, went, end } = wayIn();
    way.press();
    await end(0, "fail");
    expect(way.state).toBe("failed");
    expect(logged).toHaveBeenCalledExactlyOnceWith(expect.any(String), new Error("offline"));
    way.press();
    expect(way.state).toBe("waiting");
    await end(1, "fail");
    expect(way.state).toBe("failed");
    expect(way.leave()).toBe(true);
    expect(states).toEqual(["waiting", "failed", "waiting", "failed", "ready"]);

    // Nobody who has left hears of a failure either.
    way.press();
    way.leave();
    await end(2, "fail");
    expect(way.state).toBe("ready");
    expect(logged).toHaveBeenCalledTimes(2);
    way.press();
    await end(3, "arrive");
    expect(went.times).toBe(1);
  });
});
