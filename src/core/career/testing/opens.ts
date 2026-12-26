import type { CareerApi } from "../api";
import { evenAttributes } from "../player/attributes";
import type { Difficulty } from "../player/hand";
import { calendar, planOf } from "../tour/calendar";
import type { EventPlan } from "../tour/types";
import type { Career } from "../types";
import { atHome, inWeek, newPlayer } from "./careers";

/** Players who have just become ready for an open (`OpenTip.ready`), for tests and `src/sim/career`. */

/** The career with the same points in everything, just enough for `is`, or a hair less. */
export function justEnough(
  career: Career,
  is: (career: Career) => boolean,
): readonly [enough: Career, less: Career] {
  const at = (level: number): Career => ({ ...career, attributes: evenAttributes(level) });
  let [low, high] = [0, 99];
  for (let i = 0; i < 20; i++) {
    const middle = (low + high) / 2;
    if (is(at(middle))) high = middle;
    else low = middle;
  }
  return [at(high), at(low)];
}

/** At home in the week of `open`, with money for it and nothing entered. */
export function beforeOpen(career: Career, { week }: EventPlan): Career {
  return inWeek(atHome(career, 5000), week);
}

/** How many of `matches` first matches those win who are just ready for opens of that size. */
export function wonWhenReady(
  api: CareerApi,
  size: number,
  difficulty: Difficulty,
  matches: number,
  seed: string,
): { readonly won: number; readonly average: number } {
  const opens = calendar(1).filter((p) => p.kind === "open" && p.size === size);
  const [first] = opens;
  if (first === undefined) throw new Error(`no open of ${size}`);
  const worlds = ["a", "b", "c", "d"].map((w) => {
    const begun = api.setOptions(api.create(newPlayer(`${seed}-${w}`)), { difficulty });
    return justEnough(beforeOpen(begun, first), (c) => api.openTip(c)?.ready === true)[0];
  });
  let [won, average] = [0, 0];
  for (let i = 0; i < matches; i++) {
    const begun = worlds[i % worlds.length];
    const open = opens[Math.floor(i / worlds.length) % opens.length];
    if (begun === undefined || open === undefined) throw new Error(`no open of ${size}`);
    // Another field and another draw every time.
    const world = { ...begun.world, seed: `${begun.world.seed}-${i}` };
    average += api.strength(begun).average / matches;
    let career = api.enter(beforeOpen({ ...begun, world }, open), open.id);
    while (career.world.due === null) career = api.goOn(career);
    if (planOf(career.world.due.event).id !== open.id) throw new Error("another match came first");
    if (api.takeOn(career, "simulate").matches.at(-1)?.won) won++;
  }
  return { won, average };
}
