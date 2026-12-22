import { describe, expect, it } from "vitest";
import { createBoardGeometry, NO_MODIFIERS } from "../board/geometry";
import { type Hit, hitTest } from "../board/hit-test";
import type { DartInfo } from "../effects/effect";
import { createPipeline, type EffectPipeline, type EffectStates } from "../effects/pipeline";
import {
  currentLeg,
  DEFAULT_MATCH_CONFIG,
  type MatchState,
  reduce,
  startMatch,
} from "../match/match";
import { createRng } from "../rng";
import { earn, type Reward, startEconomy } from "../run/economy";
import { upgradeEffects } from "../run/shop";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import { ECONOMY } from "./economy";
import { GAME_CONTENT } from "./game";
import { RARITIES } from "./schema";
import { isOneDartFinish, STAPLE_CONTENT, UPGRADE_CONTENT } from "./upgrades";

/** The pipeline of the player's upgrades `ids`, built from the game's content as a run builds it. */
function owning(...ids: string[]): EffectPipeline {
  return createPipeline(upgradeEffects(ids, GAME_CONTENT));
}

/** Where a dart at `point` scores on the board `pipeline` makes. */
function scoreAt(point: Vec2, pipeline = owning()): Hit {
  return hitTest(point, createBoardGeometry(pipeline.board(NO_MODIFIERS, {})));
}

/** A point `r` mm from the centre, straight up the 20. */
const up = (r: number): Vec2 => ({ x: 0, y: r });

const T20: Hit = { ring: "treble", segment: 20, score: 60 };
const S20: Hit = { ring: "single", segment: 20, score: 20 };
const D20: Hit = { ring: "double", segment: 20, score: 40 };
const BULL: Hit = { ring: "bull", segment: null, score: 50 };

/** The player's dart: the `index`th of a visit of three, on `remaining`. */
function own(remaining = 501, index = 0): DartInfo {
  return { player: 0, own: true, leg: 0, index, dartsAllowed: 3, remaining };
}
const THEIRS: DartInfo = { ...own(), player: 1, own: false };

/** The player's hand with `ids`, for the player's next dart `dart`. */
function hand(dart: DartInfo | null, ...ids: string[]) {
  return owning(...ids).throwParams(DEFAULT_THROW_PARAMS, {}, dart);
}

/**
 * Throws `hits` for the player (player 0, who starts) through the match as play counts them: each
 * dart scored by the pipeline, counted, paid for and then seen by the effects. The opponent throws
 * a miss for every dart of its visits, so only the player's darts count. Returns the match, the
 * states and the economy after them, and the gold each of the player's darts paid.
 */
function play(pipeline: EffectPipeline, hits: readonly Hit[], gold = 0, startScore = 501) {
  let match: MatchState = startMatch({ firstStarter: 0, startScore }).state;
  let states: EffectStates = pipeline.initialStates();
  let economy = startEconomy(ECONOMY, { gold, score: 0 });
  const paid: number[] = [];
  const rewards: Reward[] = [];
  const env = { rng: createRng("upgrades"), owner: 0 };
  const queue = [...hits];
  while (queue.length > 0 && match.winner === null) {
    const leg = currentLeg(match);
    const visit = leg.current;
    if (visit === null) throw new Error("no visit in play");
    const player = visit.player;
    const dart: DartInfo = {
      player,
      own: player === 0,
      leg: leg.index,
      index: visit.darts.length,
      dartsAllowed: visit.dartsAllowed,
      remaining: leg.scores[player] ?? 0,
    };
    const hit: Hit =
      player === 0 ? (queue.shift() as Hit) : { ring: "miss", segment: null, score: 0 };
    const scored = pipeline.score(hit, states, dart);
    const step = reduce(match, {
      type: "throw",
      hit: scored.hit,
      rules: {
        canFinish: scored.canFinish,
        forgiveBust: scored.forgiveBust,
        extraDarts: scored.extraDarts,
      },
    });
    const earned = earn(economy, ECONOMY, step.events, { owner: 0, pipeline, states });
    if (player === 0) paid.push(earned.rewards.reduce((sum, r) => sum + r.gold, 0));
    rewards.push(...earned.rewards);
    states = pipeline.afterDart(step.events, states, dart, env, scored.sources);
    economy = earned.economy;
    match = step.state;
  }
  return { match, states, economy, paid, rewards };
}

describe("the first fifteen upgrades", () => {
  it("are five for the board, four for the hand, three for the darts and three for gold", () => {
    expect(UPGRADE_CONTENT).toHaveLength(15);
    const group = (tag: string) => UPGRADE_CONTENT.filter((d) => d.tags.includes(tag)).length;
    expect([group("board"), group("hand"), group("darts"), group("economy")]).toEqual([5, 4, 3, 3]);
    // Every one is in exactly one group, is in the game's content and isn't a staple.
    for (const def of UPGRADE_CONTENT) {
      const groups = ["board", "hand", "darts", "economy"].filter((t) => def.tags.includes(t));
      expect(groups, def.id).toHaveLength(1);
      expect(GAME_CONTENT.get(def.id)).toEqual(def);
      expect(def.tags).not.toContain("staple");
    }
    // Every rarity is on offer.
    for (const rarity of RARITIES) {
      expect(
        UPGRADE_CONTENT.some((d) => d.rarity === rarity),
        rarity,
      ).toBe(true);
    }
  });

  it("leave no placeholder in the game's content", () => {
    expect(GAME_CONTENT.ofKind("upgrade").map((d) => d.id)).toEqual([
      ...STAPLE_CONTENT.map((d) => d.id),
      ...UPGRADE_CONTENT.map((d) => d.id),
    ]);
    for (const def of GAME_CONTENT.all) {
      expect(def.id.startsWith("placeholder")).toBe(false);
      expect(def.tags).not.toContain("placeholder");
    }
  });
});

describe("the ring and board upgrades", () => {
  it("Fat Wire widens the treble ring by a quarter, so a dart just outside it scores a treble", () => {
    const rings = createBoardGeometry(owning("fat-wire").board(NO_MODIFIERS, {})).rings;
    expect(rings.treble.inner).toBeCloseTo(98, 9);
    expect(rings.treble.outer).toBeCloseTo(108, 9);
    expect(rings.double).toEqual(createBoardGeometry().rings.double);
    expect(scoreAt(up(107.5))).toEqual(S20);
    expect(scoreAt(up(107.5), owning("fat-wire"))).toEqual(T20);
    expect(scoreAt(up(98.5), owning("fat-wire"))).toEqual(T20);
  });

  it("Wide Lane widens the double ring by 30%, so a dart past the board's old edge scores a double", () => {
    const rings = createBoardGeometry(owning("wide-lane").board(NO_MODIFIERS, {})).rings;
    expect(rings.double.inner).toBeCloseTo(160.8, 9);
    expect(rings.double.outer).toBeCloseTo(171.2, 9);
    expect(rings.treble).toEqual(createBoardGeometry().rings.treble);
    expect(scoreAt(up(170.5)).ring).toBe("miss");
    expect(scoreAt(up(170.5), owning("wide-lane"))).toEqual(D20);
    expect(scoreAt(up(161.2), owning("wide-lane"))).toEqual(D20);
  });

  it("Bullseye Lens makes the bull 60% wider and the outer bull 25%", () => {
    const rings = createBoardGeometry(owning("bullseye-lens").board(NO_MODIFIERS, {})).rings;
    expect(rings.bull.outer).toBeCloseTo(6.35 * 1.6, 9);
    expect(rings.outerBull.outer).toBeCloseTo(6.35 * 1.6 + (15.9 - 6.35) * 1.25, 9);
    expect(scoreAt(up(8)).ring).toBe("outer-bull");
    expect(scoreAt(up(8), owning("bullseye-lens"))).toEqual(BULL);
    expect(scoreAt(up(20)).ring).toBe("single");
    expect(scoreAt(up(20), owning("bullseye-lens")).ring).toBe("outer-bull");
  });

  it("Old Faithful widens every ring by a fifth", () => {
    const plain = createBoardGeometry().rings;
    const rings = createBoardGeometry(owning("old-faithful").board(NO_MODIFIERS, {})).rings;
    expect(rings.bull.outer).toBeCloseTo(plain.bull.outer * 1.2, 9);
    expect(rings.outerBull.outer - rings.bull.outer).toBeCloseTo(
      (plain.outerBull.outer - plain.bull.outer) * 1.2,
      9,
    );
    for (const ring of ["treble", "double"] as const) {
      expect(rings[ring].outer - rings[ring].inner).toBeCloseTo(9.6, 9);
    }
    expect(scoreAt(up(107.5), owning("old-faithful"))).toEqual(T20);
    expect(scoreAt(up(170.5), owning("old-faithful"))).toEqual(D20);
  });

  it("Lodestone Tips draws the player's darts near the treble halfway onto it, and no one else's", () => {
    const pipeline = owning("lodestone-tips");
    const land = (point: Vec2, dart = own()) =>
      pipeline.landing(point, {}, dart, createRng("lodestone"));
    // 109 mm is 6 mm out from the treble's middle at 103: drawn to 106, inside the treble.
    expect(land(up(109)).y).toBeCloseTo(106, 9);
    expect(scoreAt(up(109))).toEqual(S20);
    expect(scoreAt(land(up(109)))).toEqual(T20);
    expect(scoreAt(land(up(97)))).toEqual(T20);
    // Out of reach, or the opponent's dart: where it was.
    expect(land(up(109.5))).toEqual(up(109.5));
    expect(land(up(109), THEIRS)).toEqual(up(109));
    // Straight in, so it keeps its segment, at any angle.
    const slanted = land({ x: 60, y: 90 });
    expect(Math.hypot(slanted.x, slanted.y)).toBeCloseTo((Math.hypot(60, 90) + 103) / 2, 9);
    expect(slanted.x / slanted.y).toBeCloseTo(60 / 90, 9);
  });
});

describe("the sway and breathe upgrades", () => {
  const base = DEFAULT_THROW_PARAMS;

  it("Chalked Fingers makes the aim sway 15% less, and changes nothing else", () => {
    const params = hand(own(), "chalked-fingers");
    expect(params.sway.amplitudeMm).toBeCloseTo(base.sway.amplitudeMm * 0.85, 9);
    expect({ ...params, sway: base.sway }).toEqual(base);
    // It stacks with the staple's 5%.
    expect(hand(own(), "chalked-fingers", "fresh-flights").sway.amplitudeMm).toBeCloseTo(
      base.sway.amplitudeMm * 0.85 * 0.95,
      9,
    );
  });

  it("Deep Lungs holds a breath 600 ms longer each visit", () => {
    expect(hand(own(), "deep-lungs").breathe).toEqual({
      ...base.breathe,
      budgetMs: base.breathe.budgetMs + 600,
    });
    expect(hand(own(), "deep-lungs", "bar-towel").breathe.budgetMs).toBe(
      base.breathe.budgetMs + 750,
    );
  });

  it("Slow Pulse makes the aim drift a quarter slower, as far as before", () => {
    const params = hand(own(), "slow-pulse");
    expect(params.sway.frequencyHz).toBeCloseTo(base.sway.frequencyHz * 0.75, 9);
    expect(params.sway.amplitudeMm).toBe(base.sway.amplitudeMm);
  });

  it("Ice in the Veins steadies the aim by 75% only when one dart can win the leg", () => {
    const steady = base.sway.amplitudeMm * 0.25;
    for (const remaining of [2, 16, 32, 40, 50]) {
      expect(isOneDartFinish(remaining), String(remaining)).toBe(true);
      expect(hand(own(remaining, 2), "ice-in-the-veins").sway.amplitudeMm).toBeCloseTo(steady, 9);
    }
    for (const remaining of [501, 170, 60, 42, 41, 25, 3, 1]) {
      expect(isOneDartFinish(remaining), String(remaining)).toBe(false);
      expect(hand(own(remaining), "ice-in-the-veins")).toEqual(base);
    }
    // Not between the player's visits.
    expect(hand(null, "ice-in-the-veins")).toEqual(base);
  });
});

describe("the dart count and value upgrades", () => {
  it("Brass Barrels scores the player's trebles 20% more, rounded, and nothing else", () => {
    const pipeline = owning("brass-barrels");
    expect(pipeline.score(T20, {}, own()).hit.score).toBe(72);
    expect(pipeline.score({ ring: "treble", segment: 19, score: 57 }, {}, own()).hit.score).toBe(
      68,
    );
    expect(pipeline.score(S20, {}, own()).hit.score).toBe(20);
    expect(pipeline.score(D20, {}, own()).hit.score).toBe(40);
    expect(pipeline.score(T20, {}, THEIRS).hit.score).toBe(60);
    // In a match: 180 becomes 216 off the player's score.
    const { match } = play(pipeline, [T20, T20, T20]);
    expect(currentLeg(match).scores[0]).toBe(501 - 216);
  });

  it("Top Shelf Only scores trebles half again and singles nothing, and leaves doubles alone", () => {
    const pipeline = owning("top-shelf-only");
    expect(pipeline.score(T20, {}, own()).hit.score).toBe(90);
    expect(pipeline.score(S20, {}, own()).hit.score).toBe(0);
    expect(pipeline.score(D20, {}, own())).toMatchObject({ hit: D20, canFinish: true });
    expect(pipeline.score(BULL, {}, own()).hit.score).toBe(50);
    expect(pipeline.score(S20, {}, THEIRS).hit.score).toBe(20);
    // A single pays no gold, as a dart that scores nothing.
    const { match, paid } = play(pipeline, [T20, S20, T20]);
    expect(currentLeg(match).scores[0]).toBe(501 - 180);
    expect(paid[1]).toBe(0);
  });

  it("Spare Flight adds a fourth dart to one visit a leg, and again the next leg", () => {
    const pipeline = owning("spare-flight");
    // The first visit's third dart scores, so the visit gets a fourth.
    const first = play(pipeline, [T20, T20, T20, S20]);
    const visits = (r: ReturnType<typeof play>) =>
      currentLeg(r.match).visits.filter((v) => v.player === 0);
    expect(visits(first)[0]).toMatchObject({ dartsAllowed: 4, scored: 200 });
    expect(visits(first)[0]?.darts).toHaveLength(4);
    expect(first.states["spare-flight"]).toBe(1);
    // The charge is spent: the next visit has three.
    const second = play(pipeline, [T20, T20, T20, S20, T20, T20, T20]);
    expect(visits(second)[1]?.dartsAllowed).toBe(3);
    expect(currentLeg(second.match).scores[0]).toBe(501 - 200 - 180);

    // On 101: the first visit busts on its last dart and spends nothing.
    const bust = [T20, S20, T20];
    const busted = play(pipeline, bust, 0, 101);
    expect(visits(busted)[0]).toMatchObject({ dartsAllowed: 3, bust: "below-zero" });
    expect(busted.states["spare-flight"]).toBe(0);
    // So the next visit's third dart, which scores, gets the fourth, and the fourth checks out.
    const S1: Hit = { ring: "single", segment: 1, score: 1 };
    const D10: Hit = { ring: "double", segment: 10, score: 20 };
    const fourth = play(pipeline, [...bust, T20, S1, S20], 0, 101);
    expect(visits(fourth)).toHaveLength(1);
    expect(currentLeg(fourth.match).current).toMatchObject({ player: 0, dartsAllowed: 4 });
    expect(fourth.states["spare-flight"]).toBe(1);
    const won = play(pipeline, [...bust, T20, S1, S20, D10], 0, 101);
    expect(won.match.winner).toBe(0);
    expect(visits(won)[1]).toMatchObject({ dartsAllowed: 4, checkout: true });
    // The leg's end starts the count again for the next leg.
    expect(won.states["spare-flight"]).toBe(0);
    // Without it, the same darts leave the visit at three.
    const plain = play(owning(), [...bust, T20, S1, S20], 0, 101);
    expect(currentLeg(plain.match).visits.filter((v) => v.player === 0)[1]?.dartsAllowed).toBe(3);
  });

  it("Spare Flight adds nothing to a visit whose last dart scores no points, and keeps its charge", () => {
    const pipeline = owning("spare-flight");
    const visits = (r: ReturnType<typeof play>) =>
      currentLeg(r.match).visits.filter((v) => v.player === 0);
    const MISS: Hit = { ring: "miss", segment: null, score: 0 };
    // Three misses: the rules count the last as scored, but it scores no points.
    const missed = play(pipeline, [MISS, MISS, MISS]);
    expect(visits(missed)[0]).toMatchObject({ dartsAllowed: 3, scored: 0 });
    expect(missed.states["spare-flight"]).toBe(0);
    // Two trebles and a miss: the same.
    const late = play(pipeline, [T20, T20, MISS]);
    expect(visits(late)[0]).toMatchObject({ dartsAllowed: 3, scored: 120 });
    expect(late.states["spare-flight"]).toBe(0);
    // The charge waits for the next visit whose last dart scores.
    const next = play(pipeline, [T20, T20, MISS, T20, T20, T20]);
    expect(currentLeg(next.match).current).toMatchObject({ player: 0, dartsAllowed: 4 });
    expect(next.states["spare-flight"]).toBe(1);
    // With Top Shelf Only, a single scores nothing, so a single last dart adds nothing either.
    const shelf = owning("spare-flight", "top-shelf-only");
    const single = play(shelf, [T20, T20, S20]);
    expect(visits(single)[0]).toMatchObject({ dartsAllowed: 3, scored: 180 });
    expect(single.states["spare-flight"]).toBe(0);
    // Its trebles still score, so a treble last dart gets the dart.
    const treble = play(shelf, [S20, S20, T20]);
    expect(currentLeg(treble.match).current).toMatchObject({ player: 0, dartsAllowed: 4 });
    expect(treble.states["spare-flight"]).toBe(1);
  });

  it("Top Shelf Only leaves the player no way to finish from 3 or 5, as its description says", () => {
    // Every bed of the board.
    const hits: Hit[] = [
      { ring: "miss", segment: null, score: 0 },
      { ring: "bull", segment: null, score: 50 },
      { ring: "outer-bull", segment: null, score: 25 },
      ...Array.from({ length: 20 }, (_, i) => i + 1).flatMap((n): Hit[] => [
        { ring: "single", segment: n, score: n },
        { ring: "double", segment: n, score: 2 * n },
        { ring: "treble", segment: n, score: 3 * n },
      ]),
    ];
    // Where one dart can take the player from `remaining`: a checkout (0), or a score that leaves
    // the leg going (2 or more). A bust or a dart that scores nothing goes nowhere.
    const onwards = (pipeline: EffectPipeline, remaining: number): number[] => {
      const to = hits
        .map((h) => pipeline.score(h, {}, own(remaining)))
        .filter((s) => s.hit.score > 0)
        .filter((s) => {
          const after = remaining - s.hit.score;
          return after >= 2 || (after === 0 && s.canFinish);
        })
        .map((s) => remaining - s.hit.score);
      return [...new Set(to)].sort((a, b) => a - b);
    };
    const shelf = owning("top-shelf-only");
    expect(onwards(shelf, 3)).toEqual([]);
    expect(onwards(shelf, 5)).toEqual([3]);
    // 7 can still be finished: a treble 1 (5 now) leaves 2, then double 1.
    expect(onwards(shelf, 7)).toContain(2);
    // Without it, a single 1 moves both on.
    expect(onwards(owning(), 3)).toEqual([2]);
    expect(onwards(owning(), 5)).toEqual([2, 3, 4]);
    expect(GAME_CONTENT.get("top-shelf-only").description).toContain(
      "some small finishes become impossible",
    );
  });
});

describe("the economy upgrades", () => {
  it("Pint Money pays 3 more gold for each double and bull the player hits", () => {
    const hits = [S20, D20, BULL];
    const plain = play(owning(), hits).paid;
    const pint = play(owning("pint-money"), hits).paid;
    expect(pint.map((g, i) => g - (plain[i] ?? 0))).toEqual([0, 3, 3]);
  });

  it("Tab Runner pays 1 more gold a dart for each level of the hot streak", () => {
    // A 180 lifts the streak to 1, so the next visit's darts pay 1 more each, and the one after
    // that 2 more.
    const hits = [T20, T20, T20, T20, T20, T20, S20, S20, S20];
    const plain = play(owning(), hits).paid;
    const tab = play(owning("tab-runner"), hits).paid;
    expect(tab.map((g, i) => g - (plain[i] ?? 0))).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2]);
  });

  it("Tip Jar pays a tenth of the gold held on a checkout, at most 30", () => {
    // 501 in nine darts: 180, 180, then T20 T19 D12 (141).
    const finish: Hit[] = [
      ...[T20, T20, T20, T20, T20, T20, T20],
      { ring: "treble", segment: 19, score: 57 },
      { ring: "double", segment: 12, score: 24 },
    ];
    const checkoutGold = (r: ReturnType<typeof play>): number => {
      expect(r.match.winner).toBe(0);
      const bonus = r.rewards.filter((w) => w.kind === "checkout");
      expect(bonus).toHaveLength(1);
      return bonus[0]?.gold ?? 0;
    };
    for (const [start, want] of [
      [0, null],
      [100, null],
      [1000, 30],
    ] as const) {
      const plain = play(owning(), finish, start);
      const tip = play(owning("tip-jar"), finish, start);
      // The interest is on the gold held when the checkout pays: after the visit's darts.
      const held = plain.economy.gold - checkoutGold(plain);
      const interest = want ?? Math.floor(held * 0.1);
      expect(interest).toBeGreaterThan(0);
      expect(interest).toBeLessThanOrEqual(30);
      expect(checkoutGold(tip) - checkoutGold(plain), String(start)).toBe(interest);
      // Every other reward pays as before.
      expect(tip.rewards.filter((w) => w.kind !== "checkout")).toEqual(
        plain.rewards.filter((w) => w.kind !== "checkout"),
      );
    }
  });
});

/**
 * The player's upgrades `ids` with the leg's twist `twist` (`as` its instance ID), put together as
 * a run's leg puts them (`legEffects`).
 */
function withTwist(twist: string, ids: readonly string[], as = twist): EffectPipeline {
  return createPipeline([
    ...upgradeEffects(ids, GAME_CONTENT),
    GAME_CONTENT.createEffect(twist, as),
  ]);
}

/** The start score of a leg under `pipeline`, as a run resolves it (`legConfig`). */
const startOf = (pipeline: EffectPipeline): number =>
  pipeline.match(DEFAULT_MATCH_CONFIG, pipeline.initialStates()).startScore;

describe("the upgrades with the opponents' twists", () => {
  const T18: Hit = { ring: "treble", segment: 18, score: 54 };
  const T13: Hit = { ring: "treble", segment: 13, score: 39 };
  const D6: Hit = { ring: "double", segment: 6, score: 12 };
  const S5: Hit = { ring: "single", segment: 5, score: 5 };
  const darts = ["top-shelf-only", "spare-flight"];

  it("Short Leg's 301 can be checked out in one visit of four with Top Shelf Only and Spare Flight", () => {
    const pipeline = withTwist("short-leg", darts);
    expect(startOf(pipeline)).toBe(301);
    // Trebles at half again, 90 + 90 + 81, leave 40, and the third dart scored, so a fourth
    // follows: the double 20 checks out.
    const won = play(pipeline, [T20, T20, T18, D20], 0, startOf(pipeline));
    expect(won.match.winner).toBe(0);
    const visits = currentLeg(won.match).visits;
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject({ player: 0, dartsAllowed: 4, scored: 301, checkout: true });
    // The leg is over, so the next leg gets its spare dart again.
    expect(won.states["spare-flight"]).toBe(0);
    // Without Spare Flight the visit stops on 40; without Top Shelf Only the same darts score 174.
    const noSpare = play(withTwist("short-leg", ["top-shelf-only"]), [T20, T20, T18], 0, 301);
    expect(currentLeg(noSpare.match).scores[0]).toBe(40);
    expect(currentLeg(noSpare.match).current?.player).toBe(1);
    const plain = play(withTwist("short-leg", ["spare-flight"]), [T20, T20, T18], 0, 301);
    expect(currentLeg(plain.match).scores[0]).toBe(127);
  });

  it("Long Night's 701 is finished with Top Shelf Only and one spare dart, and singles still score nothing", () => {
    const pipeline = withTwist("long-night", darts);
    expect(startOf(pipeline)).toBe(701);
    // 360 in the first visit of four, 270 in the next, so 71 left. A treble 13 (58.5, so 59)
    // leaves 12 and the double 6 checks out: nine darts.
    const hits = [T20, T20, T20, T20, T20, T20, T20, T13, D6];
    const won = play(pipeline, hits, 0, startOf(pipeline));
    expect(won.match.winner).toBe(0);
    const mine = currentLeg(won.match).visits.filter((v) => v.player === 0);
    expect(mine.map((v) => [v.dartsAllowed, v.scored])).toEqual([
      [4, 360],
      [3, 270],
      [3, 71],
    ]);
    expect(mine[2]?.checkout).toBe(true);
    // A single on 701 scores nothing, and as a last dart it earns no spare dart.
    const singles = play(pipeline, [S5, S5, S5], 0, startOf(pipeline));
    expect(currentLeg(singles.match).scores[0]).toBe(701);
    expect(singles.states["spare-flight"]).toBe(0);
  });

  it("Happy Hour doubles the economy upgrades' gold too, whatever their IDs, because it scales after they add", () => {
    // Happy Hour scales (priority 200) and the upgrades add (100), so the order of the
    // `modifyReward` hooks is fixed by priority: the bonus is added first, then doubled.
    const diff = (a: readonly number[], b: readonly number[]) => a.map((g, i) => g - (b[i] ?? 0));
    const pintHits = [S20, D20, BULL];
    const happy = play(withTwist("happy-hour", []), pintHits).paid;
    expect(diff(happy, play(owning(), pintHits).paid)).toEqual([1, 3, 6]);
    expect(diff(play(withTwist("happy-hour", ["pint-money"]), pintHits).paid, happy)).toEqual([
      0, 6, 6,
    ]);
    // An instance ID that sorts first changes nothing: priority, not the ID, puts the scale last.
    expect(
      diff(play(withTwist("happy-hour", ["pint-money"], "0-happy"), pintHits).paid, happy),
    ).toEqual([0, 6, 6]);
    // Tab Runner's streak gold is doubled the same way.
    const streakHits = [T20, T20, T20, T20, T20, T20, S20, S20, S20];
    const happyStreak = play(withTwist("happy-hour", []), streakHits).paid;
    expect(
      diff(play(withTwist("happy-hour", ["tab-runner"]), streakHits).paid, happyStreak),
    ).toEqual([0, 0, 0, 2, 2, 2, 4, 4, 4]);
    // Tip Jar's interest is capped before Happy Hour doubles it: 30 on 1,000 gold held, so 60.
    // 501 in nine darts, the checkout in the third visit, inside the happy hour.
    const T19: Hit = { ring: "treble", segment: 19, score: 57 };
    const D12: Hit = { ring: "double", segment: 12, score: 24 };
    const finish = [T20, T20, T20, T20, T20, T20, T20, T19, D12];
    const checkout = (ids: readonly string[]) => {
      const r = play(withTwist("happy-hour", ids), finish, 1000);
      expect(r.match.winner).toBe(0);
      return r.rewards.filter((w) => w.kind === "checkout").reduce((sum, w) => sum + w.gold, 0);
    };
    expect(checkout(["tip-jar"]) - checkout([])).toBe(60);
  });

  it("Side Bet and the economy upgrades add up in any order", () => {
    const hits = [S20, D20, BULL, T20, T20, T20];
    const plain = play(owning(), hits).paid;
    const extra = (pipeline: EffectPipeline) =>
      play(pipeline, hits).paid.map((g, i) => g - (plain[i] ?? 0));
    // The bounty is on the 20: 4 gold a dart in it. Pint Money pays 3 for the double and the bull.
    expect(extra(withTwist("bounty-segment", []))).toEqual([4, 4, 0, 4, 4, 4]);
    expect(extra(owning("pint-money"))).toEqual([0, 3, 3, 0, 0, 0]);
    // The first visit scores 110, so the streak is at 1 for the second: Tab Runner pays 1 a dart.
    const both = extra(withTwist("bounty-segment", ["pint-money", "tab-runner"]));
    expect(both).toEqual([4, 7, 3, 5, 5, 5]);
    // Every one of them adds (priority 100), so ties run in ID order; flipping it changes nothing.
    const flipped = createPipeline([
      GAME_CONTENT.createEffect("pint-money", "z-pint-money"),
      GAME_CONTENT.createEffect("tab-runner", "y-tab-runner"),
      GAME_CONTENT.createEffect("bounty-segment", "a-bounty"),
    ]);
    expect(extra(flipped)).toEqual(both);
  });
});

/** A share as players read it: 0.25 is `25%`. */
const percent = (share: number): string => `${Math.round(Math.abs(share) * 100)}%`;
const RING_WORDS: Record<string, string> = {
  single: "single",
  double: "double",
  treble: "treble",
  outerBull: "outer bull",
  bull: "bull",
};
const TIMES = ["", "Once", "Twice", "Three times"];
const COUNTS = ["", "one", "two", "three"];

/**
 * What each factory's description must say, worked out from its numbers. A retune that changes a
 * number without its text fails here.
 */
const PHRASES: Record<string, (n: Readonly<Record<string, number>>) => string[]> = {
  "ring-scale": (n) => [
    "for both of you",
    ...Object.values(n)
      .filter((f) => f !== 1)
      .map((f) => `${percent(f - 1)}`),
    Object.values(n).every((f) => f >= 1) ? "wider" : "narrower",
  ],
  "ring-pull": (n) => [
    `within ${n.reachMm} mm`,
    `${percent(n.pull ?? 0)} of the way`,
    // The circle it pulls to is the treble's middle line.
    ...(n.radiusMm === 103 ? ["treble", "middle line"] : [`${n.radiusMm} mm`]),
  ],
  "sway-scale": (n) => [`sways ${percent(1 - (n.factor ?? 1))} less`],
  "sway-pace": (n) => [`${percent(1 - (n.factor ?? 1))} slower`],
  "finish-steady": (n) => [`sways ${percent(1 - (n.factor ?? 1))} less`, "one dart can win"],
  "breath-bonus": (n) => [`${n.ms} ms longer`],
  "ring-score": (n) =>
    Object.entries(n)
      .filter(([, f]) => f !== 1)
      .map(([ring, f]) =>
        f === 0
          ? `${RING_WORDS[ring]}s score nothing`
          : `${RING_WORDS[ring]}s score ${percent(f - 1)} ${f > 1 ? "more" : "less"}`,
      ),
  "extra-dart": (n) => [
    `${TIMES[n.perLeg ?? 0] ?? `${n.perLeg} times`} a leg`,
    `${COUNTS[n.darts ?? 0]} more dart${(n.darts ?? 0) > 1 ? "s" : ""}`,
  ],
  "ring-gold": (n) =>
    Object.entries(n)
      .filter(([, g]) => g > 0)
      .flatMap(([ring, g]) => [RING_WORDS[ring] ?? ring, `${g} more gold`]),
  "streak-gold": (n) => [`${n.goldPerLevel} more gold for every streak level`],
  "checkout-interest": (n) => [
    `${percent(n.rate ?? 0)} of the gold you hold`,
    `up to ${n.max} more`,
  ],
};

describe("the upgrades' descriptions", () => {
  it("say the numbers their effects use, so a retune can't leave the text behind", () => {
    for (const def of GAME_CONTENT.ofKind("upgrade")) {
      const phrases = PHRASES[def.effect.type];
      expect(phrases, `no phrases for ${def.effect.type}`).toBeDefined();
      for (const phrase of phrases?.(def.effect.numbers) ?? []) {
        expect(def.description, def.id).toContain(phrase);
      }
    }
  });

  it("would catch a retuned number", () => {
    const fat = GAME_CONTENT.get("fat-wire");
    const retuned = { ...fat.effect.numbers, treble: 1.4 };
    const phrases = PHRASES["ring-scale"]?.(retuned) ?? [];
    expect(phrases.some((p) => !fat.description.includes(p))).toBe(true);
  });
});
