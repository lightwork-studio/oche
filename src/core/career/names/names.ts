import { checksum } from "../../checksum";
import { ranking } from "../ranking/ranking";
import { type FirstNameKind, firstNameKind } from "../world/names";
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

/**
 * How many careers before this one have their names kept, to be handed out here. With everybody's names, and
 * each as long as it can be, they still fit into one file of the desktop game (`electron/file-store.ts`).
 */
export const KEPT_OTHERS = 3;
/** All careers whose names are kept: this one's come on top. */
export const KEPT_CAREERS = KEPT_OTHERS + 1;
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
  return { ...names, careers: [...own, ...others.slice(0, KEPT_OTHERS)] };
}

/** Whose name it was first, in whichever career that was. */
const originOf = (world: string, { id, from }: Pick<NamedPerson, "id" | "from">): string =>
  from ?? `${world}:${id}`;

/** `names` without one that has been handed out, and without what it was handed out from. */
function forget(names: Names, origin: string): Names {
  const careers = names.careers.flatMap(({ world, people }) => {
    const rest = people.filter((p) => originOf(world, p) !== origin);
    return rest.length === 0 ? [] : [{ world, people: rest }];
  });
  return { ...names, careers };
}

/**
 * Gives somebody a name, or with null their own back. One that was handed out is gone for good then, and isn't
 * offered again.
 */
export function namePerson(
  names: Names,
  world: World,
  id: PersonId,
  name: PersonName | null,
): Names {
  const person = world.people.find((p) => p.id === id);
  if (person === undefined || id === world.playerId) return names;
  const people = new Map(peopleIn(names, world));
  const from = people.get(id)?.from;
  if (name === null || isSame(person, name)) {
    people.delete(id);
    return withPeople(from === undefined ? names : forget(names, from), world, people);
  }
  const { first, last, nickname } = name;
  people.set(id, {
    ...{ id, was: inventedName(person), country: person.country, first, last, nickname },
    ...(from === undefined ? {} : { from }),
  });
  return withPeople(names, world, people);
}

/** Gives an event or a series a name, or with null its own back. */
export function nameEvent(names: Names, key: string, name: string | null): Names {
  const events = new Map(names.events);
  if (name === null) events.delete(key);
  else events.set(key, name);
  return { ...names, events };
}

/** Whether there isn't a name of the player's at all. */
export const isNone = ({ events, careers }: Names): boolean => events.size + careers.length === 0;

/**
 * `theirs` with all that has become different from `before` to `mine`: what one window has changed and couldn't
 * keep, over what another one has kept since. Where both have changed the same name, it is `mine`.
 *
 * With `past`, `theirs` was begun anew over a damaged file by somebody who may not have known them all. Then
 * nobody can tell a name that was put back from one that was lost, and those that only `mine` has stay. Where
 * both have one, it is `theirs`, since that may have been given after the damage. But one that `mine` has had in
 * the `past` is older than what it has now, which stays.
 */
export function carryOver(
  before: Names,
  mine: Names,
  theirs: Names,
  past: readonly Names[] | null = null,
): Names {
  if (mine === before && past === null) return theirs;
  const known = new Set(before.careers.map(({ world }) => world));
  const all = [...mine.careers, ...theirs.careers].map(({ world }) => world);
  // The last one's first: a career that has come since goes before those that were there.
  const worlds = new Set([...all.filter((world) => !known.has(world)), ...all]);
  const careers = [...worlds].flatMap((world) => {
    const [was, is, others] = [before, mine, theirs].map((names) => peopleOf(names, world));
    const old = past?.map((names) => peopleOf(names, world)) ?? null;
    const people = [...changedIn(was, is, others, isSameEntry, old).values()];
    return people.length === 0 ? [] : [{ world, people }];
  });
  const old = past?.map(({ events }) => events) ?? null;
  return {
    events: changedIn(before.events, mine.events, theirs.events, Object.is, old),
    careers: careers.slice(0, KEPT_CAREERS),
  };
}

const peopleOf = ({ careers }: Names, world: string): ReadonlyMap<PersonId, NamedPerson> =>
  new Map((careers.find((c) => c.world === world)?.people ?? []).map((p) => [p.id, p]));

/** Whether every name of `mine` is in `all`, too, and the same there. */
export function hasAll(all: Names, mine: Names): boolean {
  return (
    [...mine.events].every(([key, name]) => all.events.get(key) === name) &&
    mine.careers.every(({ world, people }) => {
      const others = peopleOf(all, world);
      return people.every((p) => isSame(p, others.get(p.id)));
    })
  );
}

/** Whether somebody or something has a name again in `now` that had one in the `past` and has none in `mine`. */
export function hasReturned(now: Names, mine: Names, past: readonly Names[]): boolean {
  return (
    [...now.events.keys()].some(
      (key) => !mine.events.has(key) && past.some(({ events }) => events.has(key)),
    ) ||
    now.careers.some(({ world, people }) => {
      const own = peopleOf(mine, world);
      const old = past.map((names) => peopleOf(names, world));
      return people.some(({ id }) => !own.has(id) && old.some((names) => names.has(id)));
    })
  );
}

function changedIn<K, V>(
  before: ReadonlyMap<K, V> = new Map(),
  mine: ReadonlyMap<K, V> = new Map(),
  theirs: ReadonlyMap<K, V> = new Map(),
  isEqual: (a: V, b: V) => boolean,
  past: readonly ReadonlyMap<K, V>[] | null,
): ReadonlyMap<K, V> {
  const all = new Map(theirs);
  const isOutdated = (key: K): boolean => {
    const other = theirs.get(key);
    if (past === null || other === undefined) return past !== null;
    return past.some((names) => {
      const old = names.get(key);
      return old !== undefined && isEqual(old, other);
    });
  };
  for (const [key, value] of mine) {
    const was = before.get(key);
    if (was === undefined || !isEqual(was, value) || isOutdated(key)) all.set(key, value);
  }
  for (const key of before.keys()) if (!mine.has(key)) all.delete(key);
  return all;
}

/** How many names there are for this career. */
export interface Count {
  readonly events: number;
  readonly people: number;
}

export function countOf(names: Names, world: World): Count {
  return { events: names.events.size, people: peopleIn(names, world).size };
}

/** The names for people of the careers before this one that are kept, the last one's first. */
export function othersIn(names: Names, world: World): readonly CareerNames[] {
  const mark = worldMark(world);
  return names.careers.filter((c) => c.world !== mark).slice(0, KEPT_OTHERS);
}

/** How many names those are. One that was handed out from one of them to the next is one name. */
export function waitingIn(names: Names, world: World): number {
  return originsOf(othersIn(names, world)).size;
}

/** How many names go when the next career gets some: those of careers too long ago that no later one has, too. */
export function goingWithNext({ careers }: Names): number {
  const stay = originsOf(careers.slice(0, KEPT_OTHERS));
  return [...originsOf(careers.slice(KEPT_OTHERS))].filter((origin) => !stay.has(origin)).length;
}

const originsOf = (careers: readonly CareerNames[]): ReadonlySet<string> =>
  new Set(careers.flatMap(({ world, people }) => people.map((p) => originOf(world, p))));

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
  const others = own.size > 0 ? null : (othersIn(file, world)[0] ?? null);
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
 * What there is to hand out of the names for another career's people, now that this one has others: only those
 * who have no name yet get one. It is one career at a time, the last one first. Null when nobody would.
 */
export function leftOver(names: Names, world: World): Taking | null {
  for (const others of othersIn(names, world)) {
    const file = { events: new Map(), careers: [others] };
    const taking = takeIn(names, world, file, { yoursStay: true });
    if (taking.people > 0) return taking;
  }
  return null;
}

/** How many of a file's names for this very career are for people who aren't in it any more. */
function strangers(file: Names, world: World): number {
  const mark = worldMark(world);
  const all = file.careers.find((c) => c.world === mark)?.people.length ?? 0;
  return all - peopleIn(file, world).size;
}

const isSame = (a: PersonName, b: PersonName | undefined): boolean =>
  b !== undefined && a.first === b.first && a.last === b.last && a.nickname === b.nickname;

const isSameEntry = (a: NamedPerson, b: NamedPerson): boolean =>
  isSame(a, b) && a.was === b.was && a.from === b.from;

/**
 * Whether a name was given to a man or a woman. What the game called them says so, and their face goes by it.
 * Where a file says something else there, the new first name may still be one the game knows. Null if neither is.
 */
function kindOf({ was, first }: NamedPerson): FirstNameKind | null {
  return firstNameKind(was.split(" ")[0] ?? "") ?? firstNameKind(first);
}

/**
 * Hands the names of another career's people to this one's, since nobody in it is who they were there. Each
 * goes to somebody from the same country who still plays, the best to the best by the World Ranking of the day.
 * Nobody gets one from elsewhere: where a country has more names than people, the last ones are left over.
 *
 * Those without a name of the player's come first, and among them a man's name goes to a man and a woman's to a
 * woman (`kindOf`). Names that could be either's go to who is left then, and only after that those there is
 * nobody of their kind for. Names the player has given give way last, when nobody without one is left in that
 * country, and not at all with `yoursStay`.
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
    const from = originOf(elsewhere, name);
    const owner = owners.get(from);
    // The same one twice in a file: the second has to look for somebody, too.
    owners.delete(from);
    return { name, from, owner, kind: kindOf(name) };
  });
  type Given = (typeof named)[number];
  const found = new Map<Given, Person>();
  for (const one of named) if (one.owner !== undefined) found.set(one, one.owner);
  const taken = new Set(named.map(({ owner }) => owner?.id));
  const free = everybody.filter((p) => p.retired === null && !taken.has(p.id));
  const without = free.filter((p) => !before.has(p.id));
  const rounds: readonly ((one: Given, person: Person) => boolean)[] = [
    ({ kind }, person) => kind !== null && firstNameKind(person.first) === kind,
    ({ kind }) => kind === null,
    () => true,
  ];
  for (const some of yoursStay ? [without] : [without, free.filter((p) => before.has(p.id))]) {
    for (const suits of rounds) {
      for (const one of named) {
        if (found.has(one)) continue;
        const at = some.findIndex((p) => p.country === one.name.country && suits(one, p));
        const [person] = at < 0 ? [] : some.splice(at, 1);
        if (person !== undefined) found.set(one, person);
      }
    }
  }
  const after = new Map(before);
  let [given, left] = [0, 0];
  for (const one of named) {
    const { name, from } = one;
    const person = found.get(one);
    if (person === undefined) {
      left++;
      continue;
    }
    if (yoursStay && before.has(person.id)) continue;
    const { id, country } = person;
    const { first, last, nickname } = name;
    after.set(id, { id, was: inventedName(person), country, first, last, nickname, from });
    given++;
  }
  return { people: after, given, left };
}
