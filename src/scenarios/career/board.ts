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
import type { LegTally } from "../../core/career/match/tally";
import { ATTRIBUTES } from "../../core/career/player/attributes";
import { COUNTED_LEGS } from "../../core/career/player/form";
import type { LengthSize } from "../../core/career/tour/types";
import type { Career, NewCareer } from "../../core/career/types";
import { createRngStream } from "../../core/rng";
import { memorySaveStorage } from "../../platform/save-slot";
import { pageStorage } from "../../platform/storage";
import type { SceneFactory } from "../../render/view";
import { createCareerMode } from "../../ui/career/career-mode";

/**
 * A real career on the real tour for the test scenarios, at a match: somebody with a card and a good arm, in
 * the first round of their first Floor Event. Everything after that is the game's own.
 */
function player(seed: string, size: LengthSize): NewCareer {
  return {
    seed,
    first: "Robin",
    last: "Ashdown",
    nickname: "Lanky",
    country: "ENG",
    age: 24,
    look: { face: "robin", shirt: "#224466", walkOn: "#cc9933", hand: "right" },
    options: { difficulty: "professional", size, training: "normal" },
  };
}

/** A leg of 16 darts with a double at the third go: a good evening on the tour. */
const LEG: LegTally = {
  darts: 16,
  points: 501,
  firstDarts: 9,
  firstPoints: 295,
  doubles: 3,
  doublesHit: 1,
  starts: 0,
  s180: 0,
  s140: 1,
  s100: 2,
  checkout: 40,
};

const EVENT = "1:floor-01";

/** The career, with a match of the Floor Event due. */
export function atFloorEvent(seed: string, size: LengthSize = "short"): Career {
  const made = CAREER.create(player(seed, size));
  const { world } = made;
  const people = world.people.map((p) =>
    p.id === world.playerId ? { ...p, card: { since: world.season, until: world.season + 1 } } : p,
  );
  const level = Object.fromEntries(ATTRIBUTES.map((a) => [a, 82])) as Career["attributes"];
  let career: Career = {
    ...made,
    attributes: level,
    // What they have thrown lately, which is how matches they don't play go for them.
    playedLegs: Array.from({ length: COUNTED_LEGS }, () => ({ tally: LEG, attributes: level })),
    money: { ...made.money, account: 20_000 },
    world: { ...world, people },
  };
  career = CAREER.enter(career, EVENT);
  for (let steps = 0; career.world.due?.event !== EVENT; steps++) {
    if (steps > 60) throw new Error("the Floor Event never comes");
    const waits = CAREER.waiting(career);
    if (waits.kind === "match") career = CAREER.takeOn(career, "simulate");
    else if (waits.kind === "message") {
      const [choice] = CAREER.viewMessage(career, waits.message).choices;
      if (choice === undefined) throw new Error("a message has no answer");
      career = CAREER.answer(career, waits.message.id, choice.id);
    } else career = CAREER.goOn(career);
  }
  return career;
}

/** The tournament from its first match on, in the page's own storage, so it goes on after a reload. */
export function tournament(): SceneFactory {
  return (ctx) =>
    createCareerMode({
      storage: pageStorage(window).saves,
      fresh: () => atFloorEvent(ctx.seed),
    })(ctx);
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
    createCareerMode({
      storage: memorySaveStorage(),
      atBoard: true,
      fresh() {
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
