import { describe, expect, it } from "vitest";
import type { CrowdReaction } from "../../audio/cues";
import { createRng } from "../../core/rng";
import {
  CROWD_START,
  type CrowdMood,
  type CrowdPose,
  habitsOf,
  poseOf,
  REACTION_MS,
  react,
  stepCrowd,
} from "./crowd-motion";

const STEP = 1000 / 60;
const rng = createRng("a crowd");
const PEOPLE = Array.from({ length: 30 }, (_, i) => habitsOf(rng, i));
const CALM = { tension: 0, energy: 0.3 };

/** The mood `ms` after `from`, while nothing else happens. */
function later(from: CrowdMood, ms: number, drift = CALM): CrowdMood {
  let mood = from;
  for (let t = 0; t < ms; t += STEP) mood = stepCrowd(mood, drift, STEP);
  return mood;
}

const mean = (numbers: readonly number[]): number =>
  numbers.reduce((sum, n) => sum + n, 0) / numbers.length;
const poses = (mood: CrowdMood, timeMs = 0, calm = false): CrowdPose[] =>
  PEOPLE.map((p) => poseOf(p, mood, timeMs, calm));
/** How high the crowd's higher hands are over their shoulders, on average. */
const hands = (all: readonly CrowdPose[]): number =>
  mean(all.map((p) => Math.max(p.left.up, p.right.up)));

/** Every number of a pose. */
function numbers({ left, right, ...rest }: CrowdPose): number[] {
  return [...Object.values(rest), ...Object.values(left), ...Object.values(right)];
}

/** The most anything about anybody changes from one step to the next over `ms`, from `mood` on. */
function quickest(start: CrowdMood, ms: number, calm: boolean): number {
  let most = 0;
  let mood = start;
  let last = poses(mood, 0, calm).map(numbers);
  for (let t = STEP; t < ms; t += STEP) {
    mood = stepCrowd(mood, CALM, STEP);
    const next = poses(mood, t, calm).map(numbers);
    next.forEach((pose, i) => {
      pose.forEach((n, k) => {
        most = Math.max(most, Math.abs(n - (last[i]?.[k] ?? Number.NaN)));
      });
    });
    last = next;
  }
  return most;
}

const CHEER: CrowdReaction = { kind: "cheer", size: 1 };
const GROAN: CrowdReaction = { kind: "groan", size: 0.8 };
const APPLAUSE: CrowdReaction = { kind: "applause", size: 0.8 };

describe("the crowd's moves", () => {
  it("puts its arms up and jumps at a cheer, and is back at rest once it is over", () => {
    const cheering = later(react(CROWD_START, CHEER), 700);
    const resting = later(CROWD_START, 700);
    expect(hands(poses(cheering))).toBeGreaterThan(0.4);
    expect(hands(poses(resting))).toBeLessThan(0);
    expect(mean(poses(cheering).map((p) => p.hop))).toBeGreaterThan(0.02);

    const over = later(react(CROWD_START, CHEER), REACTION_MS.cheer + 2 * STEP);
    expect(over.reaction).toBeNull();
    expect(poses(over)).toEqual(poses(later(CROWD_START, REACTION_MS.cheer + 2 * STEP)));
  });

  it("slumps at a bust, some with their hands on their heads, and nobody jumps", () => {
    const groaning = poses(later(react(CROWD_START, GROAN), 900));
    const resting = poses(later(CROWD_START, 900));
    expect(mean(groaning.map((p) => p.nod))).toBeGreaterThan(
      mean(resting.map((p) => p.nod)) + 0.15,
    );
    expect(Math.max(...groaning.map((p) => p.hop))).toBeLessThan(0);
    const onHead = groaning.filter((p) => Math.max(p.left.up, p.right.up) > 0.2).length;
    expect(onHead).toBeGreaterThan(PEOPLE.length / 4);
    expect(onHead).toBeLessThan(PEOPLE.length);
  });

  it("claps for the opponent: hands together in front, and no jumping", () => {
    const clapping = poses(later(react(CROWD_START, APPLAUSE), 900));
    const both = clapping.filter((p) => p.left.up > 0.1 && p.right.up > 0.1);
    expect(both.length).toBeGreaterThan(PEOPLE.length / 4);
    expect(Math.max(...clapping.map((p) => p.hop))).toBeLessThan(0.02);
  });

  it("does less for a small reaction than for a big one", () => {
    const small = poses(later(react(CROWD_START, { kind: "groan", size: 0.2 }), 900));
    const big = poses(later(react(CROWD_START, { kind: "groan", size: 0.8 }), 900));
    expect(mean(small.map((p) => p.nod))).toBeLessThan(mean(big.map((p) => p.nod)) / 2);
  });

  it("leans in and goes still while a finish is on, and sits back when it is gone", () => {
    const tense = later(CROWD_START, 3000, { tension: 1, energy: 0.3 });
    const calm = later(CROWD_START, 3000);
    expect(tense.lean).toBeCloseTo(1, 2);
    expect(mean(poses(tense).map((p) => p.lean))).toBeGreaterThan(
      mean(poses(calm).map((p) => p.lean)) + 0.15,
    );
    const fidget = (mood: CrowdMood): number => {
      const seen = PEOPLE.map((p) => {
        const tilts = Array.from({ length: 200 }, (_, i) => poseOf(p, mood, i * 100, false).tilt);
        return Math.max(...tilts) - Math.min(...tilts);
      });
      return mean(seen);
    };
    expect(fidget(tense)).toBeLessThan(fidget(calm) / 2);
    expect(later(tense, 3000).lean).toBeCloseTo(0, 2);
  });

  it("is livelier the fuller the crowd meter is", () => {
    const sway = (energy: number): number => {
      const mood = later(CROWD_START, 6000, { tension: 0, energy });
      return mean(
        PEOPLE.map((p) => mean(times.map((t) => Math.abs(poseOf(p, mood, t, false).tilt)))),
      );
    };
    const times = Array.from({ length: 200 }, (_, i) => i * 150);
    expect(sway(1)).toBeGreaterThan(sway(0) * 1.8);
  });

  it("never jerks: nothing about anybody moves far in one step", () => {
    for (const reaction of [CHEER, GROAN, APPLAUSE]) {
      expect(quickest(react(CROWD_START, reaction), 5000, false)).toBeLessThan(0.2);
    }
    expect(quickest(CROWD_START, 30_000, false)).toBeLessThan(0.06);
  });

  it("only changes its pose, slowly, with reduced motion", () => {
    // At rest nobody moves at all.
    expect(quickest(CROWD_START, 10_000, true)).toBe(0);
    for (const reaction of [CHEER, GROAN, APPLAUSE]) {
      expect(quickest(react(CROWD_START, reaction), 5000, true)).toBeLessThan(0.045);
      // Up once and down once: nothing goes back and forth.
      for (const person of PEOPLE) {
        let mood = react(CROWD_START, reaction);
        let turns = 0;
        let last = poseOf(person, mood, 0, true);
        let way = 0;
        for (let t = STEP; t < 5000; t += STEP) {
          mood = stepCrowd(mood, CALM, STEP);
          const next = poseOf(person, mood, t, true);
          expect(next.hop).toBeLessThanOrEqual(1e-9);
          const by = Math.sign(next.nod - last.nod);
          if (by !== 0 && way !== 0 && by !== way) turns++;
          if (by !== 0) way = by;
          last = next;
        }
        expect(turns).toBeLessThanOrEqual(1);
      }
    }
    // They still show what they think.
    const cheering = poses(later(react(CROWD_START, CHEER), 1200), 0, true);
    expect(hands(cheering)).toBeGreaterThan(0.4);
  });

  it("draws people from a stream of their own, the same every time", () => {
    const again = createRng("a crowd");
    expect(PEOPLE.map((_, i) => habitsOf(again, i))).toEqual(PEOPLE);
    expect(new Set(PEOPLE.map((p) => p.cheer)).size).toBe(3);
  });
});
