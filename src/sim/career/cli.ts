import {
  ATTRIBUTES,
  type Attributes,
  evenAttributes,
  STARTING_ATTRIBUTES,
} from "../../core/career/player/attributes";
import { DIFFICULTIES, type Difficulty, FRESH } from "../../core/career/player/hand";
import { PRACTISED, practiseCareer, type Thrower } from "./practise";

/**
 * `pnpm sim:career [darts] [difficulty] [each]`: what the test bots throw at each level of the six
 * attributes. With `each`, also what every attribute alone is worth. The table over `HAND_TABLE`
 * (`core/career/player/hand.ts`) comes from here.
 */
const [, , dartsArg = "6000", only = "professional", each] = process.argv;
const darts = Number(dartsArg);
const difficulties = only === "all" ? DIFFICULTIES : DIFFICULTIES.filter((d) => d === only);
if (!(darts > 0) || difficulties.length === 0) {
  throw new RangeError(`use: sim:career [darts] [${DIFFICULTIES.join("|")}|all] [each]`);
}

const THROWERS: readonly Thrower[] = [1, 2, 3, 4, 5, PRACTISED];
const LEVELS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 99];

const print = (name: string, cells: readonly string[]): void =>
  console.log(name.padEnd(18) + cells.map((c) => c.padStart(11)).join(""));

for (const difficulty of difficulties) {
  const row = (name: string, attributes: Attributes): void =>
    print(
      name,
      THROWERS.map((t) => cell(t, attributes, difficulty)),
    );
  console.log(`\n${difficulty}: three-dart average and finishing rate, ${darts} darts a cell`);
  print("skill", THROWERS.map(String));
  row("starting hand", STARTING_ATTRIBUTES);
  for (const level of LEVELS) row(`all at ${level}`, evenAttributes(level));
  if (each === undefined) continue;
  for (const base of [30, 60, 90]) {
    for (const a of ATTRIBUTES) {
      for (const to of [base - 10, Math.min(99, base + 10)]) {
        row(`${base}, ${a} ${to}`, { ...evenAttributes(base), [a]: to });
      }
    }
  }
}

function cell(skill: Thrower, attributes: Attributes, difficulty: Difficulty): string {
  const shape = { ...FRESH, difficulty };
  const { stats } = practiseCareer({ skill, attributes, darts, seed: "t", shape });
  return `${stats.average.toFixed(1)} ${((stats.finishing ?? 0) * 100).toFixed(0)}%`;
}
