import type { LegTally } from "../match/tally";
import { type Attributes, overallOf } from "../player/attributes";
import { COUNTED_LEGS, type PlayedLeg } from "../player/form";
import type { Career, NewCareer } from "../types";
import { playingAttributes, shapeOf, thrownWith } from "../week/self";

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

/** A leg as somebody with this average and finishing rate throws it, over three legs' worth of darts. */
function legOf(average: number, finishing: number): LegTally {
  const doubles = Math.round(100 / finishing / 10) || 1;
  return {
    darts: Math.round((501 * 3 * 10) / average),
    points: 5010,
    firstDarts: 90,
    firstPoints: Math.round(30 * average),
    doubles,
    doublesHit: 10,
    starts: 0,
    s180: 0,
    s140: 0,
    s100: 0,
    checkout: 40,
  };
}

/**
 * The career of somebody who has played for a long time, as the test bots throw with such a hand: from
 * about 55 with a starting hand to a little over 100 with the best there is.
 */
export function practised(career: Career): Career {
  const attributes: Attributes = thrownWith(playingAttributes(career), shapeOf(career));
  const overall = overallOf(attributes);
  const leg: PlayedLeg = {
    tally: legOf(42 + 0.62 * overall, 0.09 + 0.004 * overall),
    attributes,
  };
  return { ...career, playedLegs: Array.from({ length: COUNTED_LEGS }, () => leg) };
}
