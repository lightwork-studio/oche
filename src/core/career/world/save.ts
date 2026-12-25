import {
  readBoolean,
  readList,
  readNullable,
  readNumber,
  readObject,
  readString,
} from "../../plain";
import { planOf, WEEKS, weekIndex } from "../tour/calendar";
import type { EventDraw, EventId, EventKind, PlayerMatch, TourMatch } from "../tour/types";
import { checkWorld } from "./check";
import { countryOf } from "./names";
import {
  AGES,
  type Card,
  type EventResult,
  NAME_LENGTH,
  type Payment,
  type Person,
  type PersonId,
  type PubTeam,
  SEED_LENGTH,
  type SeasonLine,
  type Standing,
  type Style,
  type Title,
  WORLD_VERSION,
  type World,
} from "./types";

/**
 * A world as a small JSON value, and back. Lists of the same thing are packed as rows without names,
 * in the order the functions below write and read them. What follows from the calendar, such as an
 * event's kind, isn't in it.
 */

export type JsonValue =
  null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

const STYLES: readonly Style[] = ["steady", "streaky", "scorer", "finisher", "stage", "floor"];
const ROUND_KINDS = ["tree", "drawn", "group", "team"] as const;

/** The world as a small JSON value to be saved. */
export function packWorld(world: World): JsonValue {
  return {
    version: world.version,
    seed: world.seed,
    season: world.season,
    week: world.week,
    session: world.session,
    people: world.people.map(packPerson),
    nextId: world.nextId,
    playerId: world.playerId,
    entries: world.entries,
    running: world.running.map(packDraw),
    due: world.due === null ? null : { ...world.due },
    draws: world.draws.map(packDraw),
    results: world.results.map(packResult),
    titles: world.titles.map((t) => [t.id, t.winner, t.finalist]),
    school: [packTable(world.school.first), packTable(world.school.final)],
    thursday: packTable(world.thursday),
    pub: {
      season: world.pub.season,
      champions: world.pub.champions,
      teams: world.pub.teams.map((t) => [
        t.name,
        t.members,
        t.played,
        t.won,
        t.drawn,
        t.for,
        t.against,
      ]),
    },
  };
}

/** A packed world, checked in full. Null for anything damaged. Never throws. */
export function readWorld(value: unknown): World | null {
  try {
    const world = unpack(value);
    checkWorld(world);
    return world;
  } catch {
    return null;
  }
}

const packTable = (table: readonly Standing[]): JsonValue =>
  table.map((s) => [s.person, s.points, s.legs]);

function packPerson(p: Person): JsonValue {
  return [
    p.id,
    p.first,
    p.last,
    p.nickname,
    p.country,
    p.age,
    p.average,
    p.finishing,
    p.nerve,
    p.talent,
    p.form,
    STYLES.indexOf(p.style),
    p.double,
    p.card === null ? 0 : [p.card.since, p.card.until],
    p.retired,
    p.earned,
    p.seasons.flatMap((s) => [s.season, s.average, s.place ?? 0, s.earned, s.titles]),
  ];
}

/** Payments as [amount, everybody who got it, the next amount, ...]. */
function packResult(r: EventResult): JsonValue {
  const paid: (number | PersonId[])[] = [];
  let last = 0;
  for (const [person, amount] of r.payments) {
    if (amount !== last) paid.push(amount, []);
    last = amount;
    (paid.at(-1) as PersonId[]).push(person);
  }
  return [r.id, r.winner, r.finalist, r.through, paid, ...(r.uncounted ? [r.uncounted] : [])];
}

function packDraw(d: EventDraw): JsonValue {
  return [
    d.id,
    d.field,
    d.seeds,
    d.rounds.map((r) => [ROUND_KINDS.indexOf(r.kind), r.matches.map(packMatch)]),
  ];
}

/** Both players, then the score, the averages in hundredths, and the legs where there are sets. */
function packMatch({ a, b, result }: TourMatch): JsonValue {
  const players = [a ?? 0, b ?? 0];
  if (result === null) return players;
  const { score, legs, averages } = result;
  const packed = [...players, ...score, ...averages.map((x) => Math.round(100 * x))];
  return legs[0] === score[0] && legs[1] === score[1] ? packed : [...packed, ...legs];
}

function int(value: unknown, path: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  return readNumber(value, path, { integer: true, min, max });
}

const personId = (value: unknown, path: string): PersonId => int(value, path, 1);

/** An ID some season has: `planOf` throws for any other. */
const eventId = (value: unknown, path: string): EventId =>
  planOf(readString(value, path, { maxLength: 60, pattern: /^-?\d{1,4}:/ })).id;

/** A row with a given number of cells. */
function row(value: unknown, path: string, least: number, most = least): unknown[] {
  const cells = readList(value, path, (v) => v);
  if (cells.length < least || cells.length > most) throw new RangeError(`${path} has a wrong size`);
  return cells;
}

function unpack(value: unknown): World {
  const o = readObject(value, "world", [
    "version",
    "seed",
    "season",
    "week",
    "session",
    "people",
    "nextId",
    "playerId",
    "entries",
    "running",
    "due",
    "draws",
    "results",
    "titles",
    "school",
    "thursday",
    "pub",
  ]);
  if (o.version !== WORLD_VERSION) throw new RangeError("a world of another version");
  const school = row(o.school, "school", 2);
  const pub = readObject(o.pub, "pub", ["season", "champions", "teams"]);
  return {
    version: WORLD_VERSION,
    seed: readString(o.seed, "seed", { maxLength: SEED_LENGTH }),
    season: int(o.season, "season", -1, 1000),
    week: int(o.week, "week", 1, WEEKS),
    session: int(o.session, "session"),
    people: readList(o.people, "people", readPerson),
    nextId: personId(o.nextId, "nextId"),
    playerId: readNullable(o.playerId, "playerId", personId),
    entries: readList(o.entries, "entries", eventId),
    running: readList(o.running, "running", readDraw),
    due: readNullable(o.due, "due", readDue),
    draws: readList(o.draws, "draws", readDraw),
    results: readList(o.results, "results", readResult),
    titles: readList(o.titles, "titles", readTitle),
    school: { first: readTable(school[0], "first"), final: readTable(school[1], "final") },
    thursday: readTable(o.thursday, "thursday"),
    pub: {
      season: int(pub.season, "pub.season", -2, 1000),
      champions: readNullable(pub.champions, "champions", readName),
      teams: readList(pub.teams, "pub.teams", readTeam),
    },
  };
}

function readName(value: unknown, path: string): string {
  return readString(value, path, { maxLength: NAME_LENGTH });
}

function readTable(value: unknown, path: string): Standing[] {
  return readList(value, path, (v, at) => {
    const [person, points, legs] = row(v, at, 3);
    return {
      person: personId(person, at),
      points: int(points, at),
      legs: readNumber(legs, at, { integer: true }),
    };
  });
}

function readTeam(value: unknown, path: string): PubTeam {
  const [name, members, played, won, drawn, scored, against] = row(value, path, 7);
  return {
    name: readName(name, path),
    members: readList(members, path, personId, 20),
    played: int(played, path),
    won: int(won, path),
    drawn: int(drawn, path),
    for: int(scored, path),
    against: int(against, path),
  };
}

function readPerson(value: unknown, path: string): Person {
  const c = row(value, path, 17);
  const code = readString(c[4], `${path}.country`, { maxLength: 3 });
  return {
    id: personId(c[0], `${path}.id`),
    first: readName(c[1], `${path}.first`),
    last: readName(c[2], `${path}.last`),
    nickname: readName(c[3], `${path}.nickname`),
    country: countryOf(code).code,
    age: int(c[5], `${path}.age`, ...AGES),
    average: readNumber(c[6], `${path}.average`, { min: 10, max: 120 }),
    finishing: readNumber(c[7], `${path}.finishing`, { min: 0.01, max: 0.7 }),
    nerve: readNumber(c[8], `${path}.nerve`, { min: 0, max: 100 }),
    talent: readNumber(c[9], `${path}.talent`, { min: 10, max: 120 }),
    form: readNumber(c[10], `${path}.form`, { min: -5, max: 5 }),
    style: STYLES[int(c[11], `${path}.style`, 0, STYLES.length - 1)] as Style,
    double: int(c[12], `${path}.double`, 1, 25),
    card: c[13] === 0 ? null : readCard(c[13], `${path}.card`),
    retired: readNullable(c[14], `${path}.retired`, (v, at) => int(v, at, -1)),
    earned: int(c[15], `${path}.earned`),
    seasons: readSeasons(c[16], `${path}.seasons`),
  };
}

const SEASON_CELLS = 5;

function readSeasons(value: unknown, path: string): SeasonLine[] {
  const cells = readList(value, path, (v) => v);
  if (cells.length % SEASON_CELLS !== 0) throw new RangeError(`${path} has a wrong size`);
  const seasons: SeasonLine[] = [];
  for (let i = 0; i < cells.length; i += SEASON_CELLS) {
    const [season, average, place, earned, titles] = cells.slice(i, i + SEASON_CELLS);
    const at = int(place, path);
    seasons.push({
      season: int(season, path, -1),
      average: readNumber(average, path, { min: 0, max: 180 }),
      place: at === 0 ? null : at,
      earned: int(earned, path),
      titles: int(titles, path),
    });
  }
  return seasons;
}

function readCard(value: unknown, path: string): Card {
  const [since, until] = row(value, path, 2);
  return { since: int(since, path, -1), until: int(until, path, -1) };
}

/** The week an event ends in, through all seasons. */
function endOf(event: EventId): number {
  const { season, week, rounds } = planOf(event);
  return weekIndex(season, week + (rounds.at(-1)?.week ?? 0));
}

const kindOf = (event: EventId): EventKind => planOf(event).kind;

function readResult(value: unknown, path: string): EventResult {
  const [event, winner, finalist, through, paid, uncounted] = row(value, path, 5, 6);
  const id = eventId(event, `${path}.id`);
  const cells = readList(paid, `${path}.payments`, (v) => v);
  if (cells.length % 2 !== 0) throw new RangeError(`${path}.payments has a wrong size`);
  const payments: Payment[] = [];
  for (let i = 0; i < cells.length; i += 2) {
    const amount = int(cells[i], `${path}.amount`, 1);
    for (const person of readList(cells[i + 1], `${path}.paid`, personId)) {
      payments.push([person, amount]);
    }
  }
  return {
    id,
    kind: kindOf(id),
    at: endOf(id),
    winner: readNullable(winner, `${path}.winner`, personId),
    finalist: readNullable(finalist, `${path}.finalist`, personId),
    through: readList(through, `${path}.through`, personId),
    payments,
    ...(uncounted === undefined
      ? {}
      : { uncounted: readList(uncounted, `${path}.uncounted`, personId) }),
  };
}

function readTitle(value: unknown, path: string): Title {
  const [event, winner, finalist] = row(value, path, 3);
  const id = eventId(event, path);
  return {
    season: planOf(id).season,
    id,
    kind: kindOf(id),
    winner: personId(winner, path),
    finalist: personId(finalist, path),
  };
}

function readDraw(value: unknown, path: string): EventDraw {
  const [event, field, seeds, rounds] = row(value, path, 4);
  const id = eventId(event, `${path}.id`);
  return {
    id,
    kind: kindOf(id),
    field: readList(field, `${path}.field`, personId, 256),
    seeds: int(seeds, `${path}.seeds`),
    rounds: readList(rounds, `${path}.rounds`, (v, at) => {
      const [kind, matches] = row(v, at, 2);
      return {
        kind: ROUND_KINDS[int(kind, at, 0, ROUND_KINDS.length - 1)] as (typeof ROUND_KINDS)[number],
        matches: readList(matches, at, readMatch, 256),
      };
    }),
  };
}

function readMatch(value: unknown, path: string): TourMatch {
  const cells = row(value, path, 2, 8).map((v) => int(v, path));
  const [a, b, x, y, averageA, averageB, legsA, legsB] = cells as [
    number,
    number,
    ...(number | undefined)[],
  ];
  const players = { a: a === 0 ? null : a, b: b === 0 ? null : b };
  if (cells.length === 2) return { ...players, result: null };
  if (cells.length !== 6 && cells.length !== 8) throw new RangeError(`${path} has a wrong size`);
  const score = [x as number, y as number] as const;
  return {
    ...players,
    result: {
      score,
      legs: cells.length === 8 ? [legsA as number, legsB as number] : score,
      averages: [(averageA as number) / 100, (averageB as number) / 100],
    },
  };
}

function readDue(value: unknown, path: string): PlayerMatch {
  const o = readObject(value, path, [
    "event",
    "round",
    "match",
    "opponent",
    "playerIsA",
    "playerStarts",
  ]);
  return {
    event: eventId(o.event, `${path}.event`),
    round: int(o.round, `${path}.round`),
    match: int(o.match, `${path}.match`),
    opponent: personId(o.opponent, `${path}.opponent`),
    playerIsA: readBoolean(o.playerIsA, `${path}.playerIsA`),
    playerStarts: readBoolean(o.playerStarts, `${path}.playerStarts`),
  };
}
