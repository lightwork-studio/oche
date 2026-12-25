import {
  readBoolean,
  readList,
  readNullable,
  readNumber,
  readObject,
  readString,
} from "../../plain";
import { eventOf, WEEKS, weekIndex } from "../tour/calendar";
import type {
  DrawRound,
  EventDraw,
  EventId,
  EventKind,
  PlayerMatch,
  TourMatch,
} from "../tour/types";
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
    lapsed: world.lapsed,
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

interface Event {
  readonly id: EventId;
  readonly kind: EventKind;
  readonly season: number;
  /** The week it ends in, through all seasons. */
  readonly at: number;
}

/** Seasons from the first to the last that something in a save can be of. */
type Seasons = readonly [from: number, to: number];

/** An event of one of the seasons. */
function readEvent(value: unknown, path: string, [from, to]: Seasons): Event {
  const id = readString(value, path, { maxLength: 60 });
  const event = eventOf(id);
  if (event === null || event.season < from || event.season > to) {
    throw new RangeError(`${path} isn't an event of these seasons`);
  }
  const { season, like } = event;
  const at = weekIndex(season, like.week + (like.rounds.at(-1)?.week ?? 0));
  return { id, kind: like.kind, season, at };
}

/**
 * The longest a list can be, above what the game makes, so that a file made to be slow is refused
 * before it is read.
 */
const MOST = {
  people: 20_000,
  entries: 500,
  lapsed: 700,
  running: 20,
  draws: 100,
  rounds: 9,
  matches: 128,
  field: 256,
  results: 1000,
  /** For each season: as many as it has events. */
  titles: 210,
} as const;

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
    "lapsed",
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
  const season = int(o.season, "season", -1, 1000);
  const now: Seasons = [season, season];
  const school = row(o.school, "school", 2);
  const pub = readObject(o.pub, "pub", ["season", "champions", "teams"]);
  return {
    version: WORLD_VERSION,
    seed: readString(o.seed, "seed", { maxLength: SEED_LENGTH }),
    season,
    week: int(o.week, "week", 1, WEEKS),
    session: int(o.session, "session"),
    people: readList(o.people, "people", readPerson, MOST.people),
    nextId: personId(o.nextId, "nextId"),
    playerId: readNullable(o.playerId, "playerId", personId),
    entries: readList(
      o.entries,
      "entries",
      (v, at) => readEvent(v, at, [season, season + 1]).id,
      MOST.entries,
    ),
    lapsed: readList(
      o.lapsed,
      "lapsed",
      (v, at) => readEvent(v, at, [season - 1, season + 1]).id,
      MOST.lapsed,
    ),
    running: readList(o.running, "running", (v, at) => readDraw(v, at, now), MOST.running),
    due: readNullable(o.due, "due", (v, at) => readDue(v, at, now)),
    draws: readList(o.draws, "draws", (v, at) => readDraw(v, at, [season - 1, season]), MOST.draws),
    results: readList(
      o.results,
      "results",
      (v, at) => readResult(v, at, [season - 2, season]),
      MOST.results,
    ),
    titles: readList(
      o.titles,
      "titles",
      (v, at) => readTitle(v, at, [-1, season]),
      MOST.titles * (season + 2),
    ),
    school: { first: readTable(school[0], "first"), final: readTable(school[1], "final") },
    thursday: readTable(o.thursday, "thursday"),
    pub: {
      season: int(pub.season, "pub.season", -2, 1000),
      champions: readNullable(pub.champions, "champions", readName),
      teams: readList(pub.teams, "pub.teams", readTeam, 20),
    },
  };
}

function readName(value: unknown, path: string): string {
  return readString(value, path, { maxLength: NAME_LENGTH });
}

function readTable(value: unknown, path: string): Standing[] {
  const read = (v: unknown, at: string): Standing => {
    const [person, points, legs] = row(v, at, 3);
    return {
      person: personId(person, at),
      points: int(points, at),
      legs: readNumber(legs, at, { integer: true }),
    };
  };
  return readList(value, path, read, MOST.field);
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

const readPeople = (value: unknown, path: string): PersonId[] =>
  readList(value, path, personId, MOST.field);

function readResult(value: unknown, path: string, seasons: Seasons): EventResult {
  const [event, winner, finalist, through, paid, uncounted] = row(value, path, 5, 6);
  const { id, kind, at } = readEvent(event, `${path}.id`, seasons);
  const cells = readList(paid, `${path}.payments`, (v) => v, MOST.field);
  if (cells.length % 2 !== 0) throw new RangeError(`${path}.payments has a wrong size`);
  const payments: Payment[] = [];
  for (let i = 0; i < cells.length; i += 2) {
    const amount = int(cells[i], `${path}.amount`, 1);
    for (const person of readPeople(cells[i + 1], `${path}.paid`)) {
      payments.push([person, amount]);
    }
  }
  return {
    id,
    kind,
    at,
    winner: readNullable(winner, `${path}.winner`, personId),
    finalist: readNullable(finalist, `${path}.finalist`, personId),
    through: readPeople(through, `${path}.through`),
    payments,
    ...(uncounted === undefined ? {} : { uncounted: readPeople(uncounted, `${path}.uncounted`) }),
  };
}

function readTitle(value: unknown, path: string, seasons: Seasons): Title {
  const [event, winner, finalist] = row(value, path, 3);
  const { id, kind, season } = readEvent(event, path, seasons);
  return {
    season,
    id,
    kind,
    winner: personId(winner, path),
    finalist: personId(finalist, path),
  };
}

function readDraw(value: unknown, path: string, seasons: Seasons): EventDraw {
  const [event, field, seeds, rounds] = row(value, path, 4);
  const { id, kind } = readEvent(event, `${path}.id`, seasons);
  return {
    id,
    kind,
    field: readPeople(field, `${path}.field`),
    seeds: int(seeds, `${path}.seeds`),
    rounds: readList(rounds, `${path}.rounds`, readRound, MOST.rounds),
  };
}

function readRound(value: unknown, path: string): DrawRound {
  const [kind, matches] = row(value, path, 2);
  return {
    kind: ROUND_KINDS[int(kind, path, 0, ROUND_KINDS.length - 1)] as DrawRound["kind"],
    matches: readList(matches, path, readMatch, MOST.matches),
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

function readDue(value: unknown, path: string, seasons: Seasons): PlayerMatch {
  const o = readObject(value, path, [
    "event",
    "round",
    "match",
    "opponent",
    "playerIsA",
    "playerStarts",
  ]);
  return {
    event: readEvent(o.event, `${path}.event`, seasons).id,
    round: int(o.round, `${path}.round`),
    match: int(o.match, `${path}.match`),
    opponent: personId(o.opponent, `${path}.opponent`),
    playerIsA: readBoolean(o.playerIsA, `${path}.playerIsA`),
    playerStarts: readBoolean(o.playerStarts, `${path}.playerStarts`),
  };
}
