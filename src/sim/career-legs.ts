import { writeFileSync } from "node:fs";
import { argv } from "node:process";
import { chooseAim, opponentScatter } from "../core/ai/opponent";
import { sampleLanding } from "../core/ai/scatter";
import { createBoardGeometry } from "../core/board/geometry";
import { hitTest } from "../core/board/hit-test";
import { typicalFinishing } from "../core/career/world/strength";
import { scoreDart, scoredHit } from "../core/match/rules";
import { createRng, type Rng } from "../core/rng";

/**
 * Measures the legs the career's tour is rolled from, and writes them to
 * `src/core/career/tour/leg-table.ts`. Run it again when the opponent AI throws differently:
 *
 *     pnpm exec vite build --ssr src/sim/career-legs.ts --outDir dist-sim --logLevel warn
 *     node dist-sim/career-legs.js src/core/career/tour/leg-table.ts
 *     pnpm format
 *
 * Every leg is thrown dart by dart by the opponent AI (`chooseAim`, its scatter, `hitTest`). Two
 * players in a leg don't affect each other, so each throws alone here, and a leg of one against a
 * leg of the other tells who would have won it with and without the first throw. That lets every
 * leg of one level meet every leg of another, which leaves next to no noise in the table.
 *
 * It takes about a minute.
 */

const BOARD = createBoardGeometry();
const START = 501;
/** Nobody on the tour is this slow. It only ends a leg that would never end. */
const MOST_VISITS = 400;

const SCORING = Array.from({ length: 17 }, (_, i) => 26 + 6 * i);
const FINISHING = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5];
const LEVELS = Array.from({ length: 19 }, (_, i) => 25 + 5 * i);
const CELL_LEGS = 4000;
const LEVEL_LEGS = 8000;

/** What is left after each visit of a leg thrown alone, and the darts it took. */
interface SoloLeg {
  readonly left: readonly number[];
  readonly darts: number;
}

function thrower(average: number, checkoutRate: number, doubleIn: boolean) {
  const scatter = opponentScatter({ average, checkoutRate });
  const aims = new Map<number, ReturnType<typeof chooseAim>>();
  const aimAt = (remaining: number, dartsLeft: number) => {
    const key = remaining * 4 + dartsLeft;
    let aim = aims.get(key);
    if (aim === undefined) {
      aim = chooseAim(remaining, dartsLeft, BOARD, scatter);
      aims.set(key, aim);
    }
    return aim;
  };
  // The dart at the double that would check out from 40 is the one that starts a double-in leg.
  const wayIn = aimAt(40, 1);
  return (rng: Rng): SoloLeg => {
    const left: number[] = [];
    let remaining = START;
    let darts = 0;
    let isIn = !doubleIn;
    while (left.length < MOST_VISITS) {
      const before = remaining;
      for (let dartsLeft = 3; dartsLeft > 0; dartsLeft--) {
        const aim = isIn ? aimAt(remaining, dartsLeft) : wayIn;
        const hit = hitTest(sampleLanding(aim.target.aim, aim.sigma, rng), BOARD);
        darts++;
        if (!isIn) {
          if (hit.ring !== "double" && hit.ring !== "bull") continue;
          isIn = true;
        }
        const scored = scoredHit(hit);
        const outcome = scoreDart(remaining, scored.hit, scored.canFinish);
        if (outcome.kind === "bust") {
          remaining = before;
          break;
        }
        remaining = outcome.kind === "checkout" ? 0 : outcome.remaining;
        if (remaining === 0) break;
      }
      left.push(remaining);
      if (remaining === 0) break;
    }
    return { left, darts };
  };
}

function throwLegs(average: number, rate: number, legs: number, doubleIn = false): SoloLeg[] {
  // The same luck for everyone, so that a better player also comes out better in the table.
  const rng = createRng(`career-legs|${doubleIn}`);
  const leg = thrower(average, rate, doubleIn);
  return Array.from({ length: legs }, () => leg(rng));
}

/** Points and darts of both sides of a leg between two solo legs, `a` throwing first. */
function pair(a: SoloLeg, b: SoloLeg) {
  const aWins = a.left.length <= b.left.length;
  const winner = aWins ? a : b;
  const loser = aWins ? b : a;
  const visits = aWins ? winner.left.length - 1 : winner.left.length;
  return {
    won: { points: START, darts: winner.darts },
    lost: {
      points: START - (visits === 0 ? START : (loser.left[visits - 1] ?? 0)),
      darts: 3 * visits,
    },
  };
}

/** What somebody averages in legs against their equal, and how it goes with winning. */
function averages(legs: readonly SoloLeg[]) {
  let points = 0;
  let darts = 0;
  const won: number[] = [];
  const lost: number[] = [];
  for (let i = 0; i + 1 < legs.length; i++) {
    const p = pair(legs[i] as SoloLeg, legs[i + 1] as SoloLeg);
    points += p.won.points + p.lost.points;
    darts += p.won.darts + p.lost.darts;
    won.push((3 * p.won.points) / p.won.darts);
    if (p.lost.darts > 0) lost.push((3 * p.lost.points) / p.lost.darts);
  }
  const mean = (v: readonly number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  const all = [...won, ...lost];
  const m = mean(all);
  return {
    average: (3 * points) / darts,
    gap: mean(won) - mean(lost),
    spread: Math.sqrt(mean(all.map((x) => (x - m) ** 2))),
  };
}

/** Share of legs of at most n visits, by n. */
function shareWithin(legs: readonly SoloLeg[]): number[] {
  const counts = new Array<number>(MOST_VISITS + 2).fill(0);
  for (const { left } of legs) counts[left.length] = (counts[left.length] ?? 0) + 1;
  let sum = 0;
  return counts.map((c) => {
    sum += c;
    return sum / legs.length;
  });
}

/** How often `a`, throwing first, wins a leg against `b`. */
function holds(a: readonly number[], b: readonly number[]): number {
  let p = 0;
  for (let n = 1; n < a.length; n++) {
    p += ((a[n] ?? 0) - (a[n - 1] ?? 0)) * (1 - (b[n - 1] ?? 0));
  }
  return p;
}

const round = (x: number, digits: number) => Number(x.toFixed(digits));

const played = SCORING.map((s) =>
  FINISHING.map((f) => round(averages(throwLegs(s, f, CELL_LEGS)).average, 2)),
);

/** The scoring average that makes `average` over whole matches with `rate` at the doubles. */
function scoringFor(average: number, rate: number): number {
  let lo = 20;
  let hi = 150;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (averages(throwLegs(mid, rate, CELL_LEGS)).average < average) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

const levels = LEVELS.map((level) => {
  const rate = typicalFinishing(level);
  const scoring = scoringFor(level, rate);
  const legs = throwLegs(scoring, rate, LEVEL_LEGS);
  const { average, gap, spread } = averages(legs);
  console.log(
    level,
    rate.toFixed(3),
    scoring.toFixed(1),
    average.toFixed(2),
    gap.toFixed(1),
    spread.toFixed(1),
  );
  return { legs, gap, spread, doubleIn: throwLegs(scoring, rate, LEVEL_LEGS, true) };
});

const table = (legs: readonly (readonly SoloLeg[])[]) => {
  const shares = legs.map(shareWithin);
  return shares.map((a) => shares.map((b) => round(holds(a, b), 4)));
};

const out = argv[2];
if (out === undefined) throw new Error("name the file to write");
writeFileSync(
  out,
  `/**
 * Measured by \`src/sim/career-legs.ts\` from real legs of the opponent AI. Never change it by hand.
 */

/** The levels of the tables below: points per three darts over whole matches. */
export const LEVELS: readonly number[] = ${JSON.stringify(LEVELS)};

/** \`HOLD[a][b]\`: how often level a, throwing first, wins a leg of 501 against level b. */
export const HOLD: readonly (readonly number[])[] = ${JSON.stringify(table(levels.map((l) => l.legs)))};

/** The same where a leg also starts on a double. */
export const HOLD_DOUBLE_IN: readonly (readonly number[])[] = ${JSON.stringify(table(levels.map((l) => l.doubleIn)))};

/** By level: how much higher the average of a won leg is than that of a lost one. */
export const LEG_GAP: readonly number[] = ${JSON.stringify(levels.map((l) => round(l.gap, 2)))};

/** By level: the standard deviation of the average of one leg. */
export const LEG_SPREAD: readonly number[] = ${JSON.stringify(levels.map((l) => round(l.spread, 2)))};

/** The opponent AI's two numbers in the table below: its scoring average and checkout rate. */
export const SCORING: readonly number[] = ${JSON.stringify(SCORING)};
export const FINISHING: readonly number[] = ${JSON.stringify(FINISHING)};

/** \`PLAYED[s][f]\`: what the AI averages over whole matches with those two numbers. */
export const PLAYED: readonly (readonly number[])[] = ${JSON.stringify(played)};
`,
);
