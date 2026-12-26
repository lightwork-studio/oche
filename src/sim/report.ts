import { characterOf } from "../core/content/cast";
import type { Ladder, LadderLeg } from "../core/content/ladder";
import type { ContentRegistry } from "../core/content/registry";
import { FIRST_STYLE, styleOf } from "../core/content/styles";
import { tierLadder, tierOf } from "../core/content/tiers";
import { FULL_SET } from "../core/content/traits";
import type { Risk } from "../core/run/choice";
import { setProgress } from "../core/run/sets";
import type { SimArgs, SimTask, TaskResult } from "./batch";
import { type BotKind, DEFAULT_BOT } from "./bots";
import { DEALT, type DealtLeg } from "./dealt";
import { formatOutliers, type OutlierReport, outlierReport } from "./outliers";
import { PROBES, type Probe, type ProbeComparison } from "./probes";
import type { LegLog, RunLog } from "./run";

/**
 * The simulator's report: plain JSON for tools, and a summary to read (`formatReport`).
 *
 * Everything in it comes from the logs, in task order, so the same arguments always give the same
 * report, however the tasks were split across workers. It holds no times.
 *
 * Legs are numbered from 1 here, as players count them. Rates are shares from 0 to 1, or null with
 * no samples, and every rate comes with its sample count.
 */
export interface SimReport {
  readonly version: 1;
  readonly args: SimArgs;
  /** Who played. */
  readonly bot: BotKind;
  /** Tasks that threw, with the seed to replay each. */
  readonly failures: readonly Failure[];
  readonly skills: readonly SkillReport[];
  readonly probes: readonly ProbeReport[];
  /** What each thing is worth, from dealt legs, or null without any. */
  readonly outliers: OutlierReport | null;
}

export interface Failure {
  readonly task: SimTask;
  readonly seed: string;
  readonly error: string;
}

/** A count of tries and wins. */
export interface Rate {
  readonly n: number;
  readonly won: number;
  /** `won / n`, or null when `n` is 0. */
  readonly rate: number | null;
}

/** A spread of values: their mean and three percentiles, or nulls without values. */
export interface Spread {
  readonly n: number;
  readonly mean: number | null;
  readonly p10: number | null;
  readonly p50: number | null;
  readonly p90: number | null;
}

export interface SkillReport {
  readonly skill: number;
  /** Runs played to their end. Failed runs are left out. */
  readonly runs: number;
  readonly won: Rate;
  /** The same runs played by a bot that wants a build (`SimArgs.wants`), or null without one. */
  readonly build: BuildReport | null;
  /** The runs that played the last leg, and how many of them held a full set there. */
  readonly fullSets: Reached;
  /** Legs won per run. */
  readonly legsWon: Spread;
  /** The runs that played a lost leg again with a spare, and how many of those were won. */
  readonly spared: Rate;
  /** What a run was worth to the player, with the tier's factor. */
  readonly total: Spread;
  /** Each leg of the ladder: who got there, who won it, and the gold either side of it. */
  readonly legs: readonly LegRow[];
  /** Each card over every leg with a choice: how often it was picked and won. */
  readonly cards: Readonly<Record<Risk, Rate>>;
  /** Each twist over every leg it was played in. */
  readonly twists: Readonly<Record<string, Rate>>;
  /** Each habit and house rule over every leg against somebody with it. */
  readonly quirks: Readonly<Record<string, Rate>>;
  readonly upgrades: readonly UpgradeRow[];
  readonly deadEnds: DeadEndReport;
  readonly pickLifts: PickLifts;
  /** The bot's darts the visit timer counted as misses, over every leg. */
  readonly timedOut: number;
}

/** What wanting a build does to the runs: `won` against `SkillReport.won`. */
export interface BuildReport {
  readonly won: Rate;
  /** The runs that played a leg holding all of it, and how many of those were won. */
  readonly held: Rate;
}

/** How many of `runs` got somewhere. */
export interface Reached {
  readonly runs: number;
  readonly got: number;
  readonly rate: number | null;
}

/**
 * How far the best upgrade's pick lift is from the median one, over the upgrades enough runs held to
 * tell (`MIN_PICKS`): no upgrade should win much more than the others (docs/balance).
 */
export interface PickLifts {
  /** The upgrades counted. */
  readonly upgrades: number;
  readonly median: number | null;
  readonly best: { readonly id: string; readonly pickLift: number } | null;
  /** The best over the median. */
  readonly ratio: number | null;
}

/** The runs that must have held an upgrade, with others to compare, for its pick lift to count. */
export const MIN_PICKS = 100;

export interface LegRow {
  /** From 1. */
  readonly leg: number;
  readonly venue: string;
  readonly opponent: string;
  /** All the runs, and those of them that got as far as this leg. */
  readonly reached: Reached;
  /** The times the leg was played, and won: the win rate per leg. A spare leg plays it again. */
  readonly played: Rate;
  readonly cards: Readonly<Record<Risk, Rate>>;
  readonly twists: Readonly<Record<string, Rate>>;
  /** The gold curve: gold held when the leg starts (after the shop), earned in it, and after it. */
  readonly gold: {
    readonly start: Spread;
    readonly earned: Spread;
    /** The card's reward paid for a win, over the legs won. */
    readonly purse: Spread;
    /** Gold held when the leg ends, its reward included, before the next shop. */
    readonly end: Spread;
  };
  /** The shop before the leg: gold spent (less refunds) and rerolls bought. */
  readonly shop: { readonly spent: Spread; readonly rerolls: Spread };
  /** Points per visit of three darts over the leg, for the bot and the opponent. */
  readonly average: { readonly player: number | null; readonly opponent: number | null };
}

/**
 * How an upgrade did. **Read the matched numbers, not the raw ones.**
 *
 * Raw rates are skewed by survivorship: an upgrade usually bought late only turns up in runs that
 * already got far, so its raw pick-to-win and legs won look good whatever it does. Each measure
 * here therefore comes with a baseline matched to where its holders were:
 * - **Leg lift** (`lift`) compares the legs played holding it with legs at the same ladder index
 *   played without it.
 * - **Pick lift** (`pickLift`) compares the runs that held it with runs that reached the leg where
 *   each of them first held it, but weren't holding it there.
 *
 * Both are 1 for an upgrade that changes nothing, above 1 when it helps. Balance work (M4.T7's
 * "pick-to-win no more than 1.5× the median") should read `pickLift`, with `lift` beside it, which
 * has far more samples. Where no run at a skill is won, pick-to-win carries no information: read
 * `lift` there.
 */
export interface UpgradeRow {
  readonly id: string;
  readonly name: string;
  /**
   * Runs that played a leg holding it, and won: the raw pick-to-win rate. Biased by survivorship
   * (see above).
   */
  readonly pickToWin: Rate;
  /** Legs won in those runs. Biased by survivorship like `pickToWin`. */
  readonly legsWon: Spread;
  /** The mean leg (from 1) its holders first held it in. */
  readonly firstLeg: number | null;
  /**
   * The holder runs with a matched baseline (some run reached their first-held leg without it),
   * and won. `pickLift` and `expectedWin` are over these runs.
   */
  readonly matchedRuns: Rate;
  /**
   * The run win rate the matched holders would have had without it: the mean, over them, of the
   * win rate of runs that played their first-held leg without holding it.
   */
  readonly expectedWin: number | null;
  /** The legs those baseline runs won, on the same matching: what `legsWon` should be compared with. */
  readonly expectedLegsWon: number | null;
  /** `matchedRuns.rate / expectedWin`: the survivorship-matched pick-to-win. */
  readonly pickLift: number | null;
  /**
   * Legs played holding it that have a matched baseline (a leg at the same index played without
   * it), and won. `expected` and `lift` are over exactly these legs.
   */
  readonly held: Rate;
  /**
   * The win rate those same legs would have without it: the mean, over them, of the win rate at
   * that leg among legs played without it.
   */
  readonly expected: number | null;
  /** `held.rate / expected`: the leg-matched lift. */
  readonly lift: number | null;
}

export interface DeadEndReport {
  /** The bot's visits begun on a score its scoring couldn't finish but the plain rules could. */
  readonly visits: number;
  /** Legs with at least one such visit. */
  readonly legs: number;
  /** Legs lost on such a score, by the score. */
  readonly lossesByScore: Readonly<Record<string, number>>;
  /** Such visits by upgrade held, for the upgrades that had any. */
  readonly visitsByUpgrade: Readonly<Record<string, number>>;
}

export interface ProbeReport {
  readonly id: string;
  readonly question: string;
  /** From 1. */
  readonly leg: number;
  readonly variants: readonly {
    readonly id: string;
    readonly skills: readonly ProbeRow[];
  }[];
  readonly comparisons: readonly {
    readonly variant: string;
    readonly baseline: string;
    readonly skills: readonly ProbeDelta[];
  }[];
  readonly ratios: readonly {
    readonly label: string;
    readonly skills: readonly { readonly skill: number; readonly ratio: number | null }[];
  }[];
}

export interface ProbeRow {
  readonly skill: number;
  readonly won: Rate;
  readonly average: { readonly player: number | null; readonly opponent: number | null };
  /** Gold the darts earned, and the card's reward. */
  readonly earned: number | null;
  readonly purse: number | null;
  readonly deadEndVisits: number;
  readonly deadEndLosses: number;
}

export interface ProbeDelta {
  readonly skill: number;
  readonly winRate: number | null;
  readonly playerAverage: number | null;
  readonly opponentAverage: number | null;
  readonly earned: number | null;
  readonly purse: number | null;
}

/** Builds the report from every task's result, in task order. */
export function buildReport(
  args: SimArgs,
  results: readonly TaskResult[],
  ladder: Ladder,
  content: ContentRegistry,
  probes: readonly Probe[] = PROBES,
): SimReport {
  const failures: Failure[] = [];
  const runs: RunLog[] = [];
  const wanting: RunLog[] = [];
  const probeLegs = new Map<string, LegLog[]>();
  const dealt = new Map<number, DealtLeg[]>(args.skills.map((skill) => [skill, []]));
  for (const result of results) {
    if (!result.ok) {
      failures.push({ task: result.task, seed: result.seed, error: result.error });
    } else if (result.kind === "run") {
      runs.push(result.log);
    } else if (result.kind === "wanting") {
      wanting.push(result.log);
    } else if (result.kind === "dealt") {
      dealt.get(result.task.skill)?.push(...result.log);
    } else if (result.kind === "probe" && result.task.kind === "probe") {
      const key = probeKey(result.task.probe, result.task.variant, result.task.skill);
      const list = probeLegs.get(key) ?? [];
      list.push(result.log);
      probeLegs.set(key, list);
    }
  }
  return {
    version: 1,
    args,
    bot: args.bot ?? DEFAULT_BOT,
    failures,
    skills: args.skills.map((skill) =>
      skillReport(
        skill,
        runs.filter((r) => r.skill === skill),
        args.tier === undefined ? ladder : tierLadder(ladder, args.tier),
        content,
        args.wants === undefined
          ? null
          : buildOf(
              wanting.filter((r) => r.skill === skill),
              args.wants,
            ),
      ),
    ),
    probes:
      args.probes > 0 ? probes.map((probe) => probeReport(probe, args.skills, probeLegs)) : [],
    outliers:
      (args.outliers ?? 0) > 0
        ? outlierReport(
            args.skills,
            args.outliers ?? 0,
            (skill) => dealt.get(skill) ?? [],
            ladder,
            content,
          )
        : null,
  };
}

function buildOf(runs: readonly RunLog[], wants: readonly string[]): BuildReport {
  const won = (r: RunLog) => ({ won: r.status === "won" });
  const held = runs.filter((r) => r.legs.some((l) => wants.every((id) => l.upgrades.includes(id))));
  return { won: rate(runs.map(won)), held: rate(held.map(won)) };
}

/** The runs whose last leg of the ladder was played, and of those the ones that held a full set in it. */
function fullSets(runs: readonly RunLog[], ladder: Ladder, content: ContentRegistry): Reached {
  const last = runs.flatMap((r) => r.legs.find((l) => l.leg === ladder.legs.length - 1) ?? []);
  const got = last.filter((l) =>
    setProgress(l.upgrades, content).some((s) => s.owned >= FULL_SET),
  ).length;
  return { runs: last.length, got, rate: share(got, last.length) };
}

function probeKey(probe: string, variant: string, skill: number): string {
  return `${probe}|${variant}|${skill}`;
}

function skillReport(
  skill: number,
  runs: readonly RunLog[],
  ladder: Ladder,
  content: ContentRegistry,
  build: BuildReport | null,
): SkillReport {
  const legs = runs.flatMap((r) => r.legs);
  const twists = twistRates(legs);
  const quirks = ratesBy(legs, (l) => l.quirk);
  const legRows = ladder.legs.map((def, i): LegRow => {
    const here = legs.filter((l) => l.leg === i);
    const shops = runs.flatMap((r) => r.shops.filter((s) => s.leg === i));
    const venue = ladder.venues.find((v) => v.id === def.venue);
    return {
      leg: i + 1,
      venue: venue?.name ?? def.venue,
      opponent: whoPlays(def),
      reached: reached(runs, i),
      played: rate(here),
      cards: cardRates(here),
      twists: twistRates(here),
      gold: {
        start: spread(here.map((l) => l.goldStart)),
        earned: spread(here.map((l) => l.earned)),
        purse: spread(here.filter((l) => l.won).map((l) => l.purse)),
        end: spread(here.map((l) => l.goldEnd)),
      },
      shop: {
        spent: spread(shops.map((s) => s.spent)),
        rerolls: spread(shops.map((s) => s.rerolls)),
      },
      average: averages(here),
    };
  });
  const spared = runs.filter((r) => r.spares > 0);
  const upgrades = upgradeRows(runs, legs, ladder, content);
  return {
    skill,
    runs: runs.length,
    won: {
      n: runs.length,
      won: runs.filter((r) => r.status === "won").length,
      rate: share(runs.filter((r) => r.status === "won").length, runs.length),
    },
    build,
    fullSets: fullSets(runs, ladder, content),
    legsWon: spread(runs.map((r) => r.legs.filter((l) => l.won).length)),
    spared: {
      n: spared.length,
      won: spared.filter((r) => r.status === "won").length,
      rate: share(spared.filter((r) => r.status === "won").length, spared.length),
    },
    total: spread(runs.map((r) => r.total)),
    legs: legRows,
    cards: cardRates(legs),
    twists,
    quirks,
    upgrades,
    pickLifts: pickLifts(upgrades),
    deadEnds: deadEnds(legs),
    timedOut: legs.reduce((n, l) => n + l.timedOut, 0),
  };
}

export function upgradeRows(
  runs: readonly RunLog[],
  legs: readonly LegLog[],
  ladder: Ladder,
  content: ContentRegistry,
): UpgradeRow[] {
  return content.ofKind("upgrade").map((def): UpgradeRow => {
    const holds = (l: LegLog): boolean => l.upgrades.includes(def.id);

    // Legs: each leg held, against legs at the same index played without it.
    const legBaseline = ladder.legs.map(
      (_, i) => rate(legs.filter((l) => l.leg === i && !holds(l))).rate,
    );
    const held = legs.filter((l) => holds(l) && legBaseline[l.leg] != null);
    const expected = meanOf(held.map((l) => legBaseline[l.leg] ?? 0));
    const heldRate = rate(held);

    // Runs: each holder, against runs that reached its first-held leg without holding it there.
    const holders = runs.flatMap((run) => {
      const first = run.legs.find(holds)?.leg;
      return first === undefined ? [] : [{ run, first }];
    });
    const runBaseline = ladder.legs.map((_, i) => {
      const others = runs.filter((r) => {
        const leg = r.legs.find((l) => l.leg === i);
        return leg !== undefined && !holds(leg);
      });
      return {
        win: rate(others.map((r) => ({ won: r.status === "won" }))).rate,
        legsWon: spread(others.map((r) => r.legs.filter((l) => l.won).length)).mean,
      };
    });
    const matched = holders.filter((h) => runBaseline[h.first]?.win != null);
    const matchedRuns = rate(matched.map((h) => ({ won: h.run.status === "won" })));
    const expectedWin = meanOf(matched.map((h) => runBaseline[h.first]?.win ?? 0));
    return {
      id: def.id,
      name: def.name,
      pickToWin: rate(holders.map((h) => ({ won: h.run.status === "won" }))),
      legsWon: spread(holders.map((h) => h.run.legs.filter((l) => l.won).length)),
      firstLeg: meanOf(holders.map((h) => h.first + 1)),
      matchedRuns,
      expectedWin,
      expectedLegsWon: meanOf(matched.map((h) => runBaseline[h.first]?.legsWon ?? 0)),
      pickLift: ratio(matchedRuns.rate, expectedWin),
      held: heldRate,
      expected,
      lift: ratio(heldRate.rate, expected),
    };
  });
}

function meanOf(values: readonly number[]): number | null {
  return values.length === 0 ? null : round(values.reduce((s, v) => s + v, 0) / values.length);
}

/** `a / b`, or null when either is missing or `b` is 0. */
function ratio(a: number | null, b: number | null): number | null {
  return a === null || b === null || b === 0 ? null : round(a / b);
}

function deadEnds(legs: readonly LegLog[]): DeadEndReport {
  const lossesByScore: Record<string, number> = {};
  const visitsByUpgrade: Record<string, number> = {};
  for (const l of legs) {
    if (l.deadEndAtLoss !== null) {
      const key = String(l.deadEndAtLoss);
      lossesByScore[key] = (lossesByScore[key] ?? 0) + 1;
    }
    if (l.deadEndVisits > 0) {
      for (const id of new Set(l.upgrades)) {
        visitsByUpgrade[id] = (visitsByUpgrade[id] ?? 0) + l.deadEndVisits;
      }
    }
  }
  return {
    visits: legs.reduce((n, l) => n + l.deadEndVisits, 0),
    legs: legs.filter((l) => l.deadEndVisits > 0).length,
    lossesByScore: sortedRecord(lossesByScore),
    visitsByUpgrade: sortedRecord(visitsByUpgrade),
  };
}

function probeReport(
  probe: Probe,
  skills: readonly number[],
  legsOf: ReadonlyMap<string, readonly LegLog[]>,
): ProbeReport {
  const rows = (variant: string): ProbeRow[] =>
    skills.map((skill) => {
      const legs = legsOf.get(probeKey(probe.id, variant, skill)) ?? [];
      return {
        skill,
        won: rate(legs),
        average: averages(legs),
        earned: spread(legs.map((l) => l.earned)).mean,
        purse: spread(legs.map((l) => l.purse)).mean,
        deadEndVisits: legs.reduce((n, l) => n + l.deadEndVisits, 0),
        deadEndLosses: legs.filter((l) => l.deadEndAtLoss !== null).length,
      };
    });
  const variants = probe.variants.map((v) => ({ id: v.id, skills: rows(v.id) }));
  const rowOf = (variant: string, skill: number): ProbeRow | undefined =>
    variants.find((v) => v.id === variant)?.skills.find((r) => r.skill === skill);
  const delta = ([variant, baseline]: ProbeComparison, skill: number): ProbeDelta => {
    const a = rowOf(variant, skill);
    const b = rowOf(baseline, skill);
    return {
      skill,
      winRate: diff(a?.won.rate, b?.won.rate),
      playerAverage: diff(a?.average.player, b?.average.player),
      opponentAverage: diff(a?.average.opponent, b?.average.opponent),
      earned: diff(a?.earned, b?.earned),
      purse: diff(a?.purse, b?.purse),
    };
  };
  return {
    id: probe.id,
    question: probe.question,
    leg: probe.leg + 1,
    variants,
    comparisons: probe.compare.map((pair) => ({
      variant: pair[0],
      baseline: pair[1],
      skills: skills.map((skill) => delta(pair, skill)),
    })),
    ratios: (probe.ratios ?? []).map((r) => ({
      label: r.label,
      skills: skills.map((skill) => {
        const top = delta(r.numerator, skill).earned;
        const bottom = delta(r.denominator, skill).earned;
        return {
          skill,
          ratio: top === null || bottom === null || bottom === 0 ? null : top / bottom,
        };
      }),
    })),
  };
}

function rate(items: readonly { readonly won: boolean }[]): Rate {
  const won = items.filter((i) => i.won).length;
  return { n: items.length, won, rate: share(won, items.length) };
}

/** The runs that played leg `leg` (from 0). */
function reached(runs: readonly RunLog[], leg: number): Reached {
  const got = runs.filter((r) => r.legs.some((l) => l.leg === leg)).length;
  return { runs: runs.length, got, rate: share(got, runs.length) };
}

/** Where the best pick lift of `rows` is, against their median. */
export function pickLifts(
  rows: readonly Pick<UpgradeRow, "id" | "pickLift" | "matchedRuns">[],
): PickLifts {
  const lifts = rows
    .flatMap(({ id, pickLift, matchedRuns }) =>
      pickLift === null || matchedRuns.n < MIN_PICKS ? [] : [{ id, pickLift }],
    )
    .sort((a, b) => a.pickLift - b.pickLift);
  const best = lifts.at(-1) ?? null;
  const half = Math.floor(lifts.length / 2);
  const upper = lifts[half]?.pickLift ?? null;
  const lower = lifts.length % 2 === 0 ? (lifts[half - 1]?.pickLift ?? null) : upper;
  const median = upper === null || lower === null ? null : round((upper + lower) / 2);
  return {
    upgrades: lifts.length,
    median,
    best,
    ratio: best === null || median === null || median === 0 ? null : round(best.pickLift / median),
  };
}

function cardRates(legs: readonly LegLog[]): Record<Risk, Rate> {
  return {
    riskier: rate(legs.filter((l) => l.risk === "riskier")),
    safer: rate(legs.filter((l) => l.risk === "safer")),
  };
}

function twistRates(legs: readonly LegLog[]): Record<string, Rate> {
  return ratesBy(legs, (l) => l.twist);
}

/** The win rate for each ID that `of` gives, over the legs it gives it for. */
function ratesBy(
  legs: readonly LegLog[],
  of: (leg: LegLog) => string | null,
): Record<string, Rate> {
  const ids = [...new Set(legs.flatMap((l) => of(l) ?? []))].sort();
  return Object.fromEntries(ids.map((id) => [id, rate(legs.filter((l) => of(l) === id))]));
}

/** Who a leg is against: its bosses, or how strong its regulars are, the riskier card's last. */
function whoPlays({ waiting, strength, rival }: LadderLeg): string {
  if (waiting !== undefined) return waiting.map((id) => characterOf(id).name).join(" or ");
  return rival === undefined
    ? `Regular at ${strength.average}`
    : `Regular at ${strength.average} / ${rival.average}`;
}

function averages(legs: readonly LegLog[]): LegRow["average"] {
  const per = (who: 0 | 1): number | null => {
    const darts = legs.reduce((n, l) => n + l.darts[who], 0);
    const scored = legs.reduce((n, l) => n + l.scored[who], 0);
    return darts === 0 ? null : round((scored / darts) * 3);
  };
  return { player: per(0), opponent: per(1) };
}

function share(part: number, whole: number): number | null {
  return whole === 0 ? null : round(part / whole);
}

function spread(values: readonly number[]): Spread {
  if (values.length === 0) return { n: 0, mean: null, p10: null, p50: null, p90: null };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))] ?? 0;
  return {
    n: values.length,
    mean: round(values.reduce((s, v) => s + v, 0) / values.length),
    p10: at(0.1),
    p50: at(0.5),
    p90: at(0.9),
  };
}

function diff(a: number | null | undefined, b: number | null | undefined): number | null {
  return a == null || b == null ? null : round(a - b);
}

/** Rounds to 4 decimals, so the report reads the same on every machine. */
function round(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function sortedRecord(record: Record<string, number>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

/** The report as a summary to read, with the same numbers. */
export function formatReport(report: SimReport): string {
  const out: string[] = [];
  const { args } = report;
  out.push(
    `Oche balance simulator: ${args.runs} runs at each skill (${args.skills.join(", ")}), base seed "${args.seed}"${args.profile === "new" ? ", with a new player's upgrades" : ""}${args.daily === undefined ? "" : `, each a try at the daily run of ${args.daily}`}, with ${styleOf(args.style ?? FIRST_STYLE).name}${args.tier === undefined ? "" : `, on ${tierOf(args.tier).name}`}${args.probes > 0 ? `, ${args.probes} legs per probe variant` : ""}. The ${report.bot} bot plays${(args.hurry ?? 1) === 1 ? "" : `, and minds the clock ${args.hurry} times as much as usual`}.`,
  );
  for (const s of args.runs > 0 ? report.skills : []) {
    out.push("");
    out.push(
      `== Skill ${s.skill}: ${s.runs} runs, ${s.won.won} won (${pct(s.won.rate)}), legs won ${num(s.legsWon.mean)} on average (median ${num(s.legsWon.p50)}), ${s.timedOut} darts lost to the visit timer${args.tier === undefined ? "" : `, ${s.spared.n} runs used a spare leg and won ${s.spared.won} of them, worth ${num(s.total.mean)} points on average`}`,
    );
    if (s.build !== null) {
      const { won, held } = s.build;
      out.push(
        `The same runs by a bot that wants ${(args.wants ?? []).join(" + ")}: ${won.won} won (${pct(won.rate)}). It held ${(args.wants ?? []).length === 1 ? "it" : "all of it"} in ${held.n} runs and won ${held.won} of those (${pct(held.rate)}).`,
      );
    }
    out.push(
      `A full set in the last leg: ${s.fullSets.got} of the ${s.fullSets.runs} runs that got there (${pct(s.fullSets.rate)}).`,
    );
    out.push("");
    out.push(
      "Win rate per leg, and the gold curve (means; gold held at the start, earned, held at the end):",
    );
    out.push(
      table(
        [
          "Leg",
          "Opponent",
          "Reached",
          "Played",
          "Won",
          "Win %",
          "Riskier",
          "Gentler",
          "Gold in",
          "Earned",
          "Gold out",
          "Shop spent",
          "Avg you",
          "Avg opp",
        ],
        s.legs.map((l) => [
          String(l.leg),
          l.opponent,
          pct(l.reached.rate),
          String(l.played.n),
          String(l.played.won),
          pct(l.played.rate),
          cardCell(l.cards.riskier),
          cardCell(l.cards.safer),
          num(l.gold.start.mean),
          num(l.gold.earned.mean),
          num(l.gold.end.mean),
          num(l.shop.spent.mean),
          num(l.average.player),
          num(l.average.opponent),
        ]),
      ),
    );
    out.push("");
    out.push(
      `Cards: riskier picked ${s.cards.riskier.n} times, won ${pct(s.cards.riskier.rate)}; gentler picked ${s.cards.safer.n} times, won ${pct(s.cards.safer.rate)}. (Riskier/Gentler above: picks, win %.)`,
    );
    for (const [what, rates] of [
      ["Twists", s.twists],
      ["Habits and house rules", s.quirks],
    ] as const) {
      const cells = Object.entries(rates).map(
        ([id, r]) => `${id} ${r.won}/${r.n} (${pct(r.rate)})`,
      );
      out.push(`${what}: ${cells.join(", ") || "none played"}`);
    }
    out.push("");
    out.push(
      "Upgrades. Raw rates are skewed by survivorship (an upgrade bought late only shows up in runs that got far), so read the matched lifts: 1 means no effect.",
    );
    out.push(
      "  Leg lift: legs won holding it over legs at the same leg without it. Pick lift: runs won holding it over runs that reached each holder's first-held leg without it.",
    );
    if (s.won.won === 0) {
      out.push(
        `  No run was won at skill ${s.skill}, so pick-to-win and pick lift carry no information here: read the leg lift.`,
      );
    }
    out.push(
      table(
        [
          "Upgrade",
          "Legs held",
          "Held win %",
          "Expected",
          "Leg lift",
          "Runs",
          "First leg",
          "Won (raw)",
          "Expected",
          "Pick lift",
          "Legs won (raw)",
          "Expected",
        ],
        s.upgrades.map((u) => [
          u.id,
          String(u.held.n),
          pct(u.held.rate),
          pct(u.expected),
          u.lift === null ? "-" : u.lift.toFixed(2),
          String(u.pickToWin.n),
          num(u.firstLeg),
          `${u.pickToWin.won} ${pct(u.pickToWin.rate)}`,
          pct(u.expectedWin),
          u.pickLift === null ? "-" : u.pickLift.toFixed(2),
          num(u.legsWon.mean),
          num(u.expectedLegsWon),
        ]),
      ),
    );
    const p = s.pickLifts;
    out.push(
      p.best === null || p.median === null
        ? `Pick lift against the others: no upgrade was held in ${MIN_PICKS} runs that can be compared.`
        : `Pick lift against the others: ${p.best.id} is the best at ${p.best.pickLift.toFixed(2)}, ${p.ratio === null ? "-" : p.ratio.toFixed(2)} times the median of ${p.median.toFixed(2)} (${p.upgrades} upgrades held in ${MIN_PICKS} runs or more).`,
    );
    const d = s.deadEnds;
    out.push("");
    out.push(
      `Dead ends (scores the leg's scoring can't finish but the plain rules can): ${d.visits} visits in ${d.legs} legs; legs lost on one: ${formatCounts(d.lossesByScore)}; visits by upgrade held: ${formatCounts(d.visitsByUpgrade)}`,
    );
  }
  for (const p of report.probes) {
    out.push("");
    out.push(`== Probe ${p.id} (leg ${p.leg}): ${p.question}`);
    out.push(
      table(
        [
          "Variant",
          "Skill",
          "Legs",
          "Win %",
          "Avg you",
          "Avg opp",
          "Earned",
          "Reward",
          "Dead-end visits",
          "Lost on one",
        ],
        p.variants.flatMap((v) =>
          v.skills.map((r) => [
            v.id,
            String(r.skill),
            String(r.won.n),
            pct(r.won.rate),
            num(r.average.player),
            num(r.average.opponent),
            num(r.earned),
            num(r.purse),
            String(r.deadEndVisits),
            String(r.deadEndLosses),
          ]),
        ),
      ),
    );
    out.push("Paired differences (variant minus baseline):");
    out.push(
      table(
        ["Variant", "Baseline", "Skill", "Win %", "Avg you", "Avg opp", "Earned", "Reward"],
        p.comparisons.flatMap((c) =>
          c.skills.map((d) => [
            c.variant,
            c.baseline,
            String(d.skill),
            d.winRate === null ? "-" : signed(d.winRate * 100, 1),
            d.playerAverage === null ? "-" : signed(d.playerAverage, 1),
            d.opponentAverage === null ? "-" : signed(d.opponentAverage, 1),
            d.earned === null ? "-" : signed(d.earned, 1),
            d.purse === null ? "-" : signed(d.purse, 1),
          ]),
        ),
      ),
    );
    for (const r of p.ratios) {
      out.push(
        `${r.label}: ${r.skills.map((s) => `skill ${s.skill} ×${s.ratio === null ? "-" : s.ratio.toFixed(2)}`).join(", ")}`,
      );
    }
  }
  if (report.outliers !== null) out.push(...formatOutliers(report.outliers, table));
  out.push("");
  if (report.failures.length === 0) {
    out.push("No run threw.");
  } else {
    out.push(`${report.failures.length} tasks threw. Replay each with the command shown:`);
    for (const f of report.failures) {
      out.push(`- ${f.task.kind} seed "${f.seed}" (skill ${f.task.skill}): ${firstLine(f.error)}`);
      out.push(`  ${replayCommand(f, args)}`);
    }
  }
  return out.join("\n");
}

/** The command line's exit code for a report: 1 when any task threw, otherwise 0. */
export function exitCodeOf(report: SimReport): number {
  return report.failures.length === 0 ? 0 : 1;
}

/** The command that plays a failed task again alone. */
export function replayCommand(
  f: Failure,
  args: Pick<SimArgs, "profile" | "style" | "tier" | "daily" | "bot" | "hurry">,
): string {
  const { profile, style = FIRST_STYLE, bot = DEFAULT_BOT, hurry = 1 } = args;
  const run = [
    `pnpm sim --replay "${f.seed}" --skill ${f.task.skill}`,
    ...(profile === "full" ? [] : [`--profile ${profile}`]),
    ...(args.daily !== undefined
      ? [`--daily ${args.daily}`]
      : [
          ...(style === FIRST_STYLE ? [] : [`--style ${style}`]),
          ...(args.tier === undefined ? [] : [`--tier ${args.tier}`]),
        ]),
    ...(bot === DEFAULT_BOT ? [] : [`--bot ${bot}`]),
    ...(hurry === 1 ? [] : [`--hurry ${hurry}`]),
  ].join(" ");
  switch (f.task.kind) {
    case "run":
      return run;
    case "wanting":
      return `${run} --wants ${f.task.wants.join(",")}`;
    case "probe":
      return `${run} --probe ${f.task.probe} --variant ${f.task.variant}`;
    case "dealt":
      return `${run} --probe ${DEALT} --variant leg`;
  }
}

function firstLine(text: string): string {
  return text.split("\n")[0] ?? text;
}

function cardCell(r: Rate): string {
  return r.n === 0 ? "-" : `${r.n} ${pct(r.rate)}`;
}

function formatCounts(record: Readonly<Record<string, number>>): string {
  const entries = Object.entries(record);
  return entries.length === 0 ? "none" : entries.map(([k, v]) => `${k}: ${v}`).join(", ");
}

function pct(rate: number | null): string {
  return rate === null ? "-" : `${(rate * 100).toFixed(1)}%`;
}

function num(value: number | null): string {
  return value === null ? "-" : value.toFixed(1);
}

function signed(value: number, digits: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(digits)}`;
}

function table(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (cells: readonly string[]): string =>
    cells
      .map((c, i) => c.padEnd(widths[i] ?? 0))
      .join("  ")
      .trimEnd();
  return [line(head), line(widths.map((w) => "-".repeat(w))), ...rows.map(line)].join("\n");
}
