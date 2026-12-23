import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { planTasks, runTask, type SimArgs, type TaskResult, unlockedOf } from "./batch";
import { PROBES, type Probe } from "./probes";
import { buildReport, type SimReport } from "./report";
import type { SimOptions } from "./run";

/**
 * Plays a whole batch in this thread and reports it. The command line (`cli.ts`) spreads the same
 * tasks over worker threads instead, and builds the same report from their results.
 */
export function simulate(
  args: SimArgs,
  options: SimOptions = {},
  probes: readonly Probe[] = PROBES,
): SimReport {
  const tasks = planTasks(args, probes);
  const played = { unlocked: unlockedOf(args.profile, options.content), ...options };
  const results: TaskResult[] = tasks.map((task) => runTask(task, args.seed, played, probes));
  return buildReport(
    args,
    results,
    options.ladder ?? PLACEHOLDER_LADDER,
    options.content ?? GAME_CONTENT,
    probes,
  );
}
