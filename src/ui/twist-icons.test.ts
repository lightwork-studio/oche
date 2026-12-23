import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { hasTwistIcon } from "./twist-icons";

describe("the twist icons", () => {
  it("has one of its own for every twist of the game, and none for a twist it doesn't have", () => {
    const twists = GAME_CONTENT.ofKind("twist").map((d) => d.id);
    expect(twists).toHaveLength(10);
    expect(twists.filter((id) => !hasTwistIcon(id))).toEqual([]);
    expect(hasTwistIcon("no-such-twist")).toBe(false);
    expect(hasTwistIcon("toString")).toBe(false);
  });

  it("draws them all apart", () => {
    const source = readFileSync(new URL("./twist-icons.ts", import.meta.url), "utf8");
    const icons = [...source.matchAll(/^ {2}"[a-z-]+": \[\n([\s\S]*?)^ {2}\],/gm)].map((m) => m[1]);
    expect(icons).toHaveLength(10);
    expect(new Set(icons).size).toBe(10);
  });
});
