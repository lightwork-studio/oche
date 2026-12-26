import type { OpponentProfile } from "../../ai/opponent";
import { createRngStream } from "../../rng";
import { allowed, CareerError } from "../api";
import { sized } from "../match/format";
import {
  type LegRecord,
  playedLegsOf,
  resultOf,
  scoreAfter,
  startCareerMatch,
} from "../match/match";
import { type MatchSnapshot, readMatchSnapshot, restoreMatch, snapshotMatch } from "../match/save";
import { OPPONENT } from "../match/score";
import type { MatchSetup } from "../match/setup";
import { concede, fromTheDecider, simulateLegs, simulateRest } from "../match/simulate";
import { statsOf } from "../match/tally";
import { trimPlayedLegs } from "../player/form";
import type { TourApi } from "../tour/api";
import { planOf } from "../tour/calendar";
import type { EventPlan, LengthSize } from "../tour/types";
import type { Career, MatchLine, MatchMode } from "../types";
import { personOf } from "../world/find";
import { round2 } from "../world/people";
import { opponentProfile } from "../world/strength";
import type { PersonId } from "../world/types";
import { bookingOf } from "./entries";
import {
  addStats,
  betterOf,
  numbersOf,
  ownTallies,
  reported,
  resultIn,
  stageOf,
  wentToTheEnd,
  withResult,
} from "./matches";
import { tell } from "./messages";
import {
  formOf,
  freshStrength,
  learnerOf,
  placeOf,
  playingAttributes,
  shapeOf,
  strengthNow,
} from "./self";
import { progressed } from "./sponsors";
import { addGains, clampFreshness, FRESHNESS, gainsFrom, lessonOf } from "./training";
import { settled } from "./week";

/** The player's match that is due: how it is set up, played, simulated and counted. */

/**
 * The match the tour waits for, as it would be played at `size`. Null when none is. The opponent is as
 * strong as they are: what the difficulty makes of that is the match's own (`DIFFICULTY_TABLE`).
 */
export function setupFor(career: Career, size: LengthSize): MatchSetup | null {
  const { due } = career.world;
  if (due === null) return null;
  const plan = planOf(due.event);
  const round = plan.rounds[due.round];
  if (round === undefined) throw new RangeError(`${due.event} has no round ${due.round}`);
  const opponent = personOf(career.world, due.opponent);
  return {
    length: sized(round.length, size),
    firstStarter: due.playerStarts ? 0 : 1,
    attributes: playingAttributes(career),
    shape: shapeOf(career),
    opponent: {
      name: `${opponent.first} ${opponent.last}`,
      profile: inSteps(opponentProfile(opponent, 0.5 * opponent.form)),
      nerve: opponent.nerve,
    },
    stage: stageOf(plan, due.round),
  };
}

/** How the player's darts are thrown for them. Their shape and the pressure come with the setup. */
function simulatedThrow(career: Career) {
  const { average, finishing } = freshStrength(career);
  return inSteps(opponentProfile({ average, finishing }));
}

/**
 * To a whole point. The AI needs a tenth of a second to learn a new average, a career meets more than a
 * hundred, and nobody sees the difference.
 */
function inSteps({ average, checkoutRate }: OpponentProfile): OpponentProfile {
  return { average: Math.round(average), checkoutRate };
}

/** The seed of everything that is chance in the match that is due. */
export function matchSeed({ world }: Career): string {
  const { due, seed } = world;
  if (due === null) throw new CareerError("no match is due");
  return `${seed}/career/${due.event}/${due.round}/${due.match}/${due.opponent}`;
}

export function takeOn(tour: TourApi, career: Career, mode: MatchMode, size: LengthSize): Career {
  if (career.match !== null) {
    if (mode !== "simulate") throw new CareerError("the match is at the board already");
    const { match, rng } = restoreMatch(career.match.snapshot);
    return finish(tour, career, match.setup, simulateRest(match, simulatedThrow(career), rng));
  }
  const setup = setupFor(career, size);
  if (setup === null) throw new CareerError("no match is due");
  const rng = createRngStream(matchSeed(career));
  const until = mode === "join" ? fromTheDecider(setup) : undefined;
  const legs = mode === "play" ? [] : simulateLegs(setup, simulatedThrow(career), rng, [], until);
  if (scoreAfter(setup, legs).winner !== null) return finish(tour, career, setup, legs);
  return atBoard(career, snapshotMatch(startCareerMatch(setup, rng, legs), rng));
}

/** Keeps the match at the board as `given` has it, or takes its result once it is won. */
export function keepMatch(tour: TourApi, career: Career, given: MatchSnapshot): Career {
  const now = career.match?.snapshot;
  if (now === undefined) throw new CareerError("no match is at the board");
  const snapshot = allowed(() => readMatchSnapshot(given, "snapshot"));
  // Who throws first is settled at the board, by a throw at the bull, before the first dart of the match.
  const settled = now.settled === true;
  const begun = settled || now.legs.length > 0 || now.play.timeMs > 0;
  const setup = begun ? now.setup : { ...now.setup, firstStarter: snapshot.setup.firstStarter };
  const goesOn =
    same(snapshot.setup, setup) &&
    (!settled || snapshot.settled === true) &&
    snapshot.rng.seed === now.rng.seed &&
    snapshot.rng.draws >= now.rng.draws &&
    same(snapshot.legs.slice(0, now.legs.length), now.legs);
  if (!goesOn) throw new CareerError("this isn't the match at the board");
  const { match } = allowed(() => restoreMatch(snapshot));
  return match.score.winner === null
    ? atBoard(career, snapshot)
    : finish(tour, career, match.setup, match.legs);
}

/**
 * Gives up the match at the board: every leg still needed goes to the opponent without another dart. It
 * counts as any lost match does, with what both threw up to there.
 */
export function giveUp(tour: TourApi, career: Career): Career {
  if (career.match === null) throw new CareerError("no match is at the board");
  const { match, rng } = restoreMatch(career.match.snapshot);
  return finish(tour, career, match.setup, concede(match, rng));
}

function atBoard(career: Career, snapshot: MatchSnapshot): Career {
  const { due } = career.world;
  if (due === null) throw new CareerError("no match is due");
  const { event, round, opponent } = due;
  return { ...career, match: { event, round, opponent, snapshot } };
}

/** Fewer darts than this, about a leg's, say nothing about anybody's form. */
const FORM_DARTS = 15;

/** Counts a match that is over, and gives its result to the tour. */
function finish(
  tour: TourApi,
  career: Career,
  setup: MatchSetup,
  legs: readonly LegRecord[],
): Career {
  const { world, season } = career;
  const { due } = world;
  if (due === null) throw new CareerError("no match is due");
  const plan = planOf(due.event);
  const result = resultOf({ setup, legs, score: scoreAfter(setup, legs) });
  const won = result.score[0] > result.score[1];
  const own = ownTallies(legs);
  const stats = statsOf(own);
  const lesson = lessonOf(own, wentToTheEnd(setup, legs) ? 1 : 0, setup.stage.crowd);
  // Form is what surprises: better or worse than somebody in this form throws.
  const surprise =
    stats.darts < FORM_DARTS ? 0 : clamp((stats.average - strengthNow(career).average) / 12);
  const theirs = statsOf(legs.map((l) => l.tallies[OPPONENT]));
  // The tour reads the opponent's form from their average. One of 0 it leaves out.
  const averages = [result.averages[0], theirs.darts < FORM_DARTS ? 0 : theirs.average] as const;
  const reached = resultIn(plan, due.round, won);
  const line: MatchLine = {
    season: world.season,
    week: world.week,
    event: due.event,
    kind: plan.kind,
    round: plan.rounds[due.round]?.name ?? "",
    opponent: due.opponent,
    won,
    score: result.score,
    average: round2(result.averages[0]),
    theirAverage: round2(result.averages[1]),
    s180: stats.s180,
    highestFinish: stats.highestFinish,
    simulated: legs.every((l) => !l.played),
  };
  const quarterFinals = reachesQuarterFinal(plan, due.round) ? 1 : 0;
  const next: Career = {
    ...career,
    match: null,
    attributes: addGains(career.attributes, gainsFrom(learnerOf(career), lesson, 1, false)),
    freshness: clampFreshness(career.freshness + FRESHNESS.match),
    form: formOf(career.form * 0.96 + 0.8 * surprise + (won ? 0.2 : -0.2)),
    playedLegs: trimPlayedLegs([...career.playedLegs, ...playedLegsOf({ setup, legs })]),
    matches: [...career.matches, line],
    events: reported(
      career,
      { ...line, numbers: numbersOf(legs) },
      placeOf(tour, world),
      bookingOf(career, due.event)?.paid ?? 0,
    ),
    meetings: met(career.meetings, due.opponent, won),
    bests: betterOf(career.bests, { legs }),
    season: {
      ...season,
      won: season.won + (won ? 1 : 0),
      lost: season.lost + (won ? 0 : 1),
      stats: addStats(season.stats, own),
      results: reached === null ? season.results : withResult(season.results, reached, planOf),
    },
    contracts: career.contracts.map((c) => progressed(c, { won: won ? 1 : 0, quarterFinals })),
  };
  const first180 = (career.bests.most180s ?? 0) === 0 && (next.bests.most180s ?? 0) > 0;
  const told = first180 ? tell(next, { type: "first-180", event: due.event }) : next;
  return settled(tour, told, tour.takeResult(world, { ...result, averages }));
}

/** Playing a quarter-final is reaching it, in events that have a round before the last 16. */
function reachesQuarterFinal({ rounds, kind }: EventPlan, round: number): boolean {
  return kind !== "qualifier" && rounds.length >= 5 && rounds.length - round === 3;
}

function met(meetings: Career["meetings"], person: PersonId, won: boolean): Career["meetings"] {
  const before = meetings.find((m) => m.person === person) ?? { person, won: 0, lost: 0 };
  const now = { person, won: before.won + (won ? 1 : 0), lost: before.lost + (won ? 0 : 1) };
  return [...meetings.filter((m) => m !== before), now];
}

function clamp(share: number): number {
  return Math.min(1, Math.max(-1, share));
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
