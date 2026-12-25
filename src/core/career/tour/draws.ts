import type { Rng } from "../../rng";
import type { PersonId, Standing } from "../world/types";
import type { DrawRound, EventDraw, EventPlan, MatchResult, TourMatch } from "./types";

/**
 * Who meets whom: brackets with seeds and byes, rounds drawn anew, and groups.
 */

const GROUP = 4;

export function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [list[i], list[j]] = [list[j] as T, list[i] as T];
  }
  return list;
}

/**
 * The seed (from 0) in each place of a bracket of `size`, a power of two: neighbours meet, the
 * best two only in the final, the best four only in the semi-finals, and so on.
 */
export function bracketOrder(size: number): number[] {
  let order = [0];
  while (order.length < size) {
    const top = 2 * order.length - 1;
    order = order.flatMap((seed) => [seed, top - seed]);
  }
  return order;
}

const isPowerOfTwo = (n: number): boolean => Number.isInteger(Math.log2(n));

const open = (a: PersonId | null, b: PersonId | null): TourMatch => ({ a, b, result: null });

function paired(places: readonly (PersonId | null)[]): TourMatch[] {
  const matches: TourMatch[] = [];
  for (let i = 0; i < places.length; i += 2) {
    matches.push(open(places[i] ?? null, places[i + 1] ?? null));
  }
  return matches;
}

/**
 * The first round of a bracket with `places` places. The first `seeds` of the field have theirs, the
 * others are drawn. Missing players are byes, for the seeds first.
 */
function bracket(field: readonly PersonId[], seeds: number, places: number, rng: Rng): TourMatch[] {
  if (!isPowerOfTwo(places)) return paired(field);
  const order = [...field.slice(0, seeds), ...shuffled(field.slice(seeds), rng)];
  return paired(bracketOrder(places).map((place) => order[place] ?? null));
}

/** Places in the first round of a plan: more than it has players where some have a bye. */
export function firstPlaces(plan: EventPlan): number {
  const last = plan.places ?? 1;
  return last * 2 ** plan.rounds.length;
}

/** Who enters the Open Draw in each of its rounds: the last of the field first. */
function entersIn(field: readonly PersonId[], round: number): readonly PersonId[] {
  const from = 96 - 32 * round;
  if (round > 3) return [];
  return round === 0 ? field.slice(from) : field.slice(from, from + 32);
}

/** The draw of an event with its first round. The field's seeds come first. */
export function startDraw(
  plan: EventPlan,
  field: readonly PersonId[],
  seeds: number,
  rng: Rng,
): EventDraw {
  const draw = (rounds: readonly DrawRound[], order = field): EventDraw => ({
    id: plan.id,
    kind: plan.kind,
    field: order,
    seeds,
    rounds,
  });
  switch (plan.kind) {
    case "pub":
      return draw([{ kind: "team", matches: paired(field) }]);
    case "open-draw":
      return draw([{ kind: "drawn", matches: paired(shuffled(entersIn(field, 0), rng)) }]);
    case "continental": {
      const first = paired(shuffled(field.slice(seeds), rng));
      const second = bracketOrder(seeds).map((seed) => open(field[seed] ?? null, null));
      return draw([
        { kind: "tree", matches: first },
        { kind: "tree", matches: second },
      ]);
    }
    case "groups": {
      const others = shuffled(field.slice(seeds), rng);
      const each = GROUP - 1;
      const order = field
        .slice(0, seeds)
        .flatMap((seed, g) => [seed, ...others.slice(g * each, (g + 1) * each)]);
      return draw([groupRound(order, 0)], order);
    }
    default:
      return draw([{ kind: "tree", matches: bracket(field, seeds, firstPlaces(plan), rng) }]);
  }
}

/** Who meets in the three rounds of a group, by their place in it. The seed meets the last first. */
const GROUP_PAIRS = [
  [0, 3, 1, 2],
  [0, 2, 1, 3],
  [0, 1, 2, 3],
] as const;

function groupRound(field: readonly PersonId[], round: number): DrawRound {
  const places: PersonId[] = [];
  for (let g = 0; g < field.length; g += GROUP) {
    for (const i of GROUP_PAIRS[round] ?? GROUP_PAIRS[0]) places.push(field[g + i] as PersonId);
  }
  return { kind: "group", matches: paired(places) };
}

export function winnerOf({ a, b, result }: TourMatch): PersonId | null {
  if (a === null || b === null) return a ?? b;
  if (result === null) return null;
  return result.score[0] > result.score[1] ? a : b;
}

export function loserOf({ a, b, result }: TourMatch): PersonId | null {
  if (a === null || b === null || result === null) return null;
  return result.score[0] > result.score[1] ? b : a;
}

/** Whether nothing is left to play in a match. */
export function isSettled({ a, b, result }: TourMatch): boolean {
  return result !== null || a === null || b === null;
}

/** The draw with the round after `round`, whose matches are all played. */
export function drawNext(plan: EventPlan, draw: EventDraw, round: number, rng: Rng): EventDraw {
  const next = round + 1;
  const played = draw.rounds[round] as DrawRound;
  if (next >= plan.rounds.length) return draw;
  const winners = played.matches.map(winnerOf);
  const waiting = draw.rounds[next];
  const add = (r: DrawRound): EventDraw => ({
    ...draw,
    rounds: [...draw.rounds.slice(0, next), r],
  });

  if (waiting !== undefined) {
    const matches = waiting.matches.map((m, i) => ({ ...m, b: winners[i] ?? null }));
    return add({ ...waiting, matches });
  }
  if (played.kind === "group") {
    if (next < GROUP_PAIRS.length) return add(groupRound(draw.field, next));
    return add({ kind: "tree", matches: paired(knockoutPlaces(plan, draw)) });
  }
  if (played.kind === "drawn") {
    const left = winners.filter((id) => id !== null);
    const players = shuffled([...left, ...entersIn(draw.field, next)], rng);
    return add({ kind: "drawn", matches: paired(players) });
  }
  return add({ kind: "tree", matches: paired(winners) });
}

/**
 * How many legs a match was won by, for tables that count them, as if it had been played over the
 * real length: 4–2 in a first to 4 is 6–3 in a first to 6. So a player who throws shorter matches
 * neither gains nor loses by it. Only for matches without sets.
 */
export function legsAhead({ score }: MatchResult, realLegs: number): number {
  const won = Math.max(...score);
  const ahead = Math.max(1, Math.round((Math.abs(score[0] - score[1]) * realLegs) / won));
  return score[0] > score[1] ? ahead : -ahead;
}

/** The table of each group as it stands, best first: two points for a win, then legs. */
export function groupTables(plan: EventPlan, draw: EventDraw): readonly (readonly Standing[])[] {
  const lines = new Map(draw.field.map((id) => [id, { points: 0, legs: 0 }]));
  draw.rounds.forEach((r, i) => {
    if (r.kind !== "group") return;
    for (const { a, b, result } of r.matches) {
      if (a === null || b === null || result === null) continue;
      const ahead = legsAhead(result, plan.rounds[i]?.length.legs ?? 1);
      const [first, second] = [lines.get(a), lines.get(b)];
      if (first === undefined || second === undefined) continue;
      first.legs += ahead;
      second.legs -= ahead;
      (ahead > 0 ? first : second).points += 2;
    }
  });
  const tables: Standing[][] = [];
  for (let g = 0; g < draw.field.length; g += GROUP) {
    const table = draw.field
      .slice(g, g + GROUP)
      .map((person) => ({ person, points: 0, legs: 0, ...lines.get(person) }));
    tables.push(table.sort(byStanding));
  }
  return tables;
}

/** Points, then legs. What is equal then stays in the order it was in. */
export function byStanding(a: Standing, b: Standing): number {
  return b.points - a.points || b.legs - a.legs;
}

/**
 * The first of the groups have the places their seeds would have in a bracket, so that the best two
 * can only meet in the final. Each meets the second of a group whose first is in the other half, so
 * that two of one group can't meet again before the final either.
 */
function knockoutPlaces(plan: EventPlan, draw: EventDraw): PersonId[] {
  const tables = groupTables(plan, draw);
  const at = (group: number, place: number): PersonId =>
    (tables[group] as readonly Standing[])[place]?.person as PersonId;
  const order = bracketOrder(tables.length);
  const half = order.length / 2;
  return order.flatMap((group, i) => [
    at(group, 0),
    at(order[(i + half) % order.length] as number, 1),
  ]);
}
