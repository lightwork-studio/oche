import { type CareerMatch, type LegRecord, scoreAfter } from "../match/match";
import type { Stage } from "../match/pressure";
import { isDecidingLeg, OPPONENT, PLAYER, type Side } from "../match/score";
import type { MatchSetup } from "../match/setup";
import { type LegTally, statsOf } from "../match/tally";
import { planOf } from "../tour/calendar";
import type { EventId, EventKind, EventPlan } from "../tour/types";
import {
  type Bests,
  type Career,
  type EventMoney,
  type EventReport,
  type MatchLine,
  type MatchNumbers,
  type PastEvent,
  type SeasonResult,
  type SeasonStats,
  SLOTS,
} from "../types";
import { round2 } from "../world/people";

/** What the player's matches are played for and before whom, and what is kept of them. */

const STAGES: Readonly<Record<EventKind, Stage>> = Object.freeze({
  pub: stage(0.05, false, 0),
  open: stage(0.05, false, 0.05),
  challenge: stage(0.05, false, 0.15),
  next: stage(0.05, false, 0.1),
  "school-first": stage(0.05, false, 0.35),
  "school-final": stage(0.1, false, 0.5),
  qualifier: stage(0.05, false, 0.3),
  floor: stage(0.05, false, 0.25),
  continental: stage(0.55, true, 0.35),
  "winter-masters": stage(0.65, true, 0.45),
  "open-draw": stage(0.5, true, 0.45),
  seaside: stage(0.75, true, 0.6),
  "double-in": stage(0.7, true, 0.55),
  "continental-finals": stage(0.65, true, 0.5),
  groups: stage(0.65, true, 0.55),
  "floor-finals": stage(0.6, true, 0.5),
  world: stage(0.85, true, 0.75),
  thursday: stage(0.85, true, 0.3),
  "thursday-final": stage(0.95, true, 0.5),
});

function stage(crowd: number, television: boolean, stake: number): Stage {
  return { crowd, television, stake };
}

/** The stage of one round: the further, the more are watching and the more hangs on it. */
export function stageOf(plan: EventPlan, round: number): Stage {
  const { crowd, television, stake } = STAGES[plan.kind];
  const far = plan.rounds.length < 2 ? 0 : round / (plan.rounds.length - 1);
  return {
    crowd: Math.min(1, crowd + 0.15 * far),
    television,
    stake: Math.min(1, stake + 0.25 * far),
  };
}

/** The player's own numbers of each leg. */
export function ownTallies(legs: readonly LegRecord[]): readonly LegTally[] {
  return legs.map((l) => l.tallies[PLAYER]);
}

/** Whether the last leg decided the match for either player, and was thrown to its end. */
export function wentToTheEnd(setup: MatchSetup, legs: readonly LegRecord[]): boolean {
  const last = legs.at(-1);
  if (last === undefined || last.tallies[last.winner].checkout === null) return false;
  return isDecidingLeg(setup.length, scoreAfter(setup, legs.slice(0, -1)));
}

export const NO_STATS: SeasonStats = Object.freeze({
  legs: 0,
  darts: 0,
  points: 0,
  doubles: 0,
  doublesHit: 0,
  s180: 0,
  s140: 0,
  s100: 0,
});

export function addStats(stats: SeasonStats, tallies: readonly LegTally[]): SeasonStats {
  const { legs, darts, doubles, doublesHit, s180, s140, s100 } = statsOf(tallies);
  return {
    legs: stats.legs + legs,
    darts: stats.darts + darts,
    points: stats.points + tallies.reduce((n, t) => n + t.points, 0),
    doubles: stats.doubles + doubles,
    doublesHit: stats.doublesHit + doublesHit,
    s180: stats.s180 + s180,
    s140: stats.s140 + s140,
    s100: stats.s100 + s100,
  };
}

/** The season's average and finishing rate, null without a dart at a double. */
export function averageOf(stats: SeasonStats): number {
  return stats.darts === 0 ? 0 : (stats.points / stats.darts) * 3;
}
export function finishingOf(stats: SeasonStats): number | null {
  return stats.doubles === 0 ? null : stats.doublesHit / stats.doubles;
}

/** Bests with a match that is over in them. Only legs the player threw count. */
export function betterOf(bests: Bests, { legs }: Pick<CareerMatch, "legs">): Bests {
  const played = ownTallies(legs.filter((l) => l.played));
  if (played.length === 0) return bests;
  const stats = statsOf(played);
  const most = (a: number | null, b: number | null): number | null =>
    a === null ? b : b === null ? a : Math.max(a, b);
  const whole = played.length === legs.length;
  return {
    ...bests,
    highestFinish: most(bests.highestFinish, stats.highestFinish),
    bestLeg:
      stats.bestLeg === null || bests.bestLeg === null
        ? (bests.bestLeg ?? stats.bestLeg)
        : Math.min(bests.bestLeg, stats.bestLeg),
    bestAverage: whole ? most(bests.bestAverage, round2(stats.average)) : bests.bestAverage,
    most180s: most(bests.most180s, stats.s180),
  };
}

/** How many events' reports are kept: as many as a week can end, one for each of its slots. */
export const KEPT_EVENTS = SLOTS;

/** Both players' numbers in a match, the player's first. */
export function numbersOf(legs: readonly LegRecord[]): readonly [MatchNumbers, MatchNumbers] {
  const of = (side: Side): MatchNumbers => {
    const stats = statsOf(legs.map((l) => l.tallies[side]));
    const { doubles, doublesHit, s180, highestFinish } = stats;
    const [average, firstNine] = [round2(stats.average), round2(stats.firstNine)];
    return { average, firstNine, doubles, doublesHit, s180, highestFinish };
  };
  return [of(PLAYER), of(OPPONENT)];
}

/** How many seasons before the one being played `Career.past` goes back. */
export const KEPT_SEASONS = 10;

/** What is kept of the player's events, the last few with their matches and the others in short. */
type Reports = Pick<Career, "events" | "past">;

/** What stays of a report. */
export function inShort({ matches, ...report }: EventReport): PastEvent {
  const { round = "", won = false } = matches.at(-1) ?? {};
  return { ...report, round, won };
}

/** Without the events that are too long ago in `season`. */
export function recent(past: readonly PastEvent[], season: number): readonly PastEvent[] {
  return past.filter(({ event }) => planOf(event).season >= season - KEPT_SEASONS);
}

/** The reports with one more match. `place` is where the player stands before it, and `paid` what they paid. */
export function reported(
  { events, past, matches }: Reports & Pick<Career, "matches">,
  line: MatchLine,
  place: number | null,
  paid: number,
): Reports {
  const { event } = line;
  // One that goes over several weeks may have made room for others since its last round.
  const before = past.find((e) => e.event === event);
  const report: EventReport = events.find((e) => e.event === event) ?? {
    event,
    // Rounds from before so many other events have lost their numbers.
    matches: matches.filter((m) => m.event === event),
    place: before?.place ?? [place, null],
    over: false,
    ...(before?.money === undefined ? {} : { money: before.money }),
  };
  const money = { prize: 0, tax: 0, ...report.money, paid };
  const all = [
    ...events.filter((e) => e.event !== event),
    { ...report, matches: [...report.matches, line], money },
  ];
  const pushedOut = all.slice(0, -KEPT_EVENTS).map(inShort);
  return {
    events: all.slice(-KEPT_EVENTS),
    // Whoever plays little may have had an event of many seasons ago among the last few.
    past: recent([...past.filter((e) => e !== before), ...pushedOut], line.season),
  };
}

/** The reports with what an event paid the player. */
export function rewarded(
  { events, past }: Reports,
  event: EventId,
  won: Pick<EventMoney, "prize" | "tax">,
): Reports {
  const paid = <T extends EventReport | PastEvent>(e: T): T =>
    e.event !== event || e.money === undefined ? e : { ...e, money: { ...e.money, ...won } };
  return { events: events.map(paid), past: past.map(paid) };
}

/** The reports once the events in `ended` are over, with the player's place after them. */
export function closed(
  { events, past }: Reports,
  ended: ReadonlySet<EventId>,
  place: number | null,
): Reports {
  const close = <T extends EventReport | PastEvent>(e: T): T => {
    if (e.over || !ended.has(e.event)) return e;
    return { ...e, over: true, ...(e.place && { place: [e.place[0], place] }) };
  };
  return { events: events.map(close), past: past.map(close) };
}

/** Events that say nothing about how a season went. */
const NO_RESULT: ReadonlySet<EventKind> = new Set<EventKind>(["pub", "qualifier", "thursday"]);
/** How many results of a season are kept. */
const KEPT_RESULTS = 12;

/** What going out in `round` was worth, or null where that doesn't end anything. */
export function resultIn(plan: EventPlan, round: number, won: boolean): SeasonResult | null {
  const { rounds, kind, id } = plan;
  const last = rounds.length - 1;
  if (NO_RESULT.has(kind) || (won && round < last)) return null;
  if (kind === "groups" && round < 3) return null;
  return won
    ? { event: id, kind, round: "Winner", left: 0 }
    : { event: id, kind, round: rounds[round]?.name ?? "", left: last - round + 1 };
}

/** A season's results with one more, best first: by what they paid, then by how far they went. */
export function withResult(
  results: readonly SeasonResult[],
  result: SeasonResult,
  planOf: (id: string) => EventPlan,
): readonly SeasonResult[] {
  const paid = ({ event, left }: SeasonResult): number => {
    const plan = planOf(event);
    return left === 0 ? plan.winner : (plan.rounds.at(-left)?.loser ?? 0);
  };
  return [...results, result]
    .sort((a, b) => paid(b) - paid(a) || a.left - b.left)
    .slice(0, KEPT_RESULTS);
}
