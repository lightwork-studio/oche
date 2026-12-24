import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findScenario } from "../registry";
import { STORE_PICTURES } from "./pictures";
import { soundtrackOf } from "./soundtrack";
import { TRAILER, TRAILER_CARDS, TRAILER_MS } from "./trailer";

const doc = readFileSync(new URL("../../../docs/store/trailer.md", import.meta.url), "utf8");

describe("the trailer", () => {
  it("is 30 to 45 seconds of shots that exist, and starts with the game itself", () => {
    expect(TRAILER_MS).toBeGreaterThanOrEqual(30_000);
    expect(TRAILER_MS).toBeLessThanOrEqual(45_000);
    expect(new Set(TRAILER.map((s) => s.name)).size).toBe(TRAILER.length);
    for (const { scenario } of TRAILER) expect(findScenario(scenario)).toBeDefined();
    expect(TRAILER[0]?.scenario).not.toBe("store-art");
  });

  it("has a picture for each card, and shows each once", () => {
    const seeds = TRAILER.filter((s) => s.scenario === "store-art").map((s) => s.seed);
    const pictures = STORE_PICTURES.filter((p) => p.use === "trailer").map((p) => p.name);
    expect(seeds).toEqual(pictures);
    for (const { text } of TRAILER_CARDS) expect(doc).toContain(`"${text}"`);
  });

  it("follows the shot list in the docs, to the tenth of a second", () => {
    const rows = [...doc.matchAll(/^\| (\d+) +\| `([a-z-]+)` +\| (\d+\.\d) s +\|/gm)];
    expect(rows.map((m) => [m[1], m[2], m[3]])).toEqual(
      TRAILER.map((s, i) => [String(i + 1), s.name, (s.ms / 1000).toFixed(1)]),
    );
    expect(doc).toContain(`${(TRAILER_MS / 1000).toFixed(1)} seconds`);
  });
});

describe("the trailer's sound", () => {
  it("puts each shot's sounds at the shot's place, in order, and counts the darts of each", () => {
    const events = soundtrackOf([
      {
        fromMs: 0,
        sounds: [
          { name: "thunk", atMs: 900, ring: "treble" },
          { name: "crowd-hush", atMs: 100 },
          { name: "thunk", atMs: 1200, ring: "miss", surface: "metal" },
        ],
      },
      { fromMs: 2000, sounds: [{ name: "thunk", atMs: 500, ring: "double" }] },
    ]);
    expect(events).toEqual([
      { at: 0.1, hush: true },
      { at: 0.9, cue: { name: "thunk", ring: "treble", dart: 0, surface: "wood" } },
      { at: 1.2, cue: { name: "thunk", ring: "miss", dart: 1, surface: "metal" } },
      { at: 2.5, cue: { name: "thunk", ring: "double", dart: 0, surface: "wood" } },
    ]);
  });

  it("makes room in the music for a big moment, and has the crowd react as it did", () => {
    const events = soundtrackOf([
      {
        fromMs: 1000,
        sounds: [
          { name: "checkout", atMs: 0 },
          { name: "crowd", atMs: 0, reaction: "groan" },
        ],
      },
    ]);
    expect(events).toEqual([
      { at: 1, cue: { name: "checkout" } },
      { at: 1, duck: expect.objectContaining({ to: expect.any(Number) }) },
      { at: 1, react: { kind: "groan", size: expect.any(Number) } },
    ]);
  });
});
