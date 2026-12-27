import { createRng, type Rng } from "../../rng";
import { drawCountry, drawName, drawNickname, drawWomansName } from "./names";
import { clamp, typicalFinishing } from "./strength";
import { AGES, type Person, type PersonId, type Style } from "./types";

/**
 * Who lives in the world, and how they change from season to season: the young get better, the old
 * worse, some stop and as many new ones come.
 */

/** Everybody but the player. */
export const POPULATION = 400;
export const CARDS = 128;
export const NEXT_SERIES_AGE = 24;

/**
 * The best average somebody will reach, by the share of all people who reach more. The best of
 * 400 is at the start of the list, the pub at its end.
 */
const TALENT: readonly (readonly [number, number])[] = [
  [0, 102.8],
  [0.003, 101.3],
  [0.008, 98.8],
  [0.02, 97.2],
  [0.05, 95.4],
  [0.09, 93.9],
  [0.17, 91.9],
  [0.26, 89.9],
  [0.36, 87.4],
  [0.5, 83.5],
  [0.66, 77.5],
  [0.78, 69],
  [0.9, 54],
  [1, 38],
];

/** The golden ratio's fraction: its multiples fill 0 to 1 evenly, however many there are. */
const GOLDEN = 0.6180339887498949;

/**
 * Newcomers' talents are spread evenly over `TALENT` instead of rolled, so that every world has
 * about the same number of great players at any time.
 */
function talentOf(id: PersonId, phase: number): number {
  const share = (phase + id * GOLDEN) % 1;
  let [x0, y0] = TALENT[0] as readonly [number, number];
  for (const [x, y] of TALENT) {
    if (share <= x) return x === x0 ? y : y0 + ((y - y0) * (share - x0)) / (x - x0);
    [x0, y0] = [x, y];
  }
  return y0;
}

/** How far somebody is from their best at an age. */
export function ageGap(age: number): number {
  if (age < 28) return -0.115 * (28 - age) ** 2;
  if (age <= 41) return 0;
  return -0.035 * (age - 41) ** 1.75;
}

/** Nobody but the player goes on for longer. */
export const OLDEST = 80;

/** The chance to stop after a season. */
function stopChance(p: Pick<Person, "age" | "average" | "card">): number {
  if (p.age >= OLDEST) return 1;
  const byAge =
    p.age < 35 ? 0.015 : p.age < 44 ? 0.03 : p.age < 50 ? 0.08 : p.age < 56 ? 0.17 : 0.33;
  // Without a card it's a hobby, and hobbies end sooner.
  return p.card === null && p.age > 24 ? byAge + 0.03 : byAge;
}

const STYLES: readonly Style[] = ["steady", "streaky", "scorer", "finisher", "stage", "floor"];
/** The doubles people like best, the most liked more than once. */
const DOUBLES = [20, 20, 20, 20, 16, 16, 16, 16, 18, 18, 8, 8, 10, 12, 4, 14];

// Adding 0 turns a -0 into a 0, which is what it would be after a save.
export const round1 = (x: number): number => Math.round(x * 10) / 10 + 0;
export const round2 = (x: number): number => Math.round(x * 100) / 100 + 0;
export const round3 = (x: number): number => Math.round(x * 1000) / 1000 + 0;

function finishingFor(average: number, style: Style, luck: number): number {
  const lean = style === "finisher" ? 0.02 : style === "scorer" ? -0.02 : 0;
  return round3(clamp(typicalFinishing(average) + lean + 0.012 * luck, 0.05, 0.5));
}

type Nameless = Omit<Person, "first" | "last" | "nickname" | "country">;

function newcomer(id: PersonId, phase: number, rng: Rng, age?: number): Nameless {
  const talent = round2(talentOf(id, phase));
  // Most start young. Some take it up later.
  const starts = age ?? (rng.next() < 0.85 ? rng.int(16, 20) : rng.int(21, 38));
  const style = STYLES[rng.int(0, STYLES.length - 1)] as Style;
  const average = round2(clamp(talent + ageGap(starts) + rng.gaussian(0, 1.5), 28, 103));
  return {
    id,
    age: starts,
    average,
    finishing: finishingFor(average, style, rng.gaussian()),
    nerve: Math.round(clamp(rng.gaussian(50 + (talent - 85) * 0.8, 15), 5, 95)),
    talent,
    form: 0,
    style,
    double: DOUBLES[rng.int(0, DOUBLES.length - 1)] as number,
    card: null,
    retired: null,
    earned: 0,
    seasons: [],
  };
}

/** A season older: towards what their age makes of their talent, with some luck. */
function older<T extends Nameless>(p: T, rng: Rng): T {
  const age = p.age + 1;
  const goal = p.talent + ageGap(age);
  const average = round2(
    clamp(p.average + 0.6 * (goal - p.average) + rng.gaussian(0, 0.9), 26, 103),
  );
  return {
    ...p,
    age,
    average,
    finishing: finishingFor(average, p.style, rng.gaussian()),
    nerve: Math.round(clamp(p.nerve + rng.gaussian(0.8, 2), 5, 95)),
    form: round2(p.form / 2),
  };
}

/** The luck of the world itself: the same for all its newcomers. */
const phaseOf = (seed: string): number => createRng(`${seed}|talent`).next();

/** About one person in eight has a woman's name. */
const WOMEN = 1 / 8;

function named(
  people: readonly Nameless[],
  known: readonly Person[],
  seed: string,
  rng: Rng,
): Person[] {
  const names = new Set(known.map((p) => `${p.first} ${p.last}`));
  const nicknames = new Set(known.map((p) => p.nickname));
  return people.map((p) => {
    const country = drawCountry(rng);
    const { first: mans, last } = drawName(country, names, rng);
    const nickname = drawNickname(nicknames, rng);
    names.add(`${mans} ${last}`);
    // By ID and not from `rng`, so that who gets a woman's name changes nothing else.
    const own = createRng(`${seed}|first name|${p.id}`);
    const womans = own.next() < WOMEN ? drawWomansName(country, last, names, own) : null;
    const first = womans ?? mans;
    names.add(`${first} ${last}`);
    nicknames.add(nickname);
    return { ...p, first, last, nickname, country };
  });
}

/** Everybody a new world starts with. Decades have passed in it, so ages and levels fit. */
export function createPeople(seed: string): { people: Person[]; nextId: PersonId } {
  const rng = createRng(`${seed}|people`);
  const phase = phaseOf(seed);
  let nextId = 1;
  let people = Array.from({ length: POPULATION }, () =>
    newcomer(nextId++, phase, rng, rng.int(16, 50)),
  );
  for (let year = 0; year < 40; year++) {
    people = people.map((p) => {
      const inTour = p.average > 84;
      const card = inTour ? { since: 0, until: 0 } : null;
      return rng.next() < stopChance({ ...p, card })
        ? newcomer(nextId++, phase, rng)
        : older(p, rng);
    });
  }
  // From 1 again, in the order they came.
  people = people.sort((a, b) => a.id - b.id).map((p, i) => ({ ...p, id: i + 1 }));
  return { people: named(people, [], seed, rng), nextId };
}

/**
 * The people after a season: who stopped is marked `retired`, and as many new ones have come. The
 * player neither ages here in strength nor stops: only their age goes up, as far as a world can hold.
 */
export function nextGeneration(
  people: readonly Person[],
  nextId: PersonId,
  playerId: PersonId | null,
  seed: string,
  season: number,
): { people: Person[]; nextId: PersonId } {
  const rng = createRng(`${seed}|generation|${season}`);
  const phase = phaseOf(seed);
  let id = nextId;
  const arrived: Nameless[] = [];
  const next = people.map((p) => {
    if (p.retired !== null) return p;
    if (p.id === playerId) return { ...p, age: Math.min(p.age + 1, AGES[1]) };
    if (rng.next() < stopChance(p)) {
      arrived.push(newcomer(id++, phase, rng));
      return { ...p, retired: season, card: null };
    }
    return older(p, rng);
  });
  return { people: [...next, ...named(arrived, next, seed, rng)], nextId: id };
}
