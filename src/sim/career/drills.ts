import type { DrillSetup } from "../../core/career/drills/drill";
import { DRILL_GOALS } from "../../core/career/drills/goals";
import type { CareerOpponent } from "../../core/career/match/setup";
import {
  type Attributes,
  evenAttributes,
  STARTING_ATTRIBUTES,
} from "../../core/career/player/attributes";
import { DIFFICULTIES, FRESH } from "../../core/career/player/hand";
import { DRILLS, type DrillKind } from "../../core/career/types";
import { opponentProfile, typicalFinishing } from "../../core/career/world/strength";
import { playDrillWith } from "./drilling";

/**
 * `pnpm sim:drills [times] [difficulty] [drill]`: what test players of skill 1, 3 and 5 score in every
 * drill with the hand a career starts with, one with all six attributes at 60, and one with all at 90. The
 * goals (`core/career/drills/goals.ts`) are set by it. Run it again whenever the hand or the weights change.
 *
 * A cell has the score that a fifth of the drills stay under, the middle one, the one a fifth beat, and
 * how much of the way from par to full they come on average.
 */
const [, , timesArg = "40", level = "semi-pro", only] = process.argv;
const times = Number(timesArg);
const difficulty = DIFFICULTIES.find((d) => d === level);
if (difficulty === undefined || !(times > 0)) {
  throw new RangeError(`use: sim:drills [times] [${DIFFICULTIES.join("|")}] [drill]`);
}

const HANDS: readonly (readonly [name: string, attributes: Attributes, average: number])[] = [
  ["start", STARTING_ATTRIBUTES, 35],
  ["60", evenAttributes(60), 65],
  ["90", evenAttributes(90), 95],
];

/** Somebody to practise with, who throws `share` of what the hand gives a player of skill 3. */
const partner = (average: number, share: number): CareerOpponent => {
  const theirs = average * share;
  const profile = opponentProfile({ average: theirs, finishing: typicalFinishing(theirs) });
  return { name: "Partner", profile, nerve: 50 };
};

const AGAINST = [
  ["weaker", 0.85],
  ["even", 1],
  ["stronger", 1.15],
] as const;

console.log(`${difficulty}, ${times} drills a cell: 20% under, middle, 20% over, quality, seconds`);
for (const kind of DRILLS) {
  if (only !== undefined && kind !== only) continue;
  const against = kind === "practice-match" ? AGAINST : ([["", 0]] as const);
  for (const [who, share] of against) {
    console.log(`\n${kind} ${who}`);
    HANDS.forEach(([name, attributes, average], i) => {
      const goal = DRILL_GOALS[kind][i];
      const setup = { kind, attributes, shape: { ...FRESH, difficulty } };
      const with_ = share === 0 ? {} : { partner: partner(average, share) };
      const cells = [1, 3, 5].map((skill) => cell(skill, { ...setup, ...with_ }));
      console.log(
        `${name.padEnd(6)} par ${String(goal?.par).padStart(4)} full ${String(goal?.full).padStart(4)}` +
          cells.join(""),
      );
    });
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
