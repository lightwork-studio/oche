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
import { calmConditions } from "../play/conditions";
import {
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  startPlay,
  throwParamsOf,
} from "../play/play";
import { createRng } from "../rng";
import { earn, type Reward, startEconomy } from "../run/economy";
import { upgradeEffects } from "../run/shop";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import { ECONOMY } from "./economy";
import { GAME_CONTENT } from "./game";
import { levelOf, maxLevel, RARITIES, type Rarity, TRAITS } from "./schema";
import { SHOP } from "./shop";
import { STAPLE_CONTENT, UPGRADE_CONTENT } from "./upgrades";

/** The pipeline of the player's upgrades `ids`, built from the game's content as a run builds it. */
function owning(...ids: string[]): EffectPipeline {
  return createPipeline(upgradeEffects(ids, GAME_CONTENT));
}

/** The pipeline of the player's upgrade `id` at `level`. */
function atLevel(id: string, level: number): EffectPipeline {
  return createPipeline(upgradeEffects([id], GAME_CONTENT, level > 1 ? { [id]: level } : {}));
}

/** The rings of the player's board with `pipeline`. */
const ringsOf = (pipeline: EffectPipeline) =>
  createBoardGeometry(pipeline.board(NO_MODIFIERS, {})).rings;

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
const OUTER_BULL: Hit = { ring: "outer-bull", segment: null, score: 25 };
const MISS: Hit = { ring: "miss", segment: null, score: 0 };
const T19: Hit = { ring: "treble", segment: 19, score: 57 };
const D12: Hit = { ring: "double", segment: 12, score: 24 };
/** 501 in nine darts: 180, 180, 141. */
const NINE_DARTS: readonly Hit[] = [T20, T20, T20, T20, T20, T20, T20, T19, D12];

/** The player's dart: the `index`th of a visit of three, on `remaining`. */
function own(remaining = 501, index = 0): DartInfo {
  return { player: 0, own: true, leg: 0, index, dartsAllowed: 3, remaining };
}
const THEIRS: DartInfo = { ...own(), player: 1, own: false };

/** The player's hand with `ids`, for the player's next dart `dart`. */
function hand(dart: DartInfo | null, ...ids: string[]) {
  return owning(...ids).throwParams(DEFAULT_THROW_PARAMS, {}, dart);
}

/** How many times as wide as without it the player's sway is, for `dart`, with `states`. */
function swayWith(pipeline: EffectPipeline, dart: DartInfo, states: EffectStates = {}): number {
  const { sway } = pipeline.throwParams(DEFAULT_THROW_PARAMS, states, dart);
  return sway.amplitudeMm / DEFAULT_THROW_PARAMS.sway.amplitudeMm;
}

/** The gold `id` adds to each of `hits`, thrown in order. */
function goldAdded(id: string, hits: readonly Hit[], level = 1): number[] {
  const plain = play(owning(), hits).paid;
  return play(atLevel(id, level), hits).paid.map((g, i) => g - (plain[i] ?? 0));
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

describe("the fifty-eight upgrades", () => {
  it("are each for the board, the hand, the darts or the gold", () => {
    expect(UPGRADE_CONTENT).toHaveLength(58);
    const group = (tag: string) => UPGRADE_CONTENT.filter((d) => d.tags.includes(tag)).length;
    expect([group("board"), group("hand"), group("darts"), group("economy")]).toEqual([
      13, 11, 20, 14,
    ]);
    expect(new Set(UPGRADE_CONTENT.map((d) => d.name)).size).toBe(58);
    // Every one is in exactly one group, is in the game's content and isn't a staple.
    for (const def of UPGRADE_CONTENT) {
      const groups = ["board", "hand", "darts", "economy"].filter((t) => def.tags.includes(t));
      expect(groups, def.id).toHaveLength(1);
      expect(GAME_CONTENT.get(def.id)).toEqual(def);
      expect(def.tags).not.toContain("staple");
    }
  });

  it("are spread over the four rarities, fewer the rarer, each with enough to fill a counter", () => {
    const count = (r: Rarity) => UPGRADE_CONTENT.filter((d) => d.rarity === r).length;
    expect(RARITIES.map(count)).toEqual([18, 18, 14, 8]);
    for (const rarity of RARITIES) expect(count(rarity)).toBeGreaterThanOrEqual(SHOP.offers);
  });

  it("each belong to one or two set traits, and every trait has more upgrades than a full set", () => {
    for (const def of UPGRADE_CONTENT) {
      expect(def.traits?.length, def.id).toBeGreaterThanOrEqual(1);
      expect(def.traits?.length, def.id).toBeLessThanOrEqual(2);
      expect(new Set(def.traits).size, def.id).toBe(def.traits?.length);
    }
    for (const trait of TRAITS) {
      const members = UPGRADE_CONTENT.filter((d) => d.traits?.includes(trait));
      expect(members.length, trait).toBeGreaterThanOrEqual(8);
      // A half set never waits for a rare.
      const easy = members.filter((d) => d.rarity === "common" || d.rarity === "uncommon");
      expect(easy.length, trait).toBeGreaterThanOrEqual(4);
    }
    // A staple belongs to none, so buying it again and again gives no set.
    for (const def of STAPLE_CONTENT) expect(def.traits).toBeUndefined();
  });

  it("have three levels, but for the staples, the legendaries, three finishes and bets, and all of the gold but Pint Money", () => {
    const flat = GAME_CONTENT.ofKind("upgrade").filter((d) => maxLevel(d) !== 3);
    expect(flat.map((d) => [d.id, maxLevel(d)])).toEqual(
      [
        ...["fresh-flights", "bar-towel", "lodestone-tips", "house-rules"],
        ...["top-shelf-only", "wild-double", "last-gasp", "all-on-red", "shanghai"],
        ...["top-me-up", "seating-plan", "one-for-the-road"],
        ...["bull-market", "prize-cheque", "gold-watch"],
        ...["bed-and-breakfast", "round-figures", "danger-money"],
        ...["tab-runner", "silver-service", "same-again", "tip-jar", "crowd-pleaser"],
        ...["encore", "golden-arrows"],
      ].map((id) => [id, 1]),
    );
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
  it("Fat Wire widens the treble ring by a fifth, so a dart just outside it scores a treble", () => {
    const rings = createBoardGeometry(owning("fat-wire").board(NO_MODIFIERS, {})).rings;
    expect(rings.treble.inner).toBeCloseTo(98.2, 9);
    expect(rings.treble.outer).toBeCloseTo(107.8, 9);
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

  it("Bullseye Lens makes the bull 50% wider and the outer bull 20%", () => {
    const rings = createBoardGeometry(owning("bullseye-lens").board(NO_MODIFIERS, {})).rings;
    expect(rings.bull.outer).toBeCloseTo(6.35 * 1.5, 9);
    expect(rings.outerBull.outer).toBeCloseTo(6.35 * 1.5 + (15.9 - 6.35) * 1.2, 9);
    expect(scoreAt(up(8)).ring).toBe("outer-bull");
    expect(scoreAt(up(8), owning("bullseye-lens"))).toEqual(BULL);
    expect(scoreAt(up(20)).ring).toBe("single");
    expect(scoreAt(up(20), owning("bullseye-lens")).ring).toBe("outer-bull");
  });

  it("Old Faithful widens every ring by 12%", () => {
    const plain = createBoardGeometry().rings;
    const rings = createBoardGeometry(owning("old-faithful").board(NO_MODIFIERS, {})).rings;
    expect(rings.bull.outer).toBeCloseTo(plain.bull.outer * 1.12, 9);
    expect(rings.outerBull.outer - rings.bull.outer).toBeCloseTo(
      (plain.outerBull.outer - plain.bull.outer) * 1.12,
      9,
    );
    for (const ring of ["treble", "double"] as const) {
      expect(rings[ring].outer - rings[ring].inner).toBeCloseTo(8.96, 9);
    }
    expect(scoreAt(up(107.4), owning("old-faithful"))).toEqual(T20);
    expect(scoreAt(up(170.4), owning("old-faithful"))).toEqual(D20);
  });

  it("Lodestone Tips draws the player's darts near the treble halfway onto it, and no one else's", () => {
    const pipeline = owning("lodestone-tips");
    const land = (point: Vec2, dart = own()) =>
      pipeline.landing(point, {}, dart, createRng("lodestone"), createBoardGeometry());
    // 108 mm is 5 mm out from the treble's middle at 103: drawn to 105.5, inside the treble.
    expect(land(up(108)).y).toBeCloseTo(105.5, 9);
    expect(scoreAt(up(108))).toEqual(S20);
    expect(scoreAt(land(up(108)))).toEqual(T20);
    expect(scoreAt(land(up(98)))).toEqual(T20);
    // Out of reach, or the opponent's dart: where it was.
    expect(land(up(108.5))).toEqual(up(108.5));
    expect(land(up(108), THEIRS)).toEqual(up(108));
    // Straight in, so it keeps its segment, at any angle.
    const slanted = land({ x: 60, y: 89.5 });
    expect(Math.hypot(slanted.x, slanted.y)).toBeCloseTo((Math.hypot(60, 89.5) + 103) / 2, 9);
    expect(slanted.x / slanted.y).toBeCloseTo(60 / 89.5, 9);
  });
});

describe("the ring and board upgrades of M4.T1", () => {
  it("Fat Wire and Wide Lane widen their ring further with each level", () => {
    const widths = (id: string, ring: "treble" | "double") =>
      [1, 2, 3].map((level) => {
        const { inner, outer } = ringsOf(atLevel(id, level))[ring];
        return Number(((outer - inner) / 8).toFixed(6));
      });
    expect(widths("fat-wire", "treble")).toEqual([1.2, 1.35, 1.5]);
    expect(widths("wide-lane", "double")).toEqual([1.3, 1.5, 1.7]);
    // At level 3 a dart 5.8 mm off the treble's middle line scores it.
    expect(scoreAt(up(108.8))).toEqual(S20);
    expect(scoreAt(up(108.8), atLevel("fat-wire", 2))).toEqual(S20);
    expect(scoreAt(up(108.8), atLevel("fat-wire", 3))).toEqual(T20);
  });

  it("Dinner Plate makes the outer bull 70% wider and leaves the bull alone", () => {
    const rings = ringsOf(owning("dinner-plate"));
    expect(rings.bull.outer).toBeCloseTo(6.35, 9);
    expect(rings.outerBull.outer).toBeCloseTo(6.35 + (15.9 - 6.35) * 1.7, 9);
    expect(scoreAt(up(22)).ring).toBe("single");
    expect(scoreAt(up(22), owning("dinner-plate"))).toEqual(OUTER_BULL);
  });

  it("Chalk Line draws the player's darts near the double halfway onto it, and no one else's", () => {
    const pipeline = owning("chalk-line");
    const land = (point: Vec2, dart = own()) =>
      pipeline.landing(point, {}, dart, createRng("chalk"), createBoardGeometry());
    // 171.4 mm is off the board, 5.4 mm out from the double's middle: drawn to 168.7, inside it.
    expect(scoreAt(up(171.4))).toEqual(MISS);
    expect(land(up(171.4)).y).toBeCloseTo(168.7, 9);
    expect(scoreAt(land(up(171.4)))).toEqual(D20);
    expect(scoreAt(land(up(160.6)))).toEqual(D20);
    expect(land(up(171.6))).toEqual(up(171.6));
    expect(land(up(171.4), THEIRS)).toEqual(up(171.4));
  });

  it("Plumb Bob draws the player's darts near the bull 60% of the way in, and no one else's", () => {
    const pipeline = owning("plumb-bob");
    const land = (point: Vec2, dart = own()) =>
      pipeline.landing(point, {}, dart, createRng("plumb"), createBoardGeometry());
    // To the bull from 9 mm: 1 + 8 × 0.4 is 4.2 mm, inside the bull's 6.35.
    expect(scoreAt(up(9))).toEqual(OUTER_BULL);
    expect(land(up(9)).y).toBeCloseTo(4.2, 9);
    expect(scoreAt(land(up(9)))).toEqual(BULL);
    // From 19.9 mm, its reach outside the outer bull's 15.9, to 8.56: a single becomes an outer bull.
    expect(scoreAt(up(19.9)).ring).toBe("single");
    expect(scoreAt(land(up(19.9)))).toEqual(OUTER_BULL);
    expect(land(up(20))).toEqual(up(20));
    // A dart in the bull stays in it, the very middle included.
    for (const r of [0, 0.4, 3, 6.3]) expect(scoreAt(land(up(r)))).toEqual(BULL);
    expect(land(up(9), THEIRS)).toEqual(up(9));
  });

  it("pull from as far outside a ring that is wider or narrower than usual", () => {
    // How far a dart may miss each ring by, outside and inside it, and still be pulled into it.
    const pulls = [
      ["lodestone-tips", "treble", 1.2, ["treble"]],
      ["chalk-line", "double", 1.5, ["double"]],
      ["plumb-bob", "outer-bull", 4, ["bull", "outerBull"]],
    ] as const;
    for (const [id, ring, reach, scaled] of pulls) {
      for (const width of [0.75, 1, 1.25, 1.9, 3]) {
        const board = createBoardGeometry({
          ...NO_MODIFIERS,
          ringScale: {
            ...NO_MODIFIERS.ringScale,
            ...Object.fromEntries(scaled.map((r) => [r, width])),
          },
        });
        const ringAt = (r: number): string => {
          const landed = owning(id).landing(up(r), {}, own(), createRng("pull"), board);
          return hitTest(landed, board).ring;
        };
        const { inner, outer } = board.rings[ring === "outer-bull" ? "outerBull" : ring];
        const what = `${id}, ${width} times as wide`;
        expect(hitTest(up(outer + 0.1), board).ring, what).not.toBe(ring);
        expect(ringAt(outer + 0.1), what).toBe(ring);
        expect(ringAt(outer + reach - 0.01), what).toBe(ring);
        expect(ringAt(outer + reach + 0.01), what).not.toBe(ring);
        if (ring === "outer-bull") continue;
        expect(ringAt(inner - reach + 0.01), what).toBe(ring);
        expect(ringAt(inner - reach - 0.01), what).not.toBe(ring);
      }
    }
  });

  it("Friendly Neighbour makes the 5 worth 12 on the player's board, its double and treble too", () => {
    // The 5 is the next number anticlockwise from the 20.
    const at = (r: number): Vec2 => ({
      x: -r * Math.sin(Math.PI / 10),
      y: r * Math.cos(Math.PI / 10),
    });
    expect(scoreAt(at(130))).toEqual({ ring: "single", segment: 5, score: 5 });
    const pipeline = owning("friendly-neighbour");
    expect(scoreAt(at(130), pipeline)).toEqual({ ring: "single", segment: 5, score: 12 });
    expect(scoreAt(at(166), pipeline)).toEqual({ ring: "double", segment: 5, score: 24 });
    expect(scoreAt(at(103), pipeline)).toEqual({ ring: "treble", segment: 5, score: 36 });
    expect(scoreAt(up(130), pipeline)).toEqual(S20);
  });

  it("Needle Point narrows the treble by a quarter and scores it 50% more", () => {
    const pipeline = owning("needle-point");
    const { treble } = ringsOf(pipeline);
    expect(treble.outer - treble.inner).toBeCloseTo(6, 9);
    expect(scoreAt(up(106.5))).toEqual(T20);
    expect(scoreAt(up(106.5), pipeline)).toEqual(S20);
    expect(pipeline.score(T20, {}, own()).hit.score).toBe(90);
    expect(pipeline.score(S20, {}, own()).hit.score).toBe(20);
    expect(pipeline.score(T20, {}, THEIRS).hit.score).toBe(60);
  });

  it("change the player's board only: the opponent's is the normal one", () => {
    for (const def of UPGRADE_CONTENT) {
      const pipeline = atLevel(def.id, maxLevel(def));
      expect(pipeline.board(NO_MODIFIERS, pipeline.initialStates(), false), def.id).toEqual(
        NO_MODIFIERS,
      );
    }
  });
});

describe("the sway and breathe upgrades", () => {
  const base = DEFAULT_THROW_PARAMS;

  it("Chalked Fingers and Deep Lungs do more with each level", () => {
    expect([1, 2, 3].map((l) => swayWith(atLevel("chalked-fingers", l), own()))).toEqual(
      [0.8, 0.7, 0.62].map((f) => expect.closeTo(f, 9)),
    );
    const breath = (level: number) =>
      atLevel("deep-lungs", level).throwParams(base, {}, own()).breathe.budgetMs -
      base.breathe.budgetMs;
    expect([1, 2, 3].map(breath)).toEqual([600, 1000, 1400]);
  });

  it("Firm Grip makes the darts stray 60% less, and changes nothing else", () => {
    const params = hand(own(), "firm-grip");
    expect(params.scatterMm).toBeCloseTo(base.scatterMm * 0.4, 9);
    expect({ ...params, scatterMm: base.scatterMm }).toEqual(base);
  });

  it("First of the Night steadies the aim by 35% for the first dart of a visit only", () => {
    const pipeline = owning("first-of-the-night");
    expect([0, 1, 2].map((i) => swayWith(pipeline, own(501, i)))).toEqual([0.65, 1, 1]);
    expect(hand(null, "first-of-the-night")).toEqual(base);
  });

  it("Closing In steadies the aim by 30% with 100 or less left", () => {
    const pipeline = owning("closing-in");
    expect([501, 101, 100, 2].map((left) => swayWith(pipeline, own(left)))).toEqual([
      1, 1, 0.7, 0.7,
    ]);
    expect(hand(null, "closing-in")).toEqual(base);
  });

  it("Second Wind steadies the aim by 40% for the visit after one under 40 points", () => {
    const pipeline = owning("second-wind");
    const S5: Hit = { ring: "single", segment: 5, score: 5 };
    const S10: Hit = { ring: "single", segment: 10, score: 10 };
    const swayAfter = (...hits: Hit[]) => swayWith(pipeline, own(), play(pipeline, hits).states);
    expect(swayAfter()).toBe(1);
    expect(swayAfter(S10, S10, S5)).toBeCloseTo(0.6, 9);
    // 40 is not under 40, and a visit not over yet changes nothing.
    expect(swayAfter(S20, S10, S10)).toBe(1);
    expect(swayAfter(S5, S5)).toBe(1);
    // It holds for that whole visit and is gone after a better one.
    expect(swayAfter(S10, S10, S5, T20, T20)).toBeCloseTo(0.6, 9);
    expect(swayAfter(S10, S10, S5, T20, T20, S5)).toBe(1);
    // A bust scores nothing, so it counts.
    const bust = play(pipeline, [T20, T20], 0, 101);
    expect(currentLeg(bust.match).visits[0]?.bust).toBe("below-zero");
    expect(swayWith(pipeline, own(), bust.states)).toBeCloseTo(0.6, 9);
    // The next leg starts without it.
    const won = play(pipeline, NINE_DARTS);
    expect(won.states["second-wind"]).toBe(false);
  });

  it("Hot Hand steadies the aim by 30% for each treble hit, until the visit ends", () => {
    const pipeline = owning("hot-hand");
    const swayAfter = (...hits: Hit[]) => swayWith(pipeline, own(), play(pipeline, hits).states);
    expect(swayAfter(S20)).toBe(1);
    expect(swayAfter(T20)).toBeCloseTo(0.7, 9);
    expect(swayAfter(T20, S20)).toBeCloseTo(0.7, 9);
    expect(swayAfter(T20, T20)).toBeCloseTo(0.7 ** 2, 9);
    expect(swayAfter(T20, T20, T20)).toBe(1);
    expect(play(pipeline, NINE_DARTS).states["hot-hand"]).toBe(0);
  });

  it("Sea Legs slows a turning board and the aim's lag by 60%, and changes nothing without them", () => {
    const pipeline = owning("sea-legs");
    const calm = calmConditions(20_000);
    expect(pipeline.conditions(calm, {})).toEqual(calm);
    // After the hazards added theirs: 14 degrees a second, 200 ms and a shorter clock.
    const rough = { ...calmConditions(12_000), spinDegPerS: 14, aimLagMs: 200, flicker: 0.5 };
    const eased = pipeline.conditions(rough, {});
    expect(eased.spinDegPerS).toBeCloseTo(5.6, 9);
    expect(eased.aimLagMs).toBeCloseTo(80, 9);
    expect(eased).toMatchObject({ visitTimeMs: 12_000, flicker: 0.5 });
  });

  it("Gold Watch gives 5 more seconds for each visit", () => {
    const calm = calmConditions(20_000);
    expect(owning("gold-watch").conditions(calm, {})).toEqual({ ...calm, visitTimeMs: 25_000 });
    // All five of them with Last Call too, at each of its levels: it only shortens the rest.
    const { visitsPerLevel = 0 } = GAME_CONTENT.get("last-call").effect.numbers;
    const timer = (ids: string[], level: number): number => {
      const effects = [
        ...upgradeEffects(ids, GAME_CONTENT),
        GAME_CONTENT.createEffect("last-call"),
      ];
      const states = { "last-call": { visits: level * visitsPerLevel, level } };
      return createPipeline(effects).conditions(calm, states).visitTimeMs;
    };
    for (const level of [0, 1, 2, 3]) {
      expect(timer(["gold-watch"], level) - timer([], level), `${level}`).toBeCloseTo(5000, 6);
    }
    expect(timer([], 3)).toBeLessThan(calm.visitTimeMs);
  });

  it("Chalked Fingers makes the aim sway 20% less, and changes nothing else", () => {
    const params = hand(own(), "chalked-fingers");
    expect(params.sway.amplitudeMm).toBeCloseTo(base.sway.amplitudeMm * 0.8, 9);
    expect({ ...params, sway: base.sway }).toEqual(base);
    // It stacks with the staple's 8%.
    expect(hand(own(), "chalked-fingers", "fresh-flights").sway.amplitudeMm).toBeCloseTo(
      base.sway.amplitudeMm * 0.8 * 0.92,
      9,
    );
  });

  it("Deep Lungs holds a breath 600 ms longer each visit", () => {
    expect(hand(own(), "deep-lungs").breathe).toEqual({
      ...base.breathe,
      budgetMs: base.breathe.budgetMs + 600,
    });
    expect(hand(own(), "deep-lungs", "bar-towel").breathe.budgetMs).toBe(
      base.breathe.budgetMs + 850,
    );
  });

  it("Slow Pulse makes the aim drift 30% slower, as far as before", () => {
    const params = hand(own(), "slow-pulse");
    expect(params.sway.frequencyHz).toBeCloseTo(base.sway.frequencyHz * 0.7, 9);
    expect(params.sway.amplitudeMm).toBe(base.sway.amplitudeMm);
  });

  it("Ice in the Veins steadies the aim by 75% only when the next dart can win the leg", () => {
    /** The scores from 2 to 180 at which the player's aim is steadied, as play works it out. */
    const steadied = (...ids: string[]): number[] => {
      const pipeline = owning("ice-in-the-veins", ...ids);
      const plain = owning(...ids);
      const found: number[] = [];
      for (let startScore = 2; startScore <= 180; startScore++) {
        const legOf = (effects: EffectPipeline): number => {
          const config: PlayConfig = {
            board: NO_MODIFIERS,
            throw: base,
            effects,
            seats: [HUMAN_SEAT],
            match: { startScore },
            ...DEFAULT_PLAY_TIMING,
          };
          return throwParamsOf(startPlay(config, createRng("ice")), config).sway.amplitudeMm;
        };
        const factor = legOf(pipeline) / legOf(plain);
        if (Math.abs(factor - 0.25) < 1e-9) found.push(startScore);
        else expect(factor, `${ids} at ${startScore}`).toBeCloseTo(1, 9);
      }
      return found;
    };
    const evens = Array.from({ length: 20 }, (_, i) => 2 * (i + 1));
    expect(steadied()).toEqual([...evens, 50]);
    // Friendly Neighbour makes the double 5 worth 24, so nothing finishes 10. Cannonballs move the
    // bull's finish from 50 to 65.
    expect(steadied("friendly-neighbour")).toEqual([...evens.filter((n) => n !== 10), 50]);
    expect(steadied("cannonballs")).toEqual([...evens, 65]);
    // What else may finish counts too.
    const trebles = Array.from({ length: 20 }, (_, i) => 3 * (i + 1));
    const house = [...new Set([...evens, 50, 25, ...trebles])].sort((a, b) => a - b);
    expect(steadied("house-rules")).toEqual(house);
    expect(steadied()).not.toContain(19);
    expect(steadied("wild-double")).toContain(9);
    expect(steadied("wild-double")).not.toContain(19);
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

  it("Top Shelf Only scores trebles 40% more and singles 40% less with more than 170 left", () => {
    const pipeline = owning("top-shelf-only");
    expect(pipeline.score(T20, {}, own()).hit.score).toBe(84);
    expect(pipeline.score(S20, {}, own()).hit.score).toBe(12);
    expect(pipeline.score(D20, {}, own())).toMatchObject({ hit: D20, canFinish: true });
    expect(pipeline.score(BULL, {}, own()).hit.score).toBe(50);
    expect(pipeline.score(S20, {}, THEIRS).hit.score).toBe(20);
    const { match } = play(pipeline, [T20, S20, T20]);
    expect(currentLeg(match).scores[0]).toBe(501 - 180);
  });

  it("Top Shelf Only leaves every finish alone: from 170 down each dart scores as usual", () => {
    const pipeline = owning("top-shelf-only");
    expect(pipeline.score(T20, {}, own(171)).hit.score).toBe(84);
    for (const left of [170, 60, 3]) {
      for (const hit of [T20, S20, D20, BULL]) {
        expect(pipeline.score(hit, {}, own(left)).hit, `${left}`).toEqual(hit);
      }
    }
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
  });

  it("Spare Flight adds a dart to twice and three times as many visits a leg at levels 2 and 3", () => {
    for (const level of [1, 2, 3]) {
      const pipeline = atLevel("spare-flight", level);
      // Singles from 701: each last dart scores, so every charge goes on the first visit.
      const { match } = play(pipeline, Array(9).fill(S20), 0, 701);
      const mine = currentLeg(match).visits.filter((v) => v.player === 0);
      expect(mine[0]?.darts).toHaveLength(3 + level);
      expect(mine[1]?.dartsAllowed ?? 3).toBe(3);
    }
  });

  it("Fast Start scores trebles 25% more with more than 300 left, and not from 300 down", () => {
    const pipeline = owning("fast-start");
    expect(pipeline.score(T20, {}, own(301)).hit.score).toBe(75);
    expect(pipeline.score(T20, {}, own(300)).hit.score).toBe(60);
    expect(pipeline.score(S20, {}, own(501)).hit.score).toBe(20);
    expect(pipeline.score(T20, {}, { ...THEIRS, remaining: 501 }).hit.score).toBe(60);
  });

  it("Day Shift scores singles 25% more with more than 200 left, and not from 200 down", () => {
    const pipeline = owning("day-shift");
    const S19: Hit = { ring: "single", segment: 19, score: 19 };
    expect(pipeline.score(S20, {}, own(201)).hit.score).toBe(25);
    // 23.75 rounds up.
    expect(pipeline.score(S19, {}, own(201)).hit.score).toBe(24);
    expect(pipeline.score(S20, {}, own(200)).hit.score).toBe(20);
    expect(pipeline.score(T20, {}, own(501)).hit.score).toBe(60);
  });

  it("House Rules lets the outer bull and any treble finish a leg, and Wild Double any bed from 10 down", () => {
    const finish = (id: string | null, hit: Hit, left: number): number | null =>
      play(id === null ? owning() : owning(id), [hit], 0, left).match.winner;
    for (const [hit, left] of [
      [OUTER_BULL, 25],
      [T20, 60],
    ] as const) {
      expect(finish(null, hit, left)).toBeNull();
      expect(finish("house-rules", hit, left)).toBe(0);
      expect(finish("wild-double", hit, left)).toBeNull();
    }
    // A single busts with House Rules, and wins with Wild Double once there is little enough left.
    // The doubles still finish.
    const S10: Hit = { ring: "single", segment: 10, score: 10 };
    const T3: Hit = { ring: "treble", segment: 3, score: 9 };
    expect(finish("house-rules", S10, 10)).toBeNull();
    expect(finish("wild-double", S10, 10)).toBe(0);
    expect(finish("wild-double", T3, 9)).toBe(0);
    expect(finish("wild-double", S20, 20)).toBeNull();
    for (const id of ["house-rules", "wild-double"]) {
      expect(finish(id, D20, 40)).toBe(0);
      for (const hit of [T20, S20, OUTER_BULL]) {
        expect(owning(id).score(hit, {}, THEIRS).canFinish, id).toBe(false);
      }
    }
  });

  it("Lucky Bounce forgives two busts a leg: the dart scores nothing and the visit goes on", () => {
    const pipeline = owning("lucky-bounce");
    const saved = play(pipeline, [T20, T20], 0, 101);
    expect(currentLeg(saved.match).current?.darts).toHaveLength(2);
    expect(currentLeg(saved.match).scores[0]).toBe(41);
    expect(saved.states["lucky-bounce"]).toBe(1);
    expect(saved.paid[1]).toBe(0);
    // The third bust of the leg counts, and takes the darts of its visit back.
    const S5: Hit = { ring: "single", segment: 5, score: 5 };
    const thrice = play(pipeline, [T20, T20, T20, S5, T20], 0, 101);
    const busts = currentLeg(thrice.match).visits.flatMap((v) => (v.player === 0 ? [v.bust] : []));
    expect(busts).toEqual([null, "below-zero"]);
    expect(currentLeg(thrice.match).scores[0]).toBe(41);
    // A dart that doesn't bust spends nothing, and a new leg starts again.
    expect(play(pipeline, [T20]).states["lucky-bounce"]).toBe(0);
    const S1: Hit = { ring: "single", segment: 1, score: 1 };
    const won = play(pipeline, [T20, T20, S1, D20], 0, 101);
    expect(won.match.winner).toBe(0);
    expect(won.states["lucky-bounce"]).toBe(0);
  });

  it("Cannonballs score the bull and the outer bull 30% more", () => {
    const pipeline = owning("cannonballs");
    expect(pipeline.score(BULL, {}, own()).hit.score).toBe(65);
    // 32.5 rounds up.
    expect(pipeline.score(OUTER_BULL, {}, own()).hit.score).toBe(33);
    expect(pipeline.score(T20, {}, own()).hit.score).toBe(60);
    // The bull still finishes, now from 65.
    expect(play(pipeline, [BULL], 0, 65).match.winner).toBe(0);
  });
});

describe("the economy upgrades", () => {
  it("Pint Money pays 3 more gold for each double and bull the player hits", () => {
    const hits = [S20, D20, BULL];
    const plain = play(owning(), hits).paid;
    const pint = play(owning("pint-money"), hits).paid;
    expect(pint.map((g, i) => g - (plain[i] ?? 0))).toEqual([0, 3, 3]);
  });

  it("Pint Money pays more with each level: 3, 5 and 7", () => {
    for (const [level, gold] of [
      [1, 3],
      [2, 5],
      [3, 7],
    ] as const) {
      expect(goldAdded("pint-money", [S20, D20, BULL], level)).toEqual([0, gold, gold]);
    }
  });

  it("Bull Market pays 4 more gold for each bull and outer bull", () => {
    expect(goldAdded("bull-market", [OUTER_BULL, BULL, D20])).toEqual([4, 4, 0]);
  });

  it("Silver Service pays 2 more gold for each treble", () => {
    expect(goldAdded("silver-service", [T20, S20, T19])).toEqual([2, 0, 2]);
  });

  it("Same Again pays 2 more gold for a dart in the number the dart before it hit, in the visit", () => {
    // The single 20 repeats the treble 20. The next visit's first dart follows no dart.
    expect(goldAdded("same-again", [T20, S20, T19, T19, T19, D20])).toEqual([0, 2, 0, 0, 2, 0]);
    // The bulls are one number, and a miss breaks the row.
    expect(goldAdded("same-again", [BULL, OUTER_BULL, MISS])).toEqual([0, 2, 0]);
    expect(goldAdded("same-again", [S20, MISS, S20])).toEqual([0, 0, 0]);
  });

  it("Crowd Pleaser pays 2 more gold a dart once the crowd is at 60 of 100", () => {
    // The crowd starts at 30 and a treble lifts it by 6, so it is at 60 for the sixth dart: 30, 36,
    // 42, then 48 and the 180's 30 more.
    const hits = [T20, T20, T20, S20, S20, S20];
    const level = (n: number) => play(owning(), hits.slice(0, n)).economy.crowd;
    expect([level(2), level(3)]).toEqual([42, 78]);
    expect(goldAdded("crowd-pleaser", hits)).toEqual([0, 0, 0, 2, 2, 2]);
  });

  it("Prize Cheque pays 15 more gold for a checkout", () => {
    const paid = (r: ReturnType<typeof play>, kind: Reward["kind"]) =>
      r.rewards.filter((w) => w.kind === kind).reduce((s, w) => s + w.gold, 0);
    const [plain, prize] = [play(owning(), NINE_DARTS), play(owning("prize-cheque"), NINE_DARTS)];
    for (const [kind, more] of [
      ["dart", 0],
      ["visit", 0],
      ["maximum", 0],
      ["checkout", 15],
    ] as const) {
      expect(paid(prize, kind) - paid(plain, kind), kind).toBe(more);
    }
  });

  it("Encore pays 10 gold for a visit of 100 or more, and nothing for less or for a bust", () => {
    const paid = (hits: readonly Hit[], ...ids: string[]) =>
      play(owning(...ids), hits)
        .rewards.filter((w) => w.kind === "visit")
        .map((w) => w.gold);
    // 100 exactly, then 99, then 180: the visits in between pay nothing, and no reward is made.
    expect(paid([T20, S20, S20, T19, S20, S20, T20, T20, T20], "encore")).toEqual([10, 10]);
    expect(paid([T19, S20, S20], "encore")).toEqual([]);
    // Without it a visit is never a reward, whatever it scores.
    expect(paid(NINE_DARTS)).toEqual([]);
    // 180, 180 and then 141 - 180: the third visit busts.
    expect(paid([...Array.from({ length: 9 }, () => T20)], "encore")).toEqual([10, 10]);
    // The crowd and Golden Arrows leave it as it is.
    expect(paid([T20, T20, T20, T20, T20, T20], "encore", "golden-arrows")).toEqual([10, 10]);
  });

  it("Golden Arrows doubles what each dart pays, and not the bonuses", () => {
    const plain = play(owning(), NINE_DARTS);
    const golden = play(owning("golden-arrows"), NINE_DARTS);
    const of = (r: ReturnType<typeof play>, kind: string) =>
      r.rewards.filter((w) => w.kind === kind).map((w) => w.gold);
    expect(of(golden, "maximum")).toEqual(of(plain, "maximum"));
    expect(of(golden, "checkout")).toEqual(of(plain, "checkout"));
    // The first visit has no streak, so nothing is rounded: 4 a treble becomes 8.
    expect(of(plain, "dart").slice(0, 3)).toEqual([4, 4, 4]);
    expect(of(golden, "dart").slice(0, 3)).toEqual([8, 8, 8]);
  });

  it("Tab Runner pays 1 more gold a dart for each level of the hot streak", () => {
    // A 180 lifts the streak to 1, so the next visit's darts pay 1 more each, and the one after
    // that 2 more.
    const hits = [T20, T20, T20, T20, T20, T20, S20, S20, S20];
    const plain = play(owning(), hits).paid;
    const tab = play(owning("tab-runner"), hits).paid;
    expect(tab.map((g, i) => g - (plain[i] ?? 0))).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2]);
  });

  it("Tip Jar pays 15% of the gold held on a checkout, at most 40", () => {
    const finish = NINE_DARTS;
    const checkoutGold = (r: ReturnType<typeof play>): number => {
      expect(r.match.winner).toBe(0);
      const bonus = r.rewards.filter((w) => w.kind === "checkout");
      expect(bonus).toHaveLength(1);
      return bonus[0]?.gold ?? 0;
    };
    for (const [start, want] of [
      [0, null],
      [100, null],
      [1000, 40],
    ] as const) {
      const plain = play(owning(), finish, start);
      const tip = play(owning("tip-jar"), finish, start);
      // The interest is on the gold held when the checkout pays: after the visit's darts.
      const held = plain.economy.gold - checkoutGold(plain);
      const interest = want ?? Math.floor(held * 0.15);
      expect(interest).toBeGreaterThan(0);
      expect(interest).toBeLessThanOrEqual(40);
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
  const darts = ["top-shelf-only", "spare-flight"];

  it("Short Leg's 301 is nearly gone in one visit of four with Top Shelf Only and Spare Flight", () => {
    const pipeline = withTwist("short-leg", darts);
    expect(startOf(pipeline)).toBe(301);
    // Two trebles at 40% more leave 133, from where every dart scores as usual, and the third dart
    // scored, so a fourth follows: 53 left. A single 13 and the double 20 check out in the next visit.
    const S13: Hit = { ring: "single", segment: 13, score: 13 };
    const first = [T20, T20, T20, S20];
    const won = play(pipeline, [...first, S13, D20], 0, startOf(pipeline));
    expect(won.match.winner).toBe(0);
    const mine = currentLeg(won.match).visits.filter((v) => v.player === 0);
    expect(mine).toHaveLength(2);
    expect(mine[0]).toMatchObject({ dartsAllowed: 4, scored: 248 });
    // The leg is over, so the next leg gets its spare dart again.
    expect(won.states["spare-flight"]).toBe(0);
    // Without Spare Flight the visit stops on 73; without Top Shelf Only the same darts score 200.
    const noSpare = play(withTwist("short-leg", ["top-shelf-only"]), first, 0, 301);
    expect(currentLeg(noSpare.match).visits[0]).toMatchObject({ dartsAllowed: 3, scored: 228 });
    const plain = play(withTwist("short-leg", ["spare-flight"]), first, 0, 301);
    expect(currentLeg(plain.match).scores[0]).toBe(101);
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
    // Tip Jar's interest is capped before Happy Hour doubles it: 40 on 1,000 gold held, so 80.
    // 501 in nine darts, the checkout in the third visit, inside the happy hour.
    const finish = NINE_DARTS;
    const checkout = (ids: readonly string[]) => {
      const r = play(withTwist("happy-hour", ids), finish, 1000);
      expect(r.match.winner).toBe(0);
      return r.rewards.filter((w) => w.kind === "checkout").reduce((sum, w) => sum + w.gold, 0);
    };
    expect(checkout(["tip-jar"]) - checkout([])).toBe(80);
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
const TIMES = ["", "Once", "Twice", "Three times", "Four times"];
const COUNTS = ["", "one", "two", "three"];

/**
 * What each factory's description must say, worked out from its numbers. A retune that changes a
 * number without its text fails here.
 */
const PHRASES: Record<string, (n: Readonly<Record<string, number>>) => string[]> = {
  "ring-scale": (n) => [
    ...(new Set(Object.values(n)).size === 1
      ? ["every ring of yours is"]
      : Object.entries(n)
          .filter(([, f]) => f !== 1)
          // Your bull and outer bull: one "your" does for both.
          .map(([ring]) => `${ring === "outerBull" ? "" : "our "}${RING_WORDS[ring]}`)),
    ...Object.values(n)
      .filter((f) => f !== 1)
      .map((f) => `${percent(f - 1)}`),
    Object.values(n).every((f) => f >= 1) ? "wider" : "narrower",
  ],
  "ring-pull": (n) => [
    `${percent(n.pull ?? 0)} of the way`,
    // The circle it pulls to is a ring's middle line, or 1 mm from the bull's centre.
    `within ${n.reachMm} mm of your ${
      n.radiusMm === 1 ? "outer bull" : n.radiusMm === 103 ? "treble ring" : "double ring"
    }`,
  ],
  "segment-value": (n) => [`your ${n.segment} is worth ${n.value}`],
  "treble-trade": (n) => [
    `treble ring is ${percent(1 - (n.width ?? 1))} narrower`,
    `trebles score ${percent((n.score ?? 1) - 1)} more`,
  ],
  "closing-steady": (n) => [
    `ith ${n.upTo} or less left`,
    `sways ${percent(1 - (n.factor ?? 1))} less`,
  ],
  "first-dart-steady": (n) => [
    `sways ${percent(1 - (n.factor ?? 1))} less for the first dart of each visit`,
  ],
  "treble-steady": (n) => [
    `every treble you hit makes the aim sway ${percent(1 - (n.factor ?? 1))} less`,
    "that visit",
  ],
  "comeback-steady": (n) => [
    `after a visit under ${n.under}`,
    `sways ${percent(1 - (n.factor ?? 1))} less on your next one`,
  ],
  "scatter-scale": (n) => [`stray ${percent(1 - (n.factor ?? 1))} less`],
  "visit-time": (n) => [`${(n.ms ?? 0) / 1000} more seconds for each visit`],
  "hazard-ease": (n) => [
    `turns ${percent(1 - (n.spin ?? 1))} slower`,
    `trails the mouse ${percent(1 - (n.lag ?? 1))} less`,
  ],
  "early-score": ({ above, ...rings }) => [
    `ith more than ${above} left`,
    ...(PHRASES["ring-score"]?.(rings) ?? []),
  ],
  "ring-finish": (n) => {
    const on = Object.entries(n).flatMap(([ring, one]) => (one === 1 ? [ring] : []));
    return [
      "finish a leg on",
      ...on.map((r) => `${r === "treble" ? "any" : "the"} ${RING_WORDS[r]}`),
    ];
  },
  "low-finish": (n) => [`ith ${n.upTo} or less left`, "finish a leg on any bed"],
  "bust-guard": (n) => [
    `${TIMES[n.perLeg ?? 0]?.toLowerCase()} a leg`,
    "would bust scores nothing",
  ],
  "checkout-gold": (n) => [`every checkout pays ${n.checkout} more gold`],
  "visit-gold": (n) => [`a visit that scores ${n.atLeast} or more pays ${n.gold} gold`],
  "gold-scale": (n) => [
    ...(n.dart === 2 ? ["every dart that pays gold pays double"] : []),
    ...(n.checkout !== 1 ? [`heckouts pay ${percent((n.checkout ?? 1) - 1)} more gold`] : []),
  ],
  "crowd-gold": (n) => [`at least ${n.atLeast}% full`, `pays ${n.gold} more`],
  "repeat-gold": (n) => ["the same number as the one before it", `pays ${n.gold} more gold`],
  "last-dart-score": (n) => [
    `ith more than ${n.above} left`,
    `last dart of each visit scores ${percent((n.factor ?? 1) - 1)} more`,
  ],
  "same-number-score": (n) => [
    `ith more than ${n.above} left`,
    `same number as the one before it in the visit scores ${percent((n.factor ?? 1) - 1)} more`,
  ],
  "lower-number-score": (n) => [
    `ith more than ${n.above} left`,
    `lower number than the one before it in the visit scores ${percent((n.factor ?? 1) - 1)} more`,
  ],
  "after-bull-score": (n) => [
    `ith more than ${n.above} left`,
    `right after a bull or an outer bull scores ${percent((n.factor ?? 1) - 1)} more`,
  ],
  "best-again": (n) => [`ith more than ${n.above} left`, "last dart", "best one before it"],
  "bull-bet": (n) => [
    `ith more than ${n.above} left`,
    `your bull is worth ${50 * (n.bull ?? 1)} and your outer bull nothing`,
  ],
  "answer-back": (n) => [
    `rival scores ${n.atLeast} or more`,
    `trebles score ${percent((n.factor ?? 1) - 1)} more next visit`,
    `more than ${n.above} left`,
  ],
  "later-darts-steady": (n) => [
    `From dart two, the aim sways ${percent(1 - (n.factor ?? 1))} less`,
  ],
  "crowd-steady": (n) => [`up to ${percent(1 - (n.factor ?? 1))} less when it is full`],
  "due-treble": (n) => [
    `without a treble widens your treble ring by ${percent(n.step ?? 0)}`,
    `up to ${percent(n.most ?? 0)}`,
  ],
  "treble-pull": (n) => [
    `within ${n.reachMm} mm of your treble ring`,
    `${percent(n.pull ?? 0)} of the way`,
  ],
  seating: (n) => [`the ${n.left} and the ${n.right} sit on either side of the ${n.middle}`],
  "last-dart-finish": (n) => [`ith ${n.upTo} or less left`, "last dart", "on any bed"],
  shanghai: () => ["a single, a double and a treble of one number"],
  "make-up-dart": (n) => [`after a visit under ${n.under}`, "your next visit gets one more dart"],
  "one-more-dart": (n) => [
    `${COUNTS[n.darts ?? 0]} more dart every visit`,
    `ith more than ${n.above} left your trebles only score double`,
  ],
  "exact-gold": (n) => [`first visit of exactly ${n.points}`, `pays ${n.gold} gold`],
  "round-gold": (n) => ["a round number", `pays ${n.gold} gold`],
  "hazard-gold": (n) => [`pays ${n.gold} more for every hazard that has built up`],
  "sway-scale": (n) => [`sways ${percent(1 - (n.factor ?? 1))} less`],
  "sway-pace": (n) => [`${percent(1 - (n.factor ?? 1))} slower`],
  "finish-steady": (n) => [
    `sways ${percent(1 - (n.factor ?? 1))} less`,
    "your next dart can win the leg",
  ],
  "breath-bonus": (n) => [`${n.ms?.toLocaleString("en-US")} ms longer`],
  "ring-score": (n) =>
    Object.entries(n)
      .filter(([, f]) => f !== 1)
      .flatMap(([ring, f]) => {
        const one = ring === "bull" || ring === "outerBull";
        if (one) return [RING_WORDS[ring] ?? ring, f === 2 ? "double" : `${percent(f - 1)} more`];
        if (f === 0) return [`${RING_WORDS[ring]?.slice(1)}s score 0`];
        return [
          `${RING_WORDS[ring]?.slice(1)}s score ${percent(f - 1)} ${f > 1 ? "more" : "less"}`,
        ];
      }),
  "extra-dart": (n) => [
    `${TIMES[n.perLeg ?? 0] ?? `${n.perLeg} times`} a leg`,
    `${COUNTS[n.darts ?? 0]} more dart${(n.darts ?? 0) > 1 ? "s" : ""}`,
  ],
  "ring-gold": (n) =>
    Object.entries(n)
      .filter(([, g]) => g > 0)
      .flatMap(([ring, g], _, all) =>
        all.length === 5
          ? ["Each dart that pays gold", `${g} more`]
          : [RING_WORDS[ring] ?? ring, `${g} more gold`],
      ),
  "streak-gold": (n) => [`${n.goldPerLevel} more gold for every streak level`],
  "checkout-interest": (n) => [
    `${percent(n.rate ?? 0)} of the gold you hold`,
    `up to ${n.max} more`,
  ],
};

describe("the upgrades' descriptions", () => {
  it("say the numbers their effects use at every level, so a retune can't leave the text behind", () => {
    for (const def of [...GAME_CONTENT.ofKind("upgrade"), ...GAME_CONTENT.ofKind("bonus")]) {
      const phrases = PHRASES[def.effect.type];
      expect(phrases, `no phrases for ${def.effect.type}`).toBeDefined();
      for (let level = 1; level <= maxLevel(def); level++) {
        const { description, numbers } = levelOf(def, level);
        const said = phrases?.({ ...def.effect.numbers, ...numbers }) ?? [];
        expect(said.length, def.id).toBeGreaterThan(0);
        for (const phrase of said) expect(description, `${def.id} ${level}`).toContain(phrase);
      }
    }
  });

  it("are one sentence short enough for a card", () => {
    for (const def of [...GAME_CONTENT.ofKind("upgrade"), ...GAME_CONTENT.ofKind("bonus")]) {
      for (let level = 1; level <= maxLevel(def); level++) {
        const { description } = levelOf(def, level);
        expect(description.length, def.id).toBeLessThanOrEqual(130);
        expect(description, def.id).toMatch(/\.$/);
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
