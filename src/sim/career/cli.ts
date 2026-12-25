import {
  ATTRIBUTES,
  type Attribute,
  type Attributes,
  evenAttributes,
  STARTING_ATTRIBUTES,
} from "../../core/career/player/attributes";
import { DIFFICULTIES, type Difficulty, FRESH } from "../../core/career/player/hand";
import { PRACTISED, practiseCareer, type Thrower } from "./practise";

/**
 * `pnpm sim:career [darts] [difficulty] [each]`: what the test bots throw at each level of the six
 * attributes. With `each`, also what every attribute alone is worth, from 30 to 90 with
 * the others at 60. The table over `HAND_TABLE`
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

/** Nerve alone is measured where it counts: in deciders on the biggest stage there is. */
const LOUD = { stage: { crowd: 1, television: true, stake: 1 }, deciders: true } as const;

const print = (name: string, cells: readonly string[]): void =>
  console.log(name.padEnd(18) + cells.map((c) => c.padStart(11)).join(""));

for (const difficulty of difficulties) {
  const row = (name: string, attributes: Attributes, alone?: Attribute): void =>
    print(
      name,
      THROWERS.map((t) => cell(t, attributes, difficulty, alone)),
    );
  console.log(`\n${difficulty}: three-dart average and finishing rate, ${darts} darts a cell`);
  print("skill", THROWERS.map(String));
  row("starting hand", STARTING_ATTRIBUTES);
  for (const level of LEVELS) row(`all at ${level}`, evenAttributes(level));
  if (each === undefined) continue;
  for (const a of ATTRIBUTES) {
    for (const to of [30, 90]) row(`60, ${a} ${to}`, { ...evenAttributes(60), [a]: to }, a);
  }
}

function cell(
  skill: Thrower,
  attributes: Attributes,
  difficulty: Difficulty,
  alone?: Attribute,
): string {
  const shape = { ...FRESH, difficulty };
  const { stats } = practiseCareer({
    skill,
    attributes,
    darts,
    seed: "t",
    shape,
    ...(alone === "nerve" ? LOUD : {}),
  });
  return `${stats.average.toFixed(1)} ${((stats.finishing ?? 0) * 100).toFixed(0)}%`;
}
