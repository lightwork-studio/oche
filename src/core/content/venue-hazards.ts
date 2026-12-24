import { scaleRing } from "../board/geometry";
import { type EffectState, PRIORITY } from "../effects/effect";
import type { OcheConditions } from "../play/conditions";
import { type HazardState, steppedHazard } from "./hazard-build-up";
import type { ContentDef, EffectFactory, NumberSpec } from "./schema";

/**
 * The venues' own hazards, each at home in one room (`ladder.ts`): the jukebox and the smoke of the
 * Back Room, the swell of the Harbour Bar, the ice and the thin air of the Ski Lodge, and the
 * spotlight of the League Final.
 *
 * All of them trouble the rival too. The ice is on the board both throw at, and the rival has to
 * hit the same swinging board as the player. What the AI has no part for (it has no lungs, and no
 * eyes to get smoke in) reaches it as a wider scatter, `rivalPerLevel` more at each level.
 */

/** How much wider the rival's darts scatter for each level, as a share. */
const RIVAL = {
  rivalPerLevel: { min: 0, max: 0.2 },
} as const satisfies Record<string, NumberSpec>;

const widerRival = (
  c: OcheConditions,
  level: number,
  n: Readonly<Record<keyof typeof RIVAL, number>>,
): OcheConditions => ({ ...c, rivalScatter: c.rivalScatter + level * n.rivalPerLevel });

/**
 * Jukebox: the player's hand sways in time with the record, and the record changes with every visit
 * of theirs: a quick one, on which the sway runs `quick` faster at each level, then a slow one, on
 * which it runs `slow` slower and swings `swing` wider. The tempo holds for the whole visit, so
 * the hand never jumps while the reticle is on show.
 */
export const jukebox = steppedHazard({
  type: "jukebox",
  priority: PRIORITY.scale,
  numbers: {
    quick: { min: 0, max: 0.5 },
    slow: { min: 0, max: 0.15 },
    swing: { min: 0, max: 0.5 },
    ...RIVAL,
  },
  onRival: widerRival,
  modifySway: (p, level, n, visits) => {
    const { amplitudeMm, frequencyHz } = p.sway;
    return {
      ...p,
      sway:
        tempoAfter(visits) === "quick"
          ? { amplitudeMm, frequencyHz: frequencyHz * (1 + level * n.quick) }
          : {
              amplitudeMm: amplitudeMm * (1 + level * n.swing),
              frequencyHz: frequencyHz * (1 - level * n.slow),
            },
    };
  },
});

/** The record the jukebox plays: which of its two tempos, and how far the hazard has built up. */
export interface JukeboxTune {
  readonly tempo: "quick" | "slow";
  readonly level: number;
}

function tempoAfter(visits: number): JukeboxTune["tempo"] {
  return visits % 2 === 0 ? "quick" : "slow";
}

/** What the jukebox with this state slot plays, or null for one that isn't there or hasn't started. */
export function jukeboxTune(state: EffectState | undefined): JukeboxTune | null {
  if (typeof state !== "object" || state === null || !("level" in state)) return null;
  const { visits, level } = state as HazardState;
  return level > 0 ? { tempo: tempoAfter(visits), level } : null;
}

/** Smoke bank: the smoke that drifts over the board is `smokePerLevel` thicker at each level. */
export const smokeBank = steppedHazard({
  type: "smoke-bank",
  priority: PRIORITY.add,
  numbers: { smokePerLevel: { min: 0, max: 1 }, ...RIVAL },
  onRival: widerRival,
  modifyConditions: (c, level, n) => ({
    ...c,
    smoke: Math.min(1, c.smoke + level * n.smokePerLevel),
  }),
});

/** Heavy swell: the board swings `mmPerLevel` further to either side at each level. */
export const heavySwell = steppedHazard({
  type: "heavy-swell",
  priority: PRIORITY.add,
  numbers: { mmPerLevel: { min: 0, max: 12 }, ...RIVAL },
  onRival: widerRival,
  modifyConditions: (c, level, n) => ({ ...c, swellMm: c.swellMm + level * n.mmPerLevel }),
});

/**
 * Iced rings: the treble and the double narrow by `factor` at each level, as ice creeps over them
 * from both edges. A factor scale never reaches 0, so they never freeze over.
 */
export const icedRings = steppedHazard({
  type: "iced-rings",
  priority: PRIORITY.scale,
  numbers: { factor: { min: 0.6, max: 1 } },
  modifyBoard: (m, level, n) => {
    const scale = n.factor ** level;
    return scaleRing(scaleRing(m, "treble", scale), "double", scale);
  },
  // The ice on show is what the board of the one who throws has lost.
  modifyConditions: (c, level, n) => ({ ...c, ice: 1 - (1 - c.ice) * n.factor ** level }),
  onRival: (c, level, n) => ({ ...c, rivalIce: 1 - (1 - c.rivalIce) * n.factor ** level }),
});

/** Thin air: the breath the player has for a visit lasts `factor` as long at each level. */
export const thinAir = steppedHazard({
  type: "thin-air",
  priority: PRIORITY.scale,
  numbers: { factor: { min: 0.3, max: 1 }, ...RIVAL },
  onRival: widerRival,
  modifySway: (p, level, n) => ({
    ...p,
    breathe: { ...p.breathe, budgetMs: p.breathe.budgetMs * n.factor ** level },
  }),
});

/** Spotlight: outside the pool of light the board is `darkPerLevel` darker at each level. */
export const spotlight = steppedHazard({
  type: "spotlight",
  priority: PRIORITY.add,
  numbers: { darkPerLevel: { min: 0, max: 1 }, ...RIVAL },
  onRival: widerRival,
  modifyConditions: (c, level, n) => ({
    ...c,
    dark: Math.min(1, c.dark + level * n.darkPerLevel),
  }),
});

export const VENUE_HAZARD_FACTORIES: readonly EffectFactory[] = Object.freeze([
  jukebox,
  smokeBank,
  heavySwell,
  icedRings,
  thinAir,
  spotlight,
]);

/** The venues' own hazards. Names and copy are our own. */
export const VENUE_HAZARD_CONTENT: readonly ContentDef[] = Object.freeze([
  {
    id: "jukebox",
    kind: "hazard",
    name: "Jukebox",
    description:
      "Every hand in here keeps time with the record. Yours sways fast one visit, slow and wide the next.",
    rarity: "common",
    tags: ["aim", "music"],
    effect: {
      type: "jukebox",
      numbers: {
        cap: 3,
        visitsPerLevel: 2,
        quick: 0.25,
        slow: 0.08,
        swing: 0.18,
        rivalPerLevel: 0.01,
      },
    },
  },
  {
    id: "smoke-bank",
    kind: "hazard",
    name: "Smoke Break",
    description:
      "Someone lit up by the door. Smoke drifts over the board for you both, thicker as the leg goes on.",
    rarity: "common",
    tags: ["sight"],
    effect: {
      type: "smoke-bank",
      numbers: { cap: 3, visitsPerLevel: 2, smokePerLevel: 0.4, rivalPerLevel: 0.05 },
    },
  },
  {
    id: "heavy-swell",
    kind: "hazard",
    name: "Heavy Swell",
    description:
      "The sea is under the floorboards. The board swings with the waves, further as the leg goes on.",
    rarity: "uncommon",
    tags: ["board", "motion"],
    effect: {
      type: "heavy-swell",
      numbers: { cap: 3, visitsPerLevel: 2, mmPerLevel: 10, rivalPerLevel: 0.01 },
    },
  },
  {
    id: "iced-rings",
    kind: "hazard",
    name: "Black Ice",
    description:
      "Ice creeps over the trebles and doubles. There is less of them to hit as the leg goes on.",
    rarity: "uncommon",
    tags: ["board"],
    effect: { type: "iced-rings", numbers: { cap: 3, visitsPerLevel: 2, factor: 0.91 } },
  },
  {
    id: "thin-air",
    kind: "hazard",
    name: "Thin Air",
    description:
      "It is a long way up. Your held breath lasts less and less, and your rival tires with you.",
    rarity: "common",
    tags: ["breath"],
    effect: {
      type: "thin-air",
      numbers: { cap: 3, visitsPerLevel: 2, factor: 0.82, rivalPerLevel: 0.025 },
    },
  },
  {
    id: "spotlight",
    kind: "hazard",
    name: "Spotlight",
    description:
      "House lights down. One spotlight wanders over the board, and the rest gets darker for you both.",
    rarity: "uncommon",
    tags: ["lights", "sight"],
    effect: {
      type: "spotlight",
      numbers: { cap: 3, visitsPerLevel: 2, darkPerLevel: 0.3, rivalPerLevel: 0.04 },
    },
  },
]);
