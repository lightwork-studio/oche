import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { planTasks, playedWith, runTask, type SimArgs, type TaskResult } from "./batch";
import { buildReport, type SkillReport } from "./report";

/**
 * The balance's targets on league night, over a sample small enough for the test suite. The large
 * reports are in `docs/balance/`; this fails when a change to the game takes a target well away. So the
 * limits leave `ROOM` for what a sample of this size can be off by: a rate of 0.2 over 400 runs has a
 * standard error of 2 points, and one of a half over 300 runs 2.9.
 */
export const ROOM = 0.07;

/** The runs one test plays, so that none takes too long. */
export const STRETCH = 100;

/** `runs` league nights of the human bot at `skill`, played a stretch at a time. */
export function leagueNights(skill: number, runs: number) {
  const args: SimArgs = {
    ...{ runs, skills: [skill], seed: "balance" },
    ...{ probes: 0, profile: "full", tier: "thursday" },
  };
  const tasks = planTasks(args);
  const results: TaskResult[] = [];
  return {
    /** The first run of each stretch. */
    stretches: Array.from({ length: Math.ceil(runs / STRETCH) }, (_, i) => i * STRETCH),
    play: (from: number): void => {
      for (const task of tasks.slice(from, from + STRETCH)) {
        results.push(runTask(task, args.seed, playedWith(args)));
      }
    },
    /** What `simulate` would report of all of them. */
    report: (): SkillReport => {
      const { skills, failures } = buildReport(args, results, PLACEHOLDER_LADDER, GAME_CONTENT);
      const [report] = skills;
      if (report === undefined || failures.length > 0 || report.runs !== runs) {
        throw new Error(`played ${report?.runs} of ${runs} runs, and ${failures.length} failed`);
      }
      return report;
    },
  };
}
