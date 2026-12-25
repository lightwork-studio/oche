import { describe, expect, it } from "vitest";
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
import {
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  startPlay,
  summarizePlay,
} from "../play/play";
import { createRng } from "../rng";
import { earnBase, startBasePay } from "../run/base-pay";
import { type EconomyState, earn, type Reward, startEconomy } from "../run/economy";
import { ownedEffects, upgradeEffects } from "../run/shop";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { ECONOMY } from "./economy";
import { GAME_CONTENT } from "./game";
import { shutNumbers } from "./quirks";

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
  { theirs = "", startScore = 501, crowd = ECONOMY.crowd.start } = {},
): Played {
  const own = pipeline.match(DEFAULT_MATCH_CONFIG, {}).ownDarts;
  let match = startMatch({
    startScore,
    firstStarter: 0,
    ...(own === undefined ? {} : { visitDarts: [own] }),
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
  const leg = { ...of(0), rival: of(1) };
  return {
    ...{ match, states, points, rewards, economy, leg },
    ...{ mine: of(0).visits, basePay: base.gold },
  };
}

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

/** The checkout hint for the player on `startScore` with `pipeline`, as bed names. */
function hint(pipeline: EffectPipeline, startScore: number): string | null {
  const config: PlayConfig = {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    effects: pipeline,
    seats: [HUMAN_SEAT],
    match: { startScore },
    ...DEFAULT_PLAY_TIMING,
  };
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

  it("Same as Before gives the last dart the best score of the visit, if it scores", () => {
    const own = owning("same-as-before");
    expect(throwAll(own, "T20 S1 S5").points).toEqual([60, 1, 60]);
    expect(throwAll(own, "S5 S1 T20").points).toEqual([5, 1, 60]);
    expect(throwAll(own, "T20 S1 -").points).toEqual([60, 1, 0]);
    // What the best dart was counted for, other upgrades included.
    const both = throwAll(together(["same-as-before", "brass-barrels"]), "T20 S1 S5");
    expect(both.points).toEqual([72, 1, 72]);
  });

  it("Answer Back raises the trebles for the one visit after a big one of the rival's", () => {
    const { points } = throwAll(owning("answer-back"), "T20 S20 S20 T20 S20 T19 T20 S20 S20", {
      theirs: "S20 T20 - S20 S20 S20",
    });
    expect(points).toEqual([60, 20, 20, 90, 20, 86, 60, 20, 20]);
  });

  it("All on Red makes the bull worth 150 and the outer bull nothing, down to 170", () => {
    const own = owning("all-on-red");
    expect(throwAll(own, "BULL 25 T20").points).toEqual([150, 0, 60]);
    expect(throwAll(own, "BULL 25 25", { startScore: 170 }).points).toEqual([50, 25, 25]);
  });

  it("never busts the player by a bonus: the dart scores what it would without", () => {
    // 150 from the bull and half as much again with Cannonballs at the top is 225, and 200 is left.
    const pipeline = createPipeline(
      upgradeEffects(["all-on-red", "cannonballs"], GAME_CONTENT, { cannonballs: 3 }),
    );
    expect(throwAll(pipeline, "BULL", { startScore: 301 }).points).toEqual([225]);
    const near = throwAll(pipeline, "BULL", { startScore: 200 });
    expect(near.points).toEqual([75]);
    expect(near.match.legs[0]?.current?.darts[0]?.outcome).toBe("scored");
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

  it("Shanghai gives nothing for a number that is shut", () => {
    const quirk = "shuts-number";
    const pipeline = createPipeline([
      ...upgradeEffects(["shanghai"], GAME_CONTENT),
      GAME_CONTENT.createEffect(quirk),
    ]);
    const { states } = throwAll(pipeline, "S1");
    const [shut] = shutNumbers(GAME_CONTENT.get(quirk), pipeline.initialStates()[quirk] ?? null);
    expect(states.shanghai).toEqual(["S1"]);
    if (shut !== undefined) {
      const visit = `S${shut} D${shut} T${shut}`;
      expect(throwAll(pipeline, visit).match.winner).toBeNull();
    }
  });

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

  it("One for the Road adds a dart to every visit, and trebles score double", () => {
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
    ...["follow-your-nose", "go-on-then", "shanghai", "same-as-before", "bed-and-breakfast"],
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
