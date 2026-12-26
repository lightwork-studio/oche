import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import type { Effect } from "../core/effects/effect";
import { createPipeline } from "../core/effects/pipeline";
import { NEW_PROFILE } from "../core/meta/profile";
import { openUpgrades } from "../core/meta/unlocks";
import { DAILY_TIER, dailyStyle } from "../core/run/daily";
import { planTasks, runSeed, runTask, type SimArgs, unlockedOf } from "./batch";
import { PROBES } from "./probes";
import { exitCodeOf, formatReport, type SimReport } from "./report";
import { simulateRun } from "./run";
import { simulate } from "./simulate";

const ARGS: SimArgs = { runs: 4, skills: [2, 5], seed: "report", probes: 1, profile: "full" };

/** An effect of the run's own that breaks when the first leg ends. */
const broken: Effect = {
  id: "broken",
  priority: 0,
  initialState: null,
  onLegEnd: () => {
    throw new Error("the effect broke");
  },
};

describe("the simulator's report", { timeout: 60_000 }, () => {
  const report = simulate(ARGS);

  it("is the same for the same arguments", () => {
    expect(JSON.stringify(simulate(ARGS))).toBe(JSON.stringify(report));
  });

  it("gives the win rate of every leg, with its sample count", () => {
    for (const skill of report.skills) {
      expect(skill.runs).toBe(ARGS.runs);
      expect(skill.legs.map((l) => l.leg)).toEqual(PLACEHOLDER_LADDER.legs.map((_, i) => i + 1));
      expect(skill.legs[0]?.played.n).toBe(ARGS.runs);
      skill.legs.forEach((leg, i) => {
        // The report rounds its rates to four places.
        if (leg.played.n === 0) expect(leg.played.rate).toBeNull();
        else expect(leg.played.rate).toBeCloseTo(leg.played.won / leg.played.n, 4);
        // Only a won leg leads to the next one.
        const next = skill.legs[i + 1];
        if (next !== undefined) expect(next.played.n).toBe(leg.played.won);
      });
      const won = skill.legs.reduce((n, l) => n + l.played.won, 0);
      expect(skill.legsWon.mean).toBe(won / ARGS.runs);
    }
  });

  it("gives the gold curve: gold held before and after every leg, and earned in it", () => {
    for (const skill of report.skills) {
      const first = skill.legs[0];
      expect(first?.gold.start).toMatchObject({ n: ARGS.runs, mean: 0 });
      expect(first?.gold.earned.mean).toBeGreaterThan(0);
      for (const leg of skill.legs.filter((l) => l.played.n > 0)) {
        expect(leg.gold.end.n).toBe(leg.played.n);
        expect(leg.gold.end.mean).toBeGreaterThanOrEqual(leg.gold.start.mean ?? 0);
      }
    }
  });

  it("gives every upgrade's pick-to-win rate, with how many runs bought it", () => {
    const strong = report.skills.find((s) => s.skill === 5);
    const upgrades = GAME_CONTENT.ofKind("upgrade").map((d) => d.id);
    expect(strong?.upgrades.map((u) => u.id)).toEqual(upgrades);
    for (const u of strong?.upgrades ?? []) {
      expect(u.pickToWin.n).toBeLessThanOrEqual(ARGS.runs);
      expect(u.pickToWin.won).toBeLessThanOrEqual(u.pickToWin.n);
    }
    expect(strong?.upgrades.some((u) => u.pickToWin.n > 0)).toBe(true);
  });

  it("gives the riskier and safer cards' pick and win rates", () => {
    for (const skill of report.skills) {
      const choiceLegs = skill.legs
        .filter((l) => PLACEHOLDER_LADDER.legs[l.leg - 1]?.rival !== undefined)
        .reduce((n, l) => n + l.played.n, 0);
      expect(skill.cards.riskier.n + skill.cards.safer.n).toBe(choiceLegs);
    }
  });

  it("plays every probe variant at every skill", () => {
    expect(report.probes.map((p) => p.id)).toEqual(PROBES.map((p) => p.id));
    for (const probe of report.probes) {
      for (const variant of probe.variants) {
        expect(variant.skills.map((r) => [r.skill, r.won.n])).toEqual(
          ARGS.skills.map((s) => [s, ARGS.probes]),
        );
      }
    }
  });

  it("reads as a summary with the same numbers", () => {
    const text = formatReport(report);
    expect(text).toContain("== Skill 2: 4 runs");
    expect(text).toContain("A full set in the last leg: ");
    expect(text).toContain("Win rate per leg");
    expect(text).toContain("Pick lift");
    expect(text).toContain("skewed by survivorship");
    // Nobody wins a run at skill 2 in four tries, so its pick-to-win says nothing.
    expect(report.skills[0]?.won.won).toBe(0);
    expect(text).toContain(
      "No run was won at skill 2, so pick-to-win and pick lift carry no information",
    );
    expect(text).toContain("== Probe short-leg");
    expect(text).toContain("No run threw.");
    expect(exitCodeOf(report)).toBe(0);
  });
});

describe("a run that throws", { timeout: 60_000 }, () => {
  it("is reported with its seed and the command to replay it, and fails the batch", () => {
    const args: SimArgs = { runs: 2, skills: [3], seed: "boom", probes: 0, profile: "full" };
    const report = simulate(args, { pipeline: createPipeline([broken]) });
    expect(report.failures.map((f) => f.seed)).toEqual([
      runSeed("boom", 3, 0),
      runSeed("boom", 3, 1),
    ]);
    expect(report.failures[0]?.error).toContain("the effect broke");
    expect(report.skills[0]?.runs).toBe(0);
    expect(exitCodeOf(report)).toBe(1);
    const text = formatReport(report);
    expect(text).toContain("2 tasks threw");
    expect(text).toContain('pnpm sim --replay "boom/s3/0" --skill 3');
  });
});

describe("a batch's tasks", { timeout: 60_000 }, () => {
  it("are the runs at each skill, then each probe variant's legs at each skill", () => {
    const tasks = planTasks({ runs: 3, skills: [1, 4], seed: "x", probes: 2, profile: "full" });
    const runs = tasks.filter((t) => t.kind === "run");
    expect(runs).toHaveLength(6);
    const variants = PROBES.reduce((n, p) => n + p.variants.length, 0);
    expect(tasks).toHaveLength(6 + variants * 2 * 2);
  });

  it("play the same alone as in the batch, so any run can be replayed from its seed", () => {
    const result = runTask({ kind: "run", skill: 2, index: 1 }, "replay");
    expect(result.ok && result.log).toEqual(simulateRun(runSeed("replay", 2, 1), 2));
  });

  it("play a new player's runs from what is open at the start, and say how to replay them", () => {
    const start = openUpgrades(NEW_PROFILE, GAME_CONTENT);
    expect(unlockedOf("new")).toEqual(start);
    expect(unlockedOf("full")).toEqual(GAME_CONTENT.ofKind("upgrade").map((d) => d.id));
    const args: SimArgs = { runs: 8, skills: [5], seed: "profile", probes: 0, profile: "new" };
    const bought = (report: SimReport): string[] =>
      report.skills.flatMap((s) => s.upgrades.filter((u) => u.held.n > 0).map((u) => u.id));
    const fresh = simulate(args);
    expect(bought(fresh).length).toBeGreaterThan(5);
    expect(bought(fresh).filter((id) => !start.includes(id))).toEqual([]);
    expect(bought(simulate({ ...args, profile: "full" })).some((id) => !start.includes(id))).toBe(
      true,
    );
    expect(formatReport(fresh)).toContain("a new player's upgrades");

    const failed = simulate({ ...args, runs: 1 }, { pipeline: createPipeline([broken]) });
    expect(formatReport(failed)).toContain(
      'pnpm sim --replay "profile/s5/0" --skill 5 --profile new',
    );
  });

  it("are tries at one daily run when told so, and say how to replay one", () => {
    const daily = "2026-12-24";
    const night = { daily, style: dailyStyle(daily), tier: DAILY_TIER };
    const args: SimArgs = { runs: 2, skills: [4], seed: "d", probes: 0, profile: "full", ...night };
    expect(formatReport(simulate(args))).toContain("each a try at the daily run of 2026-12-24");
    const failed = simulate({ ...args, runs: 1 }, { pipeline: createPipeline([broken]) });
    expect(formatReport(failed)).toMatch(
      /pnpm sim --replay "d\/s4\/0" --skill 4 --daily 2026-12-24$/m,
    );
    for (const wrong of [{ profile: "new" }, { style: "other" }, { tier: "monday" }] as const) {
      expect(() => planTasks({ ...args, ...wrong })).toThrow(RangeError);
    }
  });

  // Some 26 whole runs, more than twice what the others here play.
  it("are played again by a bot that wants a build, which holds it more often", {
    timeout: 180_000,
  }, () => {
    const args: SimArgs = { runs: 6, skills: [5], seed: "w", probes: 0, profile: "full" };
    const wants = ["fat-wire", "wide-lane"];
    const plain = simulate(args).skills[0];
    const report = simulate({ ...args, wants });
    const skill = report.skills[0];
    // The runs by themselves are the ones a report without a build has.
    expect(plain?.build).toBeNull();
    expect({ ...skill, build: null }).toEqual(plain);
    expect(skill?.build?.won.n).toBe(args.runs);
    const alone = Array.from({ length: args.runs }, (_, i) => simulateRun(runSeed("w", 5, i), 5));
    const held = alone.filter((r) =>
      r.legs.some((l) => wants.every((id) => l.upgrades.includes(id))),
    ).length;
    expect(skill?.build?.held.n).toBeGreaterThan(held);
    expect(formatReport(report)).toContain("a bot that wants fat-wire + wide-lane");
    const failed = simulate({ ...args, runs: 1, wants }, { pipeline: createPipeline([broken]) });
    expect(formatReport(failed)).toMatch(
      /pnpm sim --replay "w\/s5\/0" --skill 5 --wants fat-wire,wide-lane$/m,
    );
  });

  it("refuse arguments a batch can't take", () => {
    expect(() =>
      planTasks({ runs: 1, skills: [6], seed: "x", probes: 0, profile: "full" }),
    ).toThrow(RangeError);
    expect(() => planTasks({ runs: 1, skills: [], seed: "x", probes: 0, profile: "full" })).toThrow(
      RangeError,
    );
    expect(() =>
      planTasks({ runs: -1, skills: [1], seed: "x", probes: 0, profile: "full" }),
    ).toThrow(RangeError);
    expect(() =>
      planTasks({ runs: 1, skills: [1, 1], seed: "x", probes: 0, profile: "full" }),
    ).toThrow(RangeError);
    expect(() => planTasks({ runs: 1, skills: [1], seed: "", probes: 0, profile: "full" })).toThrow(
      RangeError,
    );
    const long = "s".repeat(121);
    expect(() =>
      planTasks({ runs: 1, skills: [1], seed: long, probes: 0, profile: "full" }),
    ).toThrow(RangeError);
  });
});
