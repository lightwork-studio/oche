import { createRng, type Rng } from "../../rng";
import { ranking } from "../ranking/ranking";
import type { RankingName } from "../ranking/types";
import { livingById } from "../world/find";
import { countryOf, type Region } from "../world/names";
import { NEXT_SERIES_AGE } from "../world/people";
import type { EventResult, Person, PersonId, World } from "../world/types";
import { planOf, sameDays, weekIndex } from "./calendar";
import { byStanding, shuffled } from "./draws";
import { nightField } from "./pub";
import type { EventKind, EventPlan } from "./types";

/**
 * Who plays in an event: by the rankings as they stand when it begins. Whoever doesn't come leaves
 * their place to the next in line, so that every field is full.
 */

export interface Field {
  /** Seeds first, in their order. */
  readonly players: readonly PersonId[];
  readonly seeds: number;
}

/** Chance for one thing in a world, the same whenever it is asked about. */
export function chanceOf(world: Pick<World, "seed">, ...about: (string | number)[]): Rng {
  return createRng([world.seed, ...about].join("|"));
}

/** Nobody below this average pays the School's fee, but for the player, who may. */
const SCHOOL_AVERAGE = 55;
/** So many of each series skip the School's first stage, besides those who won a card there. */
const SERIES_EXEMPT = 16;

/** How often a card holder stays at home, by the place in the World Ranking. */
function skipsAt(place: number, kind: EventKind): number {
  if (kind !== "floor" && kind !== "continental") return 0;
  if (place <= 8) return kind === "floor" ? 0.35 : 0.2;
  if (place <= 16) return kind === "floor" ? 0.2 : 0.1;
  return 0.04;
}

/** Fills a field in order, with those who are free. */
class Filling {
  readonly players: PersonId[] = [];
  private readonly taken = new Set<PersonId>();

  constructor(private readonly isFree: (id: PersonId) => boolean) {}

  /** Adds from `ids` in their order until the field has `size` players. */
  upTo(size: number, ids: Iterable<PersonId>): this {
    for (const id of ids) {
      if (this.players.length >= size) break;
      if (this.taken.has(id) || !this.isFree(id)) continue;
      this.taken.add(id);
      this.players.push(id);
    }
    return this;
  }

  /** Nobody in `ids` comes into the field. */
  without(ids: Iterable<PersonId>): this {
    for (const id of ids) this.taken.add(id);
    return this;
  }
}

/** Somebody's place in a list that is mostly, but not only, by strength. */
function byAverage(people: readonly Person[], luck: number, rng: Rng): PersonId[] {
  return people
    .map((p) => ({ id: p.id, value: p.average + rng.gaussian(0, luck) }))
    .sort((a, b) => b.value - a.value)
    .map(({ id }) => id);
}

const ids = (world: World, name: RankingName): PersonId[] =>
  ranking(world, name).map((line) => line.person);

function everybody(world: World): Person[] {
  return [...livingById(world.people).values()];
}

/** Who the player is to this event: free only when they have entered it. */
function freeFor(world: World, plan: EventPlan): (id: PersonId) => boolean {
  const target = plan.feeds ?? plan.id;
  const entered = world.entries.includes(target);
  const busy = new Set<PersonId>();
  // An event that ended earlier on the same day has kept its players from this one, too.
  const since = weekIndex(world.season, world.week) - 1;
  const over = new Set(world.results.filter((r) => r.at > since).map((r) => r.id));
  for (const draw of [...world.running, ...world.draws.filter((d) => over.has(d.id))]) {
    if (draw.id === plan.id || !sameDays(planOf(draw.id), plan)) continue;
    for (const id of draw.field) busy.add(id);
  }
  const living = livingById(world.people);
  return (id) => {
    if (id === world.playerId && !entered) return false;
    return living.has(id) && !busy.has(id);
  };
}

/** Those who stay at home this time. The player decides for themselves. */
function skippers(world: World, plan: EventPlan): Set<PersonId> {
  const away = new Set<PersonId>();
  if (plan.kind !== "floor" && plan.kind !== "continental") return away;
  const rng = chanceOf(world, plan.id, "away");
  for (const { person, place } of ranking(world, "world")) {
    if (rng.next() < skipsAt(place, plan.kind) && person !== world.playerId) away.add(person);
  }
  return away;
}

export const qualifierOf = (plan: EventPlan): string => `${plan.id}-qualifier`;

/** The results of the last year, newest first. */
function lastYear(world: World): EventResult[] {
  const from = weekIndex(world.season, world.week) - 52;
  return world.results.filter((r) => r.at > from).reverse();
}

const BIG: ReadonlySet<EventKind> = new Set([
  "world",
  "winter-masters",
  "open-draw",
  "seaside",
  "double-in",
  "continental-finals",
  "floor-finals",
  "thursday-final",
]);

/** Winners of the year's biggest events first, then their finalists, then the smaller ones. */
function winnersAndFinalists(world: World): PersonId[] {
  const results = lastYear(world);
  const of = (who: "winner" | "finalist", has: (r: EventResult) => boolean): PersonId[] =>
    results.filter(has).flatMap((r) => r[who] ?? []);
  const big = (r: EventResult) => BIG.has(r.kind);
  return [
    ...of("winner", big),
    ...of("finalist", big),
    ...of("winner", (r) => r.kind === "continental"),
    ...of("winner", (r) => r.kind === "floor"),
    ...of("finalist", (r) => r.kind === "continental"),
  ];
}

/** Who gets into an event without its qualifier, in order. */
function direct(world: World, plan: EventPlan): PersonId[] {
  const free = freeFor(world, plan);
  const away = skippers(world, plan);
  const field = new Filling((id) => free(id) && !away.has(id));
  const top = ids(world, "world");
  switch (plan.kind) {
    case "winter-masters":
      return field.upTo(24, top).players;
    case "continental":
      return field.upTo(16, top).upTo(32, ids(world, "tour")).upTo(32, top).players;
    case "groups":
      return field.upTo(24, winnersAndFinalists(world)).upTo(24, top).players;
    case "world":
      return field.upTo(40, top).upTo(80, ids(world, "tour")).upTo(80, top).players;
    default:
      return [];
  }
}

/** How many of the direct players of an event are seeded. */
const SEEDS: Readonly<Partial<Record<EventKind, number>>> = {
  "winter-masters": 16,
  continental: 16,
  groups: 8,
  world: 32,
};

/** The first of `players` to be seeds are its best in the World Ranking. */
function seededByRanking(world: World, players: readonly PersonId[], seeds: number): PersonId[] {
  const inField = new Set(players);
  const first = ids(world, "world")
    .filter((id) => inField.has(id))
    .slice(0, seeds);
  const seeded = new Set(first);
  return [...first, ...players.filter((id) => !seeded.has(id))];
}

/** An event with a qualifier: who is in directly, and who came through. */
function withQualifier(world: World, plan: EventPlan): Field {
  // As things stood before the qualifier, whose own prize money mustn't move the line.
  const qualifier = world.results.find((r) => r.id === qualifierOf(plan));
  const before =
    qualifier === undefined
      ? world
      : { ...world, results: world.results.filter((r) => r !== qualifier) };
  const field = new Filling(freeFor(world, plan))
    .upTo(plan.size, direct(before, plan))
    .upTo(plan.size, qualifier?.through ?? [])
    .upTo(plan.size, ids(world, "world"))
    .upTo(plan.size, byAverage(everybody(world), 0, chanceOf(world, plan.id)));
  const seeds = SEEDS[plan.kind] ?? 0;
  return { players: seededByRanking(world, field.players, seeds), seeds };
}

/** Those without a card, the best of the Challenge Series first. */
function outsiders(world: World, luck: number, rng: Rng): PersonId[] {
  const without = everybody(world).filter((p) => p.card === null);
  const series = new Set(without.map((p) => p.id));
  return [
    ...ids(world, "challenge").filter((id) => series.has(id)),
    ...byAverage(without, luck, rng),
  ];
}

function qualifierField(world: World, plan: EventPlan): Field {
  const main = planOf(plan.feeds ?? "");
  const rng = chanceOf(world, plan.id, "field");
  const field = new Filling(freeFor(world, plan))
    .without(direct(world, main))
    .without(skippers(world, main))
    .upTo(plan.size, ids(world, "world"));
  if (main.kind !== "world") {
    const all = field.upTo(plan.size, outsiders(world, 3, rng));
    return { players: all.players, seeds: 0 };
  }
  const outside = everybody(world).filter((p) => p.card === null);
  field.upTo(plan.size, byAverage(outside, 5, rng));
  return { players: byRegion(world, field.players, rng), seeds: 0 };
}

const REGIONS: readonly Region[] = [
  "home",
  "west",
  "south",
  "north",
  "east",
  "americas",
  "asia",
  "pacific",
];

/** Drawn, but in regions one after another, so that people meet those from near their home. */
function byRegion(world: World, players: readonly PersonId[], rng: Rng): PersonId[] {
  const living = livingById(world.people);
  const region = (id: PersonId): number =>
    REGIONS.indexOf(countryOf(living.get(id)?.country ?? "ENG").region);
  return shuffled(players, rng).sort((a, b) => region(a) - region(b));
}

/** The level an open draws, by its size, and how far around it people come from. */
export const OPEN_LEVELS: Readonly<Record<number, readonly [average: number, spread: number]>> = {
  32: [52, 9],
  64: [57, 11],
  128: [62, 14],
};

function openField(world: World, plan: EventPlan): Field {
  const [level, spread] = OPEN_LEVELS[plan.size] ?? [57, 11];
  const rng = chanceOf(world, plan.id, "field");
  // Everybody draws a number, and the nearer they are to the level the lower it tends to be.
  const drawn = everybody(world)
    .filter((p) => p.card === null)
    .map((p) => {
      const weight = Math.exp(-(((p.average - level) / spread) ** 2)) + 1e-6;
      return { id: p.id, value: -Math.log(1 - rng.next()) / weight };
    })
    .sort((a, b) => a.value - b.value)
    .map(({ id }) => id);
  return { players: playerFirst(world, plan, drawn), seeds: 0 };
}

/** A field anybody may enter: the player is in it if they have entered. */
function playerFirst(world: World, plan: EventPlan, others: readonly PersonId[]): PersonId[] {
  const { playerId } = world;
  return new Filling(freeFor(world, plan))
    .upTo(1, playerId === null ? [] : [playerId])
    .upTo(plan.size, others).players;
}

function seriesField(world: World, plan: EventPlan): Field {
  const name = plan.kind === "next" ? "next" : "challenge";
  const rng = chanceOf(world, plan.id, "field");
  const able = everybody(world).filter(
    (p) => p.card === null && (name === "challenge" || p.age <= NEXT_SERIES_AGE),
  );
  const player = able.some((p) => p.id === world.playerId);
  const others = byAverage(able, 4, rng);
  const field = player
    ? playerFirst(world, plan, others)
    : new Filling(freeFor(world, plan)).upTo(plan.size, others).players;
  const inField = new Set(field);
  const seeds = ids(world, name)
    .filter((id) => inField.has(id))
    .slice(0, 16);
  return { players: [...new Set([...seeds, ...field])], seeds: seeds.length };
}

/**
 * Who skips the first stage of a season's School: the next best of both series, and who lost their
 * card at the end of the season before.
 */
export function schoolExempt(world: World, season: number): ReadonlySet<PersonId> {
  const living = livingById(world.people);
  const without = (id: PersonId): boolean => living.get(id)?.card === null;
  const exempt = new Set<PersonId>();
  for (const name of ["challenge", "next"] as const) {
    for (const id of ids(world, name).slice(0, SERIES_EXEMPT)) if (without(id)) exempt.add(id);
  }
  for (const p of living.values()) {
    const last = p.seasons.at(-1);
    const hadCard = last !== undefined && last.season === season - 1 && last.place !== null;
    if (hadCard && p.card === null) exempt.add(p.id);
  }
  return exempt;
}

function schoolFirstField(world: World, plan: EventPlan): Field {
  const free = freeFor(world, plan);
  const day = Number(plan.id.at(-1));
  if (day > 1) {
    const through = new Set(
      world.results
        .filter((r) => r.kind === "school-first" && planOf(r.id).season === plan.season)
        .flatMap((r) => r.through),
    );
    const left = world.school.first.filter((s) => !through.has(s.person));
    return { players: left.map((s) => s.person).filter(free), seeds: 0 };
  }
  const exempt = schoolExempt(world, plan.season);
  const able = everybody(world)
    .filter(
      (p) =>
        p.card === null &&
        !exempt.has(p.id) &&
        (p.average >= SCHOOL_AVERAGE || p.id === world.playerId),
    )
    .sort((a, b) => b.average - a.average);
  const isPlayer = able.some((p) => p.id === world.playerId);
  const others = able.map((p) => p.id);
  const players = isPlayer
    ? playerFirst(world, plan, others)
    : new Filling(free).upTo(plan.size, others).players;
  return { players, seeds: 0 };
}

function schoolFinalField(world: World, plan: EventPlan): Field {
  const free = freeFor(world, plan);
  const living = livingById(world.people);
  if (Number(plan.id.at(-1)) > 1) {
    const left = world.school.final.map((s) => s.person);
    return { players: left.filter((id) => free(id) && living.get(id)?.card === null), seeds: 0 };
  }
  const through = world.results
    .filter((r) => r.kind === "school-first" && planOf(r.id).season === plan.season)
    .flatMap((r) => r.through);
  const points = [...world.school.first].sort(byStanding).map((s) => s.person);
  const others = everybody(world)
    .filter((p) => p.card === null && p.id !== world.playerId)
    .sort((a, b) => b.average - a.average)
    .map((p) => p.id);
  const field = new Filling(free)
    .upTo(plan.size, schoolExempt(world, plan.season))
    .upTo(plan.size, through)
    .upTo(plan.size, points)
    .upTo(plan.size, others);
  return { players: field.players, seeds: 0 };
}

/** The eight of the invitational: the top four, and four with form and a name. */
function invited(world: World, plan: EventPlan): PersonId[] {
  const free = freeFor(world, plan);
  const field = new Filling(free).upTo(4, ids(world, "world"));
  const living = livingById(world.people);
  const wins = new Map<PersonId, number>();
  for (const r of lastYear(world)) {
    const weight = BIG.has(r.kind)
      ? 5
      : r.kind === "continental"
        ? 1.5
        : r.kind === "floor"
          ? 0.5
          : 0;
    if (r.winner !== null) wins.set(r.winner, (wins.get(r.winner) ?? 0) + weight);
  }
  const named = ranking(world, "world")
    .map(({ person, place }) => {
      const form = living.get(person)?.form ?? 0;
      return { person, value: (wins.get(person) ?? 0) + 1.5 * form - place };
    })
    .sort((a, b) => b.value - a.value)
    .map(({ person }) => person);
  return field.upTo(plan.size, named).players;
}

function thursdayField(world: World, plan: EventPlan): Field {
  const { thursday } = world;
  // The table is this season's. Next season's eight are invited anew.
  if (thursday.length === 0 || plan.season !== world.season)
    return { players: invited(world, plan), seeds: 0 };
  const free = freeFor(world, plan);
  const table = [...thursday]
    .sort(byStanding)
    .map((s) => s.person)
    .filter(free);
  return plan.kind === "thursday-final"
    ? { players: table.slice(0, plan.size), seeds: plan.size }
    : { players: table, seeds: 0 };
}

/** The field of an event if it began now. */
export function fieldOf(world: World, plan: EventPlan): Field {
  const free = freeFor(world, plan);
  const { size } = plan;
  const top = () => ids(world, "world");
  const rng = chanceOf(world, plan.id, "field");
  switch (plan.kind) {
    case "pub":
      return { players: nightField(world, plan, free), seeds: 0 };
    case "open":
      return openField(world, plan);
    case "challenge":
    case "next":
      return seriesField(world, plan);
    case "school-first":
      return schoolFirstField(world, plan);
    case "school-final":
      return schoolFinalField(world, plan);
    case "qualifier":
      return qualifierField(world, plan);
    case "winter-masters":
    case "continental":
    case "groups":
    case "world":
      return withQualifier(world, plan);
    case "thursday":
    case "thursday-final":
      return thursdayField(world, plan);
    case "floor": {
      const away = skippers(world, plan);
      const field = new Filling((id) => free(id) && !away.has(id))
        .upTo(size, top())
        .upTo(size, outsiders(world, 3, rng));
      return { players: seededByRanking(world, field.players, 32), seeds: 32 };
    }
    case "open-draw": {
      const outside = everybody(world).filter((p) => p.card === null);
      const field = new Filling(free)
        .upTo(size - 32, top())
        .upTo(size - 16, ids(world, "challenge"))
        .upTo(size, byAverage(outside, 8, rng));
      return { players: field.players, seeds: 0 };
    }
    case "seaside":
    case "double-in": {
      const field = new Filling(free)
        .upTo(16, top())
        .upTo(size, ids(world, "tour"))
        .upTo(size, top());
      return { players: field.players, seeds: plan.kind === "seaside" ? 16 : 8 };
    }
    case "continental-finals":
      return {
        players: new Filling(free).upTo(size, ids(world, "continental")).upTo(size, top()).players,
        seeds: size,
      };
    case "floor-finals":
      return {
        players: new Filling(free).upTo(size, ids(world, "floor")).upTo(size, top()).players,
        seeds: size,
      };
  }
}
