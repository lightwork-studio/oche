import { describe, expect, it } from "vitest";
import {
  type Attributes,
  attributesOf,
  evenAttributes,
  STARTING_ATTRIBUTES,
} from "../../core/career/player/attributes";
import { FRESH, type Shape } from "../../core/career/player/hand";
import { DRILLS, type DrillKind } from "../../core/career/types";
import { playDrillWith } from "./drilling";

/** The drills' goals against test players with hands that are good at one thing and bad at another. */
const uneven = (rest: number, change: Partial<Attributes>): Attributes =>
  attributesOf((a) => change[a] ?? rest);

const HANDS: readonly (readonly [string, Attributes, Partial<Shape>?])[] = [
  ["the first one", STARTING_ATTRIBUTES],
  ["short of breath", uneven(85, { breath: 45 })],
  ["with nothing but breath", uneven(25, { breath: 60 })],
  ["shaky", uneven(80, { steadiness: 30 })],
  ["with nothing but steadiness", uneven(30, { steadiness: 80 })],
  ["that can't finish", uneven(75, { finishing: 20, nerve: 20 })],
  ["worn out", evenAttributes(60), { freshness: 10 }],
];

/** How well a player of `skill` does on average, from 0 for as good as by itself to 1. */
function qualityWith(
  kind: DrillKind,
  skill: number,
  [, attributes, shape]: (typeof HANDS)[number],
) {
  const TIMES = 6;
  const partner = { name: "Partner", profile: { average: 60, checkoutRate: 0.2 }, nerve: 50 };
  let sum = 0;
  for (let i = 0; i < TIMES; i++) {
    sum += playDrillWith(skill, {
      kind,
      seed: `uneven-${i}`,
      attributes,
      shape: { ...FRESH, difficulty: "semi-pro", ...shape },
      ...(kind === "practice-match" ? { partner } : {}),
    }).quality;
  }
  return sum / TIMES;
}

describe("the goals, for hands of every kind", () => {
  it.each(DRILLS)(
    "%s: are far for somebody weak, and in reach for somebody good",
    (kind) => {
      for (const hand of HANDS) {
        expect(qualityWith(kind, 1, hand), `skill 1, ${hand[0]}`).toBeLessThan(0.45);
        expect(qualityWith(kind, 5, hand), `skill 5, ${hand[0]}`).toBeGreaterThan(0.45);
      }
    },
    120_000,
  );
});
