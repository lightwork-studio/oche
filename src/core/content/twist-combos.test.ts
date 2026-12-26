import { describe, expect, it } from "vitest";
import { checkoutSolver, findCheckout } from "../ai/checkout";
import { chooseAim, opponentScatter } from "../ai/opponent";
import { type BoardGeometry, createBoardGeometry, NO_MODIFIERS } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import type { DartInfo, Effect } from "../effects/effect";
import { createPipeline, type EffectPipeline } from "../effects/pipeline";
import { currentLeg, type Dart, reduce, startMatch } from "../match/match";
import { calmConditions } from "../play/conditions";
import {
  DEFAULT_OPPONENT,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayState,
  restorePlay,
  snapshotPlay,
  startPlay,
  stepPlay,
  summarizePlay,
  throwParamsOf,
} from "../play/play";
import { createRng } from "../rng";
import { autoplayInput } from "../run/autoplay";
import type { Reward } from "../run/economy";
import { chooseOpponent, legConfig, legEffects, type RunState, startRun } from "../run/run";
import { type RunSession, resumeRunSession } from "../run/session";
import { ownedEffects } from "../run/shop";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { GAME_CONTENT } from "./game";
import { LEAGUE_FINAL_HAZARDS, MAX_HAZARD_LEVEL, opponentAt, PLACEHOLDER_LADDER } from "./ladder";
import { maxLevel } from "./schema";
import { PLAIN_GEAR } from "./styles";
import { UPGRADE_CONTENT } from "./upgrades";

/**
 * The rule twists with the upgrades and hazards of the same leg: what each makes of a number the
 * other touches too, and that no mix of them makes a leg impossible.
 */

const LADDER = PLACEHOLDER_LADDER;
const TWISTS = GAME_CONTENT.ofKind("twist").map((d) => d.id);
const HAZARDS = GAME_CONTENT.ofKind("hazard").map((d) => d.id);
/** How far the venues that deal a hazard let it build up, at most. */
const deepest = (id: string): number =>
  Math.max(
    ...[...LADDER.venues.map((v) => v.hazards), LEAGUE_FINAL_HAZARDS].map((h) =>
      h?.pool.includes(id) ? h.maxLevel : 0,
    ),
  );
const UPGRADES = UPGRADE_CONTENT.map((d) => d.id);
const STEP = 1000 / 60;

/** The effects of a player who owns `ids`, each at its top level, set bonuses included. */
function topped(ids: readonly string[]): Effect[] {
  const levels = Object.fromEntries(
    ids.map((id) => [id, maxLevel(GAME_CONTENT.get(id))] as const).filter(([, l]) => l > 1),
  );
  return ownedEffects({ upgrades: ids, levels }, GAME_CONTENT);
}

/** Each of `ids` once, at its first level, without set bonuses. */
const mix = (...ids: string[]): EffectPipeline =>
  createPipeline(ids.map((id) => GAME_CONTENT.createEffect(id)));

/**
 * The deepest a hazard goes at a cap of `cap`: its slot after more visits than any leg takes, and
 * `more`, for the hazards that change from one visit to the next.
 */
function builtUp(id: string, cap: number, more = 0): { effect: Effect; state: never } {
  const effect = GAME_CONTENT.createEffect(id, id, { cap });
  let state = effect.initialState;
  for (let i = 0; i < cap * 20 + more; i++) {
    const visit = { player: 0, darts: [] } as never;
    state = effect.onVisitEnd?.(visit, { state, rng: createRng("deep"), owner: 0 }) ?? state;
  }
  return { effect, state: state as never };
}

const own = (remaining = 501, index = 0): DartInfo => ({
  player: 0,
  own: true,
  leg: 0,
  index,
  dartsAllowed: 3,
  remaining,
});

const boardOf = (pipeline: EffectPipeline, player = true): BoardGeometry =>
  createBoardGeometry(pipeline.board(NO_MODIFIERS, pipeline.initialStates(), player));
const widthOf = (ring: { inner: number; outer: number }): number => ring.outer - ring.inner;

/** The scores up to 701 that the player can't finish from, however many darts it takes. */
function deadEnds(pipeline: EffectPipeline): number[] {
  const states = pipeline.initialStates();
  const hits = checkoutSolver(boardOf(pipeline)).targets.map((t) => t.hit);
  // The scoring only changes at `scoreSteps`, so the beds are scored once between two of them.
  const steps = [...pipeline.scoreSteps].sort((a, b) => a - b);
  const scoredAt = [...steps, 701].map((left) =>
    hits.map((hit) => pipeline.score(hit, states, own(left))),
  );
  const open = new Set<number>();
  const dead: number[] = [];
  for (let left = 2; left <= 701; left++) {
    const below = steps.filter((s) => s < left).length;
    const ok = (scoredAt[below] ?? []).some(({ hit, canFinish }) => {
      const after = left - hit.score;
      return hit.score > 0 && (after === 0 ? canFinish : open.has(after));
    });
    if (ok) open.add(left);
    else dead.push(left);
  }
  return dead;
}

function randomSets(count: number, seed: string): string[][] {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => {
    const pool = [...UPGRADES];
    return Array.from(
      { length: PLAIN_GEAR.slots },
      () => pool.splice(rng.int(0, pool.length - 1), 1)[0] ?? "",
    );
  });
}

/** A run on its fourth leg, playing `twist`, with `upgrades` and `hazards`. */
function runWith(
  twist: string,
  { upgrades = [], hazards = [], seed = "twist" }: Partial<RunState> = {},
): RunState {
  const start = startRun(seed, LADDER);
  const won = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null };
  const card = (opponent: string, id: string) => ({
    opponent,
    average: 60,
    checkoutRate: 0.26,
    quirk: null,
    twist: { id, numbers: id === "bounty-segment" ? { segment: 20 } : {} },
    gold: 10,
  });
  return {
    ...start,
    leg: 3,
    results: [0, 1, 2].map((leg) => ({ leg, ...won })),
    upgrades,
    hazards,
    deal: null,
    foe: null,
    choice: {
      riskier: card("net-mender", twist),
      safer: card("deckhand", twist === "happy-hour" ? "quiet-night" : "happy-hour"),
      picked: "riskier",
    },
  };
}

function sessionWith(twist: string, change: Partial<RunState> = {}): RunSession {
  return resumeRunSession({ run: runWith(twist, change), leg: null }, { ladder: LADDER });
}

describe("no twist makes a leg impossible", () => {
  it.each(TWISTS)("%s leaves every score as finishable as the upgrades do", (twist) => {
    const scoring = UPGRADE_CONTENT.filter((d) =>
      [
        "segment-value",
        "treble-trade",
        "ring-score",
        "early-score",
        "ring-finish",
        "low-finish",
      ].includes(d.effect.type),
    ).map((d) => [d.id]);
    for (const set of [[], ...scoring, ...randomSets(40, `finish-${twist}`)]) {
      const effects = topped(set);
      const without = deadEnds(createPipeline(effects));
      const dead = deadEnds(createPipeline([...effects, GAME_CONTENT.createEffect(twist)]));
      expect(without, set.join(" + ")).toEqual([]);
      expect(dead, set.join(" + ")).toEqual([]);
    }
  });

  it.each(TWISTS)("%s leaves a board, a hand and a clock to play with, with every hazard", (id) => {
    for (const set of [[], ["needle-point"], ...randomSets(20, `room-${id}`)]) {
      for (const [hazard, cap, more] of HAZARDS.flatMap((h) => [
        [h, MAX_HAZARD_LEVEL, 0] as const,
        [h, deepest(h), 1] as const,
      ])) {
        // A quiet night keeps the hazards away, so its board has none of theirs.
        const deep = builtUp(hazard, id === "quiet-night" ? 0 : cap, more);
        const twist = GAME_CONTENT.createEffect(id);
        const pipeline = createPipeline([...topped(set), deep.effect, twist]);
        const states = pipeline.initialStates({ [hazard]: deep.state });
        const what = `${id}, ${hazard} at ${cap}, ${set.join(" + ")}`;
        const { rings } = createBoardGeometry(pipeline.board(NO_MODIFIERS, states));
        // A dart's tip is about two millimetres. The bull is the hazards' own to shrink. The ice
        // could take the rings further at a cap no venue has, and still leaves them wider than a tip.
        const beyond = hazard === "iced-rings" && cap > deepest(hazard);
        expect(widthOf(rings.double), what).toBeGreaterThan(beyond ? 4 : 5);
        expect(widthOf(rings.treble), what).toBeGreaterThan(beyond ? 3 : 4);
        const alone = createPipeline([deep.effect]);
        const base = calmConditions(15_000);
        const { visitTimeMs } = pipeline.conditions(base, states);
        const hazardOnly = alone.conditions(base, { [hazard]: deep.state }).visitTimeMs;
        expect(visitTimeMs, what).toBeGreaterThanOrEqual(Math.min(hazardOnly, 9000));
        const hand = pipeline.throwParams(DEFAULT_THROW_PARAMS, states, own(), () => false, 100);
        const { amplitudeMm, frequencyHz } = hand.sway;
        if (hazard === "jukebox") {
          // It swings the hand wider only as it slows it down, so the reticle never crosses a bed
          // much faster than the quick record makes it.
          const pace =
            DEFAULT_THROW_PARAMS.sway.amplitudeMm * DEFAULT_THROW_PARAMS.sway.frequencyHz;
          expect(amplitudeMm * frequencyHz, what).toBeLessThanOrEqual(
            pace * 1.4 * (1 + cap * (GAME_CONTENT.get("jukebox").effect.numbers.quick ?? 0)),
          );
        } else {
          expect(amplitudeMm, what).toBeLessThanOrEqual(36 * 1.4 + 1e-9);
        }
      }
    }
  });

  it("starts both players on a score they can finish", () => {
    for (const id of TWISTS) {
      const run = runWith(id);
      const { pipeline, hazards } = legEffects(run, LADDER, createPipeline([]), GAME_CONTENT);
      const config = legConfig(
        3,
        { opponent: opponentAt("net-mender", { average: 60, checkoutRate: 0.26 }) },
        pipeline,
        hazards,
      );
      const { scores } = currentLeg(startMatch(config.match).state);
      expect(scores, id).toHaveLength(2);
      for (const score of scores) expect(score, id).toBeGreaterThanOrEqual(301);
    }
    // Whatever numbers a balance pass gives it, a head start never takes the rival under 2.
    const far = createPipeline([
      GAME_CONTENT.createEffect("head-start", "head-start", { points: 400 }),
    ]);
    expect(far.match({ startScore: 101, dartsPerVisit: 3 }, {}).rivalHeadStart).toBe(99);
  });

  it.each(TWISTS)(
    "%s: the test player wins legs of it, and every one of them ends",
    (id) => {
      let wins = 0;
      for (let n = 0; n < 12 && wins === 0; n++) {
        const session = sessionWith(id, {
          seed: `winnable-${n}`,
          upgrades: ["needle-point", "wide-lane"],
          hazards: ["shrinking-bull", "sticky-floor"],
        });
        for (let i = 0; i < 60_000 && session.state.phase !== "leg-over"; i++) {
          session.step(autoplayInput(session), STEP);
        }
        expect(session.state.phase).toBe("leg-over");
        if (session.state.match.winner === 0) wins++;
      }
      expect(wins).toBe(1);
    },
    60_000,
  );

  it("says so on the card when the finish is harder to hit", () => {
    const plain = widthOf(createBoardGeometry().rings.double);
    const harder = TWISTS.filter((id) => widthOf(boardOf(mix(id)).rings.double) < plain);
    expect(harder).toEqual(["quiet-night"]);
    for (const id of harder) {
      expect(GAME_CONTENT.get(id).description).toMatch(/the finish is harder to hit/);
    }
  });
});

describe("Closing Time with what else touches the clock", () => {
  const time = (pipeline: EffectPipeline, states = pipeline.initialStates()): number =>
    pipeline.conditions(calmConditions(DEFAULT_PLAY_TIMING.visitTimeMs), states).visitTimeMs;

  it("leaves the Gold Watch its five seconds, on top of the nine", () => {
    expect(time(mix())).toBe(15_000);
    expect(time(mix("closing-time"))).toBe(9_000);
    expect(time(mix("closing-time", "gold-watch"))).toBe(14_000);
    expect(time(mix("gold-watch", "closing-time"))).toBe(14_000);
  });

  it("shows the time the player really has, on the card and in the HUD", () => {
    const details = (upgrades: string[], hazards: string[] = []) => {
      const session = sessionWith("closing-time", { upgrades, hazards });
      const card = session.run.choice?.riskier;
      if (card === undefined) throw new Error("the leg has no cards");
      return [session.twistOf(card).detail, session.twist?.detail];
    };
    expect(details([])).toEqual(Array(2).fill("9 seconds a visit"));
    expect(details(["gold-watch"])).toEqual(Array(2).fill("14 seconds a visit"));
    // The rest of the line's twists don't depend on the clock.
    const other = sessionWith("long-night", { upgrades: ["gold-watch"] });
    expect(other.twist?.detail).toBe("701 to start");
  });

  it("follows Last Call down in the HUD as the leg goes on", () => {
    // Last Call cuts the full fifteen seconds: to 12 and 9.6, then below the nine at its cap.
    const session = sessionWith("closing-time", { hazards: ["last-call"], seed: "clock-8" });
    const seen = new Set<string>();
    for (let i = 0; i < 60_000 && session.state.phase !== "leg-over"; i++) {
      session.step(autoplayInput(session), STEP);
      const { timer } = summarizePlay(session.state, session.config);
      const detail = session.twist?.detail ?? "";
      if (timer !== null) {
        const shown = Math.round(timer.totalMs / 100) / 10;
        expect(detail).toBe(`${shown} seconds a visit`);
      }
      seen.add(detail);
    }
    expect([...seen]).toEqual(["9 seconds a visit", "7.7 seconds a visit"]);
  });

  it("never makes last call worse than last call is alone", () => {
    for (let cap = 0; cap <= MAX_HAZARD_LEVEL; cap++) {
      const deep = builtUp("last-call", cap);
      const alone = createPipeline([deep.effect]);
      const both = createPipeline([deep.effect, GAME_CONTENT.createEffect("closing-time")]);
      const states = { "last-call": deep.state };
      expect(time(both, both.initialStates(states)), `cap ${cap}`).toBeCloseTo(
        Math.min(9_000, time(alone, alone.initialStates(states))),
        6,
      );
    }
  });
});

describe("Quiet Night with what else touches the board", () => {
  it("narrows the trebles and doubles for both, and the player's upgrades still widen theirs", () => {
    const plain = createBoardGeometry().rings;
    const quiet = boardOf(mix("quiet-night"));
    expect(widthOf(quiet.rings.treble)).toBeCloseTo(widthOf(plain.treble) * 0.75, 9);
    expect(widthOf(quiet.rings.double)).toBeCloseTo(widthOf(plain.double) * 0.75, 9);
    expect(quiet.rings.bull).toEqual(plain.bull);
    expect(quiet.rings.outerBull).toEqual(plain.outerBull);
    const upgraded = mix("quiet-night", "fat-wire", "wide-lane");
    const mine = boardOf(upgraded).rings;
    expect(widthOf(mine.treble)).toBeCloseTo(widthOf(plain.treble) * 0.75 * 1.2, 9);
    expect(widthOf(mine.double)).toBeCloseTo(widthOf(plain.double) * 0.75 * 1.3, 9);
    const theirs = boardOf(upgraded, false).rings;
    expect(widthOf(theirs.treble)).toBeCloseTo(widthOf(plain.treble) * 0.75, 9);
    expect(widthOf(theirs.double)).toBeCloseTo(widthOf(plain.double) * 0.75, 9);
    // The Needle Point narrows the trebles further, and still scores them higher.
    const needle = mix("quiet-night", "needle-point");
    expect(widthOf(boardOf(needle).rings.treble)).toBeCloseTo(
      widthOf(plain.treble) * 0.75 * 0.75,
      9,
    );
    const t20: Hit = { ring: "treble", segment: 20, score: 60 };
    expect(needle.score(t20, needle.initialStates(), own()).hit.score).toBe(90);
  });

  it("keeps the leg's hazards away, and only from that card's leg", () => {
    const run = runWith("quiet-night", { hazards: ["spinning-board", "sticky-floor"] });
    const session = resumeRunSession({ run, leg: null }, { ladder: LADDER });
    expect(session.config.hazards).toEqual([]);
    expect(Object.keys(session.state.effects)).toEqual(["quiet-night"]);
    for (let i = 0; i < 60_000 && session.state.phase !== "leg-over"; i++) {
      session.step(autoplayInput(session), STEP);
      expect(session.state.spinDeg).toBe(0);
    }
    // The other card's leg has them.
    const other = chooseOpponent(
      { ...run, choice: run.choice && { ...run.choice, picked: null } },
      "safer",
    );
    const happy = resumeRunSession({ run: other, leg: null }, { ladder: LADDER });
    expect(happy.config.hazards?.map((h) => h.id)).toEqual(["spinning-board", "sticky-floor"]);
  });
});

describe("Any Way Home with what else touches the finish", () => {
  const BEDS = checkoutSolver(createBoardGeometry()).targets.map((t) => t.hit);
  const finishers = (pipeline: EffectPipeline, mine = true): string[] => {
    const states = pipeline.initialStates();
    const rings = BEDS.filter(
      (hit) => pipeline.score(hit, states, { ...own(hit.score), own: mine }).canFinish,
    ).map((hit) => hit.ring);
    return [...new Set(rings)].sort();
  };
  const ALL = ["bull", "double", "outer-bull", "single", "treble"];

  it("lets every ring finish for both players, whatever finish upgrades the player has", () => {
    expect(finishers(mix())).toEqual(["bull", "double"]);
    for (const pipeline of [
      mix("any-way-home"),
      mix("any-way-home", "wild-double"),
      mix("any-way-home", "house-rules"),
      mix("any-way-home", "wild-double", "house-rules"),
    ]) {
      expect(finishers(pipeline)).toEqual(ALL);
      // The rival's too: it is the house's rule, and the upgrades are the player's.
      expect(finishers(pipeline, false)).toEqual(ALL);
    }
    expect(finishers(mix("wild-double"), false)).toEqual(["bull", "double"]);
  });

  it("is in the checkout route, which ends on a single where that is the big bed", () => {
    const board = createBoardGeometry();
    const pipeline = mix("any-way-home");
    const scorer = pipeline.scorer(pipeline.initialStates(), own(20));
    const labels = (left: number, darts = 3) =>
      findCheckout(left, darts, board, scorer)?.darts.map((d) => d.label);
    expect(labels(20)).toEqual(["S20"]);
    expect(labels(19)).toEqual(["S19"]);
    expect(labels(3)).toEqual(["S3"]);
    expect(labels(60, 1)).toEqual(["T20"]);
    // 40 has no single: a double as ever. 180 goes out in three, and nothing above it does.
    expect(labels(40)).toEqual(["D20"]);
    expect(labels(180)).toEqual(["T20", "T20", "T20"]);
    expect(labels(181)).toBeUndefined();
    // Without it 20 is a double 10, and 180 no finish at all.
    expect(findCheckout(20, 3, board)?.darts.map((d) => d.label)).toEqual(["D10"]);
    expect(findCheckout(180, 3, board)).toBeNull();
  });

  /** A leg between the player and the AI from `left`, under the game's effects `ids`. */
  const legFrom = (left: number, ids: readonly string[]): PlayConfig => ({
    board: NO_MODIFIERS,
    throw: {
      ...DEFAULT_THROW_PARAMS,
      sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 },
      scatterMm: 0,
    },
    effects: mix(...ids),
    seats: [HUMAN_SEAT, DEFAULT_OPPONENT],
    match: { startScore: left },
    ...DEFAULT_PLAY_TIMING,
  });
  /** The leg after the player's darts in these beds, thrown with a still hand. */
  const thrown = (config: PlayConfig, ...beds: string[]): PlayState => {
    const rng = createRng("leave-one");
    let state = startPlay(config, rng);
    for (const bed of beds) {
      const aim = checkoutSolver(createBoardGeometry()).targets.find((t) => t.label === bed)?.aim;
      if (aim === undefined) throw new Error(`no bed ${bed}`);
      state = stepPlay(state, config, { aim, breathe: false, throw: true }, STEP, rng).state;
      for (let t = 0; t < config.flightMs + STEP; t += STEP) {
        const idle = { aim: null, breathe: false, throw: false };
        state = stepPlay(state, config, idle, STEP, rng).state;
      }
    }
    return state;
  };
  const scoreOf = (state: PlayState): number | undefined => currentLeg(state.match).scores[0];

  it("lets the player leave 1 and finish it on the single 1, with the hint for it", () => {
    const config = legFrom(21, ["any-way-home"]);
    const left = thrown(config, "S20");
    expect(scoreOf(left)).toBe(1);
    expect(left.phase).toBe("aiming");
    expect(summarizePlay(left, config).checkout?.map((d) => d.label)).toEqual(["S1"]);
    expect(thrown(config, "S20", "S1").match.winner).toBe(0);
    // Anything more than the 1 busts, back to the visit's start.
    expect(scoreOf(thrown(config, "S20", "S5"))).toBe(21);
    // A usual leg busts on 1, unless the player's own upgrade lets a single finish too.
    for (const ids of [[], ["house-rules"]]) {
      const usual = thrown(legFrom(21, ids), "S20");
      expect([scoreOf(usual), usual.phase], ids.join()).toEqual([21, "visit-over"]);
    }
    const wild = legFrom(21, ["wild-double"]);
    expect(scoreOf(thrown(wild, "S20"))).toBe(1);
    expect(thrown(wild, "S20", "S1").match.winner).toBe(0);
  });

  it("still busts on 1 for a player whose single 1 doesn't score 1, but not for the rival", () => {
    // No upgrade makes a single score nothing. One that did would leave nothing to take the 1 off.
    const pipeline = createPipeline([
      GAME_CONTENT.createEffect("any-way-home"),
      GAME_CONTENT.createEffect("cannonballs", "no-singles", { single: 0, outerBull: 1, bull: 1 }),
    ]);
    const states = pipeline.initialStates();
    const board = createBoardGeometry();
    const mine = pipeline.scorer(states, own(1));
    const theirs = pipeline.scorer(states, { ...own(1), own: false, player: 1 });
    expect(checkoutSolver(board, mine).finishesOne).toBe(false);
    expect(checkoutSolver(board, theirs).finishesOne).toBe(true);
    const d10 = pipeline.score({ ring: "double", segment: 10, score: 20 }, states, own(21)).hit;
    const config = { ...legFrom(d10.score + 1, []), effects: pipeline };
    const bust = thrown(config, "D10");
    expect([scoreOf(bust), bust.phase]).toEqual([d10.score + 1, "visit-over"]);
  });

  it("lets the rival leave 1, and take it off", () => {
    const pipeline = mix("any-way-home");
    const scorer = pipeline.scorer(pipeline.initialStates(), { ...own(1), own: false, player: 1 });
    const board = createBoardGeometry();
    const scatter = opponentScatter({ average: 60, checkoutRate: 0.3 });
    const aim = chooseAim(1, 1, board, scatter, scorer);
    expect([aim.mode, aim.target.label]).toEqual(["checkout", "S1"]);
    // Under the usual rules there is nothing to finish 1 with.
    expect(chooseAim(1, 1, board, scatter).mode).not.toBe("checkout");
  });

  it("gives a Spare Flight's dart to a visit that leaves 1", () => {
    const ids = ["any-way-home", "spare-flight"];
    const left = thrown(legFrom(61, ids), "S20", "S20", "S20");
    expect([scoreOf(left), left.phase]).toEqual([1, "aiming"]);
    expect(currentLeg(left.match).current?.dartsAllowed).toBe(4);
    const usual = thrown(legFrom(61, ["spare-flight"]), "S20", "S20", "S20");
    expect([scoreOf(usual), usual.phase]).toEqual([61, "visit-over"]);
  });

  it("brings a leg with 1 left back from a save, and refuses one that nobody could finish", () => {
    const config = legFrom(21, ["any-way-home"]);
    const saved = JSON.parse(JSON.stringify(snapshotPlay(thrown(config, "S20"))));
    expect(saved.actions.at(-1).rules).toEqual({ canLeaveOne: true });
    expect(scoreOf(restorePlay(config, saved))).toBe(1);
    // The same darts in a leg whose 1 can't be finished: it would never end.
    const plain = legFrom(21, []);
    const { effects, inForce } = snapshotPlay(startPlay(plain, createRng("plain")));
    expect(() => restorePlay(plain, { ...saved, effects, inForce })).toThrow(
      /player 0 has 1 left, which no bed of theirs finishes/,
    );
  });

  it("steadies Ice in the Veins on every score one dart can finish now", () => {
    const steady = (ids: string[], left: number): boolean => {
      const config: PlayConfig = {
        board: NO_MODIFIERS,
        throw: DEFAULT_THROW_PARAMS,
        effects: mix(...ids),
        seats: [HUMAN_SEAT],
        match: { startScore: left },
        ...DEFAULT_PLAY_TIMING,
      };
      const state = startPlay(config, createRng("ice"));
      return throwParamsOf(state, config).sway.amplitudeMm < DEFAULT_THROW_PARAMS.sway.amplitudeMm;
    };
    // 19 is a single 19 here, and no finish at all in a usual leg.
    expect(steady(["ice-in-the-veins", "any-way-home"], 19)).toBe(true);
    expect(steady(["ice-in-the-veins"], 19)).toBe(false);
    expect(steady(["ice-in-the-veins", "any-way-home"], 501)).toBe(false);
    expect(steady(["any-way-home"], 19)).toBe(false);
  });
});

describe("Rowdy House with what else touches the hand and the pay", () => {
  const hand = (pipeline: EffectPipeline, crowd: number): number =>
    pipeline.throwParams(DEFAULT_THROW_PARAMS, pipeline.initialStates(), own(), () => false, crowd)
      .sway.amplitudeMm / DEFAULT_THROW_PARAMS.sway.amplitudeMm;
  const gold = (pipeline: EffectPipeline, crowd: number, kind: Reward["kind"] = "dart"): number => {
    const hit: Hit = { ring: "treble", segment: 20, score: 60 };
    const dart = { hit, outcome: "scored", scoreBefore: 501, scoreAfter: 441 } as unknown as Dart;
    return pipeline.reward({ kind, gold: 4, score: 60 }, pipeline.initialStates(), {
      dart,
      visit: null,
      economy: { gold: 0, score: 0, crowd, streak: 0 },
    }).gold;
  };

  it("shakes the hand and pays the darts by how loud the crowd is", () => {
    const rowdy = mix("rowdy-house");
    expect([0, 50, 100].map((c) => hand(rowdy, c))).toEqual([
      1,
      expect.closeTo(1.2, 9),
      expect.closeTo(1.4, 9),
    ]);
    expect([0, 50, 100].map((c) => gold(rowdy, c))).toEqual([4, 6, 8]);
    // The bonuses follow the crowd already.
    expect(gold(rowdy, 100, "maximum")).toBe(4);
    expect(gold(rowdy, 100, "checkout")).toBe(4);
  });

  it("multiplies with the sway upgrades, and pays the gold upgrades' share too", () => {
    expect(hand(mix("rowdy-house", "chalked-fingers"), 100)).toBeCloseTo(1.4 * 0.8, 9);
    // The Crowd Pleaser adds its 2 from a crowd of 60 first, then the house doubles the lot.
    expect(gold(mix("rowdy-house", "crowd-pleaser"), 50)).toBe(6);
    expect(gold(mix("rowdy-house", "crowd-pleaser"), 100)).toBe((4 + 2) * 2);
    expect(gold(mix("rowdy-house", "golden-arrows"), 100)).toBe(4 * 2 * 2);
  });

  it("reaches the hand in play as the crowd rises", () => {
    const session = sessionWith("rowdy-house");
    for (let i = 0; i < 60_000 && session.state.turn !== 0; i++) {
      session.step(autoplayInput(session), STEP);
    }
    const at = (crowd: number) =>
      throwParamsOf(
        { ...session.state, economy: { ...session.state.economy, crowd } },
        session.config,
      ).sway.amplitudeMm;
    expect(at(100) / at(0)).toBeCloseTo(1.4, 9);
  });
});

describe("Winner Stays On with what else touches the visit", () => {
  const leg = (ids: string[], codes: readonly Hit[]): number => {
    const session = sessionWith("stay-on", { upgrades: ids });
    const { match } = session.config;
    let state = startMatch({ ...match, firstStarter: 0 }).state;
    const pipeline = session.config.effects;
    if (pipeline === undefined) throw new Error("the leg has no effects");
    let states = pipeline.initialStates();
    const env = { rng: createRng("stay"), owner: 0 };
    for (const hit of codes) {
      const { current, scores } = currentLeg(state);
      if (current === null || current.player !== 0) break;
      const dart = {
        ...own(scores[0], current.darts.length),
        dartsAllowed: current.dartsAllowed,
      };
      const { sources, ...rules } = pipeline.score(hit, states, dart);
      const step = reduce(state, { type: "throw", hit: rules.hit, rules });
      states = pipeline.afterDart(step.events, states, dart, env, sources);
      state = step.state;
    }
    return currentLeg(state).current?.player ?? -1;
  };
  const T20: Hit = { ring: "treble", segment: 20, score: 60 };
  const S20: Hit = { ring: "single", segment: 20, score: 20 };
  const S10: Hit = { ring: "single", segment: 10, score: 10 };

  it("counts the points as the upgrades make them", () => {
    // 90 is short of the 100.
    expect(leg([], [T20, S20, S10])).toBe(1);
    // Brass Barrels: a treble 20 of 72, so the same darts are 102.
    expect(leg(["brass-barrels"], [T20, S20, S10])).toBe(0);
  });

  it("counts a Spare Flight's extra dart in the visit", () => {
    expect(leg([], [T20, S20, S10, S20])).toBe(1);
    // The fourth dart takes the visit from 90 to 110.
    expect(leg(["spare-flight"], [T20, S20, S10, S20])).toBe(0);
  });
});

describe("a twist after its leg", () => {
  it("leaves nothing of a twist in the run once its leg is over", () => {
    for (const id of TWISTS) {
      const session = sessionWith(id, { seed: `after-${id}` });
      for (let i = 0; i < 60_000 && session.state.phase !== "leg-over"; i++) {
        session.step(autoplayInput(session), STEP);
      }
      expect(Object.keys(session.run.effects), id).not.toContain(id);
    }
  }, 60_000);
});
