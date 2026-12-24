import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { apart, VISIONS } from "../testing/colour-vision";

/**
 * The colour-blind safe palette (`palette.css`): for each of the three common kinds of colour blindness, in
 * full, every two colours that tell the player different things are far enough apart. That what is
 * written in them still reads is in `kit.test.ts`, with the kit's own colours.
 */
const read = (file: string): string => readFileSync(new URL(file, import.meta.url), "utf8");
const tokensOf = (css: string): Map<string, string> =>
  new Map(
    [...css.matchAll(/(--kit-[a-z0-9-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [
      m[1] ?? "",
      m[2] ?? "",
    ]),
  );
const PALETTE = read("./palette.css");
const USUAL = tokensOf(read("./kit.css"));
const SWAPS = tokensOf(PALETTE);
const SAFE = new Map([...USUAL, ...SWAPS]);

const hex = (tokens: ReadonlyMap<string, string>, name: string): string => {
  const value = tokens.get(`--kit-${name}`);
  if (value === undefined) throw new Error(`no colour --kit-${name}`);
  return value;
};

/** Every two of `names`. */
const pairs = (...names: string[]): [string, string][] =>
  names.flatMap((a, i) => names.slice(i + 1).map((b): [string, string] => [a, b]));

/** What has to be told apart, and by how much at the least, in CIEDE2000. */
const TOLD_APART: readonly { what: string; pairs: [string, string][]; least: number }[] = [
  { what: "whose turn it is", pairs: [["brass", "rival"]], least: 40 },
  { what: "bad news and good", pairs: [["alarm", "good"]], least: 18 },
  {
    what: "more, less and the same",
    pairs: pairs("brass-light", "alarm", "ink"),
    least: 12,
  },
  {
    what: "a moment for the player, for the rival, a bust and a checkout",
    pairs: pairs("brass", "rival", "alarm", "good"),
    least: 11,
  },
  { what: "the rarities", pairs: pairs("common", "uncommon", "rare", "legendary"), least: 20 },
  {
    what: "the rarities' names on card stock",
    pairs: pairs("common-ink", "uncommon-ink", "rare-ink", "legendary-ink"),
    least: 14,
  },
  { what: "what a style gives and its price", pairs: [["rare-ink", "claret"]], least: 35 },
  { what: "the riskier card and the gentler", pairs: [["claret", "navy"]], least: 25 },
];

describe("the colour-blind safe palette", () => {
  for (const { what, pairs: all, least } of TOLD_APART) {
    it.each(VISIONS)(`tells ${what} apart, seen as %s`, (vision) => {
      for (const [a, b] of all) {
        const distance = apart(vision, hex(SAFE, a), hex(SAFE, b));
        expect(distance, `${a} and ${b}`).toBeGreaterThanOrEqual(least);
      }
    });
  }

  it("is needed: the usual colours fail some of these", () => {
    const closest = (names: [string, string][]): number =>
      Math.min(
        ...names.flatMap(([a, b]) => VISIONS.map((v) => apart(v, hex(USUAL, a), hex(USUAL, b)))),
      );
    expect(closest([["alarm", "good"]])).toBeLessThan(10);
    expect(closest(pairs("common", "uncommon", "rare", "legendary"))).toBeLessThan(5);
  });

  it("writes what a style gives in the blue that is told apart from its price", () => {
    expect(PALETTE).toMatch(
      /\.hud-style-line\[data-tone="good"\] \{\s*color: var\(--kit-rare-ink\)/,
    );
    // The green of the usual look isn't, and the signs before the lines hold in both.
    for (const vision of ["protan", "deutan"] as const) {
      expect(apart(vision, hex(USUAL, "uncommon-ink"), hex(USUAL, "claret"))).toBeLessThan(10);
    }
  });

  it("gives each rarity in the dart case an edge of its own, not only a colour", () => {
    const styles = ["uncommon", "rare", "legendary"].map(
      (rarity) =>
        new RegExp(
          `\\.hud-owned\\[data-rarity="${rarity}"\\] \\{[^}]*border-left-style: (\\w+)`,
        ).exec(PALETTE)?.[1],
    );
    // A common one has the plain line.
    expect(new Set(["solid", ...styles]).size).toBe(4);
    expect(styles).not.toContain(undefined);
  });

  it("only swaps colours of the kit, and only while it is on", () => {
    expect(SWAPS.size).toBeGreaterThan(5);
    for (const token of SWAPS.keys()) expect(USUAL.has(token), token).toBe(true);
    const rules = PALETTE.replace(/\/\*[\s\S]*?\*\//g, "").match(/[^{}]+(?=\{)/g) ?? [];
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule.trim()).toMatch(/^\[data-colours="safe"\] \.hud/);
  });
});
