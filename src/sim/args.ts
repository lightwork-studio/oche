import type { SimArgs } from "./batch";
import { assertArgs, SIM_PROFILES, type SimProfile } from "./batch";
import { MAX_SKILL, MIN_SKILL } from "./policy";

/**
 * The simulator's command line (`pnpm sim`):
 *
 * ```
 * pnpm sim [--runs 100] [--skill 1..5] [--seed oche] [--profile full] [--probes 0] [--workers auto]
 *   [--out <file>]
 * pnpm sim --replay <seed> --skill <n> [--profile full] [--probe <id> --variant <id>]
 * ```
 *
 * - `--runs`: runs at each skill.
 * - `--skill`: one skill (`3`), a range (`1..5`) or a list (`1,3,5`), each from 1 to 5.
 * - `--seed`: the base seed every run's seed is made from.
 * - `--profile`: `full` for a player with every upgrade unlocked, `new` for one on their first run.
 * - `--probes`: legs for each variant of each probe, at each skill (`probes.ts`). 0 runs none.
 * - `--workers`: worker threads, or `auto` for one fewer than the machine's cores. The report is the
 *   same for any number.
 * - `--out`: where to write the JSON report. The summary goes to the terminal.
 * - `--replay`: plays the one run (or, with `--probe` and `--variant`, the one probe leg) of that
 *   seed, as the batch did, and prints its log or its error.
 */
export type Command =
  | {
      readonly mode: "batch";
      readonly args: SimArgs;
      /** Worker threads, or null for `auto`. */
      readonly workers: number | null;
      readonly out: string;
    }
  | {
      readonly mode: "replay";
      readonly seed: string;
      readonly skill: number;
      readonly profile: SimProfile;
      readonly probe: string | null;
      readonly variant: string | null;
    }
  | { readonly mode: "help" };

export const DEFAULTS = Object.freeze({
  runs: 100,
  skills: "1..5",
  seed: "oche",
  profile: "full",
  probes: 0,
  out: "test-results/sim/report.json",
});

const FLAGS = [
  "runs",
  "skill",
  "seed",
  "profile",
  "probes",
  "workers",
  "out",
  "replay",
  "probe",
  "variant",
];

/** Reads the command line's arguments (without the program). Throws a `RangeError` for bad ones. */
export function parseCommand(argv: readonly string[]): Command {
  const flags = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (arg === "--help" || arg === "-h") return { mode: "help" };
    if (arg === "--") continue;
    const match = /^--([a-z]+)(?:=(.*))?$/.exec(arg);
    const name = match?.[1];
    if (match === null || name === undefined || !FLAGS.includes(name)) {
      throw new RangeError(`unknown argument: ${arg}`);
    }
    if (flags.has(name)) throw new RangeError(`--${name} is given twice`);
    const value = match[2] ?? argv[++i];
    if (value === undefined || value === "") throw new RangeError(`--${name} needs a value`);
    flags.set(name, value);
  }

  const replay = flags.get("replay");
  if (replay !== undefined) {
    for (const name of ["runs", "probes", "workers", "out"]) {
      if (flags.has(name)) throw new RangeError(`--${name} doesn't go with --replay`);
    }
    const skills = parseSkills(flags.get("skill") ?? "");
    const skill = skills[0];
    if (skill === undefined || skills.length !== 1) {
      throw new RangeError("--replay needs the one --skill the run was played at");
    }
    const probe = flags.get("probe") ?? null;
    const variant = flags.get("variant") ?? null;
    if ((probe === null) !== (variant === null)) {
      throw new RangeError("--probe and --variant go together");
    }
    const profile = parseProfile(flags.get("profile"));
    return { mode: "replay", seed: replay, skill, profile, probe, variant };
  }
  for (const name of ["probe", "variant"]) {
    if (flags.has(name)) throw new RangeError(`--${name} only goes with --replay`);
  }

  const args: SimArgs = {
    runs: parseCount(flags.get("runs") ?? String(DEFAULTS.runs), "--runs"),
    skills: parseSkills(flags.get("skill") ?? DEFAULTS.skills),
    seed: flags.get("seed") ?? DEFAULTS.seed,
    probes: parseCount(flags.get("probes") ?? String(DEFAULTS.probes), "--probes"),
    profile: parseProfile(flags.get("profile")),
  };
  assertArgs(args);
  const workers = flags.get("workers") ?? "auto";
  return {
    mode: "batch",
    args,
    workers: workers === "auto" ? null : parseCount(workers, "--workers", 1),
    out: flags.get("out") ?? DEFAULTS.out,
  };
}

/** `3`, `1..5` or `1,3,5`, in the order given (a range counts up). */
export function parseSkills(text: string): number[] {
  const range = /^(\d+)\.\.(\d+)$/.exec(text);
  let skills: number[];
  if (range !== null) {
    const from = Number(range[1]);
    const to = Number(range[2]);
    if (from > to) throw new RangeError(`--skill ${text} counts down`);
    skills = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  } else if (/^\d+(,\d+)*$/.test(text)) {
    skills = text.split(",").map(Number);
  } else {
    throw new RangeError(`--skill takes 3, 1..5 or 1,3,5: ${text || "nothing"}`);
  }
  for (const skill of skills) {
    if (skill < MIN_SKILL || skill > MAX_SKILL) {
      throw new RangeError(`each skill is from ${MIN_SKILL} to ${MAX_SKILL}: ${skill}`);
    }
  }
  return skills;
}

function parseProfile(text: string = DEFAULTS.profile): SimProfile {
  const profile = SIM_PROFILES.find((p) => p === text);
  if (profile === undefined) {
    throw new RangeError(`--profile takes ${SIM_PROFILES.join(" or ")}: ${text}`);
  }
  return profile;
}

function parseCount(text: string, what: string, min = 0): number {
  if (!/^\d+$/.test(text) || Number(text) < min) {
    throw new RangeError(`${what} takes a whole number from ${min}: ${text}`);
  }
  return Number(text);
}

export const USAGE = `Plays Oche runs headless with a bot and reports the balance.

  pnpm sim [--runs ${DEFAULTS.runs}] [--skill ${DEFAULTS.skills}] [--seed ${DEFAULTS.seed}] [--profile ${DEFAULTS.profile}] [--probes ${DEFAULTS.probes}] [--workers auto] [--out ${DEFAULTS.out}]
  pnpm sim --replay <seed> --skill <n> [--profile ${DEFAULTS.profile}] [--probe <id> --variant <id>]

  --runs     runs at each skill
  --skill    one skill (3), a range (1..5) or a list (1,3,5), from ${MIN_SKILL} to ${MAX_SKILL}
  --seed     the base seed every run's seed is made from
  --profile  full: every upgrade is unlocked; new: only what a new player starts with
  --probes   legs for each variant of each paired probe, at each skill (0: none)
  --workers  worker threads, or auto; the report is the same for any number
  --out      where to write the JSON report; the summary is printed
  --replay   plays one run (or probe leg) of that seed again and prints its log or error

It exits with 1 when any run throws, and prints the seed and the command to replay it.`;
