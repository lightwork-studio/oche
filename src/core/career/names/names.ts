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
 * How many careers before this one have their names kept, to be handed out here. With the longest names there can
 * be, for every event and some 650 people in each career, they still fit into one file of the desktop game
 * (`electron/file-store.ts`). A career had some 690 after 60 seasons. What doesn't fit can't be
 * saved, and the page says so.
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
  return { ...names, careers: [...own, ...others] };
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

/** What something is called since when. Null is its own name, which the player has put back. */
export interface Dated<T> {
  /** In seconds, as `nextTime` gives them. */
  readonly at: number;
  readonly name: T | null;
}

export interface DatedCareer {
  /** When somebody in it last got a name, or when the player last came back to it. */
  readonly at: number;
  /** Who had a name then, the best first. */
  readonly order: readonly PersonId[];
  readonly people: ReadonlyMap<PersonId, Dated<NamedPerson>>;
}

/**
 * The names as they are kept, with when each was last changed. So two windows that have changed them without
 * knowing of each other come to the same names, whichever looks first (`joined`). What was put back is kept,
 * too, or an older name for it would count again. That is one entry for each event and person, however often
 * they are renamed.
 */
export interface DatedNames {
  readonly events: ReadonlyMap<string, Dated<string>>;
  /** By `worldMark`. */
  readonly careers: ReadonlyMap<string, DatedCareer>;
}

export const NONE_DATED: DatedNames = { events: new Map(), careers: new Map() };

/** The latest time there can be in a file. */
export const MOST_TIME = 9_999_999_999;
/** The latest that is believed of a clock (in 2106). */
const LATEST_CLOCK = 2 ** 32;

/**
 * The time of a change: the clock's, but always later than all that is known, so that a clock that is wrong or
 * has been put back can't make the last change an older one. However wrong a clock was, there is room for more
 * changes after it than anybody can make. If `MOST_TIME` should be reached all the same, changes are given that,
 * and which of two counts goes by the names (`laterOf`).
 */
function nextTime({ events, careers }: DatedNames, clock: number): number {
  let last = 0;
  for (const { at } of events.values()) last = Math.max(last, at);
  for (const { at, people } of careers.values()) {
    last = Math.max(last, at);
    for (const person of people.values()) last = Math.max(last, person.at);
  }
  return Math.min(Math.max(Math.min(clock, LATEST_CLOCK), last + 1), MOST_TIME);
}

/** `kept` with all that is different in `names` changed now. What `names` lacks has been put back. */
export function changedTo(kept: DatedNames, names: Names, clock: number): DatedNames {
  const now = nextTime(kept, clock);
  const events = changedIn(kept.events, names.events, now, Object.is);
  const lists = new Map(names.careers.map(({ world, people }) => [world, people]));
  const careers = new Map(kept.careers);
  let at = now;
  // Where several careers get names at once, the first of them is still the last one.
  for (const world of new Set([...kept.careers.keys(), ...[...lists.keys()].reverse()])) {
    const list = lists.get(world) ?? [];
    const was = kept.careers.get(world) ?? { at: 0, order: [], people: new Map() };
    const people = changedIn(was.people, new Map(list.map((p) => [p.id, p])), now, isSameEntry);
    if (list.every(({ id }) => people.get(id) === was.people.get(id))) {
      careers.set(world, { ...was, people });
    } else {
      careers.set(world, { at, order: list.map(({ id }) => id), people });
      at = Math.min(at + 1, MOST_TIME);
    }
  }
  return { events, careers };
}

function changedIn<K, V>(
  kept: ReadonlyMap<K, Dated<V>>,
  names: ReadonlyMap<K, V>,
  now: number,
  isEqual: (a: V, b: V) => boolean,
): ReadonlyMap<K, Dated<V>> {
  const all = new Map(kept);
  for (const [key, name] of names) {
    const was = kept.get(key)?.name ?? null;
    if (was === null || !isEqual(was, name)) all.set(key, { at: now, name });
  }
  for (const [key, { name }] of kept) {
    if (name !== null && !names.has(key)) all.set(key, { at: now, name: null });
  }
  return all;
}

/** `kept` as the player comes back to a career: its names are the last ones to go now. */
export function comeBackTo(kept: DatedNames, world: string, clock: number): DatedNames {
  const career = kept.careers.get(world);
  if (career === undefined || !isNamed(career) || shownOf(kept).careers[0]?.world === world) {
    return kept;
  }
  const at = nextTime(kept, clock);
  return { ...kept, careers: new Map([...kept.careers, [world, { ...career, at }]]) };
}

/**
 * All that two files, or a file and a window, have between them: for each name what was changed last. It goes by
 * nothing but the two, so it is the same either way round and in any order of more than two, and nothing changes
 * when they are joined again.
 */
export function joined(one: DatedNames, other: DatedNames): DatedNames {
  return {
    events: joinedMap(one.events, other.events, (a, b) => laterOf(a, b, String)),
    careers: joinedMap(one.careers, other.careers, (a, b) => ({
      ...laterCareer(a, b),
      people: joinedMap(a.people, b.people, (p, q) => laterOf(p, q, textOf)),
    })),
  };
}

function joinedMap<K, V>(
  one: ReadonlyMap<K, V>,
  other: ReadonlyMap<K, V>,
  join: (a: V, b: V) => V,
): ReadonlyMap<K, V> {
  const all = new Map(one);
  for (const [key, value] of other) {
    const own = one.get(key);
    all.set(key, own === undefined ? value : join(own, value));
  }
  return all;
}

/** Of two from the same second it is the one that comes last in the alphabet, and a name before none. */
function laterOf<T>(a: Dated<T>, b: Dated<T>, text: (name: T) => string): Dated<T> {
  if (a.at !== b.at) return a.at > b.at ? a : b;
  if (a.name === null || b.name === null) return a.name === null ? b : a;
  return text(a.name) >= text(b.name) ? a : b;
}

const laterCareer = (a: DatedCareer, b: DatedCareer): DatedCareer =>
  a.at > b.at || (a.at === b.at && String(a.order) >= String(b.order)) ? a : b;

const textOf = ({ first, last, nickname, was, country, from = "" }: NamedPerson): string =>
  JSON.stringify([first, last, nickname, was, country, from]);

const isNamed = ({ people }: DatedCareer): boolean =>
  [...people.values()].some(({ name }) => name !== null);

/** The last one first. */
function byTime<T extends { readonly at: number }>(careers: ReadonlyMap<string, T>): [string, T][] {
  return [...careers].sort(([a, one], [b, other]) => other.at - one.at || (a < b ? -1 : 1));
}

/**
 * `names` without those of careers too long ago: `KEPT_CAREERS` with names stay. What was put back stays for as
 * many others, which take no place from those, or a window that still has the names would bring them back.
 */
export function withoutOldest(names: DatedNames): DatedNames {
  const named = byTime(names.careers)
    .filter(([, career]) => isNamed(career))
    .slice(0, KEPT_CAREERS);
  const stay = new Map(named);
  const back = byTime(names.careers)
    .filter(([world]) => !stay.has(world))
    .map(([world, career]): [string, DatedCareer] => [world, onlyBack(career)])
    .filter(([, { people }]) => people.size > 0);
  return { ...names, careers: new Map([...named, ...back.slice(0, KEPT_CAREERS)]) };
}

const onlyBack = ({ at, people }: DatedCareer): DatedCareer => ({
  ...{ at, order: [] },
  people: new Map([...people].filter(([, { name }]) => name === null)),
});

/** What everybody and everything is called by them. */
export function shownOf({ events, careers }: DatedNames): Names {
  return {
    events: new Map(
      [...events]
        .flatMap(([key, { name }]): [string, string][] => (name === null ? [] : [[key, name]]))
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
    careers: byTime(careers).flatMap(([world, { order, people }]) => {
      const places = new Map(order.map((id, place) => [id, place]));
      const placeOf = (id: PersonId): number => places.get(id) ?? order.length;
      const list = [...people.values()]
        .flatMap(({ name }) => name ?? [])
        .sort((a, b) => placeOf(a.id) - placeOf(b.id) || a.id - b.id);
      return list.length === 0 ? [] : [{ world, people: list }];
    }),
  };
}

/**
 * Whether something was changed in `mine`, and `now` has it otherwise, though whoever changed it there didn't
 * know: `mine` hadn't got into the file (`kept`), or both were changed in the same second.
 */
export function isOverruled(mine: DatedNames, kept: DatedNames, now: DatedNames): boolean {
  const isLost = <K, T>(
    own: ReadonlyMap<K, Dated<T>>,
    old: ReadonlyMap<K, Dated<T>> | undefined,
    others: ReadonlyMap<K, Dated<T>> | undefined,
    isEqual: (a: T, b: T) => boolean,
  ): boolean =>
    [...own].some(([key, { at, name }]) => {
      const other = others?.get(key);
      if (other === undefined || (old?.get(key)?.at === at && other.at !== at)) return false;
      return name === null || other.name === null
        ? name !== other.name
        : !isEqual(name, other.name);
    });
  return (
    isLost(mine.events, kept.events, now.events, Object.is) ||
    [...mine.careers].some(([world, { people }]) =>
      isLost(people, kept.careers.get(world)?.people, now.careers.get(world)?.people, isSame),
    )
  );
}

/**
 * The names of `mine` that are gone in `now` since their careers were too long ago. One that was handed out in a
 * later career is still there, but not for whoever had it in the career that is `here`.
 */
export function goneFrom(
  mine: DatedNames,
  now: DatedNames,
  here: string | null,
): readonly CareerNames[] {
  const stay = originsOf(shownOf(now).careers);
  return shownOf(mine).careers.flatMap(({ world, people }) => {
    const known = now.careers.get(world)?.people;
    const gone = people.filter(
      (p) => known?.has(p.id) !== true && (world === here || !stay.has(originOf(world, p))),
    );
    return gone.length === 0 ? [] : [{ world, people: gone }];
  });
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
