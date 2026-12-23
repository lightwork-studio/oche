import { describe, expect, it } from "vitest";
import { type History, includes, MAX_SESSIONS, readHistory, union } from "./history";

/** A history from `a1 b2`: the uploads up to a's first and b's second. */
const history = (text: string): History =>
  text
    .split(" ")
    .filter((part) => part !== "")
    .map((part) => ({ session: part[0] ?? "", n: Number(part.slice(1)) }));

describe("histories", () => {
  it("knows the uploads a copy goes on from", () => {
    expect(includes(history("a3 b1"), { session: "a", n: 2 })).toBe(true);
    expect(includes(history("a3 b1"), { session: "b", n: 2 })).toBe(false);
    expect(includes(history("a3"), { session: "c", n: 1 })).toBe(false);
    expect(includes(history("a3"), undefined)).toBe(false);
  });

  it("puts two together, with the new upload last", () => {
    expect(union(history("a3 b1"), history("b2 c1"))).toEqual(history("a3 b2 c1"));
    expect(union(history("a3 b1"), history("a1"), { session: "a", n: 4 })).toEqual(
      history("b1 a4"),
    );
    const long = Array.from({ length: MAX_SESSIONS }, (_, i) => ({ session: `s${i}`, n: 1 }));
    const next = union(long, [], { session: "new", n: 1 });
    expect(next).toHaveLength(MAX_SESSIONS);
    expect(next.at(-1)).toEqual({ session: "new", n: 1 });
  });

  it("refuses a damaged one", () => {
    expect(readHistory(history("a1 b2"), "h")).toEqual(history("a1 b2"));
    for (const bad of [
      null,
      [{ session: "a" }],
      history("a0"),
      history("a1.5"),
      history("a1 a2"),
    ]) {
      expect(() => readHistory(bad, "h")).toThrow();
    }
  });
});
