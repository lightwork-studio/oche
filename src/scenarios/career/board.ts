import { CAREER } from "../../core/career/game";
import {
  type CareerMatch,
  type LegRecord,
  phaseOf,
  scoreAfter,
  startCareerMatch,
  stepCareerMatch,
} from "../../core/career/match/match";
import { snapshotMatch } from "../../core/career/match/save";
import type { MatchSetup } from "../../core/career/match/setup";
import { fromTheDecider, simulateLegs } from "../../core/career/match/simulate";
import type { Career } from "../../core/career/types";
import type { World } from "../../core/career/world/types";
import { createRngStream } from "../../core/rng";
import { memorySaveStorage, type SaveStorage } from "../../platform/save-slot";
import { pageStorage } from "../../platform/storage";
import type { SceneFactory } from "../../render/view";
import { createSavedCareer } from "../../ui/career/saved-career";
import { sampleCareer } from "./sample";

const EVENT = "3:floor-07";

/**
 * A real career on the real tour for the test scenarios, with a match due in the first round of a Floor
 * Event. The seed deals the opponent's darts and everything after them.
 */
export function atFloorEvent(seed: string): Career {
  const sample = sampleCareer("tour");
  const free = CAREER.setPlan(
    { ...sample, world: { ...sample.world, seed, entries: [] } },
    { enter: [] },
  );
  const entered = CAREER.enter(CAREER.setOptions(free, { size: "short" }), EVENT);
  const career = CAREER.goOn(entered);
  if (career.world.due?.event !== EVENT) throw new Error("the Floor Event isn't on");
  return career;
}

/** The tournament from its first match on, in the page's own storage, so it goes on after a reload. */
export function tournament(): SceneFactory {
  return (ctx) =>
    createSavedCareer(pageStorage(window).saves, { begin: () => atFloorEvent(ctx.seed) })(ctx);
}

interface BoardAt {
  /** The opponent's average, for one who should be easier to beat. Their own by default. */
  readonly rival?: number;
  /** The player's attributes at the board, all the same. Their own by default. */
  readonly hand?: number;
  /** What is changed about the match, such as its length. */
  readonly setup?: Partial<MatchSetup>;
  /** The legs that are over already: how many of them each has won, or up to the one that decides. */
  readonly legs?: "decider" | number;
  /** How long the match has gone on by itself since, in milliseconds, or until a set or the match is won. */
  readonly on?: number;
  /** What lies beside the career's save, such as names for its people. Nothing by default. */
  readonly files?: (world: World) => SaveStorage;
}

/** A match at the board, somewhere in the middle. */
export function boardAt({
  setup: change = {},
  legs: before = 0,
  on = 0,
  rival,
  hand,
  files = () => memorySaveStorage(),
}: BoardAt): SceneFactory {
  return (ctx) =>
    createSavedCareer(files(atFloorEvent(ctx.seed).world), {
      atBoard: true,
      begin() {
        const career = CAREER.takeOn(atFloorEvent(ctx.seed), "play");
        if (career.match === null) throw new Error("no match is at the board");
        const { snapshot } = career.match;
        const { opponent: due } = snapshot.setup;
        const opponent =
          due === null || rival === undefined
            ? due
            : { ...due, profile: { average: rival, checkoutRate: 0.03 } };
        const attributes =
          hand === undefined
            ? snapshot.setup.attributes
            : {
                ...{ steadiness: hand, rhythm: hand, grouping: hand },
                ...{ breath: hand, finishing: hand, nerve: hand },
              };
        const setup = { ...snapshot.setup, attributes, ...change, opponent };
        const rng = createRngStream(snapshot.rng.seed);
        if (opponent === null) throw new Error("the match has no opponent");
        const until = fromTheDecider(setup);
        let legs: readonly LegRecord[];
        // Not every match gets as far as its deciding leg.
        do {
          legs = simulateLegs(setup, opponent.profile, rng, [], (score, all) =>
            before === "decider" ? until(score) : all.length >= before,
          );
        } while (scoreAfter(setup, legs).winner !== null);
        const match = goneOn(startCareerMatch(setup, rng, legs), on, rng);
        return { ...career, match: { ...career.match, snapshot: snapshotMatch(match, rng) } };
      },
    })(ctx);
}

/** The match after `ms` in which the player throws at the treble twenty without a care. */
function goneOn(
  from: CareerMatch,
  ms: number,
  rng: ReturnType<typeof createRngStream>,
): CareerMatch {
  let match = from;
  const hands = { aim: { x: 0, y: 103 }, breathe: false };
  for (let t = 0; t < ms && phaseOf(match) === "leg"; t += 10) {
    const throws = t % 900 === 0;
    match = stepCareerMatch(match, { ...hands, throw: throws }, 10, rng).match;
  }
  return match;
}
