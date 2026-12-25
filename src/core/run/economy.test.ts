import { describe, expect, it } from "vitest";
import type { Hit } from "../board/hit-test";
import { ECONOMY, type EconomyTable } from "../content/economy";
import { goldMultiplier, segmentBounty, streakTip } from "../content/fixtures";
import { GAME_CONTENT } from "../content/game";
import type { EffectFactory } from "../content/schema";
import { createPipeline, type EffectPipeline } from "../effects/pipeline";
import { type MatchConfig, type MatchState, reduce, startMatch } from "../match/match";
import type { DartRules } from "../match/rules";
import {
  crowdMultiplier,
  type EconomyState,
  earn,
  type Reward,
  startEconomy,
  streakMultiplier,
  summarizeEconomy,
  WALLET_MAX,
  type Wallet,
} from "./economy";

/** A dart in the usual notation: T20, D16, S5, 25, BULL, MISS. */
function hit(code: string): Hit {
  if (code === "MISS") return { ring: "miss", segment: null, score: 0 };
  if (code === "BULL") return { ring: "bull", segment: null, score: 50 };
  if (code === "25") return { ring: "outer-bull", segment: null, score: 25 };
  const segment = Number(code.slice(1));
  const rings = { S: ["single", 1], D: ["double", 2], T: ["treble", 3] } as const;
  const bed = rings[code[0] as keyof typeof rings];
  if (bed === undefined || !(segment >= 1 && segment <= 20)) throw new Error(`no bed ${code}`);
  return { ring: bed[0], segment, score: segment * bed[1] };
}

interface LegOptions {
  readonly table?: EconomyTable;
  readonly match?: Partial<MatchConfig>;
  readonly pipeline?: EffectPipeline;
  readonly wallet?: Wallet;
}

/**
 * A leg where each dart is counted by the match and then paid for by the economy, as play does,
 * with player 0 earning. One player by default, so every visit is the player's.
 */
function leg(options: LegOptions = {}) {
  const table = options.table ?? ECONOMY;
  let match: MatchState = startMatch({ players: 1, startScore: 1001, ...options.match }).state;
  let economy: EconomyState = startEconomy(table, options.wallet);
  const paid: Reward[] = [];
  return {
    get economy() {
      return economy;
    },
    paid,
    /** Throws darts in order, and returns the rewards they paid. */
    throw(...codes: string[]): Reward[] {
      return codes.flatMap((code) => this.bent(hit(code), {}));
    },
    /** Throws one dart with its rules bent. */
    bent(dart: Hit, rules: Partial<DartRules>): Reward[] {
      const step = reduce(match, { type: "throw", hit: dart, rules });
      match = step.state;
      const earned = earn(economy, table, step.events, {
        owner: 0,
        ...(options.pipeline === undefined ? {} : { pipeline: options.pipeline }),
      });
      economy = earned.economy;
      paid.push(...earned.rewards);
      return [...earned.rewards];
    },
  };
}

const gold = (rewards: readonly Reward[]): number[] => rewards.map((r) => r.gold);

describe("gold per hit", () => {
  it("pays each ring its gold from the table, and nothing for a miss", () => {
    const l = leg();
    // 6 points: no streak, so every dart pays its ring's gold as it is.
    expect(gold(l.throw("S1", "D1", "T1"))).toEqual([1, 3, 4]);
    expect(l.economy.streak).toBe(0);
    expect(gold(l.throw("25", "BULL"))).toEqual([3, 6]);
    expect(l.throw("MISS")).toEqual([]);
    expect(l.economy.gold).toBe(1 + 3 + 4 + 3 + 6);
    expect(l.paid.every((r) => r.kind === "dart")).toBe(true);
  });

  it("starts from the wallet the run brings, and adds to it", () => {
    const l = leg({ wallet: { gold: 50, score: 900 } });
    expect(l.economy).toEqual({ gold: 50, score: 900, crowd: 30, streak: 0 });
    l.throw("S20");
    expect(l.economy.gold).toBe(51);
    expect(l.economy.score).toBe(900 + 26);
  });

  it("stops the gold and the run score at the wallet's top", () => {
    const l = leg({ wallet: { gold: WALLET_MAX - 2, score: WALLET_MAX - 10 } });
    // The treble would pay 4 gold and 78 run score, but the wallet takes only 2 and 10, and the
    // reward says so.
    expect(l.throw("T20")).toEqual([{ kind: "dart", gold: 2, score: 10 }]);
    expect(l.economy).toMatchObject({ gold: WALLET_MAX, score: WALLET_MAX });
    // Full, it takes nothing more, and the darts and the 180 they make say they paid nothing.
    expect(l.throw("T20", "T20")).toEqual([
      { kind: "dart", gold: 0, score: 0 },
      { kind: "dart", gold: 0, score: 0 },
      { kind: "maximum", gold: 0, score: 0 },
    ]);
    expect(l.economy).toMatchObject({ gold: WALLET_MAX, score: WALLET_MAX });
  });

  it("keeps what a busted visit's earlier darts paid", () => {
    // Deliberate: each dart pays when it sticks, and a bust costs the meters, not the pay. So the
    // run score keeps points the match threw away with the bust.
    const l = leg({ match: { startScore: 100 } });
    const paid = l.throw("T20", "T20");
    expect(paid.map((r) => r.kind)).toEqual(["dart"]);
    expect(l.economy.gold).toBe(4);
    expect(l.economy.score).toBe(78);
    expect(l.economy.streak).toBe(0);
  });

  it("pays nothing for a dart that scores nothing, but the crowd still sees its ring", () => {
    const l = leg();
    // A treble that an effect scored at 0 ("singles score 0" and the like).
    expect(l.bent({ ring: "treble", segment: 20, score: 0 }, {})).toEqual([]);
    expect(l.economy).toEqual({ gold: 0, score: 0, crowd: 36, streak: 0 });
  });
});

describe("the hot streak", () => {
  it("multiplies dart gold, growing with each scoring visit up to its cap", () => {
    const l = leg();
    // A visit of 100 with no miss scores: the streak grows when it ends.
    const paidByVisit: number[][] = [];
    for (let v = 0; v < 6; v++) paidByVisit.push(gold(l.throw("T20", "S20", "S20")));
    expect(paidByVisit).toEqual([
      [4, 1, 1], // ×1
      [5, 1, 1], // ×1.25: 1.25 rounds to 1
      [6, 2, 2], // ×1.5: 1.5 rounds up to 2
      [7, 2, 2], // ×1.75
      [8, 2, 2], // ×2, the cap
      [8, 2, 2], // still ×2
    ]);
    expect(l.economy.streak).toBe(4);
    expect(streakMultiplier(ECONOMY, 4)).toBe(2);
  });

  it("resets at once on a miss, so the rest of the visit pays without it", () => {
    const l = leg();
    l.throw("T20", "S20", "S20", "T20", "S20", "S20");
    expect(l.economy.streak).toBe(2);
    expect(gold(l.throw("T20"))).toEqual([6]);
    l.throw("MISS");
    expect(l.economy.streak).toBe(0);
    expect(gold(l.throw("T20"))).toEqual([4]);
    // The visit made 120, but with a miss in it: it doesn't score.
    expect(l.economy.streak).toBe(0);
    l.throw("T20", "S20", "S20");
    expect(l.economy.streak).toBe(1);
  });

  it("resets on a bust and on a visit under 40", () => {
    const low = leg();
    low.throw("T20", "S20", "S20");
    expect(low.economy.streak).toBe(1);
    low.throw("S5", "S5", "S5");
    expect(low.economy.streak).toBe(0);
    // 40 is enough, 39 isn't.
    low.throw("S20", "S10", "S10");
    expect(low.economy.streak).toBe(1);
    low.throw("S20", "S10", "S9");
    expect(low.economy.streak).toBe(0);

    const bust = leg({ match: { startScore: 150 } });
    bust.throw("T20", "S20", "S20");
    expect(bust.economy.streak).toBe(1);
    // On 50: T20 busts.
    expect(bust.throw("T20")).toEqual([]);
    expect(bust.economy.streak).toBe(0);
  });
});

describe("the crowd", () => {
  it("rises on good darts, falls on misses and busts, and stays from 0 to 100", () => {
    const l = leg({ match: { startScore: 501 } });
    expect(l.economy.crowd).toBe(30);
    l.throw("T20");
    expect(l.economy.crowd).toBe(36);
    l.throw("D20");
    expect(l.economy.crowd).toBe(41);
    l.throw("S20");
    expect(l.economy.crowd).toBe(42);
    l.throw("BULL", "25");
    expect(l.economy.crowd).toBe(54);
    l.throw("MISS");
    expect(l.economy.crowd).toBe(44);
    for (let i = 0; i < 9; i++) l.throw("MISS");
    expect(l.economy.crowd).toBe(0);
    // The player is on 501 - 120 - 75 = 306. A 180 takes the crowd to 18 and lifts it by 30, two
    // more trebles leave 6, and a third busts.
    l.throw("T20", "T20", "T20", "T20", "T20");
    expect(l.economy.crowd).toBe(18 + 30 + 12);
    l.throw("T20");
    expect(l.economy.crowd).toBe(35);
  });

  it("pays every score at every crowd and streak as the exact fractions say, halves up", () => {
    /** `top / bottom` to the nearest whole number, halves up, in whole numbers all the way. */
    const rounded = (top: number, bottom: number) => Math.floor((2 * top + bottom) / (2 * bottom));
    const paidFor = (points: number, crowd: number, streak: number, startScore: number) => {
      const { state } = startMatch({ players: 1, startScore });
      const dart: Hit = { ring: "treble", segment: 20, score: points };
      const { events } = reduce(state, { type: "throw", hit: dart, rules: { canFinish: true } });
      return earn({ gold: 0, score: 0, crowd, streak }, ECONOMY, events, { owner: 0 }).rewards;
    };
    // The two from the game: the T20 is worth 103.5. The checkout is worth 45.5 at crowd 82, where the
    // treble has taken it.
    expect(paidFor(60, 38, 1, 1001)).toEqual([{ kind: "dart", gold: 5, score: 104 }]);
    expect(paidFor(75, 76, 0, 75)[1]).toEqual({ kind: "checkout", gold: 46, score: 137 });

    const wrong: string[] = [];
    // Short of 180, whose bonus would move the crowd before the checkout's.
    for (let points = 2; points < 180; points++) {
      for (let crowd = 0; crowd <= 100; crowd++) {
        for (let streak = 0; streak <= 4; streak++) {
          const dart = paidFor(points, crowd, streak, 1001)[0];
          // The streak adds a quarter a level, and the crowd a hundredth a point.
          const score = rounded(points * (4 + streak) * (100 + crowd), 400);
          if (dart?.score !== score) wrong.push(`${points} at ${crowd}, streak ${streak}`);
        }
        const checkout = paidFor(points, crowd, 0, points).find((r) => r.kind === "checkout");
        // 10 gold and a fifth of the points, at the crowd after the treble.
        const after = Math.min(100, crowd + 6);
        const gold = rounded((50 + points) * (100 + after), 500);
        if (checkout?.gold !== gold) wrong.push(`${points} checked out at ${crowd}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("roars after a 180, once its bonus is paid", () => {
    const l = leg();
    l.throw("T20", "T20");
    const rewards = l.throw("T20");
    // Three trebles take the crowd from 30 to 48: the bonus is ×1.48.
    expect(rewards).toEqual([
      { kind: "dart", gold: 4, score: 85 },
      { kind: "maximum", gold: 30, score: 266 },
    ]);
    expect(l.economy.crowd).toBe(48 + 30);
    for (let i = 0; i < 3; i++) l.throw("T20", "T20", "T20");
    expect(l.economy.crowd).toBe(100);
    expect(crowdMultiplier(ECONOMY, 100)).toBe(2);
    expect(crowdMultiplier(ECONOMY, 0)).toBe(1);
  });
});

describe("bonuses", () => {
  it("pays a checkout by the score checked out from, times the crowd", () => {
    const checkout = (startScore: number, ...darts: string[]): Reward | undefined => {
      const l = leg({ match: { startScore } });
      l.throw(...darts);
      return l.paid.find((r) => r.kind === "checkout");
    };
    // 40 on D20: the crowd is at 35, ×1.35. (10 + 0.2 × 40) × 1.35 = 24.3.
    expect(checkout(40, "D20")).toEqual({ kind: "checkout", gold: 24, score: 54 });
    // 100 on T20 D20: the crowd is at 41. (10 + 20) × 1.41 = 42.3.
    expect(checkout(100, "T20", "D20")).toEqual({ kind: "checkout", gold: 42, score: 141 });
    // 170 on T20 T20 BULL: the crowd is at 50. (10 + 34) × 1.5 = 66.
    expect(checkout(170, "T20", "T20", "BULL")).toEqual({
      kind: "checkout",
      gold: 66,
      score: 255,
    });
  });

  it("pays no bonus for a busted visit, however much it had scored", () => {
    const l = leg({ match: { startScore: 182 } });
    l.throw("T20", "T20", "T20");
    expect(l.paid.map((r) => r.kind)).toEqual(["dart", "dart", "dart", "maximum"]);
    const b = leg({ match: { startScore: 180 } });
    // 180 to 0 on a treble isn't a checkout: it busts, and pays no maximum.
    b.throw("T20", "T20", "T20");
    expect(b.paid.map((r) => r.kind)).toEqual(["dart", "dart"]);
    expect(b.economy.crowd).toBe(30 + 12 - 25);
  });
});

describe("a visit's own reward", () => {
  /** Pays 10 gold for a visit of 100 or more. */
  const pipeline = createPipeline([GAME_CONTENT.createEffect("encore", "encore")]);

  it("is offered when the visit ends, and is a reward only when an effect pays for it", () => {
    const l = leg({ pipeline });
    expect(l.throw("T20", "S20").map((r) => r.kind)).toEqual(["dart", "dart"]);
    expect(l.throw("S20")).toMatchObject([{ kind: "dart" }, { kind: "visit", gold: 10, score: 0 }]);
    // 99 isn't enough, and without the effect no visit is ever a reward.
    expect(l.throw("T20", "S20", "S19").map((r) => r.kind)).toEqual(["dart", "dart", "dart"]);
    const plain = leg();
    plain.throw("T20", "S20", "S20");
    expect(plain.paid.map((r) => r.kind)).toEqual(["dart", "dart", "dart"]);
  });

  it("isn't offered for a visit that busts, however much it had scored", () => {
    const l = leg({ pipeline, match: { startScore: 121 } });
    expect(l.throw("T20", "S20", "T20").map((r) => r.kind)).not.toContain("visit");
  });

  it("comes before the bonus of a 180", () => {
    const l = leg({ pipeline });
    const kinds = l.throw("T20", "T20", "T20").map((r) => r.kind);
    expect(kinds).toEqual(["dart", "dart", "dart", "visit", "maximum"]);
  });
});

describe("the run score", () => {
  it("adds each dart's points times the streak and the crowd, and each bonus times the crowd", () => {
    const l = leg();
    // No streak, the crowd at 30 (×1.3): 60 × 1.3 = 78.
    expect(l.throw("T20")).toEqual([{ kind: "dart", gold: 4, score: 78 }]);
    // The crowd at 36, then 37: 20 × 1.36 = 27.2 and 20 × 1.37 = 27.4.
    expect(l.throw("S20", "S20").map((r) => r.score)).toEqual([27, 27]);
    // The streak at 1 (×1.25), the crowd at 38: 19 × 1.25 × 1.38 = 32.8.
    expect(l.throw("S19")).toEqual([{ kind: "dart", gold: 1, score: 33 }]);
    expect(l.economy.score).toBe(78 + 27 + 27 + 33);
  });
});

describe("who earns", () => {
  it("pays the player only: the opponent's darts pay nothing and move neither meter", () => {
    const l = leg({ match: { players: 2, startScore: 501 } });
    l.throw("S20", "S20", "S20");
    const after = l.economy;
    expect(l.throw("T20", "T20", "T20")).toEqual([]);
    expect(l.economy).toEqual(after);
    expect(l.throw("T20")).toHaveLength(1);
  });

  it("treats a forgiven bust as a dart that never scored: no pay, no change to the meters", () => {
    const l = leg({ match: { startScore: 150 } });
    l.throw("T20", "S20", "S20");
    const before = l.economy;
    expect(l.bent(hit("T20"), { forgiveBust: true })).toEqual([]);
    expect(l.economy).toEqual(before);
  });
});

describe("numbers as data", () => {
  it("pays, scales and moves the meters by whatever the table says", () => {
    const table: EconomyTable = {
      ...ECONOMY,
      hit: { ...ECONOMY.hit, gold: { ...ECONOMY.hit.gold, single: 10 }, scorePerPoint: 2 },
      crowd: { ...ECONOMY.crowd, start: 0, full: 3, hit: { ...ECONOMY.crowd.hit, single: 50 } },
      streak: { minVisit: 10, cap: 1, step: 1 },
    };
    const l = leg({ table });
    expect(l.throw("S20")).toEqual([{ kind: "dart", gold: 10, score: 40 }]);
    expect(l.economy.crowd).toBe(50);
    // The crowd at 50 of 100 is ×2 with a full crowd at ×3: 20 × 2 × 2 = 80.
    expect(l.throw("S20", "S1")).toEqual([
      { kind: "dart", gold: 10, score: 80 },
      { kind: "dart", gold: 10, score: 6 },
    ]);
    // The visit made 41, over 10: one level of a step of 1 is ×2, the cap.
    expect(l.economy.streak).toBe(1);
    expect(gold(l.throw("S1", "S1", "S1"))).toEqual([20, 20, 20]);
    expect(l.economy.streak).toBe(0);
    expect(summarizeEconomy(table, l.economy).crowd).toEqual({
      level: 100,
      max: 100,
      multiplier: 3,
    });
  });

  it("gives the same economy for the same darts", () => {
    const darts = ["T20", "S20", "MISS", "T19", "T19", "S19", "D5", "BULL", "25"];
    const a = leg();
    const b = leg();
    a.throw(...darts);
    b.throw(...darts);
    expect(a.paid).toEqual(b.paid);
    expect(a.economy).toEqual(b.economy);
  });
});

describe("effects on rewards", () => {
  const make = (factory: EffectFactory, numbers: Record<string, number>, id = factory.type) =>
    factory.create({ id, priority: factory.priority, scope: factory.scope, numbers });

  it("lets an effect scale the gold of every reward, bonuses included", () => {
    const pipeline = createPipeline([make(goldMultiplier, { factor: 2 })]);
    const plain = leg();
    const doubled = leg({ pipeline });
    for (const l of [plain, doubled]) l.throw("T20", "T20", "T20", "S1");
    // The 180 pays 20 × 1.48 = 29.6, and the single on a streak of 1 pays 1.25. Each is rounded
    // after the effect: 59.2 and 2.5 are 59 and 3.
    expect(gold(plain.paid)).toEqual([4, 4, 4, 30, 1]);
    expect(gold(doubled.paid)).toEqual([8, 8, 8, 59, 3]);
    expect(doubled.paid.map((r) => r.score)).toEqual(plain.paid.map((r) => r.score));
    expect(doubled.paid.map((r) => r.kind)).toEqual(["dart", "dart", "dart", "maximum", "dart"]);
  });

  it("runs reward effects in priority order, and rounds once at the end", () => {
    // The bounty adds 1.5 gold to a dart in the 20, then the multiplier doubles it all.
    const pipeline = createPipeline([
      make(goldMultiplier, { factor: 2 }),
      make(segmentBounty, { segment: 20, gold: 1.5 }),
    ]);
    const l = leg({ pipeline });
    expect(gold(l.throw("S20", "S19"))).toEqual([(1 + 1.5) * 2, 2]);
  });

  it("shows the hooks a frozen copy of the meters, which they can't change", () => {
    const seen: EconomyState[] = [];
    const meddler = createPipeline([
      {
        id: "meddler",
        priority: 0,
        initialState: null,
        modifyReward: (r, { economy }) => {
          seen.push(economy);
          (economy as { gold: number }).gold = 1000;
          return r;
        },
      },
    ]);
    const l = leg({ pipeline: meddler });
    expect(() => l.throw("T20")).toThrow(/effect "meddler" \(modifyReward\)/);
    expect(Object.isFrozen(seen[0])).toBe(true);
    expect(l.economy.gold).toBe(0);
  });

  it("shows the hooks the meters the reward was worked out from", () => {
    const pipeline = createPipeline([make(streakTip, { perLevel: 10 })]);
    const l = leg({ pipeline });
    expect(gold(l.throw("T20", "S20", "S20"))).toEqual([4, 1, 1]);
    // On a streak of 1: T20 pays 4 × 1.25 = 5, plus 10 for the level.
    expect(gold(l.throw("T20"))).toEqual([15]);
  });
});
