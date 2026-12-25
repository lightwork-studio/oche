import { weekIndex, weekOf } from "../tour/calendar";
import type { EventKind } from "../tour/types";
import { livingById } from "../world/find";
import type { EventResult, Person, PersonId, World } from "../world/types";
import type { Defended, RankingLine, RankingName } from "./types";

/**
 * Rankings are sums of prize money over the last weeks, and nothing else: they are worked out from
 * the results a world keeps, never stored.
 *
 * Money counts from the event's end until the end of the same week one or two years later, when
 * the event has been played again.
 */

export const WORLD_WEEKS = 104;
const YEAR_WEEKS = 52;

const RANKING_KINDS: ReadonlySet<EventKind> = new Set([
  "floor",
  "continental",
  "winter-masters",
  "open-draw",
  "seaside",
  "double-in",
  "continental-finals",
  "groups",
  "floor-finals",
  "world",
]);

const KINDS: Readonly<Record<Exclude<RankingName, "world">, ReadonlySet<EventKind>>> = {
  tour: new Set(["floor", "continental"]),
  floor: new Set(["floor"]),
  continental: new Set(["continental"]),
  challenge: new Set(["challenge"]),
  next: new Set(["next"]),
};

function countsFor(name: RankingName, result: EventResult): boolean {
  if (name !== "world") return KINDS[name].has(result.kind);
  // The only qualifier that pays belongs to an event of the ranking.
  return RANKING_KINDS.has(result.kind) || result.kind === "qualifier";
}

const weeksOf = (name: RankingName): number => (name === "world" ? WORLD_WEEKS : YEAR_WEEKS);

/** The first week whose money somebody may count: a new card starts at nothing. */
function countsFrom(name: RankingName, person: Person): number {
  return name === "world" && person.card !== null
    ? weekIndex(person.card.since, 1)
    : Number.NEGATIVE_INFINITY;
}

type Table = ReadonlyMap<PersonId, number>;

/** Results and people lists are never changed, only replaced, so a table can be kept with them. */
const kept = new WeakMap<readonly EventResult[], Map<string, readonly RankingLine[]>>();

/** Sums from the results after `after`. */
function moneyOf(world: World, name: RankingName, after: number): Table {
  const people = livingById(world.people);
  const table = new Map<PersonId, number>();
  for (const result of world.results) {
    if (result.at <= after || !countsFor(name, result)) continue;
    for (const [id, amount] of result.payments) {
      const person = people.get(id);
      if (person === undefined || result.at < countsFrom(name, person)) continue;
      if (result.uncounted?.includes(id) === true) continue;
      table.set(id, (table.get(id) ?? 0) + amount);
    }
  }
  return table;
}

/**
 * A ranking as it stands. The World Ranking has everybody with a card, also on £0, and nobody
 * else. The others have who won money in them. Equal money is decided by the higher average.
 */
export function ranking(world: World, name: RankingName): readonly RankingLine[] {
  // Between two results only ages, form and averages change, and cards at the turn of the year.
  const key = `${name}|${world.season}|${world.week}|${cardsKey(world.people)}`;
  let tables = kept.get(world.results);
  if (tables === undefined) {
    tables = new Map();
    kept.set(world.results, tables);
  }
  const known = tables.get(key);
  if (known !== undefined) return known;

  const now = weekIndex(world.season, world.week);
  // This week's end drops what was won exactly one or two years ago, so until then it counts.
  const table = moneyOf(world, name, now - weeksOf(name) - 1);
  const people = [...livingById(world.people).values()].filter((p) =>
    name === "world" ? p.card !== null : table.has(p.id),
  );
  const lines = people
    .map((p) => ({ p, money: table.get(p.id) ?? 0 }))
    .sort((x, y) => y.money - x.money || y.p.average - x.p.average || x.p.id - y.p.id)
    .map(({ p, money }, i): RankingLine => ({ place: i + 1, person: p.id, money }));
  tables.set(key, lines);
  return lines;
}

const cardKeys = new WeakMap<readonly Person[], number>();
let nextKey = 0;

/** A number for a list of people, so that a kept table is only used with the list it is from. */
function cardsKey(people: readonly Person[]): number {
  let key = cardKeys.get(people);
  if (key === undefined) {
    key = nextKey++;
    cardKeys.set(people, key);
  }
  return key;
}

/**
 * What somebody loses from a ranking within the coming weeks, this one included, if they win
 * nothing. Soonest first.
 */
export function defended(
  world: World,
  person: PersonId,
  name: RankingName,
  weeks: number,
): readonly Defended[] {
  const now = weekIndex(world.season, world.week);
  const who = livingById(world.people).get(person);
  if (who === undefined || (name === "world" && who.card === null)) return [];
  const from = Math.max(now - weeksOf(name), countsFrom(name, who));
  const list: Defended[] = [];
  for (const result of world.results) {
    if (result.at < from || result.at >= now - weeksOf(name) + weeks) continue;
    if (!countsFor(name, result) || result.uncounted?.includes(person) === true) continue;
    const money = result.payments.find(([id]) => id === person)?.[1] ?? 0;
    if (money > 0) list.push({ event: result.id, money, ...weekOf(result.at + weeksOf(name)) });
  }
  return list;
}
