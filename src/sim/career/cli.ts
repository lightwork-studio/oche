import {
  ATTRIBUTES,
  type Attribute,
  type Attributes,
  evenAttributes,
  STARTING_ATTRIBUTES,
} from "../../core/career/player/attributes";
import { DIFFICULTIES, type Difficulty, FRESH } from "../../core/career/player/hand";
import { type HonestCase, honesty, trained, wonLeaving } from "./honest";
import { PRACTISED, practiseCareer, type Thrower } from "./practise";

/**
 * `pnpm sim:career [darts] [difficulty] [each|steps|honest|leaving|trained]`: what the test bots throw at each level of
 * the six attributes. The table over `HAND_TABLE` (`core/career/player/hand.ts`) comes from here.
 *
 * - `each` adds what every attribute alone is worth, from 30 to 90 with the others at 60. `WORTH` in
 *   `form.ts` comes from it.
 * - `steps` only shows every attribute alone in steps of ten, with the others at 60.
 * - `honest` only shows what skill 3 and 5 throw in matches against somebody as good, against what
 *   the career simulates for them.
 * - `leaving` only shows how many matches somebody wins who plays them, or leaves them all to the
 *   simulation after a dart or at their first double. Here `darts` is the number of matches.
 * - `trained` only shows what they are rated after training, by legs thrown before it, against what they
 *   then throw in matches. `ROOM` in `form.ts` comes from it.
 */
const [, , dartsArg = "6000", only = "professional", more] = process.argv;
const darts = Number(dartsArg);
const difficulties = only === "all" ? DIFFICULTIES : DIFFICULTIES.filter((d) => d === only);
if (!(darts > 0) || difficulties.length === 0) {
  throw new RangeError(
    `use: sim:career [darts] [${DIFFICULTIES.join("|")}|all] [each|steps|honest|leaving|trained]`,
  );
}

const THROWERS: readonly Thrower[] = [1, 2, 3, 4, 5, PRACTISED];
const LEVELS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 99];

/** Nerve alone is measured where it counts: in deciders on the biggest stage there is. */
const LOUD = { stage: { crowd: 1, television: true, stake: 1 }, deciders: true } as const;

const print = (name: string, cells: readonly string[]): void =>
  console.log(name.padEnd(18) + cells.map((c) => c.padStart(11)).join(""));

if (more === "honest") difficulties.forEach(showHonesty);
if (more === "leaving") showLeaving();
if (more === "trained") difficulties.forEach(showTrained);
const tables = !["honest", "leaving", "trained"].includes(more ?? "");
for (const difficulty of tables ? difficulties : []) {
  const row = (name: string, attributes: Attributes, alone?: Attribute): void =>
    print(
      name,
      THROWERS.map((t) => cell(t, attributes, difficulty, alone)),
    );
  console.log(`\n${difficulty}: three-dart average and finishing rate, ${darts} darts a cell`);
  print("skill", THROWERS.map(String));
  if (more === "steps") {
    for (const a of ATTRIBUTES) {
      for (const to of LEVELS) row(`60, ${a} ${to}`, { ...evenAttributes(60), [a]: to }, a);
    }
    continue;
  }
  row("starting hand", STARTING_ATTRIBUTES);
  for (const level of LEVELS) row(`all at ${level}`, evenAttributes(level));
  if (more !== "each") continue;
  for (const a of ATTRIBUTES) {
    for (const to of [30, 90]) row(`60, ${a} ${to}`, { ...evenAttributes(60), [a]: to }, a);
  }
}

function showTrained(difficulty: Difficulty): void {
  const levels = [40, 60, 75, 90, 99];
  console.log(`\n${difficulty}: average in matches, thrown and rated by the legs of each level`);
  print("hand at", levels.map(String));
  for (const skill of THROWERS) {
    const { thrown, rated } = trained(skill, levels, darts, "e", difficulty);
    const cells = (row: readonly number[]) => row.map((a) => a.toFixed(1));
    print(`${skill}, thrown`, cells(thrown));
    rated.forEach((row, i) => {
      print(`  legs at ${levels[i]}`, cells(row));
    });
  }
}

function showLeaving(): void {
  console.log(
    `first to 3 won: never left, left after the first dart, at the first double (${darts} matches)`,
  );
  for (const skill of [1, 2, 3, 5]) {
    for (const level of [60, 90]) {
      const given = { skill, attributes: evenAttributes(level), seed: "l" };
      const won = (["never", "first dart", "first double"] as const).map((leaves) =>
        `${(100 * wonLeaving(given, leaves, darts)).toFixed(1)}%`.padStart(8),
      );
      console.log(`skill ${skill}, all at ${level}`.padEnd(24), won.join(""));
    }
  }
}

function showHonesty(difficulty: Difficulty): void {
  const decidersOn = LOUD.stage;
  const cases: readonly (readonly [string, Partial<HonestCase>, nerve?: number])[] = [
    ["fresh", {}],
    ["freshness 25", { shape: { freshness: 25 } }],
    ["freshness 0", { shape: { freshness: 0 } }],
    ["form -5", { shape: { form: -5 } }],
    ["form +5", { shape: { form: 5 } }],
    ["deciders, nerve 0", { decidersOn }, 0],
    ["deciders, nerve 99", { decidersOn }, 99],
  ];
  console.log(`\n${difficulty}: average and legs won, played / simulated`);
  for (const skill of [3, 5]) {
    for (const level of [30, 60, 90]) {
      for (const [name, given, nerve = level] of cases) {
        const attributes = { ...evenAttributes(level), nerve };
        const shape = { difficulty, ...given.shape };
        const { played, simulated } = honesty({
          skill,
          attributes,
          darts,
          seed: "h",
          ...given,
          shape,
        });
        const share = (won: number): string => `${Math.round(100 * won)}%`;
        console.log(
          `skill ${skill}, all at ${level}, ${name}`.padEnd(42),
          `${played.average.toFixed(1)} / ${simulated.average.toFixed(1)}`.padEnd(16),
          `${share(played.won)} / ${share(simulated.won)}`,
        );
      }
    }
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
