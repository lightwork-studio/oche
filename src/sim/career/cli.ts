import type { Attributes } from "../../core/career/player/attributes";
import {
  ATTRIBUTES,
  evenAttributes,
  STARTING_ATTRIBUTES,
} from "../../core/career/player/attributes";
import { practiseCareer } from "./practise";

/**
 * `pnpm sim:career [darts] [skills]`: what the human bot throws at each level of the six attributes,
 * and what ten points of each attribute alone are worth in the middle. The table in
 * `core/career/player/hand.ts` comes from here.
 */
const darts = Number(process.argv[2] ?? 6000);
const skills = (process.argv[3] ?? "1,2,3,4,5").split(",").map(Number);
const LEVELS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 99];

const cell = (skill: number, attributes: Attributes): string => {
  const { stats } = practiseCareer({ skill, attributes, darts, seed: "career" });
  const rate = ((stats.finishing ?? 0) * 100).toFixed(0);
  return `${stats.average.toFixed(1)} ${rate}%`.padStart(11);
};
const row = (name: string, attributes: Attributes): void => {
  console.log(name.padEnd(16) + skills.map((s) => cell(s, attributes)).join(""));
};

console.log(`${darts} darts a cell: three-dart average and finishing rate, by skill`);
console.log("".padEnd(16) + skills.map((s) => String(s).padStart(11)).join(""));
row("starting hand", STARTING_ATTRIBUTES);
for (const level of LEVELS) row(`all at ${level}`, evenAttributes(level));
if (process.argv[4] !== undefined) {
  for (const base of [30, 60, 90]) {
    for (const a of ATTRIBUTES) {
      for (const by of [-10, 9]) {
        row(`${base} ${a} ${by}`, { ...evenAttributes(base), [a]: base + by });
      }
    }
  }
}
