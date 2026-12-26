import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, resolve } from "node:path";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { createPipeline } from "../core/effects/pipeline";
import { type Command, parseCommand, USAGE } from "./args";
import { planTasks, playedWith, runTask, type SimArgs, type TaskResult } from "./batch";
import { DEALT, playDealt } from "./dealt";
import { fitThrows, formatFit } from "./fit";
import { formatForms, measureForm } from "./form";
import { type Chunk, type ChunkDone, runPool } from "./pool";
import { playProbe, probeOf } from "./probes";
import { buildReport, exitCodeOf, formatReport } from "./report";
import { simulateRun } from "./run";
import { readThrowLog, writeThrowLog } from "./throw-log";

/**
 * The simulator's command line, `pnpm sim` (see `args.ts`). The script bundles this file for Node
 * and runs it: the main thread plans the tasks, hands them out in chunks to worker threads (this
 * same file), and builds the report from their results in task order, so the report is the same
 * for any number of workers. It writes the JSON report, prints the summary, and exits with 1 when
 * any run threw.
 */

/** Tasks a worker takes at a time. */
const CHUNK = 8;

if (isMainThread) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 2;
    },
  );
} else {
  serve(workerData as SimArgs);
}

async function main(argv: readonly string[]): Promise<number> {
  const command = parseCommand(argv);
  if (command.mode === "help") {
    console.log(USAGE);
    return 0;
  }
  if (command.mode === "form") return showForm(command);
  if (command.mode === "fit") {
    const throws = readThrowLog(readFileSync(resolve(command.file), "utf8"));
    const fit = fitThrows(throws, command.seed);
    console.log(formatFit(fit));
    return fit.problems.length === 0 ? 0 : 1;
  }
  if (command.mode === "replay") {
    const { seed, skill, probe, variant } = command;
    const { wants } = command;
    const options = { ...playedWith(command), ...(wants === undefined ? {} : { wants }) };
    try {
      const log =
        probe === null || variant === null
          ? simulateRun(seed, skill, options)
          : probe === DEALT
            ? playDealt(seed, skill, options)
            : playProbe(probeOf(probe), findVariant(probe, variant), seed, skill, options);
      console.log(JSON.stringify(log, null, 2));
      return 0;
    } catch (error) {
      console.error(`The ${probe === null ? "run" : "probe leg"} of seed "${seed}" threw:`);
      console.error(error instanceof Error ? (error.stack ?? error.message) : error);
      return 1;
    }
  }

  const { args, out } = command;
  const tasks = planTasks(args);
  const workers = Math.max(
    1,
    Math.min(command.workers ?? availableParallelism() - 1, Math.ceil(tasks.length / CHUNK)),
  );
  const started = performance.now();
  const results = workers === 1 ? runHere(args, tasks.length) : await runInWorkers(args, workers);
  const seconds = (performance.now() - started) / 1000;
  const report = buildReport(args, results, PLACEHOLDER_LADDER, GAME_CONTENT);

  const path = resolve(out);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`);
  console.log(formatReport(report));
  console.log("");
  console.log(
    `${tasks.length} tasks in ${seconds.toFixed(1)} s with ${workers} worker${workers === 1 ? "" : "s"}. JSON report: ${path}`,
  );
  return exitCodeOf(report);
}

function showForm(command: Extract<Command, { mode: "form" }>): number {
  const { bot, darts, skills, seed, throws } = command;
  const effects = createPipeline(command.with.map((id) => GAME_CONTENT.createEffect(id, id)));
  const forms = skills.map((skill) => ({
    skill,
    form: measureForm(bot, skill, darts, seed, { effects, hurry: command.hurry }),
  }));
  console.log(formatForms(bot, darts, forms, command.with));
  const first = forms[0];
  if (throws !== null && first !== undefined) {
    const path = resolve(throws);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, writeThrowLog(first.form.throws));
    console.log(`\nSkill ${first.skill}'s throws: ${path}`);
  }
  return 0;
}

function findVariant(probe: string, variant: string) {
  const found = probeOf(probe).variants.find((v) => v.id === variant);
  if (found === undefined) throw new RangeError(`probe ${probe} has no variant ${variant}`);
  return found;
}

function runHere(args: SimArgs, count: number): TaskResult[] {
  const tasks = planTasks(args);
  const results: TaskResult[] = [];
  const options = playedWith(args);
  const progress = progressMeter(count);
  for (const task of tasks) {
    results.push(runTask(task, args.seed, options));
    progress(results.length);
  }
  return results;
}

function runInWorkers(args: SimArgs, count: number): Promise<TaskResult[]> {
  const total = planTasks(args).length;
  return runPool<TaskResult>(
    total,
    CHUNK,
    count,
    () => {
      const worker = new Worker(new URL(import.meta.url), { workerData: args });
      return {
        send: (chunk) => worker.postMessage(chunk),
        stop: () => void worker.terminate(),
        listen: (on) => {
          worker.on("message", on.message);
          worker.on("error", on.error);
          worker.on("exit", on.exit);
        },
      };
    },
    progressMeter(total),
  );
}

/** A worker: plays the chunks of tasks the main thread sends, and sends back their results. */
function serve(args: SimArgs): void {
  const tasks = planTasks(args);
  const options = playedWith(args);
  parentPort?.on("message", (chunk: Chunk) => {
    const results = tasks
      .slice(chunk.from, chunk.to)
      .map((task) => runTask(task, args.seed, options));
    parentPort?.postMessage({ ...chunk, results } satisfies ChunkDone<TaskResult>);
  });
}

/** Prints how far the batch has got to stderr, every tenth of the way. */
function progressMeter(total: number): (done: number) => void {
  let shown = 0;
  return (done) => {
    const tenth = Math.floor((done / total) * 10);
    if (tenth > shown) {
      shown = tenth;
      process.stderr.write(`  ${done}/${total} tasks\n`);
    }
  };
}
