import { describe, expect, it } from "vitest";
import {
  type History,
  includes,
  isWhereTheyParted,
  MAX_SESSIONS,
  readHistory,
  union,
} from "./history";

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

  it("finds where two copies parted", () => {
    const [ours, theirs] = [history("a1 b2 a2"), history("a1 b2 c1")];
    const real = [union(history("a1 b2"), [], { session: "d", n: 1 }), history("a1 b2 c1 d1")];
    expect(isWhereTheyParted(history("a1 b2"), history("a1 b2 d1"), theirs)).toBe(true);
    // Too early: they share b's uploads too.
    expect(isWhereTheyParted(history("a1"), history("a1 b2 d1"), theirs)).toBe(false);
    // One of the two doesn't go on from it.
    expect(isWhereTheyParted(history("a1 b2 c1"), history("a1 b2 d1"), theirs)).toBe(false);
    expect(isWhereTheyParted([], ours, theirs)).toBe(false);
    expect(isWhereTheyParted(history("a1 b2 d1"), real[0] ?? [], real[1] ?? [])).toBe(true);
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
