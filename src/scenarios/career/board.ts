import { CAREER } from "../../core/career/game";
import {
  type CareerMatch,
  type LegRecord,
  type MatchSetup,
  phaseOf,
  startCareerMatch,
  stepCareerMatch,
} from "../../core/career/match/match";
import { snapshotMatch } from "../../core/career/match/save";
import { fromTheDecider, simulateLegs } from "../../core/career/match/simulate";
import type { Career } from "../../core/career/types";
import { createRngStream } from "../../core/rng";
import { memorySaveStorage } from "../../platform/save-slot";
import { pageStorage } from "../../platform/storage";
import type { SceneFactory } from "../../render/view";
import { createSavedCareer } from "../../ui/career/saved-career";
import { sampleCareer } from "./sample";

const EVENT = "3:floor-07";

/**
 * A real career on the real tour for the test scenarios, with a match due in the first round of a Floor
 * Event: the sample's player with somebody else's card, as only a player with one gets in. The seed deals
 * the opponent's darts and everything after them.
 */
export function atFloorEvent(seed: string): Career {
  const sample = sampleCareer("tour");
  const { world } = sample;
  const from = world.people.filter((p) => p.card !== null).at(-1);
  const people = world.people.map((p) =>
    p === from
      ? { ...p, card: null }
      : p.id === world.playerId
        ? { ...p, card: from?.card ?? null }
        : p,
  );
  const free = CAREER.setPlan(
    { ...sample, world: { ...world, seed, people, entries: [] } },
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
  /** What is changed about the match, such as its length. */
  readonly setup?: Partial<MatchSetup>;
  /** The legs that are over already: how many of them each has won, or up to the one that decides. */
  readonly legs?: "decider" | number;
  /** How long the match has gone on by itself since, in milliseconds, or until a set or the match is won. */
  readonly on?: number;
}

/** A match at the board, somewhere in the middle. */
export function boardAt({
  setup: change = {},
  legs: before = 0,
  on = 0,
  rival,
}: BoardAt): SceneFactory {
  return (ctx) =>
    createSavedCareer(memorySaveStorage(), {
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
        const setup = { ...snapshot.setup, ...change, opponent };
        const rng = createRngStream(snapshot.rng.seed);
        if (opponent === null) throw new Error("the match has no opponent");
        const until = fromTheDecider(setup);
        const legs: readonly LegRecord[] = simulateLegs(
          setup,
          opponent.profile,
          rng,
          [],
          (score, all) => (before === "decider" ? until(score) : all.length >= before),
        );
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
