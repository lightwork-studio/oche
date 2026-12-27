import { describe, expect, it } from "vitest";
import { findCheckoutAcross } from "../ai/checkout";
import { boardTargets } from "../ai/targets";
import { createBoardGeometry, NO_MODIFIERS } from "../board/geometry";
import { type Hit, hitTest } from "../board/hit-test";
import type { DartInfo, LegSoFar } from "../effects/effect";
import { createPipeline, type EffectPipeline, type EffectStates } from "../effects/pipeline";
import {
  currentLeg,
  DEFAULT_MATCH_CONFIG,
  type MatchState,
  reduce,
  startMatch,
  type Visit,
} from "../match/match";
import { checkoutScore } from "../match/plain-score";
import {
  DEFAULT_PLAY_TIMING,
  endsOnDoubles,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayState,
  restorePlay,
  roundsOf,
  routePlan,
  snapshotPlay,
  startPlay,
  stepPlay,
  summarizePlay,
} from "../play/play";
import { readPlaySnapshot } from "../play/snapshot";
import { createRng } from "../rng";
import { earnBase, startBasePay } from "../run/base-pay";
import { type EconomyState, earn, type Reward, startEconomy } from "../run/economy";
import { ownedEffects, upgradeEffects } from "../run/shop";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import { ECONOMY } from "./economy";
import { GAME_CONTENT } from "./game";
import { shutNumbers } from "./quirks";
import { lastDartScore } from "./visit-factories";

/** The upgrades about a whole visit or leg, each dart of it thrown through the match as play counts it. */

const bed = (label: string): Hit => {
  if (label === "BULL") return { ring: "bull", segment: null, score: 50 };
  if (label === "25") return { ring: "outer-bull", segment: null, score: 25 };
  if (label === "-") return { ring: "miss", segment: null, score: 0 };
  const segment = Number(label.slice(1));
  const [ring, times] = ({ S: ["single", 1], D: ["double", 2], T: ["treble", 3] } as const)[
    label[0] as "S" | "D" | "T"
  ];
  return { ring, segment, score: segment * times };
};

interface Played {
  readonly match: MatchState;
  readonly states: EffectStates;
  readonly mine: readonly Visit[];
  /** What each of the player's darts took off. */
  readonly points: readonly number[];
  readonly rewards: readonly Reward[];
  readonly economy: EconomyState;
  readonly basePay: number;
  readonly leg: LegSoFar;
}

/** Throws `mine` for the player, who starts, and `theirs` for the rival, who misses once they run out. */
function throwAll(
  pipeline: EffectPipeline,
  mine: string,
  {
    theirs = "",
    startScore = 501,
    crowd = ECONOMY.crowd.start,
    stayFrom,
  }: { theirs?: string; startScore?: number; crowd?: number; stayFrom?: number } = {},
): Played {
  const own = pipeline.match(DEFAULT_MATCH_CONFIG, {}).ownDarts;
  let match = startMatch({
    startScore,
    firstStarter: 0,
    ...(own === undefined ? {} : { visitDarts: [own] }),
    ...(stayFrom === undefined ? {} : { stayFrom }),
  }).state;
  let states = pipeline.initialStates();
  let economy: EconomyState = { ...startEconomy(ECONOMY), crowd };
  let base = startBasePay(ECONOMY);
  const points: number[] = [];
  const rewards: Reward[] = [];
  const queues = [mine, theirs].map((q) => q.split(" ").filter((l) => l !== ""));
  while ((queues[0]?.length ?? 0) > 0 && match.winner === null) {
    const leg = currentLeg(match);
    const visit = leg.current;
    if (visit === null) throw new Error("no visit in play");
    const { player } = visit;
    const dart: DartInfo = {
      player,
      own: player === 0,
      leg: leg.index,
      index: visit.darts.length,
      dartsAllowed: visit.dartsAllowed,
      remaining: leg.scores[player] ?? 0,
    };
    const scored = pipeline.score(bed(queues[player]?.shift() ?? "-"), states, dart);
    const step = reduce(match, { type: "throw", hit: scored.hit, rules: scored });
    const env = { owner: 0, pipeline, states };
    const earned = earn(economy, ECONOMY, step.events, env);
    base = earnBase(base, ECONOMY, step.events, { ...env, dartsPerVisit: own ?? 3 });
    economy = earned.economy;
    if (player === 0) {
      points.push(dart.remaining - (currentLeg(step.state).scores[0] ?? 0));
      rewards.push(...earned.rewards);
    }
    states = pipeline.afterDart(
      step.events,
      states,
      dart,
      { rng: createRng("visit"), owner: 0 },
      scored.sources,
    );
    match = step.state;
  }
  const { visits, current } = currentLeg(match);
  const of = (player: number) => ({
    visits: visits.filter((v) => v.player === player),
    darts: current?.player === player ? current.darts : [],
  });
  const leg = { ...of(0), rounds: roundsOf(visits, 0), rival: of(1) };
  return {
    ...{ match, states, points, rewards, economy, leg },
    ...{ mine: of(0).visits, basePay: base.gold },
  };
}

/** The first dart of the player's visit. */
const HAND = { player: 0, own: true, leg: 0, index: 0, dartsAllowed: 3 } as const;

const owning = (id: string, level = 1): EffectPipeline =>
  createPipeline(upgradeEffects([id], GAME_CONTENT, level > 1 ? { [id]: level } : {}));
const together = (ids: readonly string[]): EffectPipeline =>
  createPipeline(ownedEffects({ upgrades: ids, levels: {} }, GAME_CONTENT));
const nothing = createPipeline([]);

/** The sway with `pipeline` for the `index`th dart, as a share of the sway without it. */
function sway(pipeline: EffectPipeline, index: number, crowd = 0): number {
  const dart = { player: 0, own: true, leg: 0, index, dartsAllowed: 3, remaining: 501 };
  const params = pipeline.throwParams(DEFAULT_THROW_PARAMS, {}, dart, undefined, crowd);
  return params.sway.amplitudeMm / DEFAULT_THROW_PARAMS.sway.amplitudeMm;
}

/** A leg from `startScore` with only the player, on `pipeline`. */
const alone = (pipeline: EffectPipeline, startScore: number): PlayConfig => ({
  board: NO_MODIFIERS,
  throw: DEFAULT_THROW_PARAMS,
  effects: pipeline,
  seats: [HUMAN_SEAT],
  match: { startScore },
  ...DEFAULT_PLAY_TIMING,
});

/** The same with a hand that hits what it aims at. */
const sure = (pipeline: EffectPipeline, startScore: number): PlayConfig => ({
  ...alone(pipeline, startScore),
  throw: {
    ...DEFAULT_THROW_PARAMS,
    sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 },
    scatterMm: 0,
  },
});

/** Throws `darts` in play from `state`, each at the bed it names, or past the board for a `-`. */
function playOn(config: PlayConfig, state: PlayState, darts: string): PlayState {
  const rng = createRng("darts");
  let now = state;
  const step = (aim: Vec2 | null, throws: boolean, ms: number): void => {
    now = stepPlay(now, config, { aim, breathe: false, throw: throws }, ms, rng).state;
  };
  for (const label of darts.split(" ")) {
    for (let i = 0; now.phase !== "aiming" && i < 100; i++) step(null, false, 100);
    const target = boardTargets(now.geometry).find((t) => t.label === label);
    const aim = label === "-" ? { x: 0, y: 300 } : (target?.aim ?? null);
    if (aim === null) throw new Error(`no bed ${label}`);
    step(aim, true, 0);
    step(aim, false, config.flightMs);
  }
  return now;
}

/** `state` saved as a file has it and read back. */
const saved = (config: PlayConfig, state: PlayState): PlayState =>
  restorePlay(config, readPlaySnapshot(JSON.parse(JSON.stringify(snapshotPlay(state))), "leg"));

/** The checkout hint for the player on `startScore` with `pipeline`, as bed names. */
function hint(pipeline: EffectPipeline, startScore: number): string | null {
  const config = alone(pipeline, startScore);
  const { checkout } = summarizePlay(startPlay(config, createRng("hint")), config);
  return checkout?.map((t) => t.label).join(" ") ?? null;
}

describe("the upgrades that score by what came before", () => {
  it("Last Word scores the last dart of a visit 30% more, down to 170", () => {
    expect(throwAll(owning("last-word"), "S20 S20 S20 T20").points).toEqual([20, 20, 26, 60]);
    expect(throwAll(owning("last-word", 3), "S20 S20 T20").points).toEqual([20, 20, 90]);
    const low = throwAll(owning("last-word"), "S20 S11 S20", { startScore: 201 });
    expect(low.points).toEqual([20, 11, 20]);
  });

  it("Last Word pays again when Spare Flight makes another dart the last", () => {
    const { points } = throwAll(together(["last-word", "spare-flight"]), "S20 S20 S20 S20");
    expect(points).toEqual([20, 20, 26, 26]);
  });

  it("Two of a Kind wants the number again, in any of its beds, and starts afresh each visit", () => {
    const { points } = throwAll(owning("two-of-a-kind"), "S20 T20 T19 T19 T19 25 BULL");
    expect(points).toEqual([20, 72, 57, 57, 68, 25, 50]);
    const bulls = throwAll(owning("two-of-a-kind"), "25 BULL BULL");
    expect(bulls.points).toEqual([25, 60, 60]);
  });

  it("Down the Stairs wants a lower number than the last, and a bull stands above them all", () => {
    expect(throwAll(owning("down-the-stairs"), "T20 T19 T18").points).toEqual([60, 80, 76]);
    expect(throwAll(owning("down-the-stairs"), "T19 T20 T20").points).toEqual([57, 60, 60]);
    expect(throwAll(owning("down-the-stairs"), "25 T20 BULL").points).toEqual([25, 84, 50]);
    // A miss is no number: there is nothing to go down from.
    expect(throwAll(owning("down-the-stairs"), "T20 - T19").points).toEqual([60, 0, 57]);
  });

  it("Through the Middle scores the dart after a bull 60% more", () => {
    const { points } = throwAll(owning("through-the-middle"), "25 T20 T20 BULL BULL S1");
    expect(points).toEqual([25, 96, 60, 50, 80, 2]);
  });

  it("Top Me Up gives the last dart the best score of the visit, if it scores", () => {
    const own = owning("top-me-up");
    expect(throwAll(own, "T20 S1 S5").points).toEqual([60, 1, 60]);
    expect(throwAll(own, "S5 S1 T20").points).toEqual([5, 1, 60]);
    expect(throwAll(own, "T20 S1 -").points).toEqual([60, 1, 0]);
    // What the best dart was counted for, other upgrades included.
    const both = throwAll(together(["top-me-up", "brass-barrels"]), "T20 S1 S5");
    expect(both.points).toEqual([72, 1, 72]);
  });

  it("Answer Back raises the trebles for the one visit after a big one of the rival's", () => {
    const { points } = throwAll(owning("answer-back"), "T20 S20 S20 T20 S20 T19 T20 S20 S20", {
      theirs: "S20 T20 - S20 S20 S20",
    });
    expect(points).toEqual([60, 20, 20, 90, 20, 86, 60, 20, 20]);
  });

  it("Answer Back waits for the player's own visit when the rival stays at the oche", () => {
    // Winner Stays On: from 100 the rival throws again, and scores little the second time.
    const { points } = throwAll(owning("answer-back"), "S20 S20 S20 T20 S1 S1 T20 S1 S1", {
      theirs: "T20 S20 S20 S1 S1 S1 S1 S1 S1",
      stayFrom: 100,
    });
    expect(points).toEqual([20, 20, 20, 90, 1, 1, 60, 1, 1]);
  });

  it("gives a bonus that leaves 2, and none that leaves 1, by the whole points that count", () => {
    const score = (factor: number, remaining: number): number => {
      const effect = lastDartScore.create({
        ...{ id: "last", priority: lastDartScore.priority, scope: "player" },
        numbers: { above: 170, factor },
      });
      const dart = { player: 0, own: true, leg: 0, index: 2, dartsAllowed: 3, remaining };
      return createPipeline([effect]).score(bed("T20"), {}, dart).hit.score;
    };
    expect([203, 202, 201, 200].map((left) => score(10 / 3, left))).toEqual([200, 200, 60, 60]);
    // 200.4 is counted as 200, so it leaves 2 of 202 as well.
    expect(score(3.34, 202)).toBe(200);
    expect(score(3.34, 201)).toBe(60);
  });

  it("counts nothing for a dart whose bust was forgiven", () => {
    // From 50 the treble busts and is forgiven. The single and the double alone make no Shanghai.
    const forgiving = (id: string, darts: string) =>
      throwAll(together([id, "lucky-bounce"]), darts, { startScore: 50 });
    const shanghai = forgiving("shanghai", "T20 S20 D20");
    expect(shanghai.match.winner).toBeNull();
    expect(forgiving("shanghai", "T20 S20").states.shanghai).toEqual(["S20"]);
    expect(forgiving("top-me-up", "T20 S20").states["top-me-up"]).toBe(20);
    expect(forgiving("top-me-up", "T20").states["top-me-up"]).toBe(0);
  });

  it("All on Red makes the bull worth 100 and the outer bull nothing, down to 170", () => {
    const own = owning("all-on-red");
    expect(throwAll(own, "BULL 25 T20").points).toEqual([100, 0, 60]);
    expect(throwAll(own, "BULL 25 25", { startScore: 170 }).points).toEqual([50, 25, 25]);
  });

  it("never busts the player by a bonus: the dart scores what it would without", () => {
    // 100 from the bull, half as much again with Cannonballs at the top, and Last Word on top of that.
    const pipeline = createPipeline(
      upgradeEffects(["all-on-red", "cannonballs", "last-word"], GAME_CONTENT, {
        cannonballs: 3,
        "last-word": 3,
      }),
    );
    const far = throwAll(pipeline, "S1 S1 BULL", { startScore: 501 });
    const near = throwAll(pipeline, "S1 S1 BULL", { startScore: 202 });
    expect(far.points).toEqual([1, 1, 225]);
    // With 200 left, Last Word adds nothing to the 150.
    expect(near.points).toEqual([1, 1, 150]);
    expect(near.mine[0]).toMatchObject({ bust: null, scored: 152 });
  });
});

describe("the upgrades that change the board, the pull and the hand", () => {
  it("Due One widens the treble ring by every visit without a treble, up to a limit", () => {
    const own = owning("due-one");
    const width = (mine: string): number =>
      own.board(NO_MODIFIERS, throwAll(own, mine).states).ringScale.treble;
    expect(width("S20 S20")).toBe(1);
    expect(width("S20 S20 S20")).toBeCloseTo(1.2, 9);
    expect(width("S1 S1 S1 S1 S1 S1 S1 S1 S1")).toBeCloseTo(1.6, 9);
    expect(width("S1 S1 S1 S1 S1 S1 S1 S1 S1 S1 S1 S1")).toBeCloseTo(1.6, 9);
    expect(width("S1 S1 S1 S1 T1 S1")).toBe(1);
  });

  it("Follow Your Nose pulls darts to the treble once the visit has one", () => {
    const own = owning("follow-your-nose");
    const land = (mine: string, y: number): number => {
      const dart = { player: 0, own: true, leg: 0, index: 1, dartsAllowed: 3, remaining: 441 };
      const { states } = throwAll(own, mine);
      const board = createBoardGeometry();
      return own.landing({ x: 0, y }, states, dart, createRng("nose"), board).y;
    };
    expect(land("S20", 109)).toBe(109);
    expect(land("T20", 109)).toBeCloseTo(105.4, 9);
    expect(land("T20", 97)).toBeCloseTo(100.6, 9);
    expect(land("T20", 110.5)).toBe(110.5);
    expect(land("T20 S20 S20", 109)).toBe(109);
  });

  it("Seating Plan puts 19 and 18 beside the 20, on the player's board only", () => {
    const own = owning("seating-plan");
    const { order } = own.board(NO_MODIFIERS, {});
    expect([order[19], order[0], order[1]]).toEqual([19, 20, 18]);
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(own.board(NO_MODIFIERS, {}, false).order).toEqual(NO_MODIFIERS.order);
    // A dart that strays left of the 20 finds the 19.
    const stray = { x: -103 * Math.sin(Math.PI / 10), y: 103 * Math.cos(Math.PI / 10) };
    expect(hitTest(stray, createBoardGeometry(own.board(NO_MODIFIERS, {})))).toEqual(bed("T19"));
  });

  it("Seating Plan keeps them together on a board that shuffles its numbers", () => {
    const shuffle = GAME_CONTENT.createEffect("shuffled-numbers");
    const pipeline = createPipeline([...upgradeEffects(["seating-plan"], GAME_CONTENT), shuffle]);
    for (let turn = 0; turn < 20; turn++) {
      const places = Array.from({ length: 20 }, (_, i) => (i * 7 + turn) % 20);
      const states = { "shuffled-numbers": { visits: 9, level: 3, places } };
      const { order } = pipeline.board(NO_MODIFIERS, states);
      const at = order.indexOf(20);
      expect([order[(at + 19) % 20], order[(at + 1) % 20]]).toEqual([19, 18]);
      expect(new Set(order).size).toBe(20);
    }
  });

  it("Home Crowd steadies the hand with the crowd", () => {
    const own = owning("home-crowd");
    expect([0, 50, 100].map((crowd) => sway(own, 0, crowd))).toEqual([
      1,
      expect.closeTo(0.7, 9),
      expect.closeTo(0.4, 9),
    ]);
  });
});

describe("the upgrades of the visit in a leg with its own rules", () => {
  const leg = (upgrades: readonly string[], rule: string, numbers = {}): EffectPipeline =>
    createPipeline([
      ...upgradeEffects(upgrades, GAME_CONTENT),
      GAME_CONTENT.createEffect(rule, rule, numbers),
    ]);

  it.each([
    // The 20 counts double, only the bull ends the leg, the double 20 ends none, and trebles count single.
    ["hot-potato", { segment: 20 }, "S20 D20 T20"],
    ["dead-centre", {}, "S20 T20 D20"],
    ["shuts-double", { segment: 20 }, "S20 T20 D20"],
    ["topsy-turvy", {}, "T7 S7 D7"],
    // The later bosses' rules: the last dart buries the number, and the treble waits for its single.
    ["quiz-night", {}, "S19 D19 T19"],
    ["tide-table", {}, "T18 D18 S18"],
    ["snowed-under", {}, "S20 D20 T20"],
    ["seconded", { from: 1 }, "S20 T20 D20"],
    ["seconded", { from: 1 }, "T20 D20 S20"],
  ])("a Shanghai wins the leg under %s", (rule, numbers, darts) => {
    for (const startScore of [501, 301, 200]) {
      const { match, mine } = throwAll(leg(["shanghai"], rule, numbers), darts, { startScore });
      expect(match.winner, `${startScore}`).toBe(0);
      expect(mine[0]?.darts.at(-1)?.outright, `${startScore}`).toBe(true);
    }
  });

  it("a treble that Seconded counts as a single is no single for a Shanghai", () => {
    const rule = { from: 1 };
    const pipeline = leg(["shanghai"], "seconded", rule);
    for (const darts of ["D20 T20 T20", "T20 T20 D20", "T20 D20 T20"]) {
      const played = throwAll(pipeline, darts);
      expect(played.match.winner, darts).toBeNull();
      expect(played.points, darts).toEqual(throwAll(leg([], "seconded", rule), darts).points);
    }
  });

  it("there is no Shanghai on a number that lies under the snow", () => {
    const pipeline = leg(["shanghai"], "snowed-under");
    // Once before the visit, so the visit's second dart there buries the 20 before the third.
    const played = throwAll(pipeline, "S20 S1 S5 S20 D20 T20");
    expect(played.match.winner).toBeNull();
    expect(played.points).toEqual([20, 1, 5, 20, 40, 0]);
  });

  it("a Shanghai of four darts wins after the bull that opens the visit", () => {
    const pipeline = leg(["shanghai", "one-for-the-road"], "eye-opener");
    expect(throwAll(pipeline, "25 S19 D19 T19").match.winner).toBe(0);
  });

  it("no bonus makes a bust of a dart that a twist makes worth more", () => {
    const value = ["last-word", "two-of-a-kind", "down-the-stairs", "through-the-middle"];
    for (const id of [...value, "all-on-red", "top-me-up", "answer-back"]) {
      for (const twist of ["eye-opener", "hot-potato"]) {
        const [own, plain] = [leg([id], twist), leg([], twist)];
        for (let startScore = 260; startScore <= 420; startScore++) {
          for (const visit of ["BULL T20 T20", "BULL BULL BULL", "T20 T20 T20", "BULL T20 T19"]) {
            const at = `${id}, ${twist}, ${visit} from ${startScore}`;
            const bust = ({ mine }: Played) => typeof mine[0]?.bust === "string";
            const theirs = bust(throwAll(own, visit, { startScore }));
            if (theirs && !bust(throwAll(plain, visit, { startScore }))) {
              // More off with the darts before is fine. The dart that busts must do so by itself.
              const before = throwAll(own, visit.split(" ").slice(0, 2).join(" "), { startScore });
              const left = currentLeg(before.match).scores[0] ?? 0;
              const dart = { ...HAND, index: 2, remaining: left };
              const last = bed(visit.split(" ")[2] ?? "-");
              const alone = plain.score(last, before.states, dart).hit.score;
              expect(left - alone, at).toBeLessThan(2);
            }
          }
        }
      }
    }
  });
});

describe("the upgrades that finish or lengthen a visit", () => {
  it("Shanghai wins the leg with a single, a double and a treble of one number, in any order", () => {
    for (const visit of ["S20 D20 T20", "T7 S7 D7", "D1 T1 S1"]) {
      const { match, mine } = throwAll(owning("shanghai"), visit);
      expect(match.winner, visit).toBe(0);
      expect(mine).toHaveLength(1);
    }
    for (const visit of ["S20 D20 T19", "S20 S20 T20", "T20 D20 -"]) {
      expect(throwAll(owning("shanghai"), visit).match.winner, visit).toBeNull();
      expect(throwAll(nothing, "S20 D20 T20").match.winner).toBeNull();
    }
    // Not over two visits.
    expect(throwAll(owning("shanghai"), "S1 S20 D20 T20 S1 S1").match.winner).toBeNull();
  });

  it("Shanghai shows the way out for the dart that makes it", () => {
    const own = owning("shanghai");
    const { states } = throwAll(own, "T20 S20");
    const dart = { player: 0, own: true, leg: 0, index: 2, dartsAllowed: 3, remaining: 421 };
    expect(own.score(bed("D20"), states, dart)).toMatchObject({
      hit: { score: 421 },
      canFinish: true,
    });
    expect(own.score(bed("D19"), states, dart).hit.score).toBe(38);
    // On 1 it gives no way out, or a player could be left there.
    expect(own.score(bed("D20"), states, { ...dart, remaining: 1 }).hit.score).toBe(40);
  });

  it("Shanghai pays as a 170 checkout and no more, wherever it comes from", () => {
    const far = throwAll(owning("shanghai"), "T20 S20 D20");
    const kinds = far.rewards.map((r) => r.kind);
    expect(kinds).toEqual(["dart", "dart", "dart", "checkout"]);
    const crowded = 1 + (ECONOMY.crowd.start + 6 + 1 + 5) / 100;
    expect(far.rewards.at(-1)?.gold).toBe(Math.round(44 * crowded));
    expect(far.basePay).toBe(far.economy.gold);
  });

  it.each([
    ["S20 D20 T20", 180],
    ["S20 D20 T20", 171],
    ["S19 D19 T19", 171],
    ["T20 S20 D20", 175],
    ["S20 D20 T20", 150],
  ])("Shanghai with %s from %i is one, and no 180", (darts, startScore) => {
    const { match, mine, rewards } = throwAll(owning("shanghai"), darts, { startScore });
    expect(match.winner).toBe(0);
    expect(mine[0]?.darts.at(-1)?.outright).toBe(true);
    expect(rewards.map((r) => r.kind)).toEqual(["dart", "dart", "dart", "checkout"]);
    expect(checkoutScore(mine[0] as Visit)).toBe(Math.min(170, startScore));
  });

  it("a finish on the double needed is a checkout, whatever the Shanghai says of it", () => {
    const { mine } = throwAll(owning("shanghai"), "T20 S20 D20", { startScore: 120 });
    expect(mine[0]).toMatchObject({ checkout: true });
    expect(mine[0]?.darts.at(-1)).not.toHaveProperty("outright");
  });

  it("Shanghai gives nothing for a number that is shut", () => {
    const quirk = "shuts-number";
    const pipeline = createPipeline([
      ...upgradeEffects(["shanghai"], GAME_CONTENT),
      GAME_CONTENT.createEffect(quirk),
    ]);
    const shutIn = (states: EffectStates) =>
      shutNumbers(GAME_CONTENT.get(quirk), states[quirk] ?? null);
    // Two darts in the 20 shut it for the visit after.
    const { states } = throwAll(pipeline, "T20 S20 T19");
    expect(shutIn(states)).toEqual([20]);
    const next = throwAll(pipeline, "T20 S20 T19 S20 D20");
    expect(next.match.winner).toBeNull();
    expect(next.states.shanghai).toEqual([]);
    expect(throwAll(pipeline, "T20 S20 T19 S20 D20 T20").match.winner).toBeNull();
    // Nor for the last bed of one, had the first two still counted.
    const dart = { player: 0, own: true, leg: 0, index: 2, dartsAllowed: 3, remaining: 324 };
    const last = pipeline.score(bed("T20"), { ...states, shanghai: ["S20", "D20"] }, dart);
    expect(last.hit.score).toBe(0);
    expect(last.outright).toBeUndefined();
    // Nor where something scored it nothing before the Shanghai sees it.
    const worthless = { ...bed("T20"), score: 0 };
    const beds = { shanghai: ["S20", "D20"] };
    expect(owning("shanghai").score(worthless, beds, dart).hit.score).toBe(0);
    const open = pipeline.score(bed("T19"), { ...states, shanghai: ["S19", "D19"] }, dart);
    expect(open).toMatchObject({ hit: { score: 324 }, outright: true });
  });

  it.each([
    // What it wins from, and what the last dart alone would have been: 171 leaves 111, 120 leaves the 60.
    ["S20 D20 T20", 501],
    ["S20 D20 T20", 171],
    ["S20 D20 T20", 120],
  ])(
    "Shanghai with %s from %i is won in play, and a save of the leg keeps it",
    (darts, startScore) => {
      const config = sure(owning("shanghai"), startScore);
      const state = playOn(config, startPlay(config, createRng("shanghai")), darts);
      const won = (match: MatchState) => currentLeg(match).visits[0]?.darts.at(-1);
      expect(state.match.winner).toBe(0);
      expect(won(state.match)).toMatchObject({ outcome: "checkout", outright: true });
      expect(saved(config, state).match).toStrictEqual(state.match);
    },
  );

  it("Last Gasp finishes on any bed, with the last dart and 40 or less left", () => {
    const own = owning("last-gasp");
    expect(throwAll(own, "- - S20", { startScore: 20 }).match.winner).toBe(0);
    expect(throwAll(own, "- - T13", { startScore: 39 }).match.winner).toBe(0);
    expect(throwAll(own, "- S20", { startScore: 20 }).mine[0]?.bust).toBe("no-double");
    expect(throwAll(nothing, "- - S20", { startScore: 20 }).mine[0]?.bust).toBe("no-double");
  });

  it("the checkout hint plans the last dart of Last Gasp, and only that one", () => {
    const own = owning("last-gasp");
    // 159 has no way out in a plain leg. With any bed for the last dart, the treble 13 is one.
    expect(hint(nothing, 159)).toBeNull();
    expect(hint(own, 159)).toBe("T20 T20 T13");
    // Where doubles do it in fewer darts, the hint stays with them.
    expect(hint(own, 40)).toBe("D20");
    expect(hint(own, 100)).toBe("T20 D20");
  });

  it("a leg with Last Gasp doesn't only end on doubles, though its first dart does", () => {
    const only = (pipeline: EffectPipeline): boolean => {
      const config = alone(pipeline, 501);
      return endsOnDoubles(startPlay(config, createRng("ends")), config);
    };
    expect(only(nothing)).toBe(true);
    expect(only(owning("last-word"))).toBe(true);
    expect(only(owning("last-gasp"))).toBe(false);
  });

  it("Go On, Then brings a dart to the visit after a poor one, once", () => {
    const own = owning("go-on-then");
    const darts = (mine: string, startScore = 501): number[] =>
      throwAll(own, mine, { startScore }).mine.map((v) => v.darts.length);
    expect(darts("S5 S5 S5 S20 S20 S20 S20 S20 S20 S20")).toEqual([3, 4, 3]);
    expect(darts("S20 S5 S5 S20 S20 S20 S20")).toEqual([3, 3]);
    // A bust counts, and so does a visit of misses.
    expect(darts("S20 S20 S1 S1 S1 S2", 32)).toEqual([2, 4]);
    expect(darts("- - - S20 S1 S1 S1 S1 S1 S1 S1")).toEqual([3, 4, 4]);
  });

  it.each([
    // Each rule scores the first dart of the second visit nothing: a number that is shut, buried or cold, a
    // quarter that is closed, or a leg the player isn't in yet.
    ["knock-first", {}, "S5 S5 S5", "S20"],
    ["knock-first", {}, "- - -", "-"],
    ["shuts-number", {}, "S5 S5 S5", "S5"],
    ["snowed-under", { from: 1 }, "S5 S5 S5", "S5"],
    ["closed-for-inspection", {}, "- - -", "S6"],
    ["hot-potato", {}, "S1 S1 S1", "S20"],
  ])(
    "Go On, Then still brings its dart under %s %j, after %s, on %s",
    (rule, numbers, poor, first) => {
      const pipeline = createPipeline([
        ...upgradeEffects(["go-on-then"], GAME_CONTENT),
        GAME_CONTENT.createEffect(rule, rule, numbers),
      ]);
      const config = sure(pipeline, pipeline.match(DEFAULT_MATCH_CONFIG, {}).startScore);
      const between = playOn(config, startPlay(config, createRng("owed")), poor);
      expect(between.effects["go-on-then"]).toBe(true);
      for (const state of [between, saved(config, between)]) {
        const after = playOn(config, state, first);
        const visit = currentLeg(after.match).current;
        expect(visit?.darts.at(-1)?.hit).toEqual(bed("-"));
        expect(visit?.dartsAllowed).toBe(4);
        expect(after.effects["go-on-then"]).toBe(false);
        // The dart is really there, and only once.
        const full = playOn(config, after, "- - -");
        expect(currentLeg(full.match).visits.map((v) => v.darts.length)).toEqual([3, 4]);
      }
    },
  );

  it.each([
    [97, "dead-centre"],
    [125, null],
    [95, "topsy-turvy"],
  ])("the checkout hint counts the dart that Go On, Then owes: %i left, %s", (left, twist) => {
    const pipeline = createPipeline([
      ...upgradeEffects(["go-on-then", "last-gasp"], GAME_CONTENT),
      ...(twist === null ? [] : [GAME_CONTENT.createEffect(twist)]),
    ]);
    const config = sure(pipeline, left);
    let state = playOn(config, startPlay(config, createRng("owed")), "- - -");
    while (state.phase !== "aiming") {
      const idle = { aim: null, breathe: false, throw: false };
      state = stepPlay(state, config, idle, 100, createRng("wait")).state;
    }
    const route = summarizePlay(state, config).checkout?.map((t) => t.label) ?? [];
    expect(route.length).toBeGreaterThan(0);
    expect(playOn(config, state, route.join(" ")).match.winner, route.join(" ")).toBe(0);
  });

  it("the checkout hint shows three darts to a player who throws two and is owed one", () => {
    const start = { ...HAND, dartsAllowed: 2, remaining: 170 };
    const board = createBoardGeometry();
    for (const ids of [["go-on-then"], ["go-on-then", "last-gasp"]]) {
      const pipeline = createPipeline(upgradeEffects(ids, GAME_CONTENT));
      const route = (owed: boolean) => {
        const states = { ...pipeline.initialStates(), "go-on-then": owed };
        const plan = { ...routePlan(pipeline, states, start) };
        return findCheckoutAcross(170, 2, board, plan)?.darts.map((t) => t.label);
      };
      expect(route(false), ids.join()).toBeUndefined();
      expect(route(true), ids.join()).toEqual(["T20", "T20", "Bull"]);
      const config = { ...sure(pipeline, 170), match: { startScore: 170, visitDarts: [2] } };
      const state = playOn(config, startPlay(config, createRng("pair")), "- -");
      const next = playOn(config, state, "T20");
      expect(currentLeg(next.match).current?.dartsAllowed).toBe(3);
    }
  });

  it.each([
    ["on the plain board", [], 170, "- -", "T20 T20 Bull"],
    // Only the last of the three can finish 39.
    ["on any bed with the last dart", ["last-gasp"], 159, "- -", "T20 T20 T13"],
    // One more in the 20 buries it, so T20 S20 D20 would not do.
    ["with a number about to be buried", ["snowed-under"], 120, "S20 -", "T20 T16 D6"],
  ] as const)(
    "a player who throws two and is owed one sees three darts that win the leg: %s",
    (_, more, left, before, shown) => {
      const pipeline = createPipeline(
        ["go-on-then", ...more].map((id) =>
          GAME_CONTENT.createEffect(id, id, id === "snowed-under" ? { from: 1 } : {}),
        ),
      );
      const startScore = left + (before.startsWith("S20") ? 20 : 0);
      const config = { ...sure(pipeline, startScore), match: { startScore, visitDarts: [2] } };
      let state = playOn(config, startPlay(config, createRng("pair")), before);
      while (state.phase !== "aiming") {
        const idle = { aim: null, breathe: false, throw: false };
        state = stepPlay(state, config, idle, 100, createRng("wait")).state;
      }
      expect(currentLeg(state.match).scores[0]).toBe(left);
      const route = (summarizePlay(state, config).checkout ?? []).map((t) => t.label).join(" ");
      expect(route).toBe(shown);
      expect(playOn(config, state, route).match.winner, route).toBe(0);
    },
  );

  it("Spare Flight goes by what the dart is counted for, and keeps its charge for one that scores", () => {
    const flights = (ids: readonly string[], mine: string, startScore = 501, twist?: string) => {
      const pipeline = createPipeline([
        ...upgradeEffects(["spare-flight", ...ids], GAME_CONTENT),
        ...(twist === undefined ? [] : [GAME_CONTENT.createEffect(twist)]),
      ]);
      const { mine: visits, states } = throwAll(pipeline, mine, { startScore });
      return [visits.map((v) => v.darts.length), states["spare-flight"]];
    };
    // All on Red takes the outer bull's points, so there is nothing to throw again for.
    expect(flights(["all-on-red"], "S20 S20 25")).toEqual([[3], 0]);
    expect(flights([], "S20 S20 25 S20")).toEqual([[4], 1]);
    expect(flights(["all-on-red"], "S20 S20 BULL S20")).toEqual([[4], 1]);
    // The hot 20 busts, and Lucky Bounce forgives it: that spends the bounce alone.
    expect(flights(["lucky-bounce"], "- - S20", 30, "hot-potato")).toEqual([[3], 0]);
  });

  it("One for the Road adds a dart to every visit, and trebles score double down to 170", () => {
    const low = throwAll(owning("one-for-the-road"), "T20 T20 T20", { startScore: 210 });
    expect(low.points).toEqual([40, 60, 60]);
    expect(hint(owning("one-for-the-road"), 170)).toBe("T20 T20 Bull");
    const own = throwAll(owning("one-for-the-road"), "T20 T20 T20 T20 S20 D20 BULL S20");
    expect(own.points).toEqual([40, 40, 40, 40, 20, 40, 50, 20]);
    expect(own.mine.map((v) => v.dartsAllowed)).toEqual([4, 4]);
  });

  it("One for the Road's dart is the upgrade's, so it earns no base pay", () => {
    const four = throwAll(owning("one-for-the-road"), "S20 S20 S20 T20");
    const three = throwAll(nothing, "S20 S20 S20");
    expect(four.basePay).toBe(three.basePay);
    expect(four.economy.gold).toBeGreaterThan(three.economy.gold);
  });
});

describe("the upgrades that pay for a visit", () => {
  const visits = (id: string, mine: string, options = {}) =>
    throwAll(owning(id), mine, options)
      .rewards.filter((r) => r.kind === "visit")
      .map((r) => r.gold);

  it("Bed and Breakfast pays for the first 26 of a leg, and for no other visit", () => {
    expect(visits("bed-and-breakfast", "S20 S5 S1 S20 S5 S1")).toEqual([25]);
    expect(visits("bed-and-breakfast", "S20 S5 S2 S20 S3 S3")).toEqual([25]);
    expect(visits("bed-and-breakfast", "S20 S5 S5")).toEqual([]);
  });

  it("Round Figures pays for a visit of a round ten, and nothing for a visit of nothing", () => {
    expect(visits("round-figures", "S20 S20 S20 T20 S20 S20 S20 S20 S5 - - -")).toEqual([4, 4]);
  });

  it("Danger Money pays a gold more for each hazard that has built up", () => {
    const hazards = ["spinning-board", "sticky-floor"];
    const pipeline = (ids: string[]) =>
      createPipeline([
        ...upgradeEffects(ids, GAME_CONTENT),
        ...hazards.map((id) => GAME_CONTENT.createEffect(id)),
      ]);
    const levels = (...at: number[]): EffectStates =>
      Object.fromEntries(hazards.map((id, i) => [id, { visits: 9, level: at[i] ?? 0 }]));
    const dart = { hit: bed("S20"), scoreBefore: 501, scoreAfter: 481 };
    const gold = (states: EffectStates): number =>
      pipeline(["danger-money"]).reward({ kind: "dart", gold: 1, score: 20 }, states, {
        dart: { ...dart, outcome: "scored", forgiven: null, addedDarts: 0 },
        visit: null,
        economy: startEconomy(ECONOMY),
      }).gold;
    expect([gold(levels(0, 0)), gold(levels(1, 0)), gold(levels(3, 2))]).toEqual([1, 2, 3]);
  });
});

describe("the House Band", () => {
  it("steadies every dart but the first, and scores the last 30% more with four", () => {
    const two = together(["last-gasp", "same-again"]);
    expect([0, 1, 2].map((i) => sway(two, i))).toEqual([
      1,
      expect.closeTo(0.8, 9),
      expect.closeTo(0.8, 9),
    ]);
    const four = together(["last-gasp", "same-again", "round-figures", "shanghai"]);
    expect(throwAll(four, "S20 S5 S20").points).toEqual([20, 5, 26]);
  });
});

describe("a saved leg with these upgrades", () => {
  const KEEPS = [
    ...["due-one", "two-of-a-kind", "answer-back", "down-the-stairs", "through-the-middle"],
    ...["follow-your-nose", "go-on-then", "shanghai", "top-me-up", "bed-and-breakfast"],
  ];
  const legs = ["T20 S5 S1 S20", "S1 S1 S1 T19", "25", "S20 S5 S1 25 BULL", "T20 D20"];

  it.each(KEEPS)("goes on with what %s keeps, dart by dart", (id) => {
    for (const mine of legs) {
      const played = throwAll(owning(id), mine, { theirs: "T20 T20 T20" });
      expect(owning(id).initialStates(played.states, played.leg)).toEqual(played.states);
    }
  });

  it.each(KEEPS)("is refused with something in %s that no dart made", (id) => {
    const { leg } = throwAll(owning(id), "S20");
    for (const wrong of ["T20", 7, { level: 1 }, true]) {
      const load = () => owning(id).initialStates({ [id]: wrong }, leg);
      expect(load, JSON.stringify(wrong)).toThrow(RangeError);
    }
  });
});
