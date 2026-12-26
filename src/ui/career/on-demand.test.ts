import { describe, expect, it, vi } from "vitest";
import { onDemand } from "./on-demand";

describe("code that is loaded on demand", () => {
  it("is fetched once, however many ask for it", async () => {
    const fetch = vi.fn(async () => "there");
    const code = onDemand(fetch);
    expect(code.now).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(await Promise.all([code.load(), code.load()])).toEqual(["there", "there"]);
    expect(await code.load()).toBe("there");
    expect(code.now).toBe("there");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("is fetched again after a failure, but only when it is asked for", async () => {
    const fetch = vi.fn(async () => "there").mockRejectedValueOnce(new Error("offline"));
    const code = onDemand(fetch);
    const both = await Promise.allSettled([code.load(), code.load()]);
    expect(both.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(code.now).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await code.load()).toBe("there");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
