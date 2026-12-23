import { GAME_CONTENT } from "../core/content/game";
import { maxLevel } from "../core/content/schema";
import { PLAIN_GEAR } from "../core/content/styles";
import { UPGRADE_CONTENT } from "../core/content/upgrades";
import { createRng } from "../core/rng";
import { type Probe, playProbe } from "./probes";
import type { LegLog } from "./run";

/**
 * Stress: legs with random sets of upgrades, to find a combination that crashes play, never ends or
 * runs away with the score or the gold. The bot buys sensible sets, so the odd ones hardly ever
 * come up in its runs.
 */
export interface StressLeg {
  readonly seed: string;
  readonly skill: number;
  readonly upgrades: readonly string[];
  readonly levels: Readonly<Record<string, number>>;
  readonly log: LegLog;
}

/** The ladder's legs the sets are played on: one at each venue. */
const LEGS = [1, 4, 7] as const;

/**
 * Plays `count` legs, each with a full case of random upgrades at random levels, by a bot of skill
 * `skills` in turn. The same `seed` gives the same sets and legs. Throws if a leg breaks or doesn't
 * end, naming the set.
 */
export function stressLegs(count: number, seed: string, skills: readonly number[]): StressLeg[] {
  return Array.from({ length: count }, (_, i) => {
    const legSeed = `${seed}/stress/${i}`;
    const rng = createRng(legSeed);
    const pool = UPGRADE_CONTENT.map((d) => d.id);
    const upgrades = Array.from({ length: PLAIN_GEAR.slots }, () => {
      const [id] = pool.splice(Math.floor(rng.next() * pool.length), 1);
      return id ?? "";
    });
    const levels: Record<string, number> = {};
    for (const id of upgrades) {
      const level = 1 + Math.floor(rng.next() * maxLevel(GAME_CONTENT.get(id)));
      if (level > 1) levels[id] = level;
    }
    const skill = skills[i % skills.length] ?? 3;
    const probe: Probe = {
      id: "stress",
      question: "",
      leg: LEGS[i % LEGS.length] ?? 1,
      gold: 100,
      variants: [],
      compare: [],
    };
    try {
      const log = playProbe(probe, { id: "stress", upgrades, levels }, legSeed, skill);
      return { seed: legSeed, skill, upgrades, levels, log };
    } catch (error) {
      const set = JSON.stringify({ legSeed, skill, upgrades, levels });
      throw new Error(`a leg with ${set} broke`, { cause: error });
    }
  });
}
