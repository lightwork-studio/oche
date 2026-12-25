import type { NewPlayer } from "../tour/api";
import { calendar } from "../tour/calendar";
import { checkEntry, enterEvent } from "../tour/entries";
import { playOn, simulateDue } from "../tour/play";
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
