import { checksum } from "../../checksum";
import { ranking } from "../ranking/ranking";
import type { CountryCode, Person, PersonId, World } from "../world/types";

/**
 * The player's own names for the people and the events of their career. They are kept beside the career's save
 * and are laid over the invented ones only where something is shown (`show.ts`). No world, no seed and no result
 * ever has them.
 */
export interface Names {
  /** By an event's or a series' key (`events.ts`). They hold for every career. */
  readonly events: ReadonlyMap<string, string>;
  /** By career, since an ID is somebody else in each. The one last changed is first. */
  readonly careers: readonly CareerNames[];
}

export interface CareerNames {
  /** Which career they are for (`worldMark`). */
  readonly world: string;
  /** The best first, as they stood when the names were kept. */
  readonly people: readonly NamedPerson[];
}

export interface PersonName {
  readonly first: string;
  readonly last: string;
  /** "" for somebody who has none. */
  readonly nickname: string;
}

export interface NamedPerson extends PersonName {
  readonly id: PersonId;
  /** What the game calls them. A name only counts for somebody who is called that. */
  readonly was: string;
  readonly country: CountryCode;
  /** Whose name it was in another career, for one that was handed out: that career's mark and their ID there. */
  readonly from?: string;
}

export const NO_NAMES: Names = { events: new Map(), careers: [] };

/** The careers whose names are kept: this one's, and those of the one before. */
export const KEPT_CAREERS = 2;
/** A world has 400 people, and some forty new ones a year. */
export const MOST_PEOPLE = 2000;

/** Which world a career is in. The same seed makes the same people. */
export function worldMark({ seed }: Pick<World, "seed">): string {
  return checksum(seed);
}

export const inventedName = ({ first, last }: Pick<Person, "first" | "last">): string =>
  `${first} ${last}`;

/** The names somebody in this world has been given, by ID. */
export function peopleIn(names: Names, world: World): ReadonlyMap<PersonId, NamedPerson> {
  const mark = worldMark(world);
  const own = names.careers.find((c) => c.world === mark)?.people ?? [];
  const people = new Map(world.people.map((p) => [p.id, p]));
  return new Map(
    own.flatMap((name) => {
      const person = people.get(name.id);
      const fits = person !== undefined && inventedName(person) === name.was;
      return fits && name.id !== world.playerId ? [[name.id, name]] : [];
    }),
  );
}

/** Everybody in the world but the player: by the World Ranking, then the best first, and who has stopped last. */
export function byStanding(world: World): readonly Person[] {
  const places = new Map(ranking(world, "world").map(({ person, place }) => [person, place]));
  const placeOf = (p: Person): number => places.get(p.id) ?? Number.MAX_SAFE_INTEGER;
  return world.people
    .filter((p) => p.id !== world.playerId)
    .sort(
      (a, b) =>
        Number(a.retired !== null) - Number(b.retired !== null) ||
        placeOf(a) - placeOf(b) ||
        b.average - a.average ||
        a.id - b.id,
    );
}

/** `names` with those of this world's people replaced. */
function withPeople(names: Names, world: World, people: ReadonlyMap<PersonId, NamedPerson>): Names {
  const mark = worldMark(world);
  const others = names.careers.filter((c) => c.world !== mark);
  const list = byStanding(world).flatMap(({ id }) => people.get(id) ?? []);
  const own = list.length === 0 ? [] : [{ world: mark, people: list }];
  return { ...names, careers: [...own, ...others].slice(0, KEPT_CAREERS) };
}

/** Gives somebody a name, or with null their own back. */
export function namePerson(
  names: Names,
  world: World,
  id: PersonId,
  name: PersonName | null,
): Names {
  const person = world.people.find((p) => p.id === id);
  if (person === undefined || id === world.playerId) return names;
  const people = new Map(peopleIn(names, world));
  if (name === null || isSame(person, name)) people.delete(id);
  else {
    const { first, last, nickname } = name;
    const from = people.get(id)?.from;
    people.set(id, {
      ...{ id, was: inventedName(person), country: person.country, first, last, nickname },
      ...(from === undefined ? {} : { from }),
    });
  }
  return withPeople(names, world, people);
}

/** Gives an event or a series a name, or with null its own back. */
export function nameEvent(names: Names, key: string, name: string | null): Names {
  const events = new Map(names.events);
  if (name === null) events.delete(key);
  else events.set(key, name);
  return { ...names, events };
}

/** The invented names again, for all events and for this career's people. */
export function putAllBack(names: Names, world: World): Names {
  return { ...withPeople(names, world, new Map()), events: new Map() };
}

/** How many names there are for this career. */
export interface Count {
  readonly events: number;
  readonly people: number;
}

export function countOf(names: Names, world: World): Count {
  return { events: names.events.size, people: peopleIn(names, world).size };
}

/** The names for people of another career, the last one's first. */
export function othersIn(names: Names, world: World): CareerNames | null {
  const mark = worldMark(world);
  return names.careers.find((c) => c.world !== mark) ?? null;
}

/** What goes into a file: the events, and this career's people. */
export function toShare(names: Names, world: World): Names {
  const mark = worldMark(world);
  const sorted = withPeople(names, world, peopleIn(names, world));
  return { events: names.events, careers: sorted.careers.filter((c) => c.world === mark) };
}

/** What taking names in would do, before it is done. */
export interface Taking {
  readonly names: Names;
  /** Events and people that would have a name by it. */
  readonly events: number;
  readonly people: number;
  /** Whether the people are another career's, and their names go to others here. */
  readonly foreign: boolean;
  /** How many names find nobody. */
  readonly left: number;
  /** How many names of the player's would give way to another one. All the others stay. */
  readonly replaced: Count;
}

/**
 * Lays the names of a file over those there are: where both have one the file's counts, and the rest stays.
 * If it has none for this career's people, those for another one's are handed out (`handOut`). Without
 * `withThem`, only the events are taken.
 *
 * The other way round (`yoursStay`) nobody and nothing that has a name gets another one.
 */
export function takeIn(
  names: Names,
  world: World,
  file: Names,
  { withThem = true, yoursStay = false } = {},
): Taking {
  const before = peopleIn(names, world);
  const own = peopleIn(file, world);
  const others = own.size > 0 ? null : othersIn(file, world);
  const { people, given, left } = !withThem
    ? { people: before, given: 0, left: 0 }
    : others === null
      ? {
          people: new Map(yoursStay ? [...own, ...before] : [...before, ...own]),
          given: own.size,
          left: strangers(file, world),
        }
      : handOut(before, world, others, yoursStay);
  const events = new Map(
    yoursStay ? [...file.events, ...names.events] : [...names.events, ...file.events],
  );
  return {
    names: withPeople({ ...names, events }, world, people),
    events: file.events.size,
    people: given,
    foreign: others !== null && others.people.length > 0,
    left,
    replaced: {
      events: [...names.events].filter(([key, name]) => events.get(key) !== name).length,
      people: [...before.values()].filter((p) => !isSame(p, people.get(p.id))).length,
    },
  };
}

/**
 * What there is to hand out of the names for the last career's people, now that this one has others: only
 * those who have no name yet get one. Null when nobody would.
 */
export function leftOver(names: Names, world: World): Taking | null {
  const others = othersIn(names, world);
  if (others === null) return null;
  const file = { events: new Map(), careers: [others] };
  const taking = takeIn(names, world, file, { yoursStay: true });
  return taking.people === 0 ? null : taking;
}

/** How many of a file's names for this very career are for people who aren't in it any more. */
function strangers(file: Names, world: World): number {
  const mark = worldMark(world);
  const all = file.careers.find((c) => c.world === mark)?.people.length ?? 0;
  return all - peopleIn(file, world).size;
}

const isSame = (a: PersonName, b: PersonName | undefined): boolean =>
  b !== undefined && a.first === b.first && a.last === b.last && a.nickname === b.nickname;

/**
 * Hands the names of another career's people to this one's, since nobody in it is who they were there. Each
 * goes to somebody from the same country who still plays, the best to the best by the World Ranking of the day.
 * Nobody gets one from elsewhere: where a country has more names than people, the last ones are left over.
 *
 * Whoever has got a name that way keeps it for good. It says where it is from (`NamedPerson.from`), so the same
 * names handed out again find the same people, wherever the ranking has taken them since.
 */
function handOut(
  before: ReadonlyMap<PersonId, NamedPerson>,
  world: World,
  { world: elsewhere, people }: CareerNames,
  yoursStay: boolean,
): {
  readonly people: ReadonlyMap<PersonId, NamedPerson>;
  readonly given: number;
  readonly left: number;
} {
  const everybody = byStanding(world);
  const owners = new Map([
    // Names from here that come back go to whom they were for.
    ...everybody.map((p) => [`${worldMark(world)}:${p.id}`, p] as const),
    ...everybody.flatMap((p) => {
      const from = before.get(p.id)?.from;
      return from === undefined ? [] : [[from, p] as const];
    }),
  ]);
  const named = people.map((name) => {
    const from = name.from ?? `${elsewhere}:${name.id}`;
    const owner = owners.get(from);
    // The same one twice in a file: the second has to look for somebody, too.
    owners.delete(from);
    return { name, from, owner };
  });
  const taken = new Set(named.map(({ owner }) => owner?.id));
  const stays = (id: PersonId): boolean => yoursStay && before.has(id);
  const free = everybody.filter((p) => p.retired === null && !taken.has(p.id) && !stays(p.id));
  const after = new Map(before);
  let [given, left] = [0, 0];
  for (const { name, from, owner } of named) {
    const at = owner === undefined ? free.findIndex((p) => p.country === name.country) : -1;
    const person = owner ?? (at < 0 ? undefined : free.splice(at, 1)[0]);
    if (person === undefined) {
      left++;
      continue;
    }
    if (stays(person.id)) continue;
    const { id, country } = person;
    const { first, last, nickname } = name;
    after.set(id, { id, was: inventedName(person), country, first, last, nickname, from });
    given++;
  }
  return { people: after, given, left };
}
