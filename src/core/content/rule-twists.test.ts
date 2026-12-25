import { describe, expect, it } from "vitest";
import { findCheckoutAcross } from "../ai/checkout";
import { chooseAim, type OpponentScatter } from "../ai/opponent";
import { boardTargets } from "../ai/targets";
import { createBoardGeometry, NO_MODIFIERS } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import { type DartInfo, defineEffect } from "../effects/effect";
import { createPipeline, type EffectPipeline, type EffectStates } from "../effects/pipeline";
import { currentLeg, currentPlayer, reduce, startMatch } from "../match/match";
import { BULL_AIM, calmConditions, NO_AIM } from "../play/conditions";
import {
  DEFAULT_OPPONENT,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  routePlan,
  startPlay,
  stepPlay,
  summarizePlay,
} from "../play/play";
import { createRng } from "../rng";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { GAME_CONTENT } from "./game";
import { type TwistNow, twistShut, twistStatus } from "./rule-twists";
import type { ContentKind } from "./schema";

const GEOMETRY = createBoardGeometry();

/** A dart in the usual notation: T20, D16, S5, 25, BULL, MISS. */
function hit(code: string): Hit {
  if (code === "MISS") return { ring: "miss", segment: null, score: 0 };
  if (code === "BULL") return { ring: "bull", segment: null, score: 50 };
  if (code === "25") return { ring: "outer-bull", segment: null, score: 25 };
  const rings = { S: ["single", 1], D: ["double", 2], T: ["treble", 3] } as const;
  const [ring, times] = rings[code[0] as keyof typeof rings];
  const segment = Number(code.slice(1));
  return { ring, segment, score: segment * times };
}

function twist(id: string, numbers: Record<string, number> = {}): EffectPipeline {
  return createPipeline([GAME_CONTENT.createEffect(id, id, numbers)]);
}

/** A leg by the rules of `pipeline` between the player (0), who starts, and a rival (1). */
function leg(pipeline: EffectPipeline, startScore = 501) {
  const rules = pipeline.match({ startScore, dartsPerVisit: 3 }, pipeline.initialStates());
  let match = startMatch({ players: 2, ...rules }).state;
  let states: EffectStates = pipeline.initialStates();
  const rng = createRng("rule-twists");
  const info = (player: number): DartInfo => ({
    player,
    own: player === 0,
    leg: 0,
    index: currentLeg(match).current?.darts.length ?? 0,
    dartsAllowed: 3,
    remaining: currentLeg(match).scores[player] ?? 0,
  });
  return {
    get match() {
      return match;
    },
    get states() {
      return states;
    },
    get turn() {
      return currentPlayer(match);
    },
    get scores() {
      return currentLeg(match).scores;
    },
    /** Throws darts for whoever is up. */
    throw(codes: string) {
      for (const code of codes.split(" ")) {
        const dart = info(currentPlayer(match) ?? 0);
        const { hit: scored, canFinish } = pipeline.score(hit(code), states, dart);
        const step = reduce(match, { type: "throw", hit: scored, rules: { canFinish } });
        states = pipeline.afterDart(step.events, states, dart, { rng, owner: 0 });
        match = step.state;
      }
      return this;
    },
    /** What the rival would aim at now. */
    rivalAim(favour = NO_AIM) {
      const dart = info(1);
      const scorer = pipeline.scorer(states, dart);
      return chooseAim(dart.remaining, 3 - dart.index, GEOMETRY, SCATTER, scorer, favour);
    },
  };
}
const SCATTER: OpponentScatter = { scoring: 14, finishing: 12 };

describe("knock first", () => {
  it("counts nothing for either player until they hit a double or the bull", () => {
    const l = leg(twist("knock-first")).throw("T20 S20 25");
    expect(l.scores).toEqual([301, 301]);
    l.throw("T20 D16 T20");
    expect(l.scores).toEqual([301, 301 - 32 - 60]);
    l.throw("BULL S1 T20");
    expect(l.scores[0]).toBe(301 - 50 - 1 - 60);
  });

  it("sends the rival for a double, thrown as carefully as a finish, and then for the trebles", () => {
    const l = leg(twist("knock-first")).throw("S1 S1 S1");
    const before = l.rivalAim();
    expect(["double", "bull"]).toContain(before.target.bed);
    expect(before.sigma).toBe(SCATTER.finishing);
    l.throw("D20");
    expect(l.rivalAim()).toMatchObject({ target: { label: "T20" }, sigma: SCATTER.scoring });
  });
});

describe("hot potato", () => {
  it("counts the number double in each player's first visit, nothing in their second and so on", () => {
    const l = leg(twist("hot-potato", { segment: 19 }));
    l.throw("T19 S20 S20").throw("S19 D19 S1");
    expect(l.scores).toEqual([501 - 114 - 40, 501 - 38 - 76 - 1]);
    expect(l.states["hot-potato"]).toEqual({ own: 1, rival: 1 });
    l.throw("T19 S20 D19").throw("T19 T19 T19");
    expect(l.scores).toEqual([501 - 114 - 60, 501 - 115]);
    l.throw("S19 S1 S1");
    expect(l.scores[0]).toBe(501 - 114 - 60 - 40);
  });

  it("has the rival go for it while it is hot, and leave it while it isn't", () => {
    const l = leg(twist("hot-potato", { segment: 17 })).throw("S1 S1 S1");
    expect(l.rivalAim().target.label).toBe("T17");
    l.throw("S1 S1 S1 S1 S1 S1");
    expect(l.rivalAim().target.label).toBe("T20");
  });

  it("refuses a save whose turns don't match the visits", () => {
    const pipeline = twist("hot-potato");
    const read = (state: never) => () => pipeline.initialStates({ "hot-potato": state });
    expect(read({ own: 0, rival: 0 } as never)).not.toThrow();
    for (const bad of [
      { own: 1, rival: 0 },
      { own: 0 },
      null,
      [0, 0],
      { own: 0, rival: 0, a: 1 },
    ]) {
      expect(read(bad as never), JSON.stringify(bad)).toThrow();
    }
  });
});

describe("eye opener", () => {
  it("counts the rest of a visit extra when its first dart is in the bull or the 25", () => {
    const l = leg(twist("eye-opener"));
    l.throw("25 T20 S5");
    expect(l.scores[0]).toBe(501 - 25 - 120 - 10);
    l.throw("BULL S20 S20");
    expect(l.scores[1]).toBe(501 - 50 - 80);
    // Only the first dart opens it, and only for that visit.
    l.throw("S20 BULL S20");
    expect(l.scores[0]).toBe(346 - 90);
    expect(l.states["eye-opener"]).toEqual({ open: false });
  });

  it("has the rival open on the bull, and not in the rest of the visit", () => {
    const pipeline = twist("eye-opener");
    const { openingAim } = pipeline.conditions(calmConditions(15_000), pipeline.initialStates());
    expect(openingAim).toBe(BULL_AIM);
    const l = leg(pipeline).throw("S1 S1 S1");
    expect(l.rivalAim(openingAim).target.label).toBe("Bull");
    expect(l.throw("25").rivalAim().target.label).toBe("T20");
  });

  it("has the rival open every visit on the bull in play, and only open it there", () => {
    const seat = {
      kind: "ai",
      name: "Rival",
      profile: { average: 60, checkoutRate: 0.2 },
    } as const;
    const config: PlayConfig = {
      board: NO_MODIFIERS,
      throw: DEFAULT_THROW_PARAMS,
      effects: twist("eye-opener"),
      seats: [HUMAN_SEAT, seat],
      match: { firstStarter: 1 },
      ...DEFAULT_PLAY_TIMING,
      visitTimeMs: 1000,
    };
    const rng = createRng("opens");
    let state = startPlay(config, rng);
    const away: number[] = [];
    while (away.length < 6) {
      const idle = { aim: null, breathe: false, throw: false };
      const step = stepPlay(state, config, idle, 1000 / 60, rng);
      for (const e of step.events) {
        if (e.type !== "released" || e.player !== 1) continue;
        away.push(Math.round(Math.hypot(e.dart.reticle.x, e.dart.reticle.y)));
      }
      state = step.state;
    }
    // The middle of the board, then the trebles.
    expect(away.map((mm) => mm > 90)).toEqual([false, true, true, false, true, true]);
    expect([away[0], away[3]]).toEqual([0, 0]);
  });

  it("refuses a save that doesn't say what the visit's first dart was", () => {
    const read = (state: never) => () => twist("eye-opener").initialStates({ "eye-opener": state });
    expect(read({ open: false } as never)).not.toThrow();
    for (const bad of [{ open: true }, { open: 1 }, null, {}, { open: false, more: 1 }]) {
      expect(read(bad as never), JSON.stringify(bad)).toThrow();
    }
  });
});

describe("after you", () => {
  it("lets whoever is behind throw again, twice running at most", () => {
    const l = leg(twist("after-you")).throw("T20 T20 T20");
    expect(l.turn).toBe(1);
    l.throw("S1 S1 S1");
    expect(l.turn).toBe(1);
    l.throw("S1 S1 S1");
    expect(l.turn).toBe(0);
    // The leader has thrown, so it is the other one's turn again.
    expect(l.throw("S1 S1 S1").turn).toBe(1);
    // In front now, they give way.
    expect(l.throw("T20 T20 T20").turn).toBe(0);
    expect(l.throw("T20 T20 T20").turn).toBe(1);
  });
});

describe("elbow room", () => {
  it("shoves the other player back up after a big visit, never past where they started", () => {
    const l = leg(twist("elbow-room")).throw("T20 S20 S20");
    expect(l.scores).toEqual([401, 501]);
    l.throw("T20 S20 S19");
    expect(l.scores).toEqual([401, 402]);
    l.throw("T20 T20 T20");
    expect(l.scores).toEqual([221, 422]);
  });
});

describe("topsy-turvy", () => {
  it("counts singles extra and a treble only its number, with doubles and bulls as they are", () => {
    const l = leg(twist("topsy-turvy")).throw("S20 T20 D20");
    expect(l.scores[0]).toBe(501 - 40 - 20 - 40);
    expect(l.throw("25 BULL S7").scores[1]).toBe(501 - 75 - 14);
  });

  it("sends the rival for the fat singles", () => {
    const { target } = leg(twist("topsy-turvy")).throw("S1 S1 S1").rivalAim();
    expect(target.bed).toBe("single");
    expect(target.hit.score).toBeGreaterThan(10);
  });

  it("counts a single plain near the finish, so nobody is stuck on an odd score", () => {
    const l = leg(twist("topsy-turvy"), 41).throw("S11 S1 D9");
    expect(l.match.winner).toBe(0);
    // On every odd score with a double under it, one single does.
    for (let left = 3; left <= 19; left += 2) {
      const t = leg(twist("topsy-turvy"), left).throw("MISS MISS MISS");
      expect(t.rivalAim().target.bed, `${left}`).toBe("single");
    }
  });
});

/** The checkout hint for the player on `startScore`, with their first dart in hand. */
function hint(pipeline: EffectPipeline, startScore: number): readonly string[] | null {
  const config: PlayConfig = {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    effects: pipeline,
    seats: [HUMAN_SEAT, DEFAULT_OPPONENT],
    match: { startScore },
    ...DEFAULT_PLAY_TIMING,
  };
  const play = summarizePlay(startPlay(config, createRng("hint")), config);
  return play.checkout?.map((c) => c.label) ?? null;
}

describe("the checkout hint", () => {
  it("scores the darts after the one that opens the eye as they will count", () => {
    // By the plain rules 65 is 25 and the double 20, which counts 80 once the 25 has opened the visit.
    expect(hint(createPipeline([]), 65)).toEqual(["25", "D20"]);
    expect(hint(twist("eye-opener"), 65)).toEqual(["25", "D10"]);
  });

  it("shows only routes that win the leg as they are thrown", () => {
    const factor = 3;
    for (let left = 2; left <= 230; left++) {
      const route = hint(twist("eye-opener", { factor }), left);
      if (route === null) continue;
      const codes = route.map((label) => (label === "Bull" ? "BULL" : label));
      const l = leg(twist("eye-opener", { factor }), left).throw(codes.join(" "));
      expect(l.match.winner, `${left}: ${codes.join(" ")}`).toBe(0);
    }
  });
});

type Numbers = { readonly hit: readonly number[] };
const NONE: Numbers = { hit: [] };
const and = (state: Numbers, segment: number | null): Numbers =>
  segment === null || state.hit.includes(segment) ? state : { hit: [...state.hit, segment] };

/** Shuts every number a dart of the visit has hit, for the rest of it. */
const buriesNumbers = (raises: number | null = 1, asked = () => {}) =>
  defineEffect<Numbers>({
    ...(raises !== null && { raises }),
    id: "buries",
    priority: 0,
    scope: "everyone",
    initialState: NONE,
    scoreHit: (scored, { state }) => {
      asked();
      return state.hit.includes(scored.hit.segment ?? 0)
        ? { ...scored, hit: { ...scored.hit, score: 0 }, canFinish: false }
        : scored;
    },
    stateAfter: (h, { state }) => and(state, h.segment),
    onDartLanded: (dart, { state }) => and(state, dart.hit.segment),
    onVisitEnd: () => NONE,
  });

describe("the checkout hint where every dart changes how the next ones score", () => {
  /** Has a treble count twice once a single of its number is in the visit. */
  const seconds = () =>
    defineEffect<Numbers>({
      id: "seconds",
      raises: 2,
      priority: 0,
      scope: "everyone",
      initialState: NONE,
      scoreHit: (scored, { state }) =>
        scored.hit.ring === "treble" && state.hit.includes(scored.hit.segment ?? 0)
          ? { ...scored, hit: { ...scored.hit, score: 2 * scored.hit.score } }
          : scored,
      stateAfter: (h, { state }) => (h.ring === "single" ? and(state, h.segment) : state),
      onDartLanded: ({ hit: h }, { state }) =>
        h.ring === "single" ? and(state, h.segment) : state,
      onVisitEnd: () => NONE,
    });

  it("goes by what the first and the second dart both leave", () => {
    expect(hint(createPipeline([]), 120)).toEqual(["T20", "S20", "D20"]);
    const numbers = hint(createPipeline([buriesNumbers()]), 120)?.map((label) => label.slice(1));
    expect(new Set(numbers).size).toBe(3);
    // 180 has no finish by the plain rules: 20, then 120 for the treble, then the double 20.
    expect(hint(createPipeline([]), 180)).toBeNull();
    expect(hint(createPipeline([seconds()]), 180)).toEqual(["S20", "T20", "D20"]);
  });

  it("shows the same whether or not it can tell which scores are out of reach", () => {
    for (let left = 2; left <= 200; left += 3) {
      const all = hint(createPipeline([buriesNumbers(null)]), left);
      expect(hint(createPipeline([buriesNumbers()]), left), `${left}`).toEqual(all);
    }
  });

  it.each([
    ["shuts its number", () => createPipeline([buriesNumbers()])],
    ["seconds a treble", () => createPipeline([seconds()])],
    [
      "does both, over an open eye",
      () => createPipeline([buriesNumbers(), seconds(), GAME_CONTENT.createEffect("eye-opener")]),
    ],
  ])("shows only routes that win the leg as they are thrown: a dart %s", (_, effects) => {
    let shown = 0;
    for (let left = 2; left <= 200; left += 5) {
      const route = hint(effects(), left);
      if (route === null) continue;
      shown++;
      const codes = route.map((label) => (label === "Bull" ? "BULL" : label)).join(" ");
      expect(leg(effects(), left).throw(codes).match.winner, `${left}: ${codes}`).toBe(0);
    }
    expect(shown).toBeGreaterThan(20);
  });
});

describe("how much work the checkout hint is", () => {
  const beds = boardTargets(GEOMETRY).length;
  /** How many beds the hint has scored on `left`, where every number shuts once a dart is in it. */
  const scored = (left: number): number => {
    let asked = 0;
    const effects = createPipeline([buriesNumbers(1, () => asked++)]);
    const states = effects.initialStates();
    const info = { player: 0, own: true, leg: 0, index: 0, dartsAllowed: 3, remaining: left };
    const plan = routePlan(effects, states, info, GEOMETRY);
    findCheckoutAcross(left, 3, GEOMETRY, effects.scorer(states, info), plan.steps, plan);
    return asked;
  };

  it("looks at no dart further on when no three darts can take what is left", () => {
    for (const left of [184, 301, 501])
      expect(scored(left), `${left}`).toBeLessThanOrEqual(4 * beds);
  });

  it("is told the truth by every effect whose scoring goes by the darts of the visit", () => {
    const info = { player: 0, own: true, leg: 0, dartsAllowed: 3, remaining: 501 };
    const targets = boardTargets(GEOMETRY);
    const kinds: ContentKind[] = ["upgrade", "hazard", "twist", "habit", "rule"];
    const told = kinds
      .flatMap((kind) => GAME_CONTENT.ofKind(kind))
      .filter(({ id }) => GAME_CONTENT.createEffect(id).stateAfter !== undefined);
    expect(told.map((d) => d.id)).toContain("eye-opener");
    const rng = createRng("told");
    for (const { id } of told) {
      const pipeline = createPipeline([GAME_CONTENT.createEffect(id)]);
      const { raises = Number.NaN } = pipeline.effects[0] ?? {};
      for (let visit = 0; visit < 60; visit++) {
        let states = pipeline.initialStates();
        for (let index = 0; index < 2; index++) {
          const now = targets.map((t) => pipeline.scorer(states, { ...info, index })(t.hit));
          const best = Math.max(...now.map((s) => s.hit.score));
          const { hit: thrown } = now[rng.int(0, now.length - 1)] as (typeof now)[number];
          states = pipeline.statesAfter(states, thrown, { ...info, index });
          targets.forEach(({ hit, bed }, i) => {
            const next = pipeline.scorer(states, { ...info, index: index + 1 })(hit);
            expect(next.hit.score, `${id}: raises`).toBeLessThanOrEqual((best + 1) * raises);
            const odd = bed === "single" || bed === "treble" || bed === "outer-bull";
            if (odd && next.canFinish) expect(now[i]?.canFinish, `${id}: ${bed}`).toBe(true);
          });
        }
      }
    }
  });

  it("scores the beds for few of the hundreds of visits there could be", () => {
    const most = Math.max(...Array.from({ length: 200 }, (_, i) => scored(i + 2)));
    expect(most).toBeLessThanOrEqual(100 * beds);
  });
});

describe("dead centre", () => {
  it("ends the leg on the 25 or the bull only, and on any finish with less left", () => {
    const won = (startScore: number, codes: string) =>
      leg(twist("dead-centre"), startScore).throw(codes).match.winner;
    expect(won(40, "D20")).toBeNull();
    expect(won(50, "BULL")).toBe(0);
    expect(won(25, "25")).toBe(0);
    expect(won(26, "D13")).toBeNull();
    expect(won(24, "D12")).toBe(0);
    // Under 25 the 25 can't end it anyway, and a single still doesn't.
    expect(won(20, "S20")).toBeNull();
  });

  it("has the rival leave the middle and go for it", () => {
    const l = leg(twist("dead-centre"), 50).throw("S1 S1 S1");
    const { mode, target } = l.rivalAim();
    expect(mode).toBe("checkout");
    expect(["bull", "outer-bull"]).toContain(target.bed);
  });
});

describe("what a twist says about the visit on show", () => {
  const now = (change: Partial<TwistNow>): TwistNow => ({
    inForce: null,
    state: null,
    numbers: {},
    yours: true,
    remaining: 301,
    ...change,
  });

  it("knock first: until they are in, whose turn it is", () => {
    const numbers = { startScore: 301 };
    expect(twistStatus("knock-first", now({ numbers }))).toMatch(/double or the bull/);
    expect(twistStatus("knock-first", now({ numbers, yours: false }))).toMatch(/They/);
    expect(twistStatus("knock-first", now({ numbers, remaining: 269 }))).toBeNull();
  });

  it("hot potato: what the number counts, and that it is shut when it counts nothing", () => {
    const potato = (own: number, rival: number, yours: boolean) => {
      const at = now({ inForce: { own, rival }, numbers: { segment: 18 }, yours });
      return [twistStatus("hot-potato", at), twistShut("hot-potato", at)];
    };
    expect(potato(0, 0, true)).toEqual(["The 18 counts double this visit", []]);
    expect(potato(1, 0, true)).toEqual(["The 18 counts nothing this visit", [18]]);
    expect(potato(1, 0, false)).toEqual(["The 18 counts double this visit", []]);
  });

  it("topsy-turvy: once singles count plain", () => {
    const at = (remaining: number) => now({ remaining, numbers: { single: 2, plainFrom: 20 } });
    expect(twistStatus("topsy-turvy", at(21))).toBeNull();
    expect(twistStatus("topsy-turvy", at(20))).toBe("Singles count plain from here");
  });

  it("eye opener: that the visit counts extra, once it does", () => {
    const at = (open: boolean) => now({ state: { open }, numbers: { factor: 2 } });
    expect(twistStatus("eye-opener", at(true))).toBe("This visit counts ×2");
    expect(twistStatus("eye-opener", at(false))).toBeNull();
    expect(twistStatus("long-night", at(true))).toBeNull();
    expect(twistShut("eye-opener", at(true))).toEqual([]);
  });
});
