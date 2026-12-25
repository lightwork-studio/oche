import type { DrillSetup } from "../../core/career/drills/drill";
import { GOAL_LEVELS, goalFor } from "../../core/career/drills/goals";
import {
  type Attributes,
  attributesOf,
  evenAttributes,
  STARTING_ATTRIBUTES,
} from "../../core/career/player/attributes";
import { strengthOf } from "../../core/career/player/form";
import { DIFFICULTIES, FRESH, type Shape } from "../../core/career/player/hand";
import { DRILLS, type DrillKind } from "../../core/career/types";
import { opponentProfile, typicalFinishing } from "../../core/career/world/strength";
import { playDrillWith } from "./drilling";

/**
 * `pnpm sim:drills [times] [difficulty] [drill|all] [levels|uneven]`: what test players of skill 1, 3 and 5
 * score in every drill, with the hand a career starts with and with all six attributes at each of the levels
 * the goals are set at (`core/career/drills/goals.ts`), or with `uneven` hands. Run it again whenever the hand
 * changes.
 *
 * A cell has the score that a fifth of the drills stay under, the middle one, the one a fifth beat, and
 * how much of the way from par to full they come on average.
 */
const [, , timesArg = "40", level = "semi-pro", only = "all", which = "levels"] = process.argv;
const times = Number(timesArg);
const difficulty = DIFFICULTIES.find((d) => d === level);
if (difficulty === undefined || !(times > 0)) {
  throw new RangeError(`use: sim:drills [times] [${DIFFICULTIES.join("|")}] [drill|all] [uneven]`);
}

type Hand = readonly [name: string, attributes: Attributes, shape?: Partial<Shape>];

const uneven = (rest: number, change: Partial<Attributes>): Attributes =>
  attributesOf((a) => change[a] ?? rest);

const HANDS: readonly Hand[] =
  which === "uneven"
    ? [
        ["breath 45, rest 85", uneven(85, { breath: 45 })],
        ["breath 40, rest 65", uneven(65, { breath: 40 })],
        ["breath 60, rest 25", uneven(25, { breath: 60 })],
        ["steady 30, rest 80", uneven(80, { steadiness: 30 })],
        ["steady 80, rest 30", uneven(30, { steadiness: 80 })],
        ["finish, nerve 20, rest 75", uneven(75, { finishing: 20, nerve: 20 })],
        ["finish, nerve 90, rest 35", uneven(35, { finishing: 90, nerve: 90 })],
        ["60, worn out", evenAttributes(60), { freshness: 10 }],
        ["60, 55 years old", evenAttributes(60), { age: 55 }],
      ]
    : [
        ["start", STARTING_ATTRIBUTES],
        ...GOAL_LEVELS.map((l): Hand => [String(l), evenAttributes(l)]),
      ];

const AGAINST = [
  ["weaker", 0.85],
  ["even", 1],
  ["stronger", 1.15],
] as const;

console.log(`${difficulty}, ${times} drills a cell: 20% under, middle, 20% over, quality, seconds`);
for (const kind of DRILLS) {
  if (only !== "all" && kind !== only) continue;
  const against = kind === "practice-match" ? AGAINST : ([["", 0]] as const);
  for (const [who, share] of against) {
    console.log(`\n${kind} ${who}`);
    for (const [name, attributes, change] of HANDS) {
      const thrower = { attributes, shape: { ...FRESH, difficulty, ...change } };
      const goal = goalFor(kind, thrower);
      // Somebody to practise with, who throws `share` of what the career takes this player for.
      const theirs = strengthOf(attributes, [], difficulty).average * share;
      const profile = opponentProfile({ average: theirs, finishing: typicalFinishing(theirs) });
      const partner = share === 0 ? {} : { partner: { name: "Partner", profile, nerve: 50 } };
      const cells = [1, 3, 5].map((skill) => cell(skill, { kind, ...thrower, ...partner }));
      console.log(
        `${name.padEnd(26)} par ${String(goal.par).padStart(5)} full ${String(goal.full).padStart(6)}` +
          cells.join(""),
      );
    }
  }
}

function cell(skill: number, setup: Omit<DrillSetup, "seed"> & { kind: DrillKind }): string {
  const all = Array.from({ length: times }, (_, i) =>
    playDrillWith(skill, { ...setup, seed: `drills-${i}` }),
  );
  const scores = all.map((r) => r.score).sort((a, b) => a - b);
  const at = (share: number): string =>
    String(Math.round(scores[Math.floor(share * (scores.length - 1))] ?? 0)).padStart(5);
  const mean = (of: (r: (typeof all)[number]) => number): number =>
    all.reduce((sum, r) => sum + of(r), 0) / all.length;
  const quality = `${Math.round(mean((r) => r.quality) * 100)}%`.padStart(5);
  return `  |${at(0.2)}${at(0.5)}${at(0.8)}${quality}${mean((r) => r.seconds)
    .toFixed(0)
    .padStart(5)}s`;
}
