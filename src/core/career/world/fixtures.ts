import type { NewPlayer } from "../tour/api";
import { calendar } from "../tour/calendar";
import { checkEntry, enterEvent } from "../tour/entries";
import { playOn, simulateDue } from "../tour/play";
import { packWorld, readWorld } from "./save";
import type { World } from "./types";

/** For tests: a player who enters whatever they can, and a world played on with them. */

export const PLAYER: NewPlayer = {
  first: "Tilly",
  last: "Testwell",
  nickname: "The Fixture",
  country: "ENG",
  age: 19,
  average: 90,
  finishing: 0.38,
  nerve: 60,
};

/** Enters all of this week's events that the player can get into. */
export function enterAll(world: World): World {
  let now = world;
  for (const plan of calendar(world.season)) {
    if (plan.week !== world.week || plan.feeds !== undefined) continue;
    const check = checkEntry(now, plan.id);
    if (check.ok && !check.entered) now = enterEvent(now, plan.id);
  }
  return now;
}

/** Plays a week with the player in everything. `look` sees the world at every match of theirs. */
export function busyWeek(world: World, look: (world: World) => World = (w) => w): World {
  const { season, week } = world;
  let now = enterAll(world);
  while (now.season === season && now.week === week) {
    now = now.due === null ? playOn(now) : simulateDue(look(now));
  }
  return now;
}

/**
 * Whether two plain values are the same, down to a -0 against a 0. As strict as the test runner's
 * own comparison, but several times faster, since whole worlds are compared after every step.
 */
export function isSame(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return Object.is(a, b);
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every(
    (key) =>
      Object.hasOwn(b, key) &&
      isSame((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  );
}

/**
 * Whether a world comes back from a save as it is. Without the way through text, which takes half
 * of the time, only a -0 could go unseen.
 */
export function comesBack(world: World, asText = true): boolean {
  const packed = packWorld(world);
  return isSame(readWorld(asText ? JSON.parse(JSON.stringify(packed)) : packed), world);
}
