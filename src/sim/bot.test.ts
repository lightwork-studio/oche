import { describe, expect, it } from "vitest";
import { findCheckout } from "../core/ai/checkout";
import { boardTargets } from "../core/ai/targets";
import { createBoardGeometry, NO_MODIFIERS } from "../core/board/geometry";
import type { Hit } from "../core/board/hit-test";
import { GAME_CONTENT } from "../core/content/game";
import type { DartInfo } from "../core/effects/effect";
import { createPipeline } from "../core/effects/pipeline";
import { scoreDart, scoredHit } from "../core/match/rules";
import {
  countHit,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayEvent,
  startPlay,
  stepPlay,
} from "../core/play/play";
import { createRng, createRngStream } from "../core/rng";
import { upgradeEffects } from "../core/run/shop";
import { DEFAULT_THROW_PARAMS } from "../core/throw/thrower";
import { chooseTarget, createThrowBot, dartInHand, targetNow } from "./bot";
import { SKILLS, type SkillPolicy, skillPolicy } from "./policy";

const STEP = 1000 / 60;
const T20 = { x: 0, y: 103 };

/**
 * A leg with only the player, from 10000, so the bot plays for score at the treble 20 every dart:
 * every skill's planning aims there on a plain board this far from a finish. 150 darts score well
 * under 10000 at any skill.
 */
function scoringLeg(visitTimeMs: number = DEFAULT_PLAY_TIMING.visitTimeMs): PlayConfig {
  return {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    seats: [HUMAN_SEAT],
    match: { startScore: 10_000 },
    ...DEFAULT_PLAY_TIMING,
    visitTimeMs,
  };
}

/** Plays `darts` of the bot's darts in a scoring leg and returns every event. */
function throwDarts(policy: SkillPolicy, darts: number, config = scoringLeg()): PlayEvent[] {
  const rng = createRngStream("bot-darts");
  const bot = createThrowBot(policy, createRng("bot-darts/bot"));
  let state = startPlay(config, rng);
  const events: PlayEvent[] = [];
  let breathed = 0;
  while (events.filter((e) => e.type === "landed" || e.type === "timedOut").length < darts) {
    if (state.phase === "leg-over") throw new Error("the leg ended before the darts were thrown");
    const input = bot.input(state, config);
    if (input.breathe) breathed++;
    const step = stepPlay(state, config, input, STEP, rng);
    state = step.state;
    events.push(...step.events);
  }
  breaths.set(policy, breathed);
  return events;
}

const breaths = new Map<SkillPolicy, number>();

/** How far, on average, the bot's darts land from the middle of the treble 20. */
function missDistance(policy: SkillPolicy, darts = 150): number {
  const landed = throwDarts(policy, darts).flatMap((e) => (e.type === "released" ? [e.dart] : []));
  return (
    landed.reduce((sum, d) => sum + Math.hypot(d.landing.x - T20.x, d.landing.y - T20.y), 0) /
    landed.length
  );
}

describe("the bot's throw", { timeout: 60_000 }, () => {
  it("lands its darts closer to the target the higher its skill", () => {
    const distances = SKILLS.map((p) => missDistance(p));
    for (let i = 1; i < distances.length; i++) {
      expect(distances[i]).toBeLessThan(distances[i - 1] ?? 0);
    }
    // A first-timer is all over the treble 20's bed; a practised player mostly hits the bed.
    expect(distances[0]).toBeGreaterThan(30);
    expect(distances[4]).toBeLessThan(16);
  });

  it("controls the sway better the higher its skill, even with no aim error at all", () => {
    // With the aim error gone, only the timing of the release against the sway is left.
    const distances = SKILLS.map((p) => missDistance({ ...p, aimErrorMm: 0 }));
    for (let i = 1; i < distances.length; i++) {
      expect(distances[i]).toBeLessThan(distances[i - 1] ?? 0);
    }
    // Throwing without timing the sway at all misses by about the sway's own size.
    expect(distances[0]).toBeGreaterThan(2 * (distances[4] ?? 0));
  });

  it("uses the breathe key as its policy says", () => {
    for (const p of SKILLS) throwDarts(p, 30);
    expect(breaths.get(skillPolicy(1))).toBe(0);
    for (const skill of [2, 3, 4, 5]) expect(breaths.get(skillPolicy(skill))).toBeGreaterThan(0);
  });

  it("throws every dart before the visit timer runs out, even on a short clock", () => {
    for (const p of SKILLS) {
      const events = throwDarts(p, 60, scoringLeg(3_000));
      expect(events.filter((e) => e.type === "timedOut")).toEqual([]);
    }
  });
});

describe("the bot's target choice", { timeout: 60_000 }, () => {
  const board = createBoardGeometry();

  it("busts on 41 with one dart left when it doesn't plan, and sets up a finish when it does", () => {
    const naive = chooseTarget(skillPolicy(1), 41, 1, board, scoredHit);
    expect(naive.label).toBe("T20");
    expect(scoreDart(41, naive.hit, true).kind).toBe("bust");

    const smart = chooseTarget(skillPolicy(5), 41, 1, board, scoredHit);
    const outcome = scoreDart(41, smart.hit, true);
    expect(outcome.kind).toBe("scored");
    expect(findCheckout(41 - smart.hit.score, 3, board)).not.toBeNull();
  });

  it("plans with what its upgrades do to scoring from skill 3 on", () => {
    // With singles worth nothing, the usual route for 7 (S3, D2) goes nowhere.
    const pipeline = createPipeline([
      GAME_CONTENT.createEffect("cannonballs", "no-singles", { single: 0, outerBull: 1, bull: 1 }),
    ]);
    const info: DartInfo = {
      player: 0,
      own: true,
      leg: 0,
      index: 0,
      dartsAllowed: 3,
      remaining: 7,
    };
    const scorer = pipeline.scorer(pipeline.initialStates(), info);

    const weak = chooseTarget(skillPolicy(1), 7, 3, board, scorer);
    expect(weak.bed).toBe("single");
    expect(scorer(weak.hit).hit.score).toBe(0);

    for (const skill of [3, 4, 5]) {
      const target = chooseTarget(skillPolicy(skill), 7, 3, board, scorer);
      const scored = scorer(target.hit);
      expect(scored.hit.score).toBeGreaterThan(0);
      const after = scoreDart(7, scored.hit, scored.canFinish);
      expect(
        after.kind === "checkout" || findCheckout(7 - scored.hit.score, 2, board, scorer),
      ).toBeTruthy();
    }
  });

  it("follows no route its later darts won't score, where an upgrade stops on the way down", () => {
    // Top Shelf Only pays trebles 1.4 times above 170 left, and not from there on. From 171 the treble
    // 20 leaves 87, and with every treble at 1.4 times that would be a treble 17 and the double 8. As
    // the darts score, the treble 17 leaves 100: a treble 20 and tops.
    const config: PlayConfig = {
      ...scoringLeg(),
      match: { startScore: 171 },
      effects: createPipeline([GAME_CONTENT.createEffect("top-shelf-only", "top-shelf-only")]),
    };
    const state = startPlay(config, createRngStream("bot-route"));
    const { remaining, dartsLeft, scorer, house, plan } = dartInHand(state, config);
    expect(plan.steps.map((s) => s.upTo)).toEqual([170]);
    const blind = chooseTarget(skillPolicy(3), remaining, dartsLeft, board, scorer, house);
    expect(blind.label).toBe("T20");
    expect(targetNow(skillPolicy(3), state, config).label).toBe("T17");
  });

  it("knows the leg's own rules at every skill, and its upgrades only from skill 3 on", () => {
    // With 18 left and one dart, Any Way Home lets a single win: the house's rule, for everyone.
    const targetOf = (id: string, left: number, skill: number) => {
      const pipeline = createPipeline([GAME_CONTENT.createEffect(id)]);
      const states = pipeline.initialStates();
      const info = { player: 0, own: true, leg: 0, index: 0, dartsAllowed: 3, remaining: left };
      const scorer = pipeline.scorer(states, info);
      const house = pipeline.scorer(states, { ...info, own: false });
      return chooseTarget(skillPolicy(skill), left, 1, board, scorer, house).label;
    };
    for (const { skill } of SKILLS) expect(targetOf("any-way-home", 18, skill)).toBe("S18");
    // House Rules lets a treble 19 win from 57, but only for its owner, who has to remember it.
    expect(targetOf("house-rules", 57, 1)).toBe("T20");
    expect(targetOf("house-rules", 57, 3)).toBe("T19");
  });

  it("goes for the single 1 at every skill where that finishes the leg", () => {
    const pipeline = createPipeline([GAME_CONTENT.createEffect("any-way-home")]);
    const info = { player: 0, own: true, leg: 0, index: 0, dartsAllowed: 3, remaining: 1 };
    const scorer = pipeline.scorer(pipeline.initialStates(), info);
    for (const { skill } of SKILLS) {
      const target = chooseTarget(skillPolicy(skill), 1, 1, board, scorer, scorer);
      expect(target.label, `skill ${skill}`).toBe("S1");
    }
  });

  it("goes for the bull at skills 4 and 5 once its upgrades make the bull pay more", () => {
    const own = (ids: string[], remaining: number) => {
      const pipeline = createPipeline(ids.map((id) => GAME_CONTENT.createEffect(id, id)));
      const states = pipeline.initialStates();
      const wide = createBoardGeometry(pipeline.board(NO_MODIFIERS, states));
      const info = { player: 0, own: true, leg: 0, index: 0, dartsAllowed: 3, remaining };
      const scorer = pipeline.scorer(states, info);
      return (skill: number) =>
        chooseTarget(skillPolicy(skill), remaining, 3, wide, scorer).segment;
    };
    const pen = ["cannonballs", "bullseye-lens", "dinner-plate"];
    for (const skill of [4, 5]) {
      expect(own(pen, 501)(skill), `skill ${skill}`).toBeNull();
      expect(own([], 501)(skill), `skill ${skill}`).toBe(20);
      expect(own(["fat-wire", "brass-barrels"], 501)(skill), `skill ${skill}`).not.toBeNull();
    }
    // The simpler plans stay on the treble 20.
    expect(own(pen, 501)(3)).toBe(20);
  });
});

describe("the bot with an upgrade that goes by the visit", () => {
  /** What the bot with `id` aims at from `startScore`, after `thrown` of its visit. */
  const aims = (skill: number, id: string, startScore: number, thrown: string[]): string => {
    const config: PlayConfig = {
      ...DEFAULT_PLAY_TIMING,
      board: NO_MODIFIERS,
      throw: DEFAULT_THROW_PARAMS,
      effects: createPipeline(upgradeEffects([id], GAME_CONTENT)),
      seats: [HUMAN_SEAT],
      match: { startScore },
    };
    let state = startPlay(config, createRng("aims"));
    const beds = boardTargets(createBoardGeometry());
    for (const label of thrown) {
      const hit = beds.find((b) => b.label === label)?.hit ?? scoredMiss;
      const { info, sources, step } = countHit(state, config, hit);
      const env = { rng: createRng("aims"), owner: 0 };
      const effects = (config.effects ?? createPipeline([])).afterDart(
        ...([step.events, state.effects, info, env, sources] as const),
      );
      state = { ...state, match: step.state, effects };
    }
    return targetNow(skillPolicy(skill), state, config).label;
  };
  const scoredMiss: Hit = { ring: "miss", segment: null, score: 0 };

  it("takes the one dart that wins the leg from far up, unless it doesn't know its upgrades", () => {
    for (const skill of [3, 4, 5]) {
      expect(aims(skill, "shanghai", 501, ["T20", "S20"]), `skill ${skill}`).toBe("D20");
      expect(aims(skill, "shanghai", 501, ["T7", "D7"]), `skill ${skill}`).toBe("S7");
      expect(aims(skill, "last-word", 501, ["T20", "S20"]), `skill ${skill}`).toBe("T20");
    }
    expect(aims(1, "shanghai", 501, ["T20", "S20"])).toBe("T20");
  });

  it("plans the last dart as it will be scored, which is not as the one in its hand", () => {
    // On 37 with two darts left: a single may finish with the second, and not with the first.
    expect(aims(3, "last-word", 37, ["MISS"])).toBe("S5");
    expect(aims(3, "last-gasp", 37, ["MISS"])).toBe("S20");
    expect(aims(3, "last-gasp", 37, [])).toBe("S5");
  });
});
