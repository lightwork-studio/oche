import { currentLeg } from "../../match/match";
import { DataError } from "../../plain";
import { type PlayInput, stepPlay, throwParamsOf } from "../../play/play";
import { createRngStream, type Rng, type RngStream } from "../../rng";
import { reticleAt } from "../../throw/thrower";
import {
  type CareerEvent,
  type CareerMatch,
  canWinLeg,
  handFor,
  matchStats,
  phaseOf,
  playConfig,
  startCareerMatch,
  stepCareerMatch,
} from "../match/match";
import { type Heart, QUIET_STAGE, type Stage, stepHeart } from "../match/pressure";
import { restoreMatch, snapshotMatch } from "../match/save";
import { PLAYER } from "../match/score";
import {
  CAREER_START_SCORE,
  type CareerOpponent,
  type MatchSetup,
  startScoreOf,
} from "../match/setup";
import type { Attributes } from "../player/attributes";
import type { Shape } from "../player/hand";
import type { DrillInPlay, DrillKind, DrillResult } from "../types";
import type { World } from "../world/types";
import {
  codeOf,
  countBreaths,
  countDarts,
  countGoes,
  DARTS_PER_VISIT,
  DRILL_LENGTH,
  type DrillCount,
  FIRST_FINISH,
  HOLD,
  isIn,
  MAX_CODE,
} from "./count";
import { qualityOf } from "./goals";

/**
 * A training drill at the board, thrown with the career's own hand (`player/hand.ts`).
 *
 * A drill is a row of boards. Each is a leg of a career match with nobody else at it: one visit long, or
 * one go at 121. When its darts are out the next one is set up. The practice match is one board, with
 * somebody else. So the hand, the breath, the heart and the save of a dart in the air are the match's.
 *
 * **Nobody gains by stopping.** What a drill asks for and all of its chance come from its seed, which the
 * career's seed, the week and the slot fix. The save has every dart that counted and the board as it is,
 * so a drill goes on to the dart and never begins again. A drill that is left for good brings what the
 * training brings by itself, which is also the least any played drill brings.
 *
 * Pure: the same seed and the same input give the same drill, wherever it was saved in between.
 */
export interface Drill {
  readonly kind: DrillKind;
  readonly seed: string;
  /**
   * What the finished boards gave: a code for every dart (`codeOf`), the darts each go at 121 took or 0,
   * or what each breath was held for. Nothing in a practice match.
   */
  readonly notes: readonly number[];
  /** What the breath at the board has been held for so far (`HOLD`). 0 in every other drill. */
  readonly held: number;
  readonly match: CareerMatch;
}

/** The seed of everything that is chance in the drill of this slot of this week. */
export function drillSeed(
  { seed, season, week }: Pick<World, "seed" | "season" | "week">,
  slot: number,
): string {
  return `${seed}/drill/${season}/${week}/${slot}`;
}

/** What a drill keeps in the save, next to its slot. */
export type DrillKept = Pick<DrillInPlay, "notes" | "board">;

export interface DrillInput extends Omit<PlayInput, "rematch"> {
  /** The player has seen enough of the darts in the board. */
  readonly next?: boolean;
}

export interface DrillStep {
  readonly drill: Drill;
  readonly events: readonly CareerEvent[];
}

/** Who somebody practises with, and with what hand. */
export interface DrillSetup {
  readonly kind: DrillKind;
  readonly seed: string;
  readonly attributes: Attributes;
  readonly shape: Shape;
  /** Only in a practice match. */
  readonly partner?: CareerOpponent;
}

/** How long the darts stay in the board before the next one is set up: a drill has no time to lose. */
const LOOK_MS = 900;
/** A finished go at 121 is looked at a little longer, but not so long that play goes on by itself. */
const GO_LOOK_MS = 1300;

/** A drill is thrown in the back room. In Pressure Practice they are all invited. */
const NOISY_STAGE: Stage = Object.freeze({ crowd: 0.7, television: false, stake: 0 });
/** The pressure on the first and on the last dart of Pressure Practice, before the player's nerve. */
const PRESSURE = Object.freeze({ first: 0.35, last: 1 });

export function startDrill(setup: DrillSetup): { readonly drill: Drill; readonly rng: RngStream } {
  const { kind, seed, attributes, shape, partner } = setup;
  if ((kind === "practice-match") !== (partner !== undefined)) {
    throw new RangeError("a practice match needs a partner, and nothing else has one");
  }
  const rng = createRngStream(seed);
  const at: MatchSetup = {
    length: { legs: 1 },
    firstStarter: PLAYER,
    attributes,
    shape,
    opponent: partner ?? null,
    stage: kind === "pressure" ? NOISY_STAGE : QUIET_STAGE,
    startScore: startScore(kind, []),
  };
  return { drill: { kind, seed, notes: [], held: 0, match: startCareerMatch(at, rng) }, rng };
}

/** Moves the drill on by one step of `dtMs`. Nothing moves once it is over. */
export function stepDrill(drill: Drill, input: DrillInput, dtMs: number, rng: Rng): DrillStep {
  if (countOf(drill).over) return { drill, events: [] };
  const { next = false, ...hands } = input;
  const { match } = drill;
  if (drill.kind === "practice-match") {
    const step = stepCareerMatch(match, hands, dtMs, rng);
    return { drill: { ...drill, match: step.match }, events: step.events };
  }
  if (boardDone(drill)) {
    const look = drill.kind === "one-two-one" ? GO_LOOK_MS : LOOK_MS;
    if (next || match.play.phaseMs + dtMs >= look) {
      return { drill: nextBoard(drill, rng), events: [{ type: "cleared" }] };
    }
    // The heart waits for the next dart. A save keeps the board that comes after the look (`snapshotDrill`),
    // so nothing that lasts may happen in it.
    const still = { aim: hands.aim, breathe: false, throw: false };
    const { state, events } = stepPlay(match.play, playConfig(match), still, dtMs, rng);
    return { drill: { ...drill, match: { ...match, play: state } }, events };
  }
  if (drill.kind !== "long-breath") return stepAlone(drill, hands, dtMs, rng);
  // The dart goes by itself when the breath is out, and only then.
  const { phase, thrower } = match.play;
  const out = phase === "aiming" && thrower.breath.leftMs <= 0;
  const step = stepAlone(drill, { ...hands, throw: out }, dtMs, rng);
  return phase !== "aiming"
    ? step
    : { ...step, drill: { ...step.drill, held: heldOn(step.drill, drill, hands, dtMs) } };
}

/** Whether the darts at the board are all thrown, so that the next board comes, or nothing. */
export function boardDone({ kind, match }: Drill): boolean {
  const { play } = match;
  if (kind === "practice-match") return phaseOf(match) !== "leg";
  if (play.phase === "leg-over" || play.match.winner !== null) return true;
  if (kind === "long-breath") return play.phase !== "flight" && play.darts.length > 0;
  const visits = kind === "one-two-one" ? DRILL_LENGTH.visitsPerGo : 1;
  return play.phase === "visit-over" && currentLeg(play.match).visits.length >= visits;
}

/** How the drill stands, with the darts at the board. */
export function countOf(drill: Drill): DrillCount {
  const { kind, seed, match } = drill;
  const all = [...drill.notes, ...boardNotes(drill)];
  switch (kind) {
    case "one-two-one":
      return countGoes(all);
    case "long-breath":
      return boardDone(drill)
        ? countBreaths(all, all.length)
        : countBreaths([...all, drill.held], all.length);
    case "practice-match": {
      const { average } = matchStats(match)[0];
      const over = match.score.winner !== null;
      const score = Math.round(average * 10) / 10;
      return { score, done: over ? 1 : 0, of: 1, over, asked: null };
    }
    default:
      return countDarts(kind, seed, all);
  }
}

/** For each dart at the board, whether it went where the drill asked. Empty where nothing is asked. */
export function wentIn({ kind, seed, notes, match }: Drill): readonly boolean[] {
  if (kind === "practice-match" || kind === "one-two-one" || kind === "long-breath") return [];
  const darts = [...notes, ...boardNotes({ kind, seed, notes, match, held: 0 })];
  return darts.slice(notes.length).map((code, i) => {
    const { asked } = countDarts(kind, seed, darts.slice(0, notes.length + i));
    return asked !== null && isIn(asked, code);
  });
}

/** Whether what the next dart is for is new: at the beginning of a visit, or after a dart that changed it. */
export function askedAnew(drill: Drill): boolean {
  const { kind, seed, notes, match } = drill;
  if (match.play.phase !== "aiming" || countOf(drill).over) return false;
  if (match.play.darts.length === 0) return true;
  if (kind === "practice-match" || kind === "one-two-one" || kind === "long-breath") return false;
  const darts = [...notes, ...boardNotes({ kind, seed, notes, match, held: 0 })];
  const [now, before] = [darts, darts.slice(0, -1)].map((d) => countDarts(kind, seed, d).asked);
  return now?.ring !== before?.ring || now?.segment !== before?.segment;
}

/** What the drill hands in. Throws before it is over. */
export function resultOfDrill(drill: Drill): DrillResult {
  const { score, over } = countOf(drill);
  if (!over) throw new Error("the drill isn't over");
  return { score, quality: qualityOf(drill.kind, score, drill.match.setup) };
}

// --- Saving -----------------------------------------------------------------------------------------

/**
 * The drill as the save keeps it, at any step but its last. A board whose darts are all thrown is kept as
 * the next one, so all that gets lost is a last look at them.
 */
export function snapshotDrill(drill: Drill, rng: RngStream): DrillKept {
  if (countOf(drill).over) throw new Error("the drill is over");
  const chance = createRngStream(rng.seed, rng.draws);
  const now =
    drill.kind !== "practice-match" && boardDone(drill) ? nextBoard(drill, chance) : drill;
  return {
    notes: now.kind === "long-breath" ? [...now.notes, now.held] : now.notes,
    board: snapshotMatch(now.match, chance),
  };
}

/** Picks a drill up where it stopped. Throws a `RangeError` for one that can't have been played. */
export function restoreDrill(at: Pick<DrillInPlay, "drill" | "seed"> & DrillKept): {
  readonly drill: Drill;
  readonly rng: RngStream;
} {
  const { drill: kind, seed, board } = at;
  const breath = kind === "long-breath";
  const notes = breath ? at.notes.slice(0, -1) : at.notes;
  const held = breath ? (at.notes.at(-1) ?? 0) : 0;
  assertNotes(kind, notes, held);
  const { setup } = board;
  const fits =
    board.rng.seed === seed &&
    board.legs.length === 0 &&
    (setup.opponent !== null) === (kind === "practice-match") &&
    setup.length.legs === 1 &&
    setup.length.sets === undefined &&
    setup.length.doubleIn !== true &&
    startScoreOf(setup) === startScore(kind, notes);
  if (!fits) throw new DataError("the board isn't this drill's");
  const { match, rng } = restoreMatch(board);
  const drill: Drill = { kind, seed, notes, held, match };
  if (countOf(drill).over || (kind !== "practice-match" && boardDone(drill))) {
    throw new DataError("the drill is over");
  }
  return { drill, rng };
}

/** Whether `next` can be what became of `before`: the same drill, with all it had thrown. */
export function goesOn(before: DrillKept, next: DrillKept, kind: DrillKind): boolean {
  // The breath at the board isn't finished, so what it was held for may still grow.
  const open = kind === "long-breath" ? before.notes.at(-1) : undefined;
  const finished = open === undefined ? before.notes : before.notes.slice(0, -1);
  const { startScore: _, ...old } = before.board.setup;
  const { startScore: __, ...now } = next.board.setup;
  return (
    finished.every((n, i) => next.notes[i] === n) &&
    next.notes.length >= before.notes.length &&
    (open === undefined || (next.notes[finished.length] ?? 0) >= open) &&
    next.board.rng.seed === before.board.rng.seed &&
    next.board.rng.draws >= before.board.rng.draws &&
    JSON.stringify(now) === JSON.stringify(old)
  );
}

function assertNotes(kind: DrillKind, notes: readonly number[], held: number): void {
  if (!canBeNotes(kind, notes, held)) {
    throw new DataError("the drill's darts can't have been thrown");
  }
}

function canBeNotes(kind: DrillKind, notes: readonly number[], held: number): boolean {
  const whole = (max: number): boolean =>
    notes.every((n) => Number.isInteger(n) && n >= 0 && n <= max);
  switch (kind) {
    case "practice-match":
      return notes.length === 0;
    case "one-two-one":
      return whole(DRILL_LENGTH.visitsPerGo * DARTS_PER_VISIT);
    case "long-breath":
      return [...notes, held].every((n) => n >= 0 && n <= MOST_HELD_MS);
    default:
      return whole(MAX_CODE) && notes.length % DARTS_PER_VISIT === 0;
  }
}

/** Longer than anybody holds the bull in one breath, at twice the count. */
const MOST_HELD_MS = 40_000;

// --- One board --------------------------------------------------------------------------------------

/** What the board counts from. A drill that counts darts never gets near the end of its leg. */
function startScore(kind: DrillKind, notes: readonly number[]): number {
  if (kind === "practice-match") return DRILL_LENGTH.startScore;
  if (kind === "one-two-one") return FIRST_FINISH + notes.filter((n) => n > 0).length;
  return CAREER_START_SCORE;
}

function nextBoard(drill: Drill, rng: Rng): Drill {
  const notes = [...drill.notes, ...boardNotes(drill)];
  const score = startScore(drill.kind, notes);
  const { setup } = drill.match;
  const next = score === startScoreOf(setup) ? setup : { ...setup, startScore: score };
  const match = { ...startCareerMatch(next, rng), heart: drill.match.heart };
  return { ...drill, notes, held: 0, match };
}

/** What the board at the oche adds to the notes as it stands. */
function boardNotes(drill: Drill): readonly number[] {
  const { kind, match, held } = drill;
  if (kind === "practice-match") return [];
  if (kind === "long-breath") return boardDone(drill) ? [held] : [];
  const { visits, current, winner } = currentLeg(match.play.match);
  const darts = [...visits.flatMap((v) => v.darts), ...(current?.darts ?? [])];
  if (kind !== "one-two-one") return darts.map((d) => codeOf(d.hit));
  if (!boardDone(drill)) return [];
  return [winner === null ? 0 : darts.length];
}

/** One step of a board with only the player at it. */
function stepAlone(drill: Drill, hands: PlayInput, dtMs: number, rng: Rng): DrillStep {
  const { match } = drill;
  const step = stepPlay(match.play, playConfig(match), hands, dtMs, rng);
  const { steadiness } = step.state.thrower.breath;
  const felt = pressureOn(drill) * handFor(match.setup).feels;
  const heart: Heart = stepHeart(match.heart, felt, closesNow(drill), steadiness, dtMs);
  return { drill: { ...drill, match: { ...match, play: step.state, heart } }, events: step.events };
}

/** Whether the dart in hand tightens the hand as one to win a leg does. */
function closesNow({ kind, match }: Drill): boolean {
  if (kind === "doubles-ladder" || kind === "pressure") return true;
  return kind === "one-two-one" && canWinLeg(match);
}

/** The pressure on the next dart, from 0 to 1. Only Pressure Practice has any, and more with every dart. */
export function pressureOn(drill: Drill): number {
  if (drill.kind !== "pressure") return 0;
  const { done, of } = countOf(drill);
  return PRESSURE.first + (PRESSURE.last - PRESSURE.first) * Math.min(1, done / (of - 1));
}

/** What the breath has been held for after a step: with the reticle in the bull, or in the ring round it. */
function heldOn(now: Drill, before: Drill, { swayLeft = 1 }: DrillInput, dtMs: number): number {
  const used = before.match.play.thrower.breath.leftMs - now.match.play.thrower.breath.leftMs;
  if (used <= 0) return before.held;
  const { play } = now.match;
  const params = throwParamsOf(play, playConfig(now.match));
  const { amplitudeMm } = params.sway;
  const sway = { ...params.sway, amplitudeMm: amplitudeMm * swayLeft };
  const { x, y } = reticleAt(play.thrower, { ...params, sway }, play.aim);
  const off = Math.hypot(x, y);
  const { bull, outerBull } = play.geometry.rings;
  const worth = off <= bull.outer ? HOLD.bull : off <= outerBull.outer ? HOLD.outerBull : 0;
  return before.held + worth * Math.min(dtMs, used);
}
