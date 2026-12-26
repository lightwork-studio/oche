import type { Hit } from "../board/hit-test";
import {
  assertDartRules,
  assertHit,
  type BustReason,
  type DartOutcome,
  type DartRules,
  scoreDart,
  scoredHit,
} from "./rules";

/**
 * The match state machine: visits, legs and a match of several legs, for any number of players.
 *
 * The state is plain, immutable data (it survives `JSON.stringify` and `structuredClone`), and
 * `reduce(state, action)` is pure: it returns the next state and the events the action caused,
 * and never changes its input. So a match replays exactly from its config and the hits thrown,
 * and it can be saved and resumed at any dart.
 *
 * Flow:
 * - A leg starts with every player on `startScore`, less their `headStart` if the leg gives one.
 *   Leg 0 is started by `firstStarter`, and each later leg by the next player in turn, so with two
 *   players the start alternates.
 * - Players take visits in turn, from the leg's starter. With `stayFrom` set, a player whose visit
 *   scores that much or more stays at the oche and takes the next visit too. With `trailingVisits`,
 *   whoever has the most left throws next, that many times running at most. With `shoveFrom`, a visit
 *   that scores that much puts `shoveBy` back on everyone else.
 * - A visit lasts `dartsPerVisit` darts, or the player's own number (`visitDarts`), read
 *   when the visit starts, so a later change to the config applies from the next visit on. A dart
 *   whose rules add darts (`DartRules.extraDarts`) lengthens the visit in play.
 * - Each dart follows the rules in `rules.ts`. A bust puts the player's score back to what it was
 *   at the start of the visit and ends the visit at once. A checkout ends the visit and wins the
 *   leg. Either way the darts left in the visit are not thrown.
 * - The player who first wins `legsToWin(format)` legs wins the match. Otherwise the next leg
 *   starts in the same step, so after a won leg the state already shows the new leg. The finished
 *   leg stays in `legs` and is reported in the `legWon` event.
 *
 * Darts are fed in as `Hit`s, straight from `hitTest` or after the effect pipeline has scored them.
 * A dart that misses the board scores 0. The throw action can carry the dart's `DartRules`, which
 * effects use to bend the rules for that dart: let it finish from another ring, leave 1, forgive
 * its bust, or add darts to the visit. Rules left out are the plain ones (`scoredHit`). The rules
 * are part of the action, so the match stays plain data and still replays from its actions.
 */

/** How many legs win the match. */
export type MatchFormat =
  | { readonly kind: "firstTo"; readonly legs: number }
  /** First to more than half of `legs`, which must be odd: best of 5 is first to 3. */
  | { readonly kind: "bestOf"; readonly legs: number };

export interface MatchConfig {
  /**
   * Every player's score at the start of a leg, before any head start: 301, 501, 701 or any whole
   * number from 2.
   */
  readonly startScore: number;
  /** Darts in a visit, a whole number from 1. */
  readonly dartsPerVisit: number;
  /**
   * The darts each player has for a visit, in player order. A player it leaves out has
   * `dartsPerVisit`, as everyone does without it (`visitDartsOf`).
   */
  readonly visitDarts?: readonly number[];
  /** Number of players, a whole number from 1. Player IDs are 0 to `players - 1`. */
  readonly players: number;
  readonly format: MatchFormat;
  /** The player who starts leg 0. */
  readonly firstStarter: number;
  /**
   * The points each player starts a leg ahead by, in player order: they start on `startScore` less
   * their own. A player it leaves out starts on `startScore`, as everyone does without it.
   */
  readonly headStart?: readonly number[];
  /**
   * The points a visit takes to stay at the oche: a player who scores them throws the next visit
   * too. A visit that busts scores nothing. Without it, players always take turns.
   */
  readonly stayFrom?: number;
  /**
   * The most visits in a row for the player with the most left, who otherwise always throws next. With as
   * much left as another, players take turns, as they always do without it.
   */
  readonly trailingVisits?: number;
  /**
   * The points a visit takes to shove everyone else back up by `shoveBy`, never above what they started
   * the leg on. Without it nobody is shoved.
   */
  readonly shoveFrom?: number;
  /** How far a shove goes. Set with `shoveFrom`. */
  readonly shoveBy?: number;
}

/**
 * The rules of a leg that effects may change before it starts (`modifyMatch`): its start score, its
 * darts per visit, the player's own number of them, the rival's head start and what a visit takes to
 * stay at the oche, to be let throw again or to shove the others. All but the first two are left out of
 * a leg played without them.
 */
export interface LegRules
  extends Pick<
    MatchConfig,
    "startScore" | "dartsPerVisit" | "stayFrom" | "trailingVisits" | "shoveFrom" | "shoveBy"
  > {
  /** The darts the run's player has for a visit, where it isn't `dartsPerVisit`. */
  readonly ownDarts?: number;
  /** The points everyone but the run's player starts ahead by (`MatchConfig.headStart`). */
  readonly rivalHeadStart?: number;
}

/**
 * How far an effect may take the leg's rules: far past any leg the game plays, but small enough
 * that a save always holds the leg (a visit's darts and the match's darts have limits there).
 */
export const LEG_RULE_LIMITS = Object.freeze({ startScore: 10_000, dartsPerVisit: 9 });

/** Throws a `RangeError` for leg rules outside `LEG_RULE_LIMITS`. */
export function assertLegRules(rules: LegRules): void {
  if (typeof rules !== "object" || rules === null) {
    throw new RangeError(`leg rules must be an object: ${String(rules)}`);
  }
  assertWhole(rules.startScore, 2, "start score");
  assertWhole(rules.dartsPerVisit, 1, "darts per visit");
  if (rules.ownDarts !== undefined) assertWhole(rules.ownDarts, 1, "the player's darts per visit");
  if (rules.startScore > LEG_RULE_LIMITS.startScore) {
    throw new RangeError(
      `start score must be at most ${LEG_RULE_LIMITS.startScore}: ${rules.startScore}`,
    );
  }
  const most = Math.max(rules.dartsPerVisit, rules.ownDarts ?? 0);
  if (most > LEG_RULE_LIMITS.dartsPerVisit) {
    throw new RangeError(
      `darts per visit must be at most ${LEG_RULE_LIMITS.dartsPerVisit}: ${most}`,
    );
  }
  if (rules.rivalHeadStart !== undefined) {
    assertHeadStart(rules.rivalHeadStart, rules.startScore, "the rival's head start");
  }
  assertTurnRules(rules);
}

/** Checks the rules about who throws next and who is shoved back. */
function assertTurnRules({
  stayFrom,
  trailingVisits,
  shoveFrom,
  shoveBy,
}: Pick<MatchConfig, "stayFrom" | "trailingVisits" | "shoveFrom" | "shoveBy">): void {
  if (stayFrom !== undefined) assertWhole(stayFrom, 1, "points to stay at the oche");
  if (trailingVisits !== undefined) assertWhole(trailingVisits, 1, "visits in a row from behind");
  if ((shoveFrom === undefined) !== (shoveBy === undefined)) {
    throw new RangeError("a shove needs both the points it takes and how far it goes");
  }
  if (shoveFrom === undefined || shoveBy === undefined) return;
  assertWhole(shoveFrom, 1, "points to shove");
  assertWhole(shoveBy, 1, "how far a shove goes");
  // Otherwise two players could shove each other for ever.
  if (shoveBy >= shoveFrom) {
    throw new RangeError(`a shove must be less than the ${shoveFrom} points it takes: ${shoveBy}`);
  }
}

/** A head start leaves at least 2 to finish: nobody can check out 1. */
function assertHeadStart(points: number, startScore: number, what: string): void {
  assertWhole(points, 0, what);
  if (startScore - points < 2) {
    throw new RangeError(`${what} must leave at least 2 of ${startScore}: ${points}`);
  }
}

/**
 * `rules` with only the fields a leg has, and all but the start score and the darts per visit only when
 * they are set, so equal rules are equal objects.
 */
export function legRulesOf(rules: LegRules): LegRules {
  const { startScore, dartsPerVisit, ownDarts, rivalHeadStart, stayFrom } = rules;
  const { trailingVisits, shoveFrom, shoveBy } = rules;
  return {
    startScore,
    dartsPerVisit,
    ...(ownDarts === undefined ? {} : { ownDarts }),
    ...(rivalHeadStart === undefined ? {} : { rivalHeadStart }),
    ...(stayFrom === undefined ? {} : { stayFrom }),
    ...(trailingVisits === undefined ? {} : { trailingVisits }),
    ...(shoveFrom === undefined ? {} : { shoveFrom }),
    ...(shoveBy === undefined ? {} : { shoveBy }),
  };
}

/** A single leg of 501 between two players, with 3 darts per visit, player 0 starting. */
export const DEFAULT_MATCH_CONFIG: MatchConfig = Object.freeze({
  startScore: 501,
  dartsPerVisit: 3,
  players: 2,
  format: Object.freeze({ kind: "firstTo", legs: 1 }),
  firstStarter: 0,
});

/** One dart as it counted. */
export interface Dart {
  readonly hit: Hit;
  /** The player's score before this dart. */
  readonly scoreBefore: number;
  /** The player's score after it: the visit's starting score again after a bust, 0 on a checkout. */
  readonly scoreAfter: number;
  readonly outcome: "scored" | "checkout" | "bust";
  /**
   * The bust this dart's rules forgave, or null. A forgiven dart counts as "scored" and scores
   * nothing: `scoreAfter` equals `scoreBefore`.
   */
  readonly forgiven: BustReason | null;
  /** Darts this dart added to the visit. */
  readonly addedDarts: number;
  /** Set on a checkout that an effect won, whatever was left (`DartRules.outright`). */
  readonly outright?: true;
}

/** The visit being thrown. */
export interface OpenVisit {
  readonly player: number;
  /** The player's score when the visit started, which a bust restores. */
  readonly scoreBefore: number;
  /** Darts in the visit: the player's own number when it started, plus any darts added since. */
  readonly dartsAllowed: number;
  readonly darts: readonly Dart[];
}

/** A finished visit. */
export interface Visit extends OpenVisit {
  readonly scoreAfter: number;
  /** Points taken off this visit: `scoreBefore - scoreAfter`, so 0 for a bust. */
  readonly scored: number;
  /** Why the visit bust, or null when it didn't. */
  readonly bust: BustReason | null;
  readonly checkout: boolean;
}

export interface Leg {
  /** 0 for the first leg of the match. */
  readonly index: number;
  readonly starter: number;
  /** Each player's remaining score, updated after every dart. */
  readonly scores: readonly number[];
  /** Finished visits, in order. */
  readonly visits: readonly Visit[];
  /** The visit being thrown, or null once the leg is won. */
  readonly current: OpenVisit | null;
  readonly winner: number | null;
}

export interface MatchState {
  readonly config: MatchConfig;
  /** Every leg so far. The last one is the leg in play, unless the match is over. */
  readonly legs: readonly Leg[];
  /** Legs won by each player. */
  readonly legsWon: readonly number[];
  readonly winner: number | null;
}

export interface LegResult {
  readonly leg: number;
  readonly winner: number;
  readonly starter: number;
  /** Darts the winner threw in this leg, including the checkout dart. */
  readonly darts: number;
  readonly visits: readonly Visit[];
  /** Legs won by each player, including this one. */
  readonly legsWon: readonly number[];
}

/**
 * What a player does. A visit timer that runs out can be fed in as misses. `rules` bends the rules
 * for this dart; any left out are the plain ones for the hit (`scoredHit`).
 */
export type MatchAction = {
  readonly type: "throw";
  readonly hit: Hit;
  readonly rules?: Partial<DartRules>;
};

/** What happened, in order, for the HUD, sounds and effects to react to. */
export type MatchEvent =
  | {
      readonly type: "legStarted";
      readonly leg: number;
      readonly starter: number;
      readonly startScore: number;
    }
  | {
      readonly type: "visitStarted";
      readonly leg: number;
      readonly player: number;
      readonly score: number;
      readonly dartsAllowed: number;
    }
  | {
      readonly type: "dartThrown";
      readonly leg: number;
      readonly player: number;
      /** 0 for the first dart of the visit. */
      readonly index: number;
      readonly dart: Dart;
    }
  | {
      readonly type: "bust";
      readonly leg: number;
      readonly player: number;
      readonly reason: BustReason;
      /** The score the player is back on. */
      readonly score: number;
    }
  | {
      /** A bust the dart's rules forgave. It follows the dart's `dartThrown`. */
      readonly type: "bustForgiven";
      readonly leg: number;
      readonly player: number;
      readonly reason: BustReason;
      /** The score the player stays on. */
      readonly score: number;
    }
  | {
      /** Darts added to the visit in play. It follows the dart's `dartThrown`. */
      readonly type: "dartsAdded";
      readonly leg: number;
      readonly player: number;
      readonly added: number;
      /** Darts in the visit now. */
      readonly dartsAllowed: number;
    }
  | { readonly type: "visitEnded"; readonly leg: number; readonly visit: Visit }
  | {
      /** A big visit put points back on another player (`shoveFrom`). It follows the `visitEnded`. */
      readonly type: "shoved";
      readonly leg: number;
      /** Who is shoved, and by how much: less than `shoveBy` for somebody near their start score. */
      readonly player: number;
      readonly points: number;
      /** What the visit that did it scored. */
      readonly scored: number;
    }
  | { readonly type: "legWon"; readonly result: LegResult }
  | { readonly type: "matchWon"; readonly winner: number; readonly legsWon: readonly number[] };

export interface MatchStep {
  readonly state: MatchState;
  readonly events: readonly MatchEvent[];
}

/** Legs a player needs to win the match. */
export function legsToWin(format: MatchFormat): number {
  return format.kind === "firstTo" ? format.legs : (format.legs + 1) / 2;
}

/**
 * Starts a match. Options left out come from `DEFAULT_MATCH_CONFIG`. Throws a `RangeError` for a
 * config that can't be played.
 */
export function startMatch(options: Partial<MatchConfig> = {}): MatchStep {
  const merged = { ...DEFAULT_MATCH_CONFIG, ...options };
  // Copy the nested format too, so the state shares nothing with the caller's options.
  const config: MatchConfig = {
    ...merged,
    format: { ...merged.format },
    ...(merged.headStart === undefined ? {} : { headStart: [...merged.headStart] }),
    ...(merged.visitDarts === undefined ? {} : { visitDarts: [...merged.visitDarts] }),
  };
  assertConfig(config);
  const empty: MatchState = {
    config,
    legs: [],
    legsWon: new Array<number>(config.players).fill(0),
    winner: null,
  };
  return startLeg(empty, 0, []);
}

export function reduce(state: MatchState, action: MatchAction): MatchStep {
  switch (action.type) {
    case "throw":
      return throwDart(state, action.hit, action.rules ?? {});
    default: {
      const type: unknown = (action as { type: unknown }).type;
      throw new RangeError(`unknown match action: ${String(type)}`);
    }
  }
}

/**
 * A dart to replay: a plain `Hit` (thrown with the plain rules), or a full `throw` action with the
 * dart's rules.
 */
export type ReplayDart = Hit | MatchAction;

/**
 * Starts a match and throws every dart in turn. Give the darts as actions to keep their rule
 * bends (a treble that finished, a forgiven bust, added darts): `dartAction` rebuilds them from
 * the darts a match recorded.
 */
export function replay(options: Partial<MatchConfig>, darts: readonly ReplayDart[]): MatchStep {
  const start = startMatch(options);
  let state = start.state;
  const events: MatchEvent[] = [...start.events];
  for (const dart of darts) {
    const step = reduce(state, "type" in dart ? dart : { type: "throw", hit: dart });
    state = step.state;
    events.push(...step.events);
  }
  return { state, events };
}

/**
 * The action that throws a recorded dart again with the same result: its hit, plus the rules that
 * made a difference to it. A dart that reached 0 may finish if it checked out and may not if it
 * bust, one that left 1 may leave it, a forgiven bust is forgiven, the darts it added are
 * added, and one that won outright does so again. So replaying the actions of every dart of a match rebuilds the match.
 */
export function dartAction(dart: Dart): MatchAction {
  const rules: { -readonly [K in keyof DartRules]?: DartRules[K] } = {};
  // Whether it may finish only matters for a dart that reaches exactly 0.
  if (dart.scoreBefore - dart.hit.score === 0) rules.canFinish = dart.outcome === "checkout";
  if (dart.scoreBefore - dart.hit.score === 1 && dart.outcome === "scored") {
    if (dart.forgiven === null) rules.canLeaveOne = true;
  }
  if (dart.forgiven !== null) rules.forgiveBust = true;
  if (dart.addedDarts > 0) rules.extraDarts = dart.addedDarts;
  if (dart.outright) rules.outright = true;
  return { type: "throw", hit: dart.hit, rules };
}

/** The actions that replay every dart of a match, leg by leg, in order. */
export function matchActions(state: MatchState): MatchAction[] {
  return state.legs.flatMap((leg) => {
    const visits = leg.current === null ? leg.visits : [...leg.visits, leg.current];
    return visits.flatMap((v) => v.darts.map(dartAction));
  });
}

/** The leg in play, or the last leg once the match is over. */
export function currentLeg(state: MatchState): Leg {
  const leg = state.legs[state.legs.length - 1];
  if (leg === undefined) throw new Error("the match has no legs");
  return leg;
}

/** The player to throw next, or null once the match is over. */
export function currentPlayer(state: MatchState): number | null {
  return currentLeg(state).current?.player ?? null;
}

/** Darts left in the visit being thrown, 0 once the match is over. */
export function dartsLeft(state: MatchState): number {
  const visit = currentLeg(state).current;
  return visit === null ? 0 : visit.dartsAllowed - visit.darts.length;
}

/** Points taken off so far in the visit being thrown. */
export function visitTotal(state: MatchState): number {
  const leg = currentLeg(state);
  const visit = leg.current;
  if (visit === null) return 0;
  return visit.scoreBefore - scoreOf(leg, visit.player);
}

function throwDart(state: MatchState, hit: Hit, partial: Partial<DartRules>): MatchStep {
  if (state.winner !== null) throw new Error("the match is over");
  assertHit(hit);
  const rules: DartRules = { ...scoredHit(hit), ...partial };
  assertDartRules(rules);
  const leg = currentLeg(state);
  const visit = leg.current;
  if (visit === null) throw new Error(`leg ${leg.index} has no visit in play`);
  const { player } = visit;

  const scoreBefore = scoreOf(leg, player);
  const scored = scoreDart(scoreBefore, hit, rules.canFinish, rules.canLeaveOne);
  const forgiven = scored.kind === "bust" && rules.forgiveBust ? scored.reason : null;
  const outcome: DartOutcome =
    forgiven === null ? scored : { kind: "scored", remaining: scoreBefore };
  const addedDarts = outcome.kind === "scored" ? rules.extraDarts : 0;
  const dartsAllowed = visit.dartsAllowed + addedDarts;
  const scoreAfter =
    outcome.kind === "scored"
      ? outcome.remaining
      : outcome.kind === "checkout"
        ? 0
        : visit.scoreBefore;
  // A copy, so the state holds exactly the hit's fields and nothing the caller changes later.
  const dart: Dart = {
    hit: { ring: hit.ring, segment: hit.segment, score: hit.score },
    scoreBefore,
    scoreAfter,
    outcome: outcome.kind,
    forgiven,
    addedDarts,
    ...(rules.outright && outcome.kind === "checkout" ? { outright: true } : {}),
  };
  const darts = [...visit.darts, dart];
  const scores = leg.scores.map((s, i) => (i === player ? scoreAfter : s));

  const events: MatchEvent[] = [
    { type: "dartThrown", leg: leg.index, player, index: visit.darts.length, dart },
  ];
  if (outcome.kind === "bust") {
    events.push({
      type: "bust",
      leg: leg.index,
      player,
      reason: outcome.reason,
      score: scoreAfter,
    });
  }

  if (forgiven !== null) {
    events.push({
      type: "bustForgiven",
      leg: leg.index,
      player,
      reason: forgiven,
      score: scoreAfter,
    });
  }
  if (addedDarts > 0) {
    events.push({ type: "dartsAdded", leg: leg.index, player, added: addedDarts, dartsAllowed });
  }

  if (outcome.kind === "scored" && darts.length < dartsAllowed) {
    const next: Leg = { ...leg, scores, current: { ...visit, dartsAllowed, darts } };
    return { state: withLeg(state, next), events };
  }

  const finished: Visit = {
    ...visit,
    dartsAllowed,
    darts,
    scoreAfter,
    scored: visit.scoreBefore - scoreAfter,
    bust: outcome.kind === "bust" ? outcome.reason : null,
    checkout: outcome.kind === "checkout",
  };
  events.push({ type: "visitEnded", leg: leg.index, visit: finished });
  const visits = [...leg.visits, finished];

  if (outcome.kind !== "checkout") {
    const left = shoved(state.config, scores, finished);
    left.forEach((now, i) => {
      const points = now - (scores[i] ?? now);
      const { scored } = finished;
      if (points > 0) events.push({ type: "shoved", leg: leg.index, player: i, points, scored });
    });
    const nextPlayer = nextThrower(state.config, left, visits);
    const next: Leg = {
      ...leg,
      scores: left,
      visits,
      current: openVisit(state.config, nextPlayer, scoreOf({ scores: left }, nextPlayer)),
    };
    events.push(visitStartedEvent(next));
    return { state: withLeg(state, next), events };
  }

  const wonLeg: Leg = { ...leg, scores, visits, current: null, winner: player };
  const legsWon = state.legsWon.map((n, i) => (i === player ? n + 1 : n));
  const result: LegResult = {
    leg: leg.index,
    winner: player,
    starter: leg.starter,
    darts: visits.filter((v) => v.player === player).reduce((n, v) => n + v.darts.length, 0),
    visits,
    legsWon,
  };
  events.push({ type: "legWon", result });
  const afterLeg: MatchState = { ...withLeg(state, wonLeg), legsWon };

  const target = legsToWin(state.config.format);
  if ((legsWon[player] ?? 0) >= target) {
    events.push({ type: "matchWon", winner: player, legsWon });
    return { state: { ...afterLeg, winner: player }, events };
  }
  return startLeg(afterLeg, leg.index + 1, events);
}

/** What everyone has left after `visit`: a visit big enough shoves the others back up. */
function shoved(
  config: MatchConfig,
  scores: readonly number[],
  { player, scored }: Visit,
): readonly number[] {
  const { shoveFrom, shoveBy = 0 } = config;
  if (shoveFrom === undefined || scored < shoveFrom) return scores;
  return scores.map((left, i) =>
    i === player ? left : Math.min(left + shoveBy, startScoreOf(config, i)),
  );
}

/** Who throws after the last of `visits`, with `scores` left. */
function nextThrower(
  { players, stayFrom, trailingVisits }: MatchConfig,
  scores: readonly number[],
  visits: readonly Visit[],
): number {
  const last = visits.at(-1);
  if (last === undefined) throw new Error("nobody has thrown yet");
  const { player, scored } = last;
  if (stayFrom !== undefined && scored >= stayFrom) return player;
  const inTurn = (player + 1) % players;
  if (trailingVisits === undefined) return inTurn;
  const most = Math.max(...scores);
  const behind = scores.flatMap((left, i) => (left === most ? [i] : []));
  const [only] = behind;
  if (only === undefined || behind.length > 1) return inTurn;
  // They have thrown as often as they may once their last so many visits are all theirs.
  const latest = visits.slice(-trailingVisits);
  const done = latest.length === trailingVisits && latest.every((v) => v.player === only);
  return done ? inTurn : only;
}

function startLeg(state: MatchState, index: number, events: MatchEvent[]): MatchStep {
  const { config } = state;
  const starter = (config.firstStarter + index) % config.players;
  const scores = Array.from({ length: config.players }, (_, p) => startScoreOf(config, p));
  const leg: Leg = {
    index,
    starter,
    scores,
    visits: [],
    current: openVisit(config, starter, scoreOf({ scores }, starter)),
    winner: null,
  };
  return {
    state: { ...state, legs: [...state.legs, leg] },
    events: [
      ...events,
      { type: "legStarted", leg: index, starter, startScore: config.startScore },
      visitStartedEvent(leg),
    ],
  };
}

/** The score `player` starts each leg on. */
export function startScoreOf(
  config: Pick<MatchConfig, "startScore" | "headStart">,
  player: number,
): number {
  return config.startScore - (config.headStart?.[player] ?? 0);
}

/** The darts `player` has for a visit, before any that are added to it. */
export function visitDartsOf(
  config: Pick<MatchConfig, "dartsPerVisit" | "visitDarts">,
  player: number,
): number {
  return config.visitDarts?.[player] ?? config.dartsPerVisit;
}

function openVisit(config: MatchConfig, player: number, score: number): OpenVisit {
  return {
    player,
    scoreBefore: score,
    dartsAllowed: visitDartsOf(config, player),
    darts: [],
  };
}

function visitStartedEvent(leg: Leg): MatchEvent {
  const visit = leg.current;
  if (visit === null) throw new Error(`leg ${leg.index} has no visit in play`);
  return {
    type: "visitStarted",
    leg: leg.index,
    player: visit.player,
    score: visit.scoreBefore,
    dartsAllowed: visit.dartsAllowed,
  };
}

function withLeg(state: MatchState, leg: Leg): MatchState {
  return { ...state, legs: state.legs.map((l) => (l.index === leg.index ? leg : l)) };
}

function scoreOf(leg: Pick<Leg, "scores">, player: number): number {
  const score = leg.scores[player];
  if (score === undefined) throw new RangeError(`no player ${player}`);
  return score;
}

function assertConfig(c: MatchConfig): void {
  assertWhole(c.startScore, 2, "start score");
  assertWhole(c.dartsPerVisit, 1, "darts per visit");
  assertWhole(c.players, 1, "players");
  const kind: unknown = c.format.kind;
  if (kind !== "firstTo" && kind !== "bestOf") {
    throw new RangeError(`unknown match format: ${String(kind)}`);
  }
  assertWhole(c.format.legs, 1, `legs (${c.format.kind})`);
  if (c.format.kind === "bestOf" && c.format.legs % 2 === 0) {
    throw new RangeError(`best of needs an odd number of legs: ${c.format.legs}`);
  }
  assertWhole(c.firstStarter, 0, "first starter");
  if (c.firstStarter >= c.players) {
    throw new RangeError(`first starter must be a player from 0 to ${c.players - 1}`);
  }
  if ((c.headStart?.length ?? 0) > c.players) {
    throw new RangeError(`there are head starts for more than the ${c.players} players`);
  }
  c.headStart?.forEach((points, player) => {
    assertHeadStart(points, c.startScore, `player ${player}'s head start`);
  });
  if ((c.visitDarts?.length ?? 0) > c.players) {
    throw new RangeError(`there are visits for more than the ${c.players} players`);
  }
  c.visitDarts?.forEach((darts, player) => {
    assertWhole(darts, 1, `player ${player}'s darts per visit`);
  });
  assertTurnRules(c);
}

function assertWhole(value: number, min: number, what: string): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`${what} must be a whole number of at least ${min}: ${value}`);
  }
}
