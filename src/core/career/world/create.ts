import type { NewPlayer, PlayerChange } from "../tour/api";
import { WEEKS } from "../tour/calendar";
import { playWeek } from "../tour/play";
import { joinLeague, newLeague } from "../tour/pub";
import { CARDS, createPeople, round2, round3 } from "./people";
import { clamp } from "./strength";
import { type Person, WORLD_VERSION, type World } from "./types";

/** Seasons that are played before a career begins, so that the rankings hold two real years. */
export const SEASONS_BEFORE = 2;

/** A world with its people and two played seasons behind it, at week 1 of season 1. */
export function createWorld(seed: string): World {
  let world = emptyWorld(seed);
  const weeks = SEASONS_BEFORE * WEEKS;
  for (let i = 0; i < weeks; i++) world = playWeek(world);
  return world;
}

/** The world before its first season: the best have cards, but for those the School will give. */
export function emptyWorld(seed: string): World {
  const season = 1 - SEASONS_BEFORE;
  const { people, nextId } = createPeople(seed);
  const best = [...people].sort((a, b) => b.average - a.average).map((p) => p.id);
  const places = new Map(best.map((id, i) => [id, i]));
  const withCards = people.map((p): Person => {
    const place = places.get(p.id) ?? CARDS;
    // As after a normal year: about 30 cards are free, which this January's School gives out.
    if (place >= CARDS - 30) return p;
    return { ...p, card: { since: season, until: season } };
  });
  const world = { seed, people: withCards, playerId: null };
  return {
    version: WORLD_VERSION,
    ...world,
    season,
    week: 1,
    session: 0,
    nextId,
    entries: [],
    running: [],
    due: null,
    draws: [],
    results: [],
    titles: [],
    school: { first: [], final: [] },
    thursday: [],
    pub: newLeague(world, season - 1),
  };
}

const LIMITS = { average: [10, 120], finishing: [0.01, 0.7], nerve: [0, 100] } as const;

/** Numbers the world can work with, whatever the career hands in, and short enough to save. */
function rounded(p: Person): Person {
  return {
    ...p,
    average: round2(clamp(p.average, ...LIMITS.average)),
    finishing: round3(clamp(p.finishing, ...LIMITS.finishing)),
    nerve: round2(clamp(p.nerve, ...LIMITS.nerve)),
    talent: round2(clamp(p.talent, ...LIMITS.average)),
    form: round2(clamp(p.form, -5, 5)),
  };
}

/** The player comes into the world, without a card, and joins the first team of the pub league. */
export function addPlayer(world: World, player: NewPlayer): World {
  if (world.playerId !== null) throw new Error("the world has its player already");
  const id = world.nextId;
  const person: Person = {
    ...player,
    id,
    // The player's strength is the career's business: this is only what it is now.
    talent: player.average,
    form: 0,
    style: "steady",
    double: 20,
    card: null,
    retired: null,
    earned: 0,
    seasons: [],
  };
  return {
    ...world,
    people: [...world.people, rounded(person)],
    nextId: id + 1,
    playerId: id,
    pub: joinLeague(world.pub, id),
  };
}

/** Changes what the career decides about the player: name, country, strength and form. */
export function changePlayer(world: World, change: PlayerChange): World {
  if (world.playerId === null) throw new Error("the world has no player");
  const people = world.people.map((p): Person => {
    if (p.id !== world.playerId) return p;
    const next = { ...p, ...change };
    return rounded(next);
  });
  return { ...world, people };
}
