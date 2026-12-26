import type { LegTally } from "../match/tally";
import { overallOf } from "../player/attributes";
import { COUNTED_LEGS, type PlayedLeg } from "../player/form";
import { FRESH } from "../player/hand";
import type { Career, NewCareer } from "../types";
import { playingAttributes } from "../week/self";
import type { Person } from "../world/types";

/** Careers and players for tests. */

export function newPlayer(seed: string, more: Partial<NewCareer> = {}): NewCareer {
  return {
    seed,
    first: "Sam",
    last: "Testwell",
    nickname: "The Fixture",
    country: "ENG",
    age: 18,
    look: { face: "sam", shirt: "#224466", walkOn: "#cc9933", hand: "right" },
    options: { difficulty: "professional", size: "short", training: "normal" },
    ...more,
  };
}

/**
 * What somebody good at it throws with every attribute at 0, 10, 20 and so on: the column of skill 4 in
 * the table over `HAND_TABLE`, about.
 */
const GOOD = [27, 31, 36, 42, 46, 64, 81, 90, 94, 99, 101] as const;

/**
 * The career of somebody who has thrown their last 30 legs themselves, fresh and calm, and throws as well
 * as skill 4 on professional, or with that share of its average.
 */
export function practised(career: Career, share = 1): Career {
  const attributes = playingAttributes(career);
  const overall = overallOf(attributes);
  const at = Math.min(GOOD.length - 2, Math.floor(overall / 10));
  const [below = 27, above = 27] = GOOD.slice(at, at + 2);
  const average = share * (below + (above - below) * (overall / 10 - at));
  const darts = Math.max(9, Math.round(1503 / average));
  // From one in ten with a starting hand to nearly one in two.
  const doubles = Math.max(2, Math.round(1 / (0.03 + 0.0045 * overall)));
  const tally: LegTally = {
    darts,
    points: 501,
    firstDarts: 9,
    firstPoints: Math.min(480, Math.round(3.2 * average)),
    doubles,
    doublesHit: 1,
    starts: 0,
    s180: 0,
    s140: 0,
    s100: 0,
    checkout: 40,
  };
  const leg: PlayedLeg = {
    tally,
    leftAt: null,
    attributes,
    shape: { ...FRESH, difficulty: career.options.difficulty },
    pressure: { scoring: 0, finishing: 0 },
  };
  return { ...career, playedLegs: Array.from({ length: COUNTED_LEGS }, () => leg) };
}

/** The career with `account` pounds, nothing entered, and nothing the standing plan would enter. */
export function atHome(career: Career, account = 1000): Career {
  return {
    ...career,
    world: { ...career.world, entries: [] },
    week: { ...career.week, booked: [] },
    plan: { ...career.plan, enter: [] },
    money: { ...career.money, account, debt: 0 },
  };
}

/**
 * The career at the plan of another week of the same season, as if nothing had happened until then, and
 * nothing was entered.
 */
export function inWeek(career: Career, week: number): Career {
  return {
    ...career,
    world: { ...career.world, week, entries: [] },
    week: { ...career.week, booked: [] },
    lastWeek: null,
  };
}

/** The career with changes to the player as the world knows them. */
export function withPlayer(career: Career, change: Partial<Person>): Career {
  const { world } = career;
  const people = world.people.map((p) => (p.id === world.playerId ? { ...p, ...change } : p));
  return { ...career, world: { ...world, people } };
}

/** A professional's career: with a card, and good enough to win with it. */
export function withCard(career: Career): Career {
  return withPlayer(career, { card: { since: 1, until: 2 }, average: 99, finishing: 0.45 });
}
