import { describe, expect, it } from "vitest";
import type { Hit } from "../board/hit-test";
import { ECONOMY } from "../content/economy";
import { GAME_CONTENT } from "../content/game";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { TWIST_CONTENT } from "../content/twists";
import { createPipeline } from "../effects/pipeline";
import { currentLeg, reduce, startMatch } from "../match/match";
import type { DartRules } from "../match/rules";
import { createRng } from "../rng";
import { autoplay } from "./autoplay";
import { earnBase, startBasePay } from "./base-pay";
import { earn, startEconomy } from "./economy";
import { type RunState, startRun } from "./run";
import { type RunSession, resumeRunSession } from "./session";
import { ownedEffects } from "./shop";

const OPTIONS = { ladder: PLACEHOLDER_LADDER };
const STEP = 1000 / 60;
const MISS: Hit = { ring: "miss", segment: null, score: 0 };
const treble = (segment: number, score = 3 * segment): Hit => ({ ring: "treble", segment, score });
const single = (segment: number, score = segment): Hit => ({ ring: "single", segment, score });
const D16: Hit = { ring: "double", segment: 16, score: 32 };
const BULL: Hit = { ring: "bull", segment: null, score: 50 };

/** The upgrades that only change what darts pay. Four of them at once also give the Gold set. */
const GOLD = [
  "pint-money",
  "bull-market",
  "prize-cheque",
  "tab-runner",
  "silver-service",
  "same-again",
  "tip-jar",
  "crowd-pleaser",
  "encore",
  "golden-arrows",
];

type Throw = readonly [hit: Hit, rules?: Partial<DartRules>];

/** What `darts` pay a player who owns `upgrades`, against a card with `twist`, and the base pay. */
function pay(darts: readonly Throw[], upgrades: readonly string[] = [], twist?: string) {
  const pipeline = createPipeline([
    ...ownedEffects({ upgrades, levels: {} }, GAME_CONTENT),
    ...(twist === undefined ? [] : [GAME_CONTENT.createEffect(twist)]),
  ]);
  let match = startMatch({ players: 1, startScore: 501 }).state;
  let states = pipeline.initialStates();
  let economy = startEconomy(ECONOMY);
  let base = startBasePay(ECONOMY);
  const rng = createRng("base-pay");
  for (const [hit, rules = {}] of darts) {
    const { current, scores } = currentLeg(match);
    const index = current?.darts.length ?? 0;
    const remaining = scores[0] ?? 0;
    const step = reduce(match, { type: "throw", hit, rules });
    match = step.state;
    economy = earn(economy, ECONOMY, step.events, { owner: 0, pipeline, states }).economy;
    base = earnBase(base, ECONOMY, step.events, { owner: 0, pipeline, states, dartsPerVisit: 3 });
    const dart = { player: 0, own: true, leg: 0, index, dartsAllowed: 3, remaining };
    states = pipeline.afterDart(step.events, states, dart, { rng, owner: 0 });
  }
  return { gold: economy.gold, base: base.gold };
}

/** A leg of 501: a 180 on a warm crowd, the bull twice, a repeat, a miss, and 32 out. */
const LEG: readonly Throw[] = [
  [treble(20)],
  [treble(20)],
  [treble(20)],
  [BULL],
  [BULL],
  [single(20)],
  [treble(19)],
  [treble(19)],
  [MISS],
  [single(20)],
  [single(20)],
  [single(15)],
  [D16],
];

describe("the base pay", () => {
  it("is what the leg paid when the player owns nothing, whatever the twist", () => {
    for (const twist of [undefined, ...TWIST_CONTENT.map((t) => t.id)]) {
      const leg = pay(LEG, [], twist);
      expect(leg.base, twist).toBe(leg.gold);
    }
  });

  it("is the same with and without gold upgrades for the same darts", () => {
    const { base } = pay(LEG);
    for (const id of GOLD) {
      const leg = pay(LEG, [id]);
      expect(leg.gold, id).toBeGreaterThan(base);
      expect(leg.base, id).toBe(base);
    }
    // And with a full case of them, the set bonuses included.
    const full = pay(LEG, ["silver-service", "golden-arrows", "prize-cheque", "bull-market"]);
    expect(full.gold).toBeGreaterThan(1.5 * base);
    expect(full.base).toBe(base);
  });

  it("counts the twist of the opponent's card, once, with upgrades too", () => {
    const plain = pay(LEG);
    const happy = pay(LEG, [], "happy-hour");
    expect(happy.base).toBeGreaterThan(plain.base);
    const both = pay(LEG, ["golden-arrows", "silver-service"], "happy-hour");
    expect(both.gold).toBeGreaterThan(happy.gold);
    expect(both.base).toBe(happy.base);
  });

  it("takes darts at the board's plain values, whatever upgrades made of them", () => {
    // Three treble 5s that count 180 pay the bonus of a 180. The base pay has a visit of 45.
    const five = [treble(5, 60)] as const;
    const boosted = pay([five, five, five]);
    expect(boosted.gold).toBeGreaterThan(boosted.base);
    expect(boosted.base).toBe(pay([[treble(5)], [treble(5)], [treble(5)]]).gold);
    // Singles an upgrade made worthless still pay in it.
    const nothing = pay([[single(20, 0)], [single(20, 0)], [single(20, 0)]]);
    expect(nothing.gold).toBe(0);
    expect(nothing.base).toBe(3);
  });

  it("leaves out a dart that upgrades added to the visit", () => {
    const visit: Throw[] = [[single(20), { extraDarts: 1 }], [single(20)], [single(20)]];
    const four = pay([...visit, [treble(20)]]);
    expect(four.gold).toBe(3 + 4);
    expect(four.base).toBe(3);
    // The next visit counts again.
    expect(pay([...visit, [treble(20)], [single(20)]]).base).toBe(4);
  });
});

describe("the base pay of a run", () => {
  /** Plays a run that owns `upgrades` from the start, and buys nothing. */
  function play(upgrades: readonly string[]): RunSession {
    const run: RunState = { ...startRun("fixture-v10-2", PLACEHOLDER_LADDER), upgrades };
    const session = resumeRunSession({ run, leg: null }, OPTIONS);
    autoplay(session, 400_000, STEP, () => {}, "riskier");
    return session;
  }

  it("is kept leg by leg, with the card's gold, and doesn't change with gold upgrades", {
    timeout: 60_000,
  }, () => {
    const plain = play([]).run.results.map((r) => r.tally);
    expect(plain.length).toBeGreaterThan(3);
    expect(plain.some((t) => t?.risk === "riskier")).toBe(true);
    for (const t of plain) expect(t?.basePay).toBe(t?.gold);

    const rich = play(["silver-service", "golden-arrows"]).run.results.map((r) => r.tally);
    expect(rich.map((t) => t?.basePay)).toEqual(plain.map((t) => t?.basePay));
    rich.forEach((t, i) => {
      expect(t?.gold).toBeGreaterThan(plain[i]?.gold ?? Number.POSITIVE_INFINITY);
    });
  });
});
