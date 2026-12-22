import { describe, expect, it } from "vitest";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { MAX_SEED_LENGTH, startRun } from "./run";
import { MAX_ENTERED_SEED_LENGTH, parseSeedInput } from "./seed";

describe("a seed the player types in", () => {
  it("leaves the seed to the game when nothing but spaces is typed", () => {
    expect(parseSeedInput("")).toEqual({ kind: "random" });
    expect(parseSeedInput("   ")).toEqual({ kind: "random" });
  });

  it("trims spaces at either end, and keeps the ones inside", () => {
    expect(parseSeedInput("  pub night  ")).toEqual({ kind: "seed", seed: "pub night" });
    expect(parseSeedInput("42")).toEqual({ kind: "seed", seed: "42" });
  });

  it("takes up to the most characters, counted in code points", () => {
    const longest = "x".repeat(MAX_ENTERED_SEED_LENGTH);
    expect(parseSeedInput(` ${longest} `)).toEqual({ kind: "seed", seed: longest });
    expect(parseSeedInput(`${longest}y`)).toEqual({
      kind: "invalid",
      reason: `A seed is at most ${MAX_ENTERED_SEED_LENGTH} characters.`,
    });
    // Each dart is two UTF-16 units, but one character.
    const darts = "🎯".repeat(MAX_ENTERED_SEED_LENGTH);
    expect(parseSeedInput(darts)).toEqual({ kind: "seed", seed: darts });
    expect(parseSeedInput(`${darts}🎯`).kind).toBe("invalid");
  });

  it("refuses tabs, line breaks and characters that can't be seen inside the seed", () => {
    expect(parseSeedInput("a\tb")).toEqual({
      kind: "invalid",
      reason: "A seed can't hold tabs, line breaks or other characters that can't be seen.",
    });
    expect(parseSeedInput("a\nb").kind).toBe("invalid");
    expect(parseSeedInput("a\u0000b").kind).toBe("invalid");
    // A zero-width space, a zero-width joiner, a byte order mark and a right-to-left override
    // would make one seed look like another.
    for (const unseen of ["\u200b", "\u200d", "\ufeff", "\u202e"]) {
      expect(parseSeedInput(`pub${unseen}night`).kind).toBe("invalid");
    }
    // At either end, trimming takes off a byte order mark, but not a zero-width space.
    expect(parseSeedInput("\u200bpub").kind).toBe("invalid");
    expect(parseSeedInput("\ufeffpub")).toEqual({ kind: "seed", seed: "pub" });
  });

  it("gives only seeds a run takes, with room for the numbered seeds after it", () => {
    for (const text of [
      "x".repeat(MAX_ENTERED_SEED_LENGTH),
      "🎯".repeat(MAX_ENTERED_SEED_LENGTH),
    ]) {
      const input = parseSeedInput(text);
      if (input.kind !== "seed") throw new Error("the seed was refused");
      expect(`${input.seed}-99`.length).toBeLessThanOrEqual(MAX_SEED_LENGTH);
      expect(startRun(input.seed, PLACEHOLDER_LADDER).seed).toBe(input.seed);
    }
  });
});
