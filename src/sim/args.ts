import { FIRST_STYLE, hasStyle, STYLES } from "../core/content/styles";
import { hasTier, TIERS } from "../core/content/tiers";
import { DAILY_TIER, dailyStyle, isDay } from "../core/run/daily";
import type { SimArgs } from "./batch";
import { assertArgs, SIM_PROFILES, type SimProfile } from "./batch";
import { BOT_KINDS, type BotKind, DEFAULT_BOT } from "./bots";
import { MAX_SKILL, MIN_SKILL } from "./policy";

/**
 * The simulator's command line (`pnpm sim`):
 *
 * ```
 * pnpm sim [--runs 100] [--skill 1..5] [--seed oche] [--profile full] [--style house-darts]
 *   [--tier <id>] [--probes 0] [--workers auto] [--out <file>]
 * pnpm sim --outliers <legs> [the same options]
 * pnpm sim --form <darts> [--skill 1..5] [--seed oche] [--with <ids>] [--throws <file>]
 * pnpm sim --fit <file> [--seed oche]
 * pnpm sim --replay <seed> --skill <n> [--profile full] [--style house-darts] [--tier <id>]
 *   [--probe <id> --variant <id>]
 * ```
 *
 * - `--runs`: runs at each skill.
 * - `--skill`: one skill (`3`), a range (`1..5`) or a list (`1,3,5`), each from 1 to 5.
 * - `--seed`: the base seed every run's seed is made from.
 * - `--profile`: `full` for a player with every upgrade unlocked, `new` for one on their first run.
 * - `--style`: the starting style the runs and the dealt legs are played with, by its ID.
 * - `--tier`: the difficulty tier the runs are played on, by its ID. Without it they play the ladder as
 *   it is written with no spare leg.
 * - `--daily`: the day whose daily run every run is a try at (`core/run/daily.ts`), such as `2026-12-24`.
 *   It takes no style, tier or profile, since that run has its own, and goes with a replay too.
 * - `--wants`: the upgrades of a build, by ID (`all-on-red,bullseye-lens`). Every run is played a second
 *   time by a bot that wants these above all others, to see whether the build is one everybody must go
 *   for. A replay with it plays that bot's run.
 * - `--probes`: legs for each variant of each probe, at each skill (`probes.ts`). 0 runs none.
 * - `--outliers`: dealt legs at each skill, for the outlier report (`outliers.ts`). With it, no runs
 *   are played unless `--runs` asks for them.
 * - `--bot`: who plays, `human` or `quick` (`bots.ts`). Goes with everything but `--fit`.
 * - `--hurry`: how much the human bot minds the clock, 1 as it is set. `0.67` and `1.33` show how far a
 *   result rests on that guess (`docs/simulator.md`). Goes with everything but `--fit`.
 * - `--form`: how well and how fast each skill throws on its own, over this many darts (`form.ts`).
 *   `--with` puts content in force, by its IDs (`last-call,gold-watch`), to see what the bot makes
 *   of it. `--throws` also writes one skill's darts to a throw log (`throw-log.ts`).
 * - `--fit`: finds the human bot that throws like a throw log (`fit.ts`).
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
      readonly mode: "form";
      readonly darts: number;
      readonly skills: readonly number[];
      readonly seed: string;
      readonly bot: BotKind;
      readonly hurry: number;
      /** The content in force, by ID. */
      readonly with: readonly string[];
      /** Where to write the throws, or null. */
      readonly throws: string | null;
    }
  | { readonly mode: "fit"; readonly file: string; readonly seed: string }
  | {
      readonly mode: "replay";
      readonly seed: string;
      readonly skill: number;
      readonly profile: SimProfile;
      readonly style?: string;
      readonly tier?: string;
      readonly daily?: string;
      readonly bot?: BotKind;
      readonly hurry?: number;
      readonly wants?: readonly string[];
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

/** The flags each way of running takes besides `--bot` and `--hurry`, by the flag that asks for it. */
const MODES: Readonly<Record<string, readonly string[]>> = {
  form: ["skill", "seed", "with", "throws"],
  fit: ["seed"],
};

const FLAGS = [
  "outliers",
  "bot",
  "hurry",
  "form",
  "with",
  "throws",
  "fit",
  "runs",
  "skill",
  "seed",
  "profile",
  "style",
  "tier",
  "daily",
  "wants",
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

  const bot = flags.has("bot") ? parseBot(flags.get("bot") ?? "") : undefined;
  const hurry = flags.has("hurry") ? parseHurry(flags.get("hurry") ?? "") : undefined;
  for (const [mode, takes] of Object.entries(MODES)) {
    if (!flags.has(mode)) continue;
    const other = [...flags.keys()].find(
      (f) => f !== mode && !takes.includes(f) && !(["bot", "hurry"].includes(f) && mode === "form"),
    );
    if (other !== undefined) throw new RangeError(`--${other} doesn't go with --${mode}`);
  }
  const seed = flags.get("seed") ?? DEFAULTS.seed;
  const daily = flags.get("daily");
  for (const name of ["style", "tier", "profile"]) {
    if (daily !== undefined && flags.has(name)) {
      throw new RangeError(`--${name} doesn't go with --daily, which has its own`);
    }
  }
  const night = daily === undefined ? {} : parseDaily(daily);
  const style = flags.has("style") ? { style: parseStyle(flags.get("style") ?? "") } : {};
  const tier = flags.has("tier") ? { tier: parseTier(flags.get("tier") ?? "") } : {};
  const wants = flags.has("wants") ? { wants: (flags.get("wants") ?? "").split(",") } : {};
  const fit = flags.get("fit");
  if (fit !== undefined) return { mode: "fit", file: fit, seed };
  const form = flags.get("form");
  const throws = flags.get("throws") ?? null;
  if (form !== undefined) {
    const skills = parseSkills(flags.get("skill") ?? DEFAULTS.skills);
    if (throws !== null && skills.length !== 1) {
      throw new RangeError("--throws needs the one --skill whose darts to write");
    }
    const darts = parseCount(form, "--form", 1);
    const ids = flags.get("with")?.split(",") ?? [];
    return {
      mode: "form",
      darts,
      skills,
      seed,
      bot: bot ?? DEFAULT_BOT,
      hurry: hurry ?? 1,
      with: ids,
      throws,
    };
  }
  for (const name of ["with", "throws"]) {
    if (flags.has(name)) throw new RangeError(`--${name} only goes with --form`);
  }

  const replay = flags.get("replay");
  if (replay !== undefined) {
    for (const name of ["runs", "probes", "outliers", "workers", "out"]) {
      if (flags.has(name)) throw new RangeError(`--${name} doesn't go with --replay`);
    }
    const skills = parseSkills(flags.get("skill") ?? "");
    const skill = skills[0];
    if (skill === undefined || skills.length !== 1) {
      throw new RangeError("--replay needs the one --skill the run was played at");
    }
    const probe = flags.get("probe") ?? null;
    const variant = flags.get("variant") ?? null;
    if (daily !== undefined && probe !== null) {
      throw new RangeError("--daily is for whole runs only");
    }
    if ((probe === null) !== (variant === null)) {
      throw new RangeError("--probe and --variant go together");
    }
    if (wants.wants !== undefined && probe !== null) {
      throw new RangeError("--wants is for whole runs only");
    }
    return {
      mode: "replay",
      seed: replay,
      skill,
      profile: parseProfile(flags.get("profile")),
      ...style,
      ...tier,
      ...night,
      ...(bot === undefined ? {} : { bot }),
      ...(hurry === undefined ? {} : { hurry }),
      ...wants,
      probe,
      variant,
    };
  }
  for (const name of ["probe", "variant"]) {
    if (flags.has(name)) throw new RangeError(`--${name} only goes with --replay`);
  }

  const outliers = flags.get("outliers");
  const args: SimArgs = {
    runs: parseCount(
      flags.get("runs") ?? String(outliers === undefined ? DEFAULTS.runs : 0),
      "--runs",
    ),
    skills: parseSkills(flags.get("skill") ?? DEFAULTS.skills),
    seed,
    probes: parseCount(flags.get("probes") ?? String(DEFAULTS.probes), "--probes"),
    profile: parseProfile(flags.get("profile")),
    ...style,
    ...tier,
    ...night,
    ...(outliers === undefined ? {} : { outliers: parseCount(outliers, "--outliers", 1) }),
    ...(bot === undefined ? {} : { bot }),
    ...(hurry === undefined ? {} : { hurry }),
    ...wants,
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

function parseStyle(text: string): string {
  if (!hasStyle(text)) {
    throw new RangeError(`--style takes ${STYLES.map((s) => s.id).join(", ")}: ${text}`);
  }
  return text;
}

function parseTier(text: string): string {
  if (!hasTier(text)) {
    throw new RangeError(`--tier takes ${TIERS.map((t) => t.id).join(", ")}: ${text}`);
  }
  return text;
}

/** The daily run of `day`, with what it is played with. */
function parseDaily(day: string): { daily: string; style: string; tier: string } {
  if (!isDay(day)) throw new RangeError(`--daily takes a day such as 2026-12-24: ${day}`);
  return { daily: day, style: dailyStyle(day), tier: DAILY_TIER };
}

function parseBot(text: string): BotKind {
  const bot = BOT_KINDS.find((b) => b === text);
  if (bot === undefined) throw new RangeError(`--bot takes ${BOT_KINDS.join(" or ")}: ${text}`);
  return bot;
}

function parseHurry(text: string): number {
  const hurry = Number(text);
  if (!/^\d+(\.\d+)?$/.test(text) || hurry > MOST_HURRY) {
    throw new RangeError(`--hurry takes a number from 0 to ${MOST_HURRY}: ${text}`);
  }
  return hurry;
}

/** More than this and a bot aims several times worse the moment the clock starts. */
const MOST_HURRY = 3;

function parseCount(text: string, what: string, min = 0): number {
  if (!/^\d+$/.test(text) || Number(text) < min) {
    throw new RangeError(`${what} takes a whole number from ${min}: ${text}`);
  }
  return Number(text);
}

export const USAGE = `Plays Oche runs headless with a bot and reports the balance.

  pnpm sim [--runs ${DEFAULTS.runs}] [--skill ${DEFAULTS.skills}] [--seed ${DEFAULTS.seed}] [--profile ${DEFAULTS.profile}] [--style ${FIRST_STYLE}] [--tier <id>] [--probes ${DEFAULTS.probes}] [--workers auto] [--out ${DEFAULTS.out}]
  pnpm sim --outliers <legs> [the same options]
  pnpm sim --form <darts> [--skill ${DEFAULTS.skills}] [--seed ${DEFAULTS.seed}] [--with <ids>] [--throws <file>]
  pnpm sim --fit <file> [--seed ${DEFAULTS.seed}]
  pnpm sim --replay <seed> --skill <n> [--profile ${DEFAULTS.profile}] [--style ${FIRST_STYLE}] [--tier <id>] [--probe <id> --variant <id>]

  --runs     runs at each skill
  --skill    one skill (3), a range (1..5) or a list (1,3,5), from ${MIN_SKILL} to ${MAX_SKILL}
  --seed     the base seed every run's seed is made from
  --profile  full: every upgrade is unlocked; new: only what a new player starts with
  --style    the starting style: ${STYLES.map((s) => s.id).join(", ")}
  --tier     the difficulty tier of the runs: ${TIERS.map((t) => t.id).join(", ")}; without it, the
             ladder as it is written with no spare leg
  --daily    every run is a try at the daily run of this day (2026-12-24), which has its own style and tier
  --wants    a build, by ID (all-on-red,bullseye-lens): every run is played again by a bot that wants it
  --probes   legs for each variant of each paired probe, at each skill (0: none)
  --outliers what every upgrade, level, set, twist, habit, house rule and hazard is worth, from this
             many dealt legs at each skill, and which stand out (docs/simulator.md says how many)
  --bot      who plays: ${BOT_KINDS.join(" or ")} (default ${DEFAULT_BOT})
  --hurry    how much the human bot minds the clock, 1 as it is set: a guess to try out
  --form     how well and how fast each skill throws alone, over this many darts
  --with     with --form: upgrades, twists or hazards in force, by ID (last-call,gold-watch)
  --throws   with --form and one --skill: where to write its darts, as a throw log
  --fit      finds the human bot that throws like a throw log
  --workers  worker threads, or auto; the report is the same for any number
  --out      where to write the JSON report; the summary is printed
  --replay   plays one run (or probe leg) of that seed again and prints its log or error

It exits with 1 when any run throws, and prints the seed and the command to replay it. A fit exits
with 1 when no bot throws like the log.`;
