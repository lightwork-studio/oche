import type { Person, PersonId, World } from "./types";

/**
 * Look-ups in a world's people. The list is never changed, only replaced, so its index is kept
 * with it.
 */

const all = new WeakMap<readonly Person[], ReadonlyMap<PersonId, Person>>();
const living = new WeakMap<readonly Person[], ReadonlyMap<PersonId, Person>>();

function indexed(
  people: readonly Person[],
  kept: typeof all,
  keep: (p: Person) => boolean,
): ReadonlyMap<PersonId, Person> {
  let index = kept.get(people);
  if (index === undefined) {
    index = new Map(people.filter(keep).map((p) => [p.id, p]));
    kept.set(people, index);
  }
  return index;
}

/** Those who still play. */
export function livingById(people: readonly Person[]): ReadonlyMap<PersonId, Person> {
  return indexed(people, living, (p) => p.retired === null);
}

/** Somebody by their ID, also if they have stopped. Throws for an ID the world doesn't know. */
export function personOf(world: Pick<World, "people">, id: PersonId): Person {
  const person = indexed(world.people, all, () => true).get(id);
  if (person === undefined) throw new RangeError(`no person ${id}`);
  return person;
}
