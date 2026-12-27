import { prepareOpponent } from "../core/ai/opponent";
import { hitTest } from "../core/board/hit-test";
import type { CareerApi } from "../core/career/api";
import {
  type CareerEvent,
  type CareerMatch,
  configFor,
  handFor,
  phaseOf,
  playConfig,
  pressureView,
  startCareerMatch,
  stepCareerMatch,
} from "../core/career/match/match";
import { type MatchSnapshot, restoreMatch, snapshotMatch } from "../core/career/match/save";
import { legsWon, OPPONENT, PLAYER, type Side } from "../core/career/match/score";
import type { MatchSetup } from "../core/career/match/setup";
import { nearerTheBull, throwForBull } from "../core/career/match/simulate";
import type { EventKind, EventPlan } from "../core/career/tour/types";
import type { Career } from "../core/career/types";
import {
  DEFAULT_PLAY_TIMING,
  type PlayConfig,
  type PlayEvent,
  type PlayState,
  startPlay,
  stepPlay,
  type ThrownDart,
} from "../core/play/play";
import { createRng, type Rng, type RngStream } from "../core/rng";
import { onLeave } from "../platform/leaving";
import type { OpponentPace } from "../platform/settings";
import { careerCues, heartShown } from "./career-cues";
import { isStage, venueFor } from "./career-venues";
import { watchPicture } from "./lost-picture";
import type { RunPage } from "./run-scene";
import type { OcheGame, OcheInput } from "./throw-scene";
import type { Entrance } from "./venue";
import { entranceAt, WALK_ON_CHEER_MS, WALK_ON_MS } from "./walk-on";

/**
 * A career's match at the oche (`core/career/match`), as the scene draws and plays it: the throw at the bull
 * that decides who starts, the legs with their breaks, and the end, where the result goes to the career.
 *
 * The match is kept (`keep`) after every leg, and whenever the player stops: on a pause, on the way out and
 * when the page is hidden or closed. It goes on from there to the dart, unless another window has gone on with
 * the career meanwhile (`overtaken`). The throw at the bull is kept as the
 * player's dart leaves the hand, so nobody can come back for a better one.
 *
 * An opponent's visit takes as long as the player likes. However fast it goes, it is made of the same steps,
 * so the darts are the same ones.
 */
export interface CareerGameOptions {
  /** The career, with a match at the board. */
  readonly career: Career;
  readonly api: Pick<CareerApi, "due" | "player" | "keepMatch" | "giveUp" | "takeOn">;
  /**
   * Keeps the career, and says what the player should know of it. With another `career` in the answer, the
   * match has gone on elsewhere: it ends here, and that one is left with. As the page is left, `leftMs` says
   * how long it may still wait for held files.
   */
  keep(
    career: Career,
    leftMs?: () => number,
  ): { readonly note: string | null; readonly career?: Career };
  /**
   * Whether another window has gone on with the career since it was last kept, as far as anybody can tell now.
   * It is asked as the player goes back to the oche, before they throw at a match that is over elsewhere.
   */
  overtaken(): boolean;
  /** Whether `career` still has to be saved, as it couldn't be before. */
  readonly unsaved: boolean;
  /**
   * Reads what was kept last back in full, which takes longer than a frame. Called where nobody throws, so
   * that keeping the match never has to do it. Gives what the player should know when it can't be read back,
   * and counts as unsaved then.
   */
  prove(): string | null;
  /** How fast the opponent throws. */
  pace(): OpponentPace;
  /**
   * Whether the player walks on before a match on the big stage. Once it says no, a walk-on that is under way
   * is over. Left out, nobody does.
   */
  walksOn?(): boolean;
  /** The match is over and its result is in `career`. */
  onDone(career: Career, note: string | null): void;
  /** The player leaves the match for later. */
  onLeave(career: Career, note: string | null): void;
  /** The page, whose hiding pauses the match. Null without one. */
  readonly page?: RunPage | null;
}

export interface CareerGame extends OcheGame {
  now(): CareerNow;
  /** On with it: ends the opponent's visit, takes the darts out, or starts the next leg. */
  goOn(): void;
  /** Ends the match at once: the rest is thrown for both. */
  simulate(): void;
  giveUp(): void;
  leave(): void;
}

/** The match as it stands, for its HUD (`ui/career/board-model.ts`). */
export interface CareerNow {
  readonly event: EventPlan;
  readonly round: string;
  /** What the two are called on the scoreboard, the player first. */
  readonly names: readonly [string, string];
  readonly match: CareerMatch;
  readonly bull: BullNow | null;
  /** The player walking on, before anything is thrown, or null. */
  readonly walkOn: WalkOnNow | null;
  /** What the last leg to be won ended with it, while it is on show. */
  readonly won: "leg" | "set" | "match" | null;
  /** How long it has been on show, in milliseconds. */
  readonly overMs: number;
  /** How strongly the player's heart shows, from 0 to 1, and where it is in its beat. */
  readonly heart: { readonly strength: number; readonly beat: number };
  /** Whether a press skips what the opponent is doing. */
  readonly canSkip: boolean;
  readonly paused: boolean;
  /** Whether it stands still for the settings, with no menu over it. */
  readonly held: boolean;
  /** Whether there is no picture to go on with. */
  readonly lost: boolean;
  /** What went wrong with keeping it, or null. */
  readonly problem: string | null;
}

/** The player's walk-on, for the writing over it. */
export interface WalkOnNow extends Entrance {
  readonly name: string;
  /** Without quotation marks, or "". */
  readonly nickname: string;
}

/** The throw that decides who starts. */
export interface BullNow {
  readonly stage: "yours" | "theirs" | "over";
  /** Who throws first, or null when both have to throw again, or nobody knows yet. */
  readonly starter: Side | null;
  /** How far from the middle each dart landed, in millimetres, or null for one still to come. */
  readonly off: readonly [number | null, number | null];
}

/** How long a finished leg stays on show before the next one starts, in milliseconds. A set waits. */
export const LEG_BREAK_MS = 3600;
/** When in that look the save is read back: the darts are in, and the picture stands still. */
const PROVE_MS = 1000;
/** How long a press does nothing after a visit or a leg has ended, so that none is taken for a dart. */
export const PRESS_GUARD_MS = 280;
/** The same after a pause. */
const RESUME_GUARD_MS = DEFAULT_PLAY_TIMING.rematchGuardMs;
/** How long the opponent takes to throw at the bull, and how long both darts are looked at. */
const BULL_BEAT_MS = 900;
const BULL_LOOK_MS = 1900;
/** How many steps of the game a quick opponent makes in one of the scene's. */
const QUICK_STEPS = 3;
/** More steps than any visit takes. */
const MOST_STEPS = 20_000;

/** A league night goes by the draw sheet. Everywhere else both throw at the bull for the start. */
export function throwsForBull(kind: EventKind): boolean {
  return kind !== "pub";
}

interface Bull {
  readonly config: PlayConfig;
  readonly play: PlayState;
  readonly stage: BullNow["stage"];
  readonly ms: number;
  readonly mine: ThrownDart | null;
  readonly theirs: ThrownDart | null;
  /** Their dart and who starts, settled as the player's dart leaves the hand. */
  readonly settled: { readonly theirs: ThrownDart; readonly starter: Side | null } | null;
}

export function createCareerGame(options: CareerGameOptions): CareerGame {
  const { api } = options;
  let career = options.career;
  const at = career.match;
  const due = api.due(career);
  if (at === null || due === null) throw new Error("the career has no match at the board");
  const { event, round } = due;
  const names = [api.player(career).last, due.opponent.last] as const;
  let { match, rng }: { match: CareerMatch; rng: RngStream } = restoreMatch(at.snapshot);
  const seed = at.snapshot.rng.seed;

  /** Whether something has happened since the career was last kept. */
  let dirty = options.unsaved;
  let done = false;
  let paused = false;
  let held = false;
  let problem: string | null = null;
  /** How long presses still do nothing. */
  let holdMs = 0;
  let overMs = 0;
  /** The player wants the opponent's visit, or the look at the darts, to be over. */
  let skipAsked = false;
  let nextAsked = false;
  /** Whether a press has asked for one of the two since the last step, and whether it had before that one. */
  let spending = false;
  let spent = false;
  let lastEvents: readonly CareerEvent[] = [];
  let beatSounds = false;

  /** The config of the leg on show: one object for the whole leg, whose hand is the hand of the moment. */
  const legConfig = (): PlayConfig => {
    const starter = (match.play.match.legs.at(-1)?.starter ?? PLAYER) as Side;
    return Object.defineProperty({ ...configFor(match.setup, starter, 1) }, "throw", {
      enumerable: true,
      get: () => playConfig(match).throw,
    }) as PlayConfig;
  };
  let config = legConfig();
  // The AI takes a moment to learn how good it is. A match that goes on in a leg hasn't asked it to yet.
  for (const seat of config.seats) {
    if (seat.kind === "ai") prepareOpponent(seat.profile, match.play.geometry);
  }
  prove();

  /** Whether a throw at the bull has settled who starts. The save says so from that moment on. */
  let settled = at.snapshot.settled === true;
  // The first leg may have gone on without one, by the draw sheet. Nobody throws for the start then.
  const fresh = !settled && match.legs.length === 0 && match.play.timeMs === 0;
  /** The darts at the bull are other ones for every throw, and the same ones when the player comes back. */
  const chanceOfBull = (): Rng => createRng(`${seed}/bull/${rng.draws}`);
  let bullRng = chanceOfBull();
  let bull: Bull | null =
    fresh && match.setup.opponent !== null && throwsForBull(event.kind)
      ? openBull(match.setup, bullRng)
      : null;
  const venue = venueFor(event);
  /** How long the player has been walking on, or null. A match that goes on somewhere has no walk-on. */
  let walkMs: number | null = fresh && isStage(venue) && options.walksOn?.() === true ? 0 : null;
  if (walkMs !== null) holdMs = PRESS_GUARD_MS;
  let cheer = false;
  let bullState: { readonly from: Bull; readonly state: PlayState } | null = null;

  const keepNow = (leftMs?: () => number): void => {
    if (done || !dirty) return;
    dirty = false;
    // Once the match is won, its result is in the career.
    if (career.match !== null) career = api.keepMatch(career, snapshotOf());
    keep(leftMs);
  };
  const keep = (leftMs?: () => number): void => {
    const kept = options.keep(career, leftMs);
    problem = kept.note;
    if (kept.career === undefined) {
      // What couldn't be saved is tried again at the next chance, even if nothing happens until then.
      dirty = problem !== null;
      return;
    }
    career = kept.career;
    end();
    options.onLeave(career, problem);
  };
  /** Reads the last save back. The match is tried again at the next chance if it can't be. */
  function prove(): void {
    const wrong = options.prove();
    if (wrong === null) return;
    problem = wrong;
    dirty = true;
  }
  const snapshotOf = (): MatchSnapshot => snapshotMatch(match, rng, settled);
  const end = (): void => {
    done = true;
    dirty = false;
    paused = false;
    held = false;
  };

  const over = (): boolean => done || match.score.winner !== null;
  const canPause = (): boolean => !over() && !paused && !held;
  const pause = (): void => {
    if (!canPause()) return;
    paused = true;
    keepNow();
    prove();
  };
  /**
   * The player goes back to the oche. If another window has gone on with the career while the match stood still,
   * they leave with that one instead, as they do when a save finds it.
   */
  const backToOche = (): void => {
    if (options.overtaken()) {
      dirty = true;
      keepNow();
      if (done) return;
    }
    paused = false;
    holdMs = RESUME_GUARD_MS;
  };
  const { page = null } = options;
  const picture = page === null ? null : watchPicture(page.events, page.reloads);
  const onVisibility = (): void => {
    if (!page?.hidden()) return;
    keepNow();
    pause();
  };
  page?.events.addEventListener("visibilitychange", onVisibility);
  const stayed = page === null ? null : onLeave(page.events, "run", keepNow);
  page?.events.addEventListener("blur", pause);
  page?.events.addEventListener("webglcontextlost", pause, { capture: true });

  /** One step of the walk-on: a press ends it, and nothing else happens. */
  const stepWalkOn = (from: number, dtMs: number): void => {
    const ms = from + dtMs;
    cheer = WALK_ON_CHEER_MS.some((at) => from <= at && at < ms);
    if (ms < WALK_ON_MS && !skipAsked && options.walksOn?.() === true) {
      walkMs = ms;
      return;
    }
    walkMs = null;
    skipAsked = false;
    holdMs = PRESS_GUARD_MS;
  };
  /** Nobody is at the oche while the player walks on. */
  let empty: { readonly from: PlayState; readonly state: PlayState } | null = null;
  const stateOfWalkOn = (from: PlayState): PlayState => {
    if (empty?.from !== from) {
      const state: PlayState = { ...from, turn: OPPONENT, phase: "visit-over", phaseMs: 0 };
      empty = { from, state: { ...state, darts: [] } };
    }
    return empty.state;
  };
  const entrance = (): Entrance | null =>
    walkMs === null ? null : entranceAt(walkMs, career.look.walkOn);

  /** One step of the match itself. */
  const advance = (input: OcheInput, dtMs: number, next = false): readonly CareerEvent[] => {
    const step = stepCareerMatch(match, { ...input, next }, dtMs, rng);
    match = step.match;
    // Nothing happens to the career any more once the result is in it.
    if (career.match !== null) dirty = true;
    const { events } = step;
    if (events.some((e) => e.type === "legStarted")) {
      config = legConfig();
      overMs = 0;
    }
    if (events.some((e) => e.type === "legWon")) keepNow();
    return events;
  };

  /**
   * Throws their dart at the bull and settles who starts, with the player's dart on its way to `landing`. It
   * is kept at once, with that it is settled, or that there is another throw with other darts.
   */
  const settleBull = (landing: ThrownDart["landing"], now: Bull): Bull["settled"] => {
    const { opponent } = match.setup;
    if (opponent === null) return null;
    const theirs = dartAt(throwForBull(opponent.profile, bullRng), now.play);
    const starter = nearerTheBull(landing, theirs.landing);
    if (starter === null) rng.next();
    else {
      match = startCareerMatch({ ...match.setup, firstStarter: starter }, rng);
      config = legConfig();
      settled = true;
    }
    dirty = true;
    keepNow();
    return { theirs, starter };
  };

  const stepBull = (input: OcheInput, dtMs: number): readonly PlayEvent[] => {
    if (bull === null) return [];
    const ms = bull.ms + dtMs;
    if (bull.stage === "yours") {
      const step = stepPlay(bull.play, bull.config, input, dtMs, bullRng);
      const landed = step.state.darts.find((d) => d.stuck) ?? null;
      const late = step.events.some((e) => e.type === "timedOut");
      const released = step.events.find((e) => e.type === "released");
      bull = { ...bull, play: step.state };
      if (released !== undefined || late) {
        // A dart that was never thrown is further off than any other.
        const landing = released?.dart.landing ?? { x: 1000, y: 0 };
        bull = { ...bull, settled: settleBull(landing, bull) };
      }
      if (landed !== null || late) bull = { ...bull, stage: "theirs", ms: 0, mine: landed };
      return bare(step.events);
    }
    if (bull.stage === "theirs") {
      const { flightMs } = bull.config;
      const before = bull.ms;
      if (before < BULL_BEAT_MS && ms >= BULL_BEAT_MS && bull.settled !== null) {
        const { theirs } = bull.settled;
        bull = { ...bull, ms, theirs };
        return [{ type: "released", player: OPPONENT, dart: theirs }];
      }
      if (ms < BULL_BEAT_MS + flightMs || bull.theirs === null) {
        bull = { ...bull, ms };
        return [];
      }
      const theirs = { ...bull.theirs, stuck: true, outcome: "scored" as const, points: 0 };
      bull = { ...bull, ms: 0, stage: "over", theirs };
      return [landedDart(theirs, OPPONENT)];
    }
    bull = { ...bull, ms };
    if (ms < BULL_LOOK_MS && !skipAsked) return [];
    skipAsked = false;
    holdMs = PRESS_GUARD_MS;
    if (bull.settled?.starter == null) {
      bullRng = chanceOfBull();
      bull = openBull(match.setup, bullRng);
      return [{ type: "cleared" }];
    }
    bull = null;
    keepNow();
    prove();
    return [{ type: "cleared" }];
  };

  /** The state the scene draws while they throw at the bull: both darts in one board. */
  const stateOfBull = (now: Bull): PlayState => {
    if (bullState?.from === now) return bullState.state;
    const { play, mine, theirs, stage, ms } = now;
    const state: PlayState =
      stage === "yours"
        ? play
        : {
            ...play,
            turn: OPPONENT,
            phase: theirs !== null && !theirs.stuck ? "flight" : "visit-over",
            phaseMs: theirs === null || theirs.stuck ? 0 : ms - BULL_BEAT_MS,
            darts: [mine, theirs].filter((d) => d !== null),
          };
    bullState = { from: now, state };
    return state;
  };

  const theirVisit = (): boolean => match.play.turn === OPPONENT && phaseOf(match) === "leg";
  const canSkip = (): boolean =>
    !over() &&
    (walkMs !== null ||
      (bull !== null ? bull.stage === "over" : theirVisit() || match.play.phase === "visit-over"));

  /** Runs the match on until the visit on show has ended, or its darts are out. */
  const rush = (input: OcheInput, dtMs: number): readonly CareerEvent[] => {
    const looking = match.play.phase === "visit-over";
    const events: CareerEvent[] = [];
    for (let i = 0; i < MOST_STEPS; i++) {
      const { phase, turn } = match.play;
      const stop = looking
        ? phase !== "visit-over"
        : phase === "visit-over" || phase === "leg-over" || turn !== OPPONENT;
      if (stop) break;
      events.push(...advance(input, dtMs));
    }
    return events;
  };

  const asked = (): void => {
    if (over() || paused || held || holdMs > 0) return;
    if (match.play.phase === "leg-over") nextAsked = overMs >= PRESS_GUARD_MS;
    else if (canSkip()) skipAsked = true;
    spending = skipAsked || nextAsked;
  };

  return {
    get config() {
      return bull?.config ?? config;
    },
    get state() {
      const state = bull === null ? match.play : stateOfBull(bull);
      return walkMs === null ? state : stateOfWalkOn(state);
    },
    venue,
    get entrance() {
      return entrance();
    },
    waiting: false,
    crowd: match.setup.stage.crowd,
    get paused() {
      return paused || held;
    },
    get pressSpent() {
      return spent;
    },
    step(input, dtMs) {
      lastEvents = [];
      beatSounds = false;
      cheer = false;
      const guarded = holdMs > 0;
      holdMs = Math.max(0, holdMs - dtMs);
      if (input.pressed === true || input.throw) asked();
      spent = spending;
      spending = false;
      if (walkMs !== null) {
        stepWalkOn(walkMs, dtMs);
        return [];
      }
      // The press that ended the opponent's visit is no dart of the player's, and nor is one right after it.
      const none = { ...input, throw: false };
      const hands = guarded ? none : input;
      if (bull !== null) return stepBull(hands, dtMs);

      const phase = phaseOf(match);
      if (phase !== "leg") {
        const unproven = overMs < PROVE_MS;
        overMs += dtMs;
        const byItself = wonIn(match) === "leg" && overMs >= LEG_BREAK_MS;
        const next = phase === "leg-over" && (nextAsked || byItself);
        nextAsked = false;
        if (next) holdMs = PRESS_GUARD_MS;
        if (unproven && (next || overMs >= PROVE_MS)) prove();
        lastEvents = advance(none, dtMs, next);
        return [...playEvents(lastEvents), ...(next ? [{ type: "cleared" } as const] : [])];
      }

      const beat = match.heart.phase;
      const pace = options.pace();
      const theirs = theirVisit() && match.play.phase !== "visit-over";
      if (skipAsked || (theirs && pace === "instant")) {
        const looking = match.play.phase === "visit-over";
        const events = rush(none, dtMs);
        if (skipAsked) holdMs = PRESS_GUARD_MS;
        skipAsked = false;
        lastEvents = events;
        return looking ? playEvents(events) : atOnce(playEvents(events));
      }
      const events: CareerEvent[] = [];
      for (let i = theirVisit() && pace === "quick" ? QUICK_STEPS : 1; i > 0; i--) {
        events.push(...advance(hands, dtMs));
        // The player's own visit goes at its own pace, from its first moment on.
        if (!theirVisit()) break;
      }
      beatSounds = match.heart.phase < beat;
      lastEvents = events;
      return playEvents(events);
    },
    cues: (cues, events, reducedMotion) =>
      careerCues(cues, events, lastEvents, {
        entrance: cheer,
        crowd: match.setup.stage.crowd,
        bull: bull !== null,
        heart: beatSounds && !reducedMotion ? heartOf().strength : 0,
      }),
    resultAction() {
      if (phaseOf(match) === "leg-over") nextAsked = true;
      else if (match.score.winner !== null && !done) {
        // The last chance to save a result that couldn't be.
        keepNow();
        if (done) return;
        prove();
        end();
        options.onDone(career, problem);
      }
    },
    hudRun: () => null,
    run: () => null,
    pause,
    resume() {
      if (!paused || held || (picture !== null && picture.lost() !== null)) return;
      backToOche();
    },
    settingsOver(open) {
      if (open) {
        if (!canPause()) return;
        held = true;
        keepNow();
        prove();
      } else if (held) {
        held = false;
        if (!paused) backToOche();
      }
    },
    goOn: asked,
    leave() {
      if (over()) return;
      keepNow();
      if (done) return;
      prove();
      end();
      options.onLeave(career, problem);
    },
    giveUp: () => finishBy((c) => api.giveUp(c)),
    simulate: () => finishBy((c) => api.takeOn(c, "simulate")),
    now: () => ({
      event,
      round: round.name,
      names,
      match,
      bull: bull === null ? null : bullNow(bull),
      walkOn: walkOnNow(),
      won: match.play.phase === "leg-over" ? wonIn(match) : null,
      overMs,
      heart: heartOf(),
      canSkip: canSkip(),
      paused,
      held,
      lost: picture !== null && picture.lost() !== null,
      problem,
    }),
    dispose() {
      page?.events.removeEventListener("visibilitychange", onVisibility);
      stayed?.();
      page?.events.removeEventListener("blur", pause);
      page?.events.removeEventListener("webglcontextlost", pause, { capture: true });
      picture?.dispose();
    },
  };

  function walkOnNow(): WalkOnNow | null {
    const at = entrance();
    if (at === null) return null;
    const { first, last, nickname } = api.player(career);
    return { ...at, name: `${first} ${last}`, nickname };
  }

  function finishBy(how: (career: Career) => Career): void {
    if (over()) return;
    keepNow();
    if (done) return;
    career = how(career);
    keep();
    if (done) return;
    prove();
    end();
    options.onDone(career, problem);
  }

  /** The player's heart, while they stand at the oche with a dart to throw. */
  function heartOf(): CareerNow["heart"] {
    const own =
      walkMs === null && bull === null && match.play.turn === PLAYER && phaseOf(match) === "leg";
    if (!own || match.play.phase === "visit-over") return { strength: 0, beat: 0 };
    const { level, beat } = pressureView(match);
    return { strength: heartShown(level), beat };
  }
}

/** What the leg that is over ended with it: a set, whose place the next one has taken, or the match. */
function wonIn(match: CareerMatch): "leg" | "set" | "match" {
  if (match.score.winner !== null) return "match";
  const inSets = match.setup.length.sets !== undefined;
  return inSets && legsWon(match.score).every((n) => n === 0) ? "set" : "leg";
}

function openBull(setup: MatchSetup, rng: Rng): Bull {
  const config: PlayConfig = { ...configFor(setup, PLAYER, 1), throw: handFor(setup).throw };
  const play = startPlay(config, rng);
  return { config, play, stage: "yours", ms: 0, mine: null, theirs: null, settled: null };
}

function bullNow({ stage, settled, mine, theirs }: Bull): BullNow {
  const off = (dart: ThrownDart | null): number | null =>
    dart?.stuck === true ? Math.hypot(dart.landing.x, dart.landing.y) : null;
  // Nobody is told before both darts are in the board.
  const starter = stage === "over" ? (settled?.starter ?? null) : null;
  return { stage, starter, off: [off(mine), off(theirs)] };
}

function dartAt(landing: ThrownDart["landing"], { geometry }: PlayState): ThrownDart {
  return {
    reticle: { x: 0, y: 0 },
    landing,
    turnDeg: 0,
    hit: hitTest(landing, geometry),
    points: null,
    stuck: false,
    outcome: null,
    timedOut: false,
  };
}

/** A dart in the board that counts for nothing but its place. */
function landedDart(dart: ThrownDart, player: Side): PlayEvent {
  const { hit } = dart;
  const counted = { hit, scoreBefore: 0, scoreAfter: 0, outcome: "scored" as const };
  return {
    type: "landed",
    dart,
    match: [
      {
        type: "dartThrown",
        leg: 0,
        player,
        index: 1,
        dart: { ...counted, forgiven: null, addedDarts: 0 },
      },
    ],
    rewards: [],
  };
}

/** What happened at the board, without what the league would pay for it. */
export function playEvents(events: readonly CareerEvent[]): readonly PlayEvent[] {
  return bare(
    events.filter(
      (e): e is PlayEvent =>
        e.type !== "legWon" &&
        e.type !== "setWon" &&
        e.type !== "matchWon" &&
        e.type !== "legStarted",
    ),
  );
}

function bare(events: readonly PlayEvent[]): readonly PlayEvent[] {
  return events.map((e) =>
    (e.type === "landed" || e.type === "timedOut") && e.rewards.length > 0
      ? { ...e, rewards: [] }
      : e,
  );
}

/** A whole visit in one step: its darts come in with the sound of the last one. */
function atOnce(events: readonly PlayEvent[]): readonly PlayEvent[] {
  const last = events.filter((e) => e.type === "landed").at(-1);
  return events.filter((e) => e.type !== "released" && (e.type !== "landed" || e === last));
}
