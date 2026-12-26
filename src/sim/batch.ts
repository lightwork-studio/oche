import { GAME_CONTENT } from "../core/content/game";
import type { ContentRegistry } from "../core/content/registry";
import { FIRST_STYLE, hasStyle, STYLES } from "../core/content/styles";
import { hasTier, TIERS } from "../core/content/tiers";
import { NEW_PROFILE } from "../core/meta/profile";
import { openUpgrades } from "../core/meta/unlocks";
import { DAILY_TIER, dailyStyle, isDay } from "../core/run/daily";
import { type BotKind, DEFAULT_BOT } from "./bots";
import { DEALT_PER_TASK, type DealtLeg, dealtSeed, playDealt } from "./dealt";
import { MAX_SKILL, MIN_SKILL } from "./policy";
import { PROBES, type Probe, playProbe, probeOf, probeSeed } from "./probes";
import { type LegLog, type RunLog, type SimOptions, simulateRun } from "./run";

/**
 * A batch of simulated runs and probe legs, as a list of independent tasks. Each task is seeded
 * from the base seed and its place, so any task plays the same alone, in any order, in any worker,
 * and a run that throws can be replayed from its seed alone (`pnpm sim --replay <seed> --skill <n>`).
 */
export interface SimArgs {
  /** Runs at each skill. */
  readonly runs: number;
  /** The skills to play, each from 1 to 5. */
  readonly skills: readonly number[];
  /** The base seed every run and probe seed is made from. */
  readonly seed: string;
  /** Legs for each variant of each probe, at each skill. 0 runs no probes. */
  readonly probes: number;
  /** What the runs can draw from. */
  readonly profile: SimProfile;
  /** The starting style of the runs and the dealt legs, by ID: the first when left out. */
  readonly style?: string;
  /** The difficulty tier of the runs, by ID: the ladder as it is written, without spare legs, when left out. */
  readonly tier?: string;
  /**
   * The day whose daily run every run is a try at. The style and the tier are then the day's, and every
   * upgrade is unlocked.
   */
  readonly daily?: string;
  /** Dealt legs at each skill, for the outlier report (`outliers.ts`). None when left out. */
  readonly outliers?: number;
  /**
   * The upgrades of a build, by ID. Every run is then played twice: as the bot shops by itself, and as it
   * shops when it wants these above all others. None when left out.
   */
  readonly wants?: readonly string[];
  /** Who plays: `DEFAULT_BOT` when left out. */
  readonly bot?: BotKind;
  /** How much the human bot minds the clock: 1 when left out (`hurriedBy`). */
  readonly hurry?: number;
}

/**
 * Whose runs they are: a player's who has unlocked everything (`full`), or one's who has just started
 * and has only what is open from the first run (`new`). It changes the shops' offers and nothing
 * else, so the probes and the dealt legs, which have no shop, play the same for both.
 */
export const SIM_PROFILES = ["full", "new"] as const;
export type SimProfile = (typeof SIM_PROFILES)[number];

/** The upgrades a run of `profile` starts with unlocked. */
export function unlockedOf(
  profile: SimProfile,
  content: ContentRegistry = GAME_CONTENT,
): readonly string[] {
  return profile === "new"
    ? openUpgrades(NEW_PROFILE, content)
    : content.ofKind("upgrade").map((d) => d.id);
}

/** The options a batch's tasks are played with. */
export function playedWith(
  args: Pick<SimArgs, "profile" | "style" | "tier" | "daily" | "bot" | "hurry">,
  options: SimOptions = {},
): SimOptions {
  return {
    unlocked: unlockedOf(args.profile, options.content),
    ...options,
    style: args.style ?? options.style ?? FIRST_STYLE,
    ...(args.tier === undefined ? {} : { tier: args.tier }),
    ...(args.daily === undefined ? {} : { daily: args.daily }),
    bot: args.bot ?? options.bot ?? DEFAULT_BOT,
    hurry: args.hurry ?? options.hurry ?? 1,
  };
}

export type SimTask =
  | { readonly kind: "run"; readonly skill: number; readonly index: number }
  /** The same run again, by a bot that wants a build (`SimArgs.wants`). */
  | {
      readonly kind: "wanting";
      readonly skill: number;
      readonly index: number;
      readonly wants: readonly string[];
    }
  | {
      readonly kind: "probe";
      readonly probe: string;
      readonly variant: string;
      readonly skill: number;
      readonly index: number;
    }
  /** Dealt legs `index` up to `index + legs`. A leg is too short to be a task of its own. */
  | {
      readonly kind: "dealt";
      readonly skill: number;
      readonly index: number;
      readonly legs: number;
    };

export type TaskResult =
  | {
      readonly kind: "run" | "wanting";
      readonly task: SimTask;
      readonly ok: true;
      readonly log: RunLog;
    }
  | { readonly kind: "probe"; readonly task: SimTask; readonly ok: true; readonly log: LegLog }
  | {
      readonly kind: "dealt";
      readonly task: SimTask;
      readonly ok: true;
      readonly log: readonly DealtLeg[];
    }
  | {
      readonly kind: SimTask["kind"];
      readonly task: SimTask;
      readonly ok: false;
      readonly seed: string;
      readonly error: string;
    };

/** The seed of the `index`th run (from 0) at `skill`. */
export function runSeed(base: string, skill: number, index: number): string {
  return `${base}/s${skill}/${index}`;
}

/** Every task of a batch, in the order the report reads them: runs, then the same with a build, probes, dealt legs. */
export function planTasks(args: SimArgs, probes: readonly Probe[] = PROBES): SimTask[] {
  assertArgs(args);
  const tasks: SimTask[] = [];
  for (const skill of args.skills) {
    for (let index = 0; index < args.runs; index++) tasks.push({ kind: "run", skill, index });
  }
  const { wants } = args;
  for (const skill of wants === undefined ? [] : args.skills) {
    for (let index = 0; index < args.runs; index++) {
      tasks.push({ kind: "wanting", skill, index, wants: wants ?? [] });
    }
  }
  for (const probe of args.probes > 0 ? probes : []) {
    for (const variant of probe.variants) {
      for (const skill of args.skills) {
        for (let index = 0; index < args.probes; index++) {
          tasks.push({ kind: "probe", probe: probe.id, variant: variant.id, skill, index });
        }
      }
    }
  }
  const dealt = args.outliers ?? 0;
  for (const skill of dealt > 0 ? args.skills : []) {
    for (let index = 0; index < dealt; index += DEALT_PER_TASK) {
      const legs = Math.min(DEALT_PER_TASK, dealt - index);
      tasks.push({ kind: "dealt", skill, index, legs });
    }
  }
  return tasks;
}

/** The seed a task plays, or its first leg's for dealt legs. */
export function taskSeed(task: SimTask, base: string, probes: readonly Probe[] = PROBES): string {
  switch (task.kind) {
    case "run":
    case "wanting":
      return runSeed(base, task.skill, task.index);
    case "probe":
      return probeSeed(base, probeOf(task.probe, probes), task.index);
    case "dealt":
      return dealtSeed(base, task.skill, task.index);
  }
}

/** Plays one task. A task that throws comes back as a failure with its seed and the error. */
export function runTask(
  task: SimTask,
  base: string,
  options: SimOptions = {},
  probes: readonly Probe[] = PROBES,
): TaskResult {
  let seed = taskSeed(task, base, probes);
  try {
    if (task.kind === "run") {
      return { kind: "run", task, ok: true, log: simulateRun(seed, task.skill, options) };
    }
    if (task.kind === "wanting") {
      const { wants } = task;
      return {
        kind: "wanting",
        task,
        ok: true,
        log: simulateRun(seed, task.skill, { ...options, wants }),
      };
    }
    if (task.kind === "dealt") {
      const log: DealtLeg[] = [];
      for (let i = 0; i < task.legs; i++) {
        seed = dealtSeed(base, task.skill, task.index + i);
        log.push(playDealt(seed, task.skill, options));
      }
      return { kind: "dealt", task, ok: true, log };
    }
    const probe = probeOf(task.probe, probes);
    const variant = probe.variants.find((v) => v.id === task.variant);
    if (variant === undefined) throw new RangeError(`probe ${probe.id} has no ${task.variant}`);
    return {
      kind: "probe",
      task,
      ok: true,
      log: playProbe(probe, variant, seed, task.skill, options),
    };
  } catch (error) {
    const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
    return { kind: task.kind, task, ok: false, seed, error: text };
  }
}

/** The longest base seed, which leaves room for what run and probe seeds add to it. */
export const MAX_BASE_SEED = 120;

/** The most runs or probe legs per skill a batch takes. */
export const MAX_RUNS = 1_000_000;

/** Throws a `RangeError` for arguments a batch can't take. */
export function assertArgs(args: SimArgs): void {
  for (const [value, what] of [
    [args.runs, "runs"],
    [args.probes, "probes"],
    [args.outliers ?? 0, "outliers"],
  ] as const) {
    if (!Number.isInteger(value) || value < 0 || value > MAX_RUNS) {
      throw new RangeError(`${what} must be a whole number from 0 to ${MAX_RUNS}: ${value}`);
    }
  }
  if (!SIM_PROFILES.includes(args.profile)) {
    throw new RangeError(`the profile is ${SIM_PROFILES.join(" or ")}: ${args.profile}`);
  }
  if (args.style !== undefined && !hasStyle(args.style)) {
    throw new RangeError(
      `the style is one of ${STYLES.map((s) => s.id).join(", ")}: ${args.style}`,
    );
  }
  if (args.tier !== undefined && !hasTier(args.tier)) {
    throw new RangeError(`the tier is one of ${TIERS.map((t) => t.id).join(", ")}: ${args.tier}`);
  }
  if (args.daily !== undefined) {
    if (!isDay(args.daily)) throw new RangeError(`a day is written as 2026-12-24: ${args.daily}`);
    if (args.style !== dailyStyle(args.daily) || args.tier !== DAILY_TIER) {
      throw new RangeError("the daily run has a style and a tier of its own");
    }
    if (args.profile !== "full") throw new RangeError("the daily run is the same for everybody");
  }
  if (args.wants !== undefined) {
    if (args.wants.length === 0) throw new RangeError("a build has at least one upgrade");
    for (const id of args.wants) {
      if (!GAME_CONTENT.has(id) || GAME_CONTENT.get(id).kind !== "upgrade") {
        throw new RangeError(`${id} is no upgrade`);
      }
    }
  }
  // Their rivals are set by hand or as strong as the bot, so a tier would change nothing.
  if (args.tier !== undefined && (args.probes > 0 || (args.outliers ?? 0) > 0)) {
    throw new RangeError("a tier changes whole runs only, not the probes or the dealt legs");
  }
  // They measure upgrades against each other, four of them at once in some, with the plain style.
  if (args.probes > 0 && (args.style ?? FIRST_STYLE) !== FIRST_STYLE) {
    throw new RangeError(`the probes are played with ${FIRST_STYLE} only`);
  }
  if (args.skills.length === 0) throw new RangeError("give at least one skill");
  for (const skill of args.skills) {
    if (!Number.isInteger(skill) || skill < MIN_SKILL || skill > MAX_SKILL) {
      throw new RangeError(
        `skill must be a whole number from ${MIN_SKILL} to ${MAX_SKILL}: ${skill}`,
      );
    }
  }
  if (new Set(args.skills).size !== args.skills.length) {
    throw new RangeError("a skill is listed twice");
  }
  // Run and probe seeds add their place to the base seed, and a run seed holds 200 characters.
  if (args.seed === "" || args.seed.length > MAX_BASE_SEED) {
    throw new RangeError(`the base seed must be 1 to ${MAX_BASE_SEED} characters`);
  }
}
