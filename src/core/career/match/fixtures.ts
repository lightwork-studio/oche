import { findCheckout } from "../../ai/checkout";
import { boardTargets } from "../../ai/targets";
import { currentLeg, dartsLeft } from "../../match/match";
import type { Rng } from "../../rng";
import { evenAttributes } from "../player/attributes";
import { FRESH } from "../player/hand";
import {
  type CareerEvent,
  type CareerInput,
  type CareerMatch,
  dartInHand,
  phaseOf,
  stepCareerMatch,
  waitsForDouble,
} from "./match";
import { QUIET_STAGE } from "./pressure";
import type { MatchSetup } from "./setup";

/** A match for the tests: a strong player against somebody as good. */
export const SETUP: MatchSetup = {
  length: { legs: 2 },
  firstStarter: 0,
  attributes: evenAttributes(90),
  shape: { ...FRESH, difficulty: "amateur" },
  opponent: { name: "Somebody", profile: { average: 80, checkoutRate: 0.35 }, nerve: 50 },
  stage: QUIET_STAGE,
};

/** A player who depends on nothing but the match: down the way out, or at the treble 20. */
export function simpleInput(match: CareerMatch): CareerInput {
  if (phaseOf(match) === "leg-over") return { ...IDLE, next: true };
  const { play } = match;
  if (dartInHand(match) !== 0 || play.phase !== "aiming") return IDLE;
  const remaining = currentLeg(play.match).scores[0] ?? 0;
  const label = waitsForDouble(match) ? "D20" : "T20";
  const target =
    findCheckout(remaining, dartsLeft(play.match), play.geometry)?.darts[0] ??
    boardTargets(play.geometry).find((t) => t.label === label);
  return { aim: target?.aim ?? null, breathe: play.phaseMs > 100, throw: play.phaseMs > 500 };
}

const IDLE: CareerInput = Object.freeze({ aim: null, breathe: false, throw: false });

export const STEP_MS = 40;

/** Plays on with `simpleInput` until `until` holds or the match is over. */
export function playOn(
  match: CareerMatch,
  rng: Rng,
  until: (match: CareerMatch) => boolean = () => false,
): { match: CareerMatch; events: CareerEvent[] } {
  let now = match;
  const events: CareerEvent[] = [];
  while (phaseOf(now) !== "match-over" && !until(now)) {
    const step = stepCareerMatch(now, simpleInput(now), STEP_MS, rng);
    now = step.match;
    events.push(...step.events);
  }
  return { match: now, events };
}
