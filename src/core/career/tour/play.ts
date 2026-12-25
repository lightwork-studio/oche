import type { Rng } from "../../rng";
import { awardCards, endSeason } from "../ranking/cards";
import { WORLD_WEEKS } from "../ranking/ranking";
import { livingById, personOf } from "../world/find";
import { round1, round2 } from "../world/people";
import { clamp } from "../world/strength";
import type { EventResult, Payment, Person, PersonId, Standing, World } from "../world/types";
import { PUB_AUTUMN, purseOf, sessionsOf, WEEKS, weekIndex } from "./calendar";
import {
  byStanding,
  drawNext,
  groupTables,
  isSettled,
  legsAhead,
  loserOf,
  startDraw,
  winnerOf,
} from "./draws";
import { withoutPlace } from "./entries";
import { chanceOf, fieldOf } from "./fields";
import { rollMatch, type Side } from "./legs";
import { afterNight, newLeague } from "./pub";
import type {
  DrawRound,
  EventDraw,
  EventId,
  EventKind,
  EventPlan,
  MatchResult,
  PlayerMatch,
  TourMatch,
} from "./types";

/**
 * Plays the world on, one session after another. A session is one round of one event. Everybody
 * else's matches of a round are rolled first, then the world waits for the player's.
 */

/** A world whose own fields may be replaced while it is worked on. What they hold never changes. */
export type Draft = { -readonly [K in keyof World]: World[K] };

/** Draws that are kept for a year. The others go after a few weeks. */
const MAJORS: ReadonlySet<EventKind> = new Set([
  "winter-masters",
  "open-draw",
  "seaside",
  "double-in",
  "continental-finals",
  "groups",
  "floor-finals",
  "world",
]);
const DRAW_WEEKS = 3;

/**
 * Plays on until the player's next match is due (`world.due`), or the week is over and the next
 * one waits. Throws while a match is due.
 */
export function playOn(world: World): World {
  if (world.due !== null) throw new Error("the player's match is due first");
  const draft: Draft = { ...world };
  const sessions = sessionsOf(world.season, world.week);
  while (draft.session < sessions.length) {
    const { plan, round } = sessions[draft.session] as (typeof sessions)[number];
    if (round === 0) begin(draft, plan);
    rollRound(draft, plan, round);
    if (draft.due !== null) return draft;
    settle(draft, plan, round);
  }
  endWeek(draft);
  return draft;
}

/** The whole week, or the rest of it. The player's matches are simulated. */
export function playWeek(world: World): World {
  const { season, week } = world;
  let now = world;
  while (now.season === season && now.week === week) {
    now = now.due === null ? playOn(now) : simulateDue(now);
  }
  return now;
}

/** The result of the match that is due, the player's side first. Then `playOn` goes on. */
export function takeResult(world: World, result: MatchResult): World {
  const { due } = world;
  if (due === null) throw new Error("no match is due");
  if (!isSaneResult(result)) throw new RangeError("this can't be the result of a match");
  const own = <T>([a, b]: readonly [T, T]): readonly [T, T] => (due.playerIsA ? [a, b] : [b, a]);
  const draft: Draft = { ...world, due: null };
  const { plan, round } = sessionsOf(world.season, world.week)[world.session] as {
    plan: EventPlan;
    round: number;
  };
  const draw = runningDraw(draft, plan);
  const rounds = draw.rounds.map((r, i): DrawRound => {
    if (i !== round) return r;
    const played = {
      score: own(result.score),
      legs: own(result.legs),
      averages: own([round2(result.averages[0]), round2(result.averages[1])]),
    };
    return {
      ...r,
      matches: r.matches.map((m, n) => (n === due.match ? { ...m, result: played } : m)),
    };
  });
  replaceDraw(draft, { ...draw, rounds });
  settle(draft, plan, round);
  return draft;
}

/** Rolls the match that is due from both players' numbers and takes its result. */
export function simulateDue(world: World): World {
  const { due } = world;
  if (due === null) throw new Error("no match is due");
  const session = sessionsOf(world.season, world.week)[world.session];
  if (session === undefined || world.playerId === null) throw new Error("no match is due");
  const { plan, round } = session;
  const ids = due.playerIsA ? [world.playerId, due.opponent] : [due.opponent, world.playerId];
  const match: TourMatch = { a: ids[0] as PersonId, b: ids[1] as PersonId, result: null };
  const { score, legs, averages } = rolled(world, plan, round, due.match, match);
  const own = <T>([a, b]: readonly [T, T]): readonly [T, T] => (due.playerIsA ? [a, b] : [b, a]);
  return takeResult(world, { score: own(score), legs: own(legs), averages: own(averages) });
}

/** The highest score of any match: a final to 18 that goes on for three more legs each. */
const TOP_SCORE = 21;
/** The most legs that win a set, and what the last set can have more for each player. */
const SET_LEGS = 3;
const MORE_LEGS = 3;

/** Whether the legs fit the sets, if each set was won by `legs` legs. */
function fitsSets(sets: readonly number[], legs: readonly number[], each: number): boolean {
  return [0, 1].every((i) => {
    const [won, lost, n] = [sets[i] ?? 0, sets[1 - i] ?? 0, legs[i] ?? 0];
    return n >= each * won && n <= each * won + (each - 1) * lost + MORE_LEGS;
  });
}

/**
 * A clear winner and numbers that a match can have. How long it was is the player's choice, so any
 * length up to the longest real one will do.
 */
export function isSaneResult(result: MatchResult | null | undefined): boolean {
  const { score, legs, averages } = result ?? {};
  const isPair = (pair: unknown, most: number): pair is readonly number[] =>
    Array.isArray(pair) &&
    pair.length === 2 &&
    pair.every((n) => typeof n === "number" && n >= 0 && n <= most);
  if (!isPair(score, TOP_SCORE) || !score.every(Number.isInteger)) return false;
  if (!isPair(legs, Number.MAX_SAFE_INTEGER) || !legs.every(Number.isInteger)) return false;
  if (!isPair(averages, 180) || score[0] === score[1]) return false;
  // A match without sets has its score in legs.
  if (legs[0] === score[0] && legs[1] === score[1]) return true;
  return [2, SET_LEGS].some((each) => fitsSets(score, legs, each));
}

function begin(draft: Draft, plan: EventPlan): void {
  const { players, seeds } = fieldOf(draft, plan);
  const draw = startDraw(plan, players, seeds, chanceOf(draft, plan.id, "draw"));
  draft.running = [...draft.running, draw];
  const { playerId } = draft;
  if (playerId !== null && draft.entries.includes(plan.id) && !players.includes(playerId)) {
    Object.assign(draft, withoutPlace(draft, plan));
  }
  const table = players.map((person): Standing => ({ person, points: 0, legs: 0 }));
  if (plan.id.endsWith("school-first-1")) draft.school = { first: table, final: [] };
  if (plan.id.endsWith("school-final-1")) draft.school = { ...draft.school, final: table };
  if (plan.kind === "thursday" && draft.thursday.length === 0) draft.thursday = table;
}

function runningDraw(draft: World, plan: EventPlan): EventDraw {
  const draw = draft.running.find((d) => d.id === plan.id);
  if (draw === undefined) throw new Error(`${plan.id} isn't being played`);
  return draw;
}

function replaceDraw(draft: Draft, draw: EventDraw): void {
  draft.running = draft.running.map((d) => (d.id === draw.id ? draw : d));
}

const matchChance = (world: World, plan: EventPlan, round: number, match: number): Rng =>
  chanceOf(world, plan.id, round, match);

/** Who throws first: the first thing a match's chance decides, so that it is known before. */
const starterOf = (rng: Rng): Side => (rng.next() < 0.5 ? 0 : 1);

function rolled(
  world: World,
  plan: EventPlan,
  round: number,
  index: number,
  { a, b }: TourMatch,
): MatchResult {
  const rng = matchChance(world, plan, round, index);
  const starter = starterOf(rng);
  const players = [personOf(world, a as PersonId), personOf(world, b as PersonId)] as const;
  const length = plan.rounds[round]?.length;
  if (length === undefined) throw new Error(`${plan.id} has no round ${round}`);
  return rollMatch(players, length, plan.stage, rng, starter);
}

/** Rolls the round's open matches. The player's becomes due instead. */
function rollRound(draft: Draft, plan: EventPlan, round: number): void {
  const draw = runningDraw(draft, plan);
  const matches = (draw.rounds[round] as DrawRound).matches.map((m, index): TourMatch => {
    if (isSettled(m)) return m;
    if (m.a === draft.playerId || m.b === draft.playerId) {
      draft.due = dueMatch(draft, plan, round, index, m);
      return m;
    }
    return { ...m, result: rolled(draft, plan, round, index, m) };
  });
  const rounds = draw.rounds.map((r, i) => (i === round ? { ...r, matches } : r));
  replaceDraw(draft, { ...draw, rounds });
}

function dueMatch(
  world: World,
  plan: EventPlan,
  round: number,
  match: number,
  { a, b }: TourMatch,
): PlayerMatch {
  const playerIsA = a === world.playerId;
  const starter = starterOf(matchChance(world, plan, round, match));
  return {
    event: plan.id,
    round,
    match,
    opponent: (playerIsA ? b : a) as PersonId,
    playerIsA,
    playerStarts: (starter === 0) === playerIsA,
  };
}

/** Closes a round whose matches are all played: draws the next one, or ends the event. */
function settle(draft: Draft, plan: EventPlan, round: number): void {
  draft.session += 1;
  const draw = runningDraw(draft, plan);
  if (round < plan.rounds.length - 1) {
    replaceDraw(draft, drawNext(plan, draw, round, chanceOf(draft, plan.id, "draw", round + 1)));
    return;
  }
  finish(draft, plan, draw);
}

/** What the third and the last of a group take, and what comes on top for its winner. */
const GROUP_MONEY = { winner: 5000, third: 18_000, last: 12_000 };
/** What places 5 to 8 of the invitational's table take. */
const THURSDAY_MONEY = [75_000, 70_000, 65_000, 60_000];

/** All prize money of a finished event. */
function paymentsOf(world: World, plan: EventPlan, draw: EventDraw): Payment[] {
  const paid = new Map<PersonId, number>();
  const pay = (id: PersonId | null | undefined, amount: number): void => {
    if (id !== null && id !== undefined && amount > 0) paid.set(id, (paid.get(id) ?? 0) + amount);
  };
  draw.rounds.forEach((r, i) => {
    for (const m of r.matches) pay(loserOf(m), plan.rounds[i]?.loser ?? 0);
  });
  const last = draw.rounds.at(-1)?.matches ?? [];
  if (last.length === 1) pay(winnerOf(last[0] as TourMatch), plan.winner);
  if (plan.kind === "groups") {
    const purse = purseOf(plan);
    for (const [first, , third, fourth] of groupTables(plan, draw)) {
      pay(first?.person, purse * GROUP_MONEY.winner);
      pay(third?.person, purse * GROUP_MONEY.third);
      pay(fourth?.person, purse * GROUP_MONEY.last);
    }
  }
  if (plan.kind === "thursday-final") {
    const inFinal = new Set(draw.field);
    const others = [...world.thursday].sort(byStanding).filter((s) => !inFinal.has(s.person));
    for (const [i, { person }] of others.entries()) pay(person, THURSDAY_MONEY[i] ?? 0);
  }
  // Biggest first, then by ID. Equal amounts are together then, which keeps saves small.
  return [...paid].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
}

/** Seeds of a Continental event who lost their first match: they are paid, but it doesn't count. */
function uncountedOf(draw: EventDraw): PersonId[] {
  if (draw.kind !== "continental") return [];
  const seeds = new Set(draw.field.slice(0, draw.seeds));
  return (draw.rounds[1]?.matches ?? [])
    .map(loserOf)
    .filter((id): id is PersonId => id !== null && seeds.has(id));
}

function finish(draft: Draft, plan: EventPlan, draw: EventDraw): void {
  const last = draw.rounds.at(-1)?.matches ?? [];
  const alone = last.length === 1 && plan.kind !== "qualifier" ? (last[0] as TourMatch) : null;
  const uncounted = uncountedOf(draw);
  const result: EventResult = {
    id: plan.id,
    kind: plan.kind,
    at: weekIndex(draft.season, draft.week),
    winner: alone === null ? null : winnerOf(alone),
    finalist: alone === null ? null : loserOf(alone),
    through: plan.places === undefined ? [] : last.map(winnerOf).filter((id) => id !== null),
    payments: paymentsOf(draft, plan, draw),
    ...(uncounted.length === 0 ? {} : { uncounted }),
  };
  draft.results = [...draft.results, result];
  draft.running = draft.running.filter((d) => d.id !== draw.id);
  draft.draws = [...draft.draws, draw];
  payAndForm(draft, draw, new Map(result.payments));
  if (isTitle(plan.kind) && result.winner !== null && result.finalist !== null) {
    const { id, kind, winner, finalist } = result;
    draft.titles = [...draft.titles, { season: draft.season, id, kind, winner, finalist }];
  }
  // First this, so that a card won here only drops what is still to come.
  leave(draft, plan, result);
  count(draft, plan, draw, result);
}

const NO_TITLE: ReadonlySet<EventKind> = new Set([
  "pub",
  "qualifier",
  "school-first",
  "school-final",
  "thursday",
]);
export const isTitle = (kind: EventKind): boolean => !NO_TITLE.has(kind);

/** An event that is over isn't entered any more, nor one the player didn't get through to. */
function leave(draft: Draft, plan: EventPlan, result: EventResult): void {
  const { playerId } = draft;
  if (playerId === null) return;
  const missed = plan.feeds !== undefined && !result.through.includes(playerId) ? plan.feeds : null;
  const played = draft.draws.at(-1)?.field.includes(playerId) === true;
  draft.entries = draft.entries.filter((id) => id !== plan.id && !(played && id === missed));
}

const FORM_KEPT = 0.7;
const FORM_NEW = 0.3;

/** Pays everybody, and moves the form of all but the player, whose form the career keeps. */
function payAndForm(draft: Draft, draw: EventDraw, paid: ReadonlyMap<PersonId, number>): void {
  const played = new Map<PersonId, [sum: number, matches: number]>();
  for (const { matches } of draw.rounds) {
    for (const { a, b, result } of matches) {
      if (result === null) continue;
      for (const [id, average] of [
        [a, result.averages[0]],
        [b, result.averages[1]],
      ] as const) {
        // Without darts, in a match given up early, there is no average to go by.
        if (id === null || average === 0) continue;
        const [sum, n] = played.get(id) ?? [0, 0];
        played.set(id, [sum + average, n + 1]);
      }
    }
  }
  draft.people = draft.people.map((p): Person => {
    const money = paid.get(p.id) ?? 0;
    const matches = p.id === draft.playerId ? undefined : played.get(p.id);
    if (money === 0 && matches === undefined) return p;
    let { form } = p;
    if (matches !== undefined) {
      const better = matches[0] / matches[1] - p.average;
      form = round1(clamp(FORM_KEPT * form + FORM_NEW * better, -5, 5));
    }
    return { ...p, earned: p.earned + money, form };
  });
}

/** Points of a night of the invitational: for the winner, the finalist and the semi-finalists. */
export const NIGHT_POINTS = [5, 3, 2];

/** Tables that aren't about money. */
function count(draft: Draft, plan: EventPlan, draw: EventDraw, result: EventResult): void {
  if (plan.kind === "pub") {
    draft.pub = afterNight(draft.pub, plan, draw);
    return;
  }
  if (plan.kind === "thursday") {
    draft.thursday = withLegs(draft.thursday, plan, draw, (id) => {
      if (id === result.winner) return NIGHT_POINTS[0] as number;
      if (id === result.finalist) return NIGHT_POINTS[1] as number;
      return draw.rounds[1]?.matches.some((m) => loserOf(m) === id)
        ? (NIGHT_POINTS[2] as number)
        : 0;
    });
    return;
  }
  if (plan.kind !== "school-first" && plan.kind !== "school-final") return;
  const stage = plan.kind === "school-first" ? "first" : "final";
  // A point for every match won.
  const wins = new Map<PersonId, number>();
  for (const { matches } of draw.rounds) {
    for (const m of matches) {
      const winner = m.result === null ? null : winnerOf(m);
      if (winner !== null) wins.set(winner, (wins.get(winner) ?? 0) + 1);
    }
  }
  const table = withLegs(draft.school[stage], plan, draw, (id) => wins.get(id) ?? 0);
  draft.school = { ...draft.school, [stage]: table };
  if (stage === "final") awardCards(draft, plan, result);
}

/** A table with the points of an event and the legs of all its matches added. */
function withLegs(
  table: readonly Standing[],
  plan: EventPlan,
  draw: EventDraw,
  points: (id: PersonId) => number,
): Standing[] {
  const legs = new Map<PersonId, number>();
  draw.rounds.forEach((r, i) => {
    for (const { a, b, result } of r.matches) {
      if (a === null || b === null || result === null) continue;
      const ahead = legsAhead(result, plan.rounds[i]?.length.legs ?? 1);
      legs.set(a, (legs.get(a) ?? 0) + ahead);
      legs.set(b, (legs.get(b) ?? 0) - ahead);
    }
  });
  return table.map((s) => ({
    person: s.person,
    points: s.points + points(s.person),
    legs: s.legs + (legs.get(s.person) ?? 0),
  }));
}

function endWeek(draft: Draft): void {
  const now = weekIndex(draft.season, draft.week);
  draft.results = draft.results.filter((r) => r.at > now - weeksKept(r.kind));
  const ended = new Map(draft.results.map((r) => [r.id, r.at]));
  draft.draws = draft.draws.filter((d) => {
    const at = ended.get(d.id) ?? Number.NEGATIVE_INFINITY;
    return at > now - drawWeeks(d, draft.playerId);
  });
  draft.session = 0;
  if (draft.week === WEEKS) {
    endSeason(draft);
    draft.season += 1;
    draft.week = 1;
    return;
  }
  draft.week += 1;
  // A new league begins when the last one has long been decided.
  if (draft.week === PUB_AUTUMN[0]) {
    draft.pub = newLeague(draft, draft.season, draft.pub.teams[0]?.name);
  }
}

/** For how many weeks an event's result is kept: two years only for the World Ranking. */
export function weeksKept(kind: EventKind): number {
  const isLong =
    MAJORS.has(kind) || kind === "floor" || kind === "continental" || kind === "qualifier";
  // The series decide who skips the School's first stage in the next January.
  return isLong ? WORLD_WEEKS : WEEKS;
}

const TOUR: ReadonlySet<EventKind> = new Set([
  "floor",
  "continental",
  "thursday",
  "thursday-final",
]);

/** For how many weeks a draw is kept to be looked at. */
export function drawWeeks(draw: EventDraw, playerId: PersonId | null): number {
  if (MAJORS.has(draw.kind)) return WEEKS;
  const own = playerId !== null && draw.field.includes(playerId);
  return own || TOUR.has(draw.kind) ? DRAW_WEEKS : 1;
}

/** Those of the people who are needed: who plays, who is named somewhere, who won something big. */
export function withoutForgotten(draft: World): readonly Person[] {
  const living = livingById(draft.people);
  const named = new Set<PersonId>();
  for (const r of draft.results) {
    for (const [id] of r.payments) named.add(id);
    for (const id of r.through) named.add(id);
    if (r.winner !== null) named.add(r.winner);
    if (r.finalist !== null) named.add(r.finalist);
  }
  for (const d of [...draft.draws, ...draft.running]) for (const id of d.field) named.add(id);
  for (const t of draft.titles) {
    named.add(t.winner);
    named.add(t.finalist);
  }
  return draft.people.filter((p) => living.has(p.id) || named.has(p.id));
}

/** A draw that is being played or still kept. Null otherwise. */
export function drawOf(world: World, event: EventId): EventDraw | null {
  return [...world.running, ...world.draws].find((d) => d.id === event) ?? null;
}
