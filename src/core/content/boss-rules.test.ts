import { describe, expect, it } from "vitest";
import { checkoutSolver, findCheckoutAcross } from "../ai/checkout";
import { createBoardGeometry, NO_MODIFIERS, STANDARD_ORDER } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import type { DartInfo, Effect } from "../effects/effect";
import { createPipeline, type EffectPipeline, type EffectStates } from "../effects/pipeline";
import { currentLeg, type MatchState, reduce, startMatch } from "../match/match";
import { calmConditions, leastVisitMs } from "../play/conditions";
import {
  DEFAULT_OPPONENT,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  roundsOf,
  routePlan,
  startPlay,
  summarizePlay,
} from "../play/play";
import { createRng } from "../rng";
import { autoplay } from "../run/autoplay";
import { dealLeg } from "../run/deal";
import { quirkInfo, type RunState, startRun } from "../run/run";
import { decodeRunSave, encodeRunSave } from "../run/save";
import { resumeRunSession } from "../run/session";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import {
  BOSS_RULE_CONTENT,
  boardMarks,
  bossRuleDetail,
  bossRuleStatus,
  FIRST_QUESTION,
  NO_MARKS,
  type QuizState,
  seconded,
} from "./boss-rules";
import { characterOf } from "./cast";
import { GAME_CONTENT } from "./game";
import { drawPeople, PLACEHOLDER_LADDER } from "./ladder";
import { UPGRADE_CONTENT } from "./upgrades";

const BOARD = createBoardGeometry();
const BEDS = checkoutSolver(BOARD).targets;
const bed = (label: string): Hit => {
  if (label === "miss") return { ring: "miss", segment: null, score: 0 };
  const found = BEDS.find((t) => t.label === label);
  if (found === undefined) throw new Error(`no bed ${label}`);
  return found.hit;
};
const dart = (player: 0 | 1, remaining = 501, index = 0): DartInfo => ({
  player,
  own: player === 0,
  leg: 0,
  index,
  dartsAllowed: 3,
  remaining,
});

/** A leg under way: the player throws first, and `pipeline` counts the darts as in the game. */
interface Leg {
  readonly pipeline: EffectPipeline;
  readonly states: EffectStates;
  readonly match: MatchState;
  readonly seed: string;
}

function start(effects: readonly Effect[], startScore = 100_001, seed = "rules"): Leg {
  const pipeline = createPipeline(effects);
  const { state } = startMatch({ players: 2, startScore });
  return { pipeline, states: pipeline.initialStates(), match: state, seed };
}

/** `leg` after `visits` in turn, each of beds by their labels. */
function play({ pipeline, states, match, seed }: Leg, ...visits: string[]): Leg {
  const rng = createRng(`${seed}/${currentLeg(match).visits.length}`);
  for (const label of visits.flatMap((v) => v.split(" "))) {
    const { current, scores } = currentLeg(match);
    if (current === null) throw new Error("the leg is over");
    const player = current.player === 0 ? 0 : 1;
    const info = dart(player, scores[player], current.darts.length);
    const { sources, ...scored } = pipeline.score(bed(label), states, info);
    const step = reduce(match, { type: "throw", hit: scored.hit, rules: scored });
    const env = { rng, owner: 0, followedAim: () => false };
    states = pipeline.afterDart(step.events, states, info, env, sources);
    match = step.state;
  }
  return { pipeline, states, match, seed };
}

const legAfter = (id: string, ...visits: string[]): Leg =>
  play(start([GAME_CONTENT.createEffect(id)]), ...visits);

const scoreOf = ({ pipeline, states }: Leg, player: 0 | 1, label: string) =>
  pipeline.score(bed(label), states, dart(player)).hit.score;
const scatterOf = ({ pipeline, states }: Leg) =>
  pipeline.conditions(calmConditions(DEFAULT_PLAY_TIMING.visitTimeMs), states).rivalScatter;
const statusOf = (id: string, { states }: Leg) => {
  const state = states[id] ?? null;
  return bossRuleStatus(GAME_CONTENT.get(id), state, state);
};
const marksOf = (id: string, { states }: Leg, yours = true) =>
  boardMarks(GAME_CONTENT.get(id), states[id] ?? null, yours);

const REST = "miss miss miss";
/** The leg's visits and darts as `assertState` gets them. */
function soFar({ match }: Leg) {
  const { visits, current } = currentLeg(match);
  const [mine, rival] = [0, 1].map((player) => ({
    visits: visits.filter((v) => v.player === player),
    darts: current?.player === player ? current.darts : [],
  }));
  return { ...mine, rounds: roundsOf(visits, 0), rival };
}

describe("Quiz Night", () => {
  const id = "quiz-night";
  const quiz = (leg: Leg) => leg.states[id] as QuizState;

  it("throws the rival for one visit when a dart is in the number it asks for, in any ring", () => {
    expect(quiz(legAfter(id))).toEqual({ asks: FIRST_QUESTION, answer: "open", waits: 0 });
    for (const hit of ["S20", "D20", "T20"]) {
      const right = legAfter(id, `S1 ${hit} S5`);
      expect(scatterOf(right), hit).toBeGreaterThan(1);
      // Through her visit, and not a dart longer.
      expect(scatterOf(play(right, "S1 S1"))).toBeGreaterThan(1);
      expect(scatterOf(play(right, "S1 S1 S1"))).toBe(1);
    }
  });

  it("makes her throw better for a visit after one without it", () => {
    const wrong = legAfter(id, "S1 S5 T19");
    expect(quiz(wrong).answer).toBe("wrong");
    expect(scatterOf(wrong)).toBeLessThan(1);
    expect(scatterOf(play(wrong, REST))).toBe(1);
    // It isn't wrong while there are darts left, and her own darts answer nothing.
    expect(scatterOf(legAfter(id, "S1 S5"))).toBe(1);
    expect(quiz(play(wrong, "S20")).answer).toBe("wrong");
  });

  it("asks for another number every round, all of them in time, and the same for the same seed", () => {
    const asked = (seed: string) => {
      let leg = start([GAME_CONTENT.createEffect(id)], 100_001, seed);
      return Array.from({ length: 200 }, () => {
        const { asks } = quiz(leg);
        leg = play(leg, REST, REST);
        return asks;
      });
    };
    const numbers = asked("a");
    expect(asked("a")).toEqual(numbers);
    expect(asked("b")).not.toEqual(numbers);
    expect(numbers.filter((n, i) => n === numbers[i - 1])).toEqual([]);
    expect([...new Set(numbers)].sort((a, b) => a - b)).toEqual(
      [...STANDARD_ORDER].sort((a, b) => a - b),
    );
  });

  it("keeps the easy first question for the player's first visit when the rival throws first", () => {
    const pipeline = createPipeline([GAME_CONTENT.createEffect(id)]);
    const { state } = startMatch({ players: 2, startScore: 100_001, firstStarter: 1 });
    const leg = { pipeline, states: pipeline.initialStates(), match: state, seed: "second" };
    const mine = play(leg, "T20 T20 T20");
    expect(quiz(mine)).toEqual({ asks: FIRST_QUESTION, answer: "open", waits: 0 });
    expect(quiz(play(mine, "S20")).answer).toBe("right");
    expect(quiz(play(mine, REST, REST)).asks).not.toBe(FIRST_QUESTION);
    const check = GAME_CONTENT.createEffect(id).assertState;
    for (const visits of [["T20 T20 T20"], ["T20 T20 T20", REST, REST]]) {
      const now = play(leg, ...visits);
      expect(() => check?.(now.states[id] ?? null, soFar(now) as never)).not.toThrow();
    }
    expect(() => check?.({ asks: 5, answer: "open", waits: 0 }, soFar(mine) as never)).toThrow(
      /first question/,
    );
  });

  it("shows the question on the board and in the HUD until it is answered", () => {
    const open = legAfter(id, "S1");
    expect(marksOf(id, open)).toEqual({ ...NO_MARKS, asked: 20 });
    expect(marksOf(id, open, false)).toEqual(NO_MARKS);
    expect(statusOf(id, open)).toEqual(["The question: 20"]);
    expect(marksOf(id, legAfter(id, "S20"))).toEqual(NO_MARKS);
    expect(statusOf(id, legAfter(id, "S20"))?.join()).toMatch(/^Right/);
    const wrong = legAfter(id, "S1 S1 S1").states[id] ?? null;
    const { effect, ...def } = GAME_CONTENT.get(id);
    const said = (sure: number) =>
      bossRuleStatus(
        { ...def, effect: { ...effect, numbers: { ...effect.numbers, sure } } },
        wrong,
        wrong,
      );
    expect(said(effect.numbers.sure ?? 1)).toEqual(["Wrong: throws far better"]);
    // As the last boss's rule it helps her less, and the HUD says so.
    expect(said(0.8)).toEqual(["Wrong: throws better"]);
  });
});

describe("Tide Table", () => {
  const id = "tide-table";
  const widths = ({ pipeline, states }: Leg, player: 0 | 1 = 0) => {
    const { rings } = createBoardGeometry(pipeline.board(NO_MODIFIERS, states, player === 0));
    const wide = (ring: "treble" | "double" | "bull") => rings[ring].outer - rings[ring].inner;
    return { treble: wide("treble"), double: wide("double"), bull: wide("bull") };
  };

  it("widens the trebles and narrows the doubles, and turns that round every round, for both", () => {
    const plain = widths(start([]));
    for (let round = 0; round < 4; round++) {
      const leg = legAfter(id, ...Array.from({ length: 2 * round }, () => REST));
      const now = widths(leg);
      const high = round % 2 === 0;
      expect(now.treble > plain.treble, `round ${round}`).toBe(high);
      expect(now.treble < plain.treble, `round ${round}`).toBe(!high);
      expect(now.double > plain.double, `round ${round}`).toBe(!high);
      expect(now.double < plain.double, `round ${round}`).toBe(high);
      expect(now.bull).toBe(plain.bull);
      // It turns after both have thrown, and is the same for both.
      const theirs = play(leg, REST);
      expect(widths(theirs, 1)).toEqual(now);
      expect(statusOf(id, leg)).toEqual([
        high ? "High water: wide trebles, thin doubles" : "Low water: wide doubles, thin trebles",
      ]);
    }
  });

  it("lets the rival, who knows it by heart, throw steadier than their strength", () => {
    expect(scatterOf(legAfter(id))).toBeLessThan(1);
  });
});

describe("Snowed Under", () => {
  const id = "snowed-under";
  const { buries = 0, digs = 0 } = GAME_CONTENT.get(id).effect.numbers;
  /** Darts in `label` until the number is under the snow, in as many visits as it takes. */
  const bury = (label: string): string[] =>
    Array.from({ length: Math.ceil(buries / 3) }, (_, visit) =>
      Array.from({ length: 3 }, (_, i) => (visit * 3 + i < buries ? label : "miss")).join(" "),
    ).flatMap((v, i) => (i === 0 ? [v] : [REST, v]));

  it("buries a number with its last hit, over any number of visits and in any ring", () => {
    const hits = ["S20", "T20", "D20"];
    let leg = legAfter(id);
    for (let i = 0; i < buries; i++) {
      for (const label of hits) expect(scoreOf(leg, 0, label)).toBe(bed(label).score);
      expect(marksOf(id, leg).buried).toEqual([]);
      leg = play(leg, `${hits[i % 3]}`);
      if (i < buries - 1) leg = play(leg, "miss miss", REST);
    }
    for (const label of hits) expect(scoreOf(leg, 0, label)).toBe(0);
    expect(scoreOf(leg, 0, "T19")).toBe(57);
    expect(marksOf(id, leg).buried).toEqual([20]);
    expect(marksOf(id, leg, false)).toEqual(NO_MARKS);
    // Never for the rival.
    expect(scoreOf(leg, 1, "T20")).toBe(60);
    expect(play(leg, "miss miss", "T20 T20 T20").states[id]).toEqual(leg.states[id]);
  });

  it("digs it out with the dart that hits the last of enough other numbers", () => {
    let leg = play(legAfter(id, ...bury("T20")), REST);
    // The same number twice, the bull and the buried number itself dig nothing.
    leg = play(leg, "S1 S1 Bull", REST, "T20 miss miss", REST);
    for (let n = 2; n <= digs; n++) {
      expect(scoreOf(leg, 0, "T20")).toBe(0);
      expect(statusOf(id, leg)?.join()).toContain(`${digs - n + 1} more`);
      leg = play(leg, `S${n}`);
      if (n < digs) leg = play(leg, "miss miss", REST);
    }
    expect(scoreOf(leg, 0, "T20")).toBe(60);
    expect(marksOf(id, leg).buried).toEqual([]);
  });

  it("never has more numbers under the snow than it takes to dig one out", () => {
    const rng = createRng("snow");
    let leg = legAfter(id);
    let most = 0;
    for (let i = 0; i < 300; i++) {
      const visit = [0, 1, 2].map(() => `S${rng.int(1, 5)}`).join(" ");
      leg = play(leg, visit, REST);
      most = Math.max(most, marksOf(id, leg).buried.length);
      expect(statusOf(id, leg)?.length).toBeLessThanOrEqual(3);
    }
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(digs);
  });

  it("warns of the numbers that one more hit buries", () => {
    const hits = Array.from({ length: buries - 1 }, () => "S7").join(" ");
    expect(statusOf(id, legAfter(id, hits))).toEqual(["One more buries: 7"]);
    expect(statusOf(id, legAfter(id))).toEqual([]);
  });

  it("lets a player on 2 dig their last double out: a bust digs too", () => {
    const leg = start([GAME_CONTENT.createEffect(id)], 2 + buries);
    let now = leg;
    for (let i = 0; i < buries; i++) now = play(now, "S1 miss miss", REST);
    expect(currentLeg(now.match).scores[0]).toBe(2);
    expect(scoreOf(now, 0, "D1")).toBe(0);
    for (let i = 0; i < digs; i++) now = play(now, `S${20 - i}`, REST);
    expect(currentLeg(now.match).scores[0]).toBe(2);
    expect(scoreOf(now, 0, "D1")).toBe(2);
  });
});

/** The rounds before Seconded starts, with no dart on the board. */
const UNSECONDED: readonly string[] = ["miss miss miss", REST, "miss miss miss", REST];
/**
 * The same with visits that bring no upgrade's extra dart: Go On, Then makes up for a poor one, and Spare Flight
 * pays when the last dart scores.
 */
const UNSECONDED_BUT_SCORED = ["S20 S20 miss", REST, "S20 S20 miss", REST];

describe("Seconded", () => {
  const id = "seconded";
  /** The leg after `visits` once the rule has started. */
  const inForce = (...visits: string[]) => legAfter(id, ...UNSECONDED, ...visits);

  it("lets every treble count until the rival has thrown twice", () => {
    for (let n = 0; n < UNSECONDED.length; n++) {
      const leg = legAfter(id, ...UNSECONDED.slice(0, n));
      if (n % 2 === 0) expect(scoreOf(leg, 0, "T20"), `${n}`).toBe(60);
      expect(marksOf(id, leg), `${n}`).toEqual(NO_MARKS);
      expect(statusOf(id, leg), `${n}`).toEqual(["Every treble still counts"]);
    }
    expect(scoreOf(inForce(), 0, "T20")).toBe(20);
  });

  it("counts a treble as the single, until a single of the number is in this visit", () => {
    const fresh = inForce();
    expect([scoreOf(fresh, 0, "T20"), scoreOf(fresh, 0, "S20"), scoreOf(fresh, 0, "D20")]).toEqual([
      20, 20, 40,
    ]);
    const after = inForce("S20");
    expect([scoreOf(after, 0, "T20"), scoreOf(after, 0, "T19")]).toEqual([60, 19]);
    // A treble seconds nothing, nor does a double, and it is all over with the visit.
    for (const first of ["T20", "D20", "T20 T20"]) {
      expect(scoreOf(inForce(first), 0, "T20"), first).toBe(20);
    }
    expect(scoreOf(inForce("S20 S20 S20", REST), 0, "T20")).toBe(20);
    // It is the player's rule alone.
    expect(scoreOf(inForce("S20 S20 S20"), 1, "T20")).toBe(60);
  });

  it("scores a treble with whatever the player's upgrades make of the single, and not of a treble", () => {
    const both = (upgrade: string) =>
      play(start([upgrade, id].map((e) => GAME_CONTENT.createEffect(e))), ...UNSECONDED_BUT_SCORED);
    for (const upgrade of UPGRADE_CONTENT.map((d) => d.id)) {
      const leg = both(upgrade);
      for (const n of STANDARD_ORDER) {
        const treble = leg.pipeline.score(bed(`T${n}`), leg.states, dart(0, n));
        const single = leg.pipeline.score(bed(`S${n}`), leg.states, dart(0, n));
        expect(treble.hit, `${upgrade}: T${n}`).toEqual({ ...single.hit, ring: "treble" });
        expect(treble.canFinish, `${upgrade}: T${n}`).toBe(single.canFinish);
      }
    }
    // With both of these a single counts for more, and the treble for no more than that.
    expect(scoreOf(both("needle-point"), 0, "T20")).toBe(20);
    expect(scoreOf(both("day-shift"), 0, "T20")).toBe(25);
  });

  it("leaves points in whole numbers of a treble that upgrades made more of", () => {
    const effects = [...UPGRADE_CONTENT.map((d) => d.id), id].map((e) =>
      GAME_CONTENT.createEffect(e),
    );
    const leg = play(start(effects), ...UNSECONDED_BUT_SCORED);
    const plain = play(start(effects.slice(0, -1)), ...UNSECONDED_BUT_SCORED);
    for (const n of STANDARD_ORDER) {
      const score = scoreOf(leg, 0, `T${n}`);
      expect(Number.isInteger(score)).toBe(true);
      expect(score).toBeGreaterThan(0);
      expect(score).toBeLessThan(scoreOf(plain, 0, `T${n}`) / 2);
    }
  });

  it("darkens every treble but the seconded ones, and names those", () => {
    expect(marksOf(id, inForce()).noTreble).toHaveLength(20);
    expect(statusOf(id, inForce())).toEqual(["No treble seconded yet"]);
    const two = inForce("S20 S5");
    expect(marksOf(id, two).noTreble).toHaveLength(18);
    expect(marksOf(id, two).noTreble).not.toContain(20);
    expect(statusOf(id, two)).toEqual(["Seconded: 20, 5"]);
    expect(marksOf(id, two, false)).toEqual(NO_MARKS);
  });
});

describe("the checkout hint under a rule that goes by the darts of the visit", () => {
  /** The route shown with `left` to go and three darts, after `leg`'s darts. */
  const routeOf = ({ pipeline, states }: Leg, left: number): string[] | null => {
    const plan = routePlan(pipeline, states, dart(0, left));
    return findCheckoutAcross(left, 3, BOARD, plan)?.darts.map((t) => t.label) ?? null;
  };
  /** Whether the route wins the leg as it is thrown. */
  const wins = (leg: Leg, left: number, route: readonly string[]): boolean => {
    const { state } = startMatch({ players: 2, startScore: left });
    return play({ ...leg, match: state }, route.join(" ")).match.winner === 0;
  };
  const LYING: readonly (readonly string[])[] = [
    [],
    ["S20 S20 miss"],
    ["S20 S20 S19", REST, "S19 S18 S18"],
    ["S20 S20 S20", REST, "S19 S19 S1"],
    ["S20 S20 S20", REST, "S16 S16 S16", REST, "S20 D8 S5"],
  ];

  it("shows only finishes that win the leg as they are thrown", () => {
    let shown = 0;
    const legs = [
      ...LYING.map((visits) => legAfter("snowed-under", ...visits)),
      ...[[], ["S20"], ["T20"]].map((v) => legAfter("seconded", ...UNSECONDED, ...v)),
      legAfter("seconded"),
    ];
    for (const leg of legs) {
      for (let left = 2; left <= 170; left++) {
        const route = routeOf(leg, left);
        if (route === null) continue;
        shown++;
        expect(wins(leg, left, route), `${left}: ${route.join(" ")}`).toBe(true);
      }
    }
    expect(shown).toBeGreaterThan(1000);
  });

  it("goes round the number the snow is about to bury", () => {
    const leg = legAfter("snowed-under", "S20 S20 miss", REST);
    // By the plain rules these end on the 20, which the first dart in it buries.
    for (const left of [60, 100]) {
      const route = routeOf(leg, left);
      expect(route?.filter((label) => label.endsWith("20")).length, `${left}`).toBeLessThan(2);
    }
    expect(routeOf(leg, 170)).toBeNull();
    expect(routeOf(legAfter("snowed-under"), 60)).toEqual(["S20", "D20"]);
  });

  it("has a treble seconded first, and never goes for one that is worth no more than the single", () => {
    expect(routeOf(legAfter("seconded"), 120)).toEqual(["T20", "S20", "D20"]);
    const leg = legAfter("seconded", ...UNSECONDED);
    expect(routeOf(leg, 120)).toEqual(["S20", "T20", "D20"]);
    for (let left = 2; left <= 170; left++) {
      const route = routeOf(leg, left) ?? [];
      route.forEach((label, i) => {
        if (!label.startsWith("T")) return;
        const single = `S${label.slice(1)}`;
        expect(route.slice(0, i), `${left}: ${route.join(" ")}`).toContain(single);
      });
    }
  });

  it("is what the game shows", () => {
    for (const [left, route] of [
      [120, ["S20", "T20", "D20"]],
      [100, routeOf(legAfter("seconded", ...UNSECONDED), 100)],
    ] as const) {
      const config: PlayConfig = {
        board: NO_MODIFIERS,
        throw: DEFAULT_THROW_PARAMS,
        // In force from the leg's first dart.
        effects: createPipeline([
          seconded.create({ id: "seconded", priority: 0, scope: "player", numbers: { from: 1 } }),
        ]),
        seats: [HUMAN_SEAT, DEFAULT_OPPONENT],
        match: { startScore: left },
        ...DEFAULT_PLAY_TIMING,
      };
      const { checkout } = summarizePlay(startPlay(config, createRng("hint")), config);
      expect(checkout?.map((c) => c.label)).toEqual(route);
    }
  });
});

describe("every one of these rules", () => {
  const IDS = BOSS_RULE_CONTENT.map((d) => d.id);

  it("says what it is and what to do in words, with no number of its own", () => {
    for (const def of BOSS_RULE_CONTENT) {
      expect(def.description, def.id).toMatch(/^[A-Z].*[.]$/);
      expect(def.description, def.id).not.toMatch(/\d/);
      expect(bossRuleDetail(def), def.id).toMatch(/^[A-Z].*[^.]$/);
    }
    expect(bossRuleDetail(GAME_CONTENT.get("last-orders"))).toBeNull();
    expect(bossRuleStatus(GAME_CONTENT.get("last-orders"), null, null)).toBeNull();
    expect(boardMarks(GAME_CONTENT.get("last-orders"), null, true)).toEqual(NO_MARKS);
  });

  it("has the aimed field's points on show where it changes them", () => {
    const shows = (id: string) => GAME_CONTENT.createEffect(id).changesPoints === true;
    expect(IDS.filter(shows)).toEqual(["snowed-under", "seconded"]);
  });

  it("has its own words about what to do on the card and in the HUD of the leg", () => {
    for (const def of BOSS_RULE_CONTENT) {
      const { detail, rule } = quirkInfo(def.id, GAME_CONTENT);
      expect(rule).toBe(true);
      expect(detail, def.id).toBe(bossRuleDetail(def));
      expect(detail, def.id).not.toBe(def.description);
    }
  });

  it("says its numbers in words that are true", () => {
    const words = ["no", "one", "two", "three"];
    const { buries = 0, digs = 0 } = GAME_CONTENT.get("snowed-under").effect.numbers;
    const said = GAME_CONTENT.get("snowed-under").description;
    expect(said).toContain(buries === 2 ? "twice" : `${words[buries]} times`);
    expect(said).toContain(`${words[digs]} others`);
  });

  it("starts each leg from nothing", () => {
    const visits: Record<string, string[]> = { seconded: ["S20"], default: ["T1 T1 T1", REST] };
    for (const id of IDS) {
      const effect = GAME_CONTENT.createEffect(id);
      const { states } = legAfter(id, ...(visits[id] ?? visits.default ?? []));
      expect(states[id], id).not.toEqual(effect.initialState);
      const env = { state: states[id] ?? null, rng: createRng("end"), owner: 0 };
      expect(effect.onLegEnd?.({ winner: 0 } as never, env), id).toEqual(effect.initialState);
    }
  });

  it("takes back every state a leg leaves, and refuses one it couldn't have", () => {
    const rng = createRng("states");
    const label = () => ["S", "D", "T"][rng.int(0, 2)] + String(rng.int(1, 6));
    for (const id of IDS) {
      const check = GAME_CONTENT.createEffect(id).assertState;
      let leg = legAfter(id);
      for (let i = 0; i < 120; i++) {
        leg = play(leg, label());
        expect(() => check?.(leg.states[id] ?? null, soFar(leg) as never), id).not.toThrow();
      }
    }
    const refuse = (id: string, state: unknown, visits: string[], message: RegExp) => {
      const check = GAME_CONTENT.createEffect(id).assertState;
      expect(() => check?.(state as never, soFar(legAfter(id, ...visits)) as never), id).toThrow(
        message,
      );
    };
    refuse("quiz-night", { asks: 0, answer: "open", waits: 0 }, [], /number of the board/);
    refuse("quiz-night", { asks: 21, answer: "open", waits: 0 }, [], /asks/);
    refuse("quiz-night", { asks: 19, answer: "open", waits: 0 }, [], /first question/);
    refuse(
      "quiz-night",
      { asks: 20, answer: "right", waits: 0 },
      ["S1"],
      /answer must be open: right/,
    );
    refuse(
      "quiz-night",
      { asks: 20, answer: "open", waits: 0 },
      ["S20"],
      /answer must be right: open/,
    );
    refuse(
      "quiz-night",
      { asks: 20, answer: "right", waits: 0 },
      ["S1 S1 S1"],
      /answer must be wrong/,
    );
    refuse("quiz-night", { asks: 20 }, [], /has no answer/);
    refuse("quiz-night", { asks: 20, answer: "open", waits: 1 }, [], /waits must be 0: 1/);
    refuse("tide-table", { rounds: 1 }, [REST], /rounds must be 0: 1/);
    refuse("snowed-under", { hits: [], buried: [], waits: 0 }, ["S20"], /the snow must be/);
    refuse(
      "snowed-under",
      { hits: [[20, 1]], buried: null, waits: 0 },
      ["S20"],
      /the snow must be/,
    );
    refuse("seconded", { seconded: [5], waits: 2 }, ["S20"], /seconded must be \[20\]: \[5\]/);
    refuse("seconded", { seconded: [], waits: 0 }, [REST], /waits must be/);
    refuse("seconded", null, [], /must be an object/);
  });
});

/** The first seeds whose run meets `boss`, with the leg they wait at. */
function runsAgainst(boss: string, count: number): RunState[] {
  const leg = PLACEHOLDER_LADDER.legs.findIndex((l) => l.waiting?.includes(boss));
  const won = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null };
  const runs: RunState[] = [];
  for (let i = 0; runs.length < count; i++) {
    if (i >= 1000) throw new Error(`no seed of 1000 meets ${boss}`);
    const seed = `against-${i}`;
    if (drawPeople(PLACEHOLDER_LADDER, seed)[leg]?.own !== boss) continue;
    runs.push({
      ...startRun(seed, PLACEHOLDER_LADDER),
      leg,
      results: Array.from({ length: leg }, (_, i) => ({ leg: i, ...won })),
      ...dealLeg(PLACEHOLDER_LADDER, GAME_CONTENT, seed, leg),
    });
  }
  return runs;
}

const BOSSES = PLACEHOLDER_LADDER.legs
  .flatMap((l) => l.waiting ?? [])
  .filter((id) => BOSS_RULE_CONTENT.some((d) => d.id === characterOf(id).quirk));

describe("a leg against each of the new bosses", { timeout: 60_000 }, () => {
  /** Plays `run`'s leg to its end, loading it back from its save on the way. */
  const played = (run: RunState): void => {
    let session = resumeRunSession({ run, leg: null }, { ladder: PLACEHOLDER_LADDER });
    expect(session.quirk?.rule).toBe(true);
    for (let i = 0; i < 400 && !session.between && session.run.status === "playing"; i++) {
      autoplay(session, 150, 1000 / 60);
      if (session.run.leg !== run.leg) break;
      const text = encodeRunSave(session.save());
      const again = resumeRunSession(decodeRunSave(text, PLACEHOLDER_LADDER), {
        ladder: PLACEHOLDER_LADDER,
      });
      expect(encodeRunSave(again.save())).toBe(text);
      session = again;
    }
    expect(session.run.results.length).toBeGreaterThan(run.leg);
  };

  it("has four of them", () => {
    expect(BOSSES).toEqual(["quiz-host", "tide-caller", "avalanche-warden", "rule-keeper"]);
  });

  it.each(BOSSES)("is played to its end, with saves on the way: %s", (boss) => {
    for (const run of runsAgainst(boss, 2)) played(run);
  });

  it.each(BOSSES)("goes with any upgrades and any hazards: %s", (boss) => {
    const rng = createRng(`combos/${boss}`);
    const hazards = GAME_CONTENT.ofKind("hazard").map((d) => d.id);
    const some = (from: readonly string[], n: number): string[] => {
      const left = [...from];
      return Array.from({ length: n }, () => left.splice(rng.int(0, left.length - 1), 1)[0] ?? "");
    };
    const upgrades = UPGRADE_CONTENT.map((d) => d.id);
    for (const run of runsAgainst(boss, 4)) {
      played({ ...run, upgrades: some(upgrades, 4), hazards: some(hazards, 2), deal: null });
    }
  });

  it("leaves the player time to throw", () => {
    const { pipeline, states } = start(
      BOSS_RULE_CONTENT.map((d) => GAME_CONTENT.createEffect(d.id)),
    );
    const { visitTimeMs } = pipeline.conditions(
      calmConditions(DEFAULT_PLAY_TIMING.visitTimeMs),
      states,
    );
    expect(visitTimeMs).toBeGreaterThanOrEqual(leastVisitMs(3));
  });
});
