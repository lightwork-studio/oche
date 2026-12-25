import { describe, expect, it } from "vitest";
import { NO_MODIFIERS } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import { createPipeline, type EffectPipeline, type EffectStates } from "../effects/pipeline";
import {
  currentPlayer,
  DEFAULT_MATCH_CONFIG,
  type MatchState,
  reduce,
  startMatch,
} from "../match/match";
import { calmConditions } from "../play/conditions";
import { createRng } from "../rng";
import { type EconomyState, earn, type Reward, startEconomy } from "../run/economy";
import { ECONOMY } from "./economy";
import { GAME_CONTENT } from "./game";
import { twistDetail } from "./twists";

/** A dart in the usual notation: T20, D16, S5, MISS. */
function hit(code: string): Hit {
  if (code === "MISS") return { ring: "miss", segment: null, score: 0 };
  const segment = Number(code.slice(1));
  const rings = { S: ["single", 1], D: ["double", 2], T: ["treble", 3] } as const;
  const bed = rings[code[0] as keyof typeof rings];
  if (bed === undefined) throw new Error(`no bed ${code}`);
  return { ring: bed[0], segment, score: segment * bed[1] };
}

/** The effect of a twist from the game's content, with the numbers a card rolled. */
function twist(id: string, numbers: Record<string, number> = {}): EffectPipeline {
  return createPipeline([GAME_CONTENT.createEffect(id, id, numbers)]);
}

/**
 * A leg of 1001 between the player (0) and an opponent (1), the player starting, where each dart
 * is scored, counted, paid for and seen by the effects as play does.
 */
function leg(pipeline: EffectPipeline) {
  let match: MatchState = startMatch({ players: 2, startScore: 1001 }).state;
  let economy: EconomyState = startEconomy(ECONOMY);
  let states: EffectStates = pipeline.initialStates();
  const rng = createRng("twists");
  return {
    get states() {
      return states;
    },
    /** Throws a visit of darts for whoever is up, and returns what the player was paid. */
    visit(...codes: string[]): Reward[] {
      const paid: Reward[] = [];
      for (const code of codes) {
        const player = currentPlayer(match) ?? 0;
        const dart = {
          player,
          own: player === 0,
          leg: 0,
          index: match.legs[0]?.current?.darts.length ?? 0,
          dartsAllowed: 3,
          remaining: match.legs[0]?.scores[player] ?? 0,
        };
        const scored = pipeline.score(hit(code), states, dart);
        const step = reduce(match, { type: "throw", hit: scored.hit });
        const earned = earn(economy, ECONOMY, step.events, { owner: 0, pipeline, states });
        paid.push(...earned.rewards);
        economy = earned.economy;
        states = pipeline.afterDart(step.events, states, dart, { rng, owner: 0 });
        match = step.state;
      }
      return paid;
    },
  };
}

const gold = (rewards: readonly Reward[]): number[] => rewards.map((r) => r.gold);

describe("the rule twists", () => {
  it("are the seventeen twists of the game's content", () => {
    expect(GAME_CONTENT.ofKind("twist").map((d) => d.id)).toEqual([
      "happy-hour",
      "short-leg",
      "long-night",
      "bounty-segment",
      "closing-time",
      "head-start",
      "stay-on",
      "quiet-night",
      "any-way-home",
      "rowdy-house",
      "knock-first",
      "hot-potato",
      "eye-opener",
      "after-you",
      "elbow-room",
      "topsy-turvy",
      "dead-centre",
    ]);
  });

  it("leave their numbers to the detail line, which reads them from the effect", () => {
    // The copy can't fall out of step with the numbers: it names none of them.
    const numberWords = /\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|double|triple)\b/i;
    for (const def of GAME_CONTENT.ofKind("twist")) {
      expect(def.description, def.id).not.toMatch(numberWords);
    }
    // The detail line follows the content's numbers.
    const changed = (id: string, numbers: Record<string, number>) => {
      const def = GAME_CONTENT.get(id);
      return twistDetail({ ...def, effect: { ...def.effect, numbers } }, {});
    };
    expect(changed("long-night", { startScore: 901 })).toBe("901 to start");
    expect(changed("happy-hour", { goldFactor: 3, visits: 4 })).toBe(
      "Triple gold for your first 4 visits",
    );
  });

  it("happy hour: double gold for the player's first three visits, then as usual", () => {
    const l = leg(twist("happy-hour"));
    // Singles of 1 keep the streak off, so each dart pays its ring's gold, doubled.
    for (let v = 0; v < 3; v++) {
      expect(gold(l.visit("S1", "S1", "D1")), `visit ${v + 1}`).toEqual([2, 2, 6]);
      // The opponent's visits neither pay nor count.
      expect(l.visit("T20", "T20", "T20")).toEqual([]);
    }
    expect(l.states["happy-hour"]).toEqual({ visits: 3 });
    expect(gold(l.visit("S1", "S1", "D1"))).toEqual([1, 1, 3]);
  });

  it("happy hour: a bonus at the end of the third visit still pays double", () => {
    const l = leg(twist("happy-hour"));
    for (let v = 0; v < 2; v++) {
      l.visit("S1", "S1", "S1");
      l.visit("S1", "S1", "S1");
    }
    const plain = leg(createPipeline([]));
    for (let v = 0; v < 4; v++) plain.visit("S1", "S1", "S1");
    const happy = l.visit("T20", "T20", "T20");
    const usual = plain.visit("T20", "T20", "T20");
    expect(happy.map((r) => r.kind)).toEqual(["dart", "dart", "dart", "maximum"]);
    expect(gold(happy)).toEqual(gold(usual).map((g) => g * 2));
    // The run score is left as it is.
    expect(happy.map((r) => r.score)).toEqual(usual.map((r) => r.score));
  });

  it("happy hour: starts again with the leg, and refuses a state its events couldn't make", () => {
    const effect = GAME_CONTENT.createEffect("happy-hour");
    expect(
      effect.onLegEnd?.({} as never, { state: { visits: 9 }, rng: createRng("x"), owner: 0 }),
    ).toEqual({ visits: 0 });
    const pipeline = twist("happy-hour");
    expect(() => pipeline.initialStates({ "happy-hour": { visits: 3 } })).not.toThrow();
    for (const bad of [{ visits: -1 }, { visits: 1.5 }, { visits: 1e9 }, { level: 1 }, 3, null]) {
      expect(() => pipeline.initialStates({ "happy-hour": bad }), JSON.stringify(bad)).toThrow(
        /happy-hour/,
      );
    }
  });

  it("bounty: every dart of the player's in its segment pays extra, in any ring", () => {
    const l = leg(twist("bounty-segment", { segment: 17 }));
    // 4 gold more for each dart in the 17, nothing more for the 20 or the opponent's 17s.
    expect(gold(l.visit("S17", "D17", "T17"))).toEqual([1 + 4, 3 + 4, 4 + 4]);
    expect(l.visit("T17", "T17", "T17")).toEqual([]);
    const plain = leg(createPipeline([]));
    plain.visit("S17", "D17", "T17");
    plain.visit("T17", "T17", "T17");
    expect(gold(l.visit("T20", "S17", "MISS"))).toEqual(
      gold(plain.visit("T20", "S17", "MISS")).map((g, i) => (i === 1 ? g + 4 : g)),
    );
  });

  it("bounty: leaves the bonuses as they are", () => {
    const l = leg(twist("bounty-segment", { segment: 20 }));
    const plain = leg(createPipeline([]));
    const bounty = l.visit("T20", "T20", "T20");
    const usual = plain.visit("T20", "T20", "T20");
    expect(bounty.map((r) => r.kind)).toEqual(["dart", "dart", "dart", "maximum"]);
    expect(bounty[3]).toEqual(usual[3]);
    expect(gold(bounty.slice(0, 3))).toEqual(gold(usual.slice(0, 3)).map((g) => g + 4));
  });

  it("short leg and long night: set the leg's start score to 301 and 701", () => {
    const rules = { startScore: 501, dartsPerVisit: 3 };
    expect(twist("short-leg").match(rules, {})).toEqual({ startScore: 301, dartsPerVisit: 3 });
    expect(twist("long-night").match(rules, {})).toEqual({ startScore: 701, dartsPerVisit: 3 });
    // A match on those rules starts every player there.
    const match = startMatch({ ...DEFAULT_MATCH_CONFIG, ...twist("long-night").match(rules, {}) });
    expect(match.state.legs[0]?.scores).toEqual([701, 701]);
  });

  it("head start and winner stays on: change the leg's rules and nothing else", () => {
    const rules = { startScore: 501, dartsPerVisit: 3 };
    expect(twist("head-start").match(rules, {})).toEqual({ ...rules, rivalHeadStart: 40 });
    expect(twist("stay-on").match(rules, {})).toEqual({ ...rules, stayFrom: 100 });
    for (const id of ["head-start", "stay-on"]) {
      const l = leg(twist(id));
      expect(gold(l.visit("S1", "S1", "D1")), id).toEqual([1, 1, 3]);
    }
  });

  it("closing time: nine seconds a visit instead of fifteen, for the player", () => {
    const conditions = calmConditions(15_000);
    expect(twist("closing-time").conditions(conditions, {})).toEqual({
      ...conditions,
      visitTimeMs: 9000,
    });
    // A clock shorter than that already stays as it is.
    expect(twist("closing-time").conditions({ ...conditions, visitTimeMs: 7000 }, {})).toEqual({
      ...conditions,
      visitTimeMs: 7000,
    });
  });

  it("keep no state but three of them, and refuse any in a save", () => {
    for (const def of GAME_CONTENT.ofKind("twist")) {
      if (["happy-hour", "hot-potato", "eye-opener"].includes(def.id)) continue;
      const pipeline = twist(def.id);
      expect(pipeline.initialStates(), def.id).toEqual({ [def.id]: null });
      expect(() => pipeline.initialStates({ [def.id]: { visits: 1 } }), def.id).toThrow(def.id);
    }
  });

  it("quiet night: says which rings are narrower, and for whom", () => {
    const { description } = GAME_CONTENT.get("quiet-night");
    expect(description).toMatch(/no hazards/);
    expect(description).toMatch(/trebles and doubles are narrower for you both/);
    const { ringScale } = createPipeline([GAME_CONTENT.createEffect("quiet-night")]).board(
      NO_MODIFIERS,
      {},
    );
    expect(ringScale).toEqual({ bull: 1, outerBull: 1, treble: 0.75, double: 0.75 });
  });

  it("read as one line with the numbers their card rolled", () => {
    const detail = (id: string, numbers: Record<string, number> = {}) =>
      twistDetail(GAME_CONTENT.get(id), numbers);
    expect(detail("short-leg")).toBe("301 to start");
    expect(detail("long-night")).toBe("701 to start");
    expect(detail("happy-hour")).toBe("Double gold for your first 3 visits");
    expect(detail("bounty-segment", { segment: 17 })).toBe("Money on the 17: +4 gold a dart");
    expect(detail("closing-time")).toBe("9 seconds a visit");
    expect(detail("closing-time", { ms: 7500 })).toBe("7.5 seconds a visit");
    // With what else touches the clock counted in, when that is known.
    const clock = (ms: number) => twistDetail(GAME_CONTENT.get("closing-time"), {}, ms);
    expect(clock(14_000)).toBe("14 seconds a visit");
    expect(clock(9000 * 0.8 ** 2)).toBe("5.8 seconds a visit");
    expect(twistDetail(GAME_CONTENT.get("long-night"), {}, 14_000)).toBe("701 to start");
    expect(detail("head-start")).toBe("Your rival starts 40 points ahead");
    expect(detail("stay-on")).toBe("Score 100 or more to throw again");
    expect(detail("quiet-night")).toBe("Trebles, doubles 25% narrower");
    expect(detail("any-way-home")).toBe("Any bed can finish the leg");
    expect(detail("knock-first")).toBe("301 to start, a double to get in");
    expect(detail("hot-potato", { segment: 18 })).toBe("The 18: double, then nothing");
    expect(detail("eye-opener")).toBe("Bull or 25 first: the rest ×2");
    expect(detail("after-you")).toBe("At most 2 visits running");
    expect(detail("elbow-room")).toBe("Score 100: they go back up 20");
    expect(detail("topsy-turvy")).toBe("Singles ×2 (above 3), trebles ×1");
    expect(detail("dead-centre")).toBe("Finish on 25 or bull, any under 25");
    expect(detail("rowdy-house")).toBe("Full crowd: ×2 gold, +40% sway");
    // Short, as a rough guide. That each takes one row in the HUD is measured in `e2e/twists.spec.ts`.
    for (const def of GAME_CONTENT.ofKind("twist")) {
      expect(detail(def.id).length, def.id).toBeLessThanOrEqual(35);
      expect(detail(def.id), def.id).not.toBe(def.description);
    }
  });
});
