import { describe, expect, it } from "vitest";
import { recent } from "./recent";

describe("a map of what was asked for last", () => {
  it("makes a value once, and lets go of the one that wasn't asked for the longest", () => {
    const kept = new Map<string, string | null>();
    const made: string[] = [];
    const ask = (key: string) =>
      recent(kept, key, 2, () => {
        made.push(key);
        return key === "nothing" ? null : key.toUpperCase();
      });
    expect(ask("a")).toBe("A");
    expect(ask("nothing")).toBeNull();
    expect(ask("nothing")).toBeNull();
    expect(ask("a")).toBe("A");
    expect(made).toEqual(["a", "nothing"]);
    ask("b");
    expect([...kept.keys()]).toEqual(["a", "b"]);
    ask("a");
    expect(made).toEqual(["a", "nothing", "b"]);
  });
});
