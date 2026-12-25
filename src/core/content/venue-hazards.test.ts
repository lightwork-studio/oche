import { describe, expect, it } from "vitest";
import { createBoardGeometry, NO_MODIFIERS } from "../board/geometry";
import type { DartInfo, Effect, EffectState } from "../effects/effect";
import { createPipeline } from "../effects/pipeline";
import type { Visit } from "../match/match";
import { calmConditions } from "../play/conditions";
import { createRng } from "../rng";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { GAME_CONTENT } from "./game";
import { HAZARD_CONTENT, HAZARD_FACTORIES, type HazardState } from "./hazards";
import { loadContent } from "./registry";
import type { ContentDef } from "./schema";
import { jukeboxTune, VENUE_HAZARD_CONTENT } from "./venue-hazards";

const BASE = calmConditions(15_000);
const VISIT = { player: 0, darts: [] } as unknown as Visit;
const DART: DartInfo = {
  player: 0,
  own: true,
  leg: 0,
  index: 0,
  dartsAllowed: 3,
  remaining: 501,
};

/** `effect`'s state after `visits` of the player's. */
function after(effect: Effect, visits: number): EffectState {
  const rng = createRng("build");
  let state = effect.initialState;
  for (let i = 0; i < visits; i++) {
    state = effect.onVisitEnd?.(VISIT, { state, rng, owner: 0 }) ?? state;
  }
  return state;
}

/** Hazard `id` at `level`, one level a visit, at `strength`: what the leg looks like with it. */
function at(id: string, level: number, strength?: number) {
  const effect = GAME_CONTENT.createEffect(id, id, { cap: 6, visitsPerLevel: 1 }, strength);
  const pipeline = createPipeline([effect]);
  const states = pipeline.initialStates({ [id]: after(effect, level) });
  return {
    states,
    conditions: pipeline.conditions(BASE, states),
    hand: pipeline.throwParams(DEFAULT_THROW_PARAMS, states, DART),
    mine: createBoardGeometry(pipeline.board(NO_MODIFIERS, states, true)),
    theirs: createBoardGeometry(pipeline.board(NO_MODIFIERS, states, false)),
  };
}

const widthOf = (ring: { inner: number; outer: number }): number => ring.outer - ring.inner;

describe("the venues' own hazards", () => {
  it("say that the smoke and the dark are the rival's trouble too, in a note that fits", () => {
    for (const id of ["smoke-bank", "spotlight"]) {
      expect(GAME_CONTENT.get(id).description, id).toMatch(/for you both/);
    }
    // The longest that fits beside the HUD in every window with the largest text (`e2e/text-size.spec.ts`).
    for (const { id, description } of GAME_CONTENT.ofKind("hazard")) {
      expect(description.length, id).toBeLessThanOrEqual(91);
    }
  });

  it("jukebox: a quicker sway one visit, a slower and wider one the next", () => {
    const { amplitudeMm, frequencyHz } = DEFAULT_THROW_PARAMS.sway;
    // The state counts visits, and the record changes with each: after 2, then after 3.
    const quick = at("jukebox", 2).hand.sway;
    expect(quick.amplitudeMm).toBe(amplitudeMm);
    expect(quick.frequencyHz).toBeCloseTo(frequencyHz * 1.5, 9);
    const slow = at("jukebox", 3).hand.sway;
    expect(slow.amplitudeMm).toBeCloseTo(amplitudeMm * 1.54, 9);
    expect(slow.frequencyHz).toBeCloseTo(frequencyHz * 0.76, 9);
    expect(at("jukebox", 2).conditions.rivalScatter).toBeCloseTo(1.02, 9);
  });

  it("jukebox: says which record plays, as the hand feels it", () => {
    expect(jukeboxTune(undefined)).toBeNull();
    expect(jukeboxTune(null)).toBeNull();
    expect(jukeboxTune({ visits: 1, level: 0 })).toBeNull();
    expect(jukeboxTune({ visits: 2, level: 1 })).toEqual({ tempo: "quick", level: 1 });
    expect(jukeboxTune({ visits: 3, level: 1 })).toEqual({ tempo: "slow", level: 1 });
  });

  it("smoke break: thicker smoke at each level, never past full, and a wider rival", () => {
    const smoke = [0, 1, 2, 3].map((l) => at("smoke-bank", l).conditions.smoke);
    expect(smoke).toEqual([0, 0.4, 0.8, 1]);
    expect(at("smoke-bank", 2).conditions.rivalScatter).toBeCloseTo(1.1, 9);
  });

  it("heavy swell: the board swings 10 mm further at each level", () => {
    const swell = [0, 1, 2, 3].map((l) => at("heavy-swell", l).conditions.swellMm);
    expect(swell).toEqual([0, 10, 20, 30]);
    expect(at("heavy-swell", 3).conditions.rivalScatter).toBeCloseTo(1.03, 9);
  });

  it("black ice: narrower trebles and doubles for both players, with the bulls as they were", () => {
    const plain = createBoardGeometry().rings;
    const { mine, theirs, conditions } = at("iced-rings", 3);
    for (const { rings } of [mine, theirs]) {
      expect(widthOf(rings.treble)).toBeCloseTo(widthOf(plain.treble) * 0.91 ** 3, 9);
      expect(widthOf(rings.double)).toBeCloseTo(widthOf(plain.double) * 0.91 ** 3, 9);
      expect(rings.bull).toEqual(plain.bull);
      expect(rings.outerBull).toEqual(plain.outerBull);
    }
    // The ice on show is what the rings have lost.
    expect(1 - conditions.ice).toBeCloseTo(0.91 ** 3, 9);
    expect(conditions.rivalIce).toBe(conditions.ice);
  });

  it("thin air: a shorter breath at each level, and nothing else of the hand", () => {
    const { breathe, sway } = DEFAULT_THROW_PARAMS;
    const { hand, conditions } = at("thin-air", 2);
    expect(hand.breathe.budgetMs).toBeCloseTo(breathe.budgetMs * 0.82 ** 2, 9);
    expect(hand).toEqual({
      ...DEFAULT_THROW_PARAMS,
      breathe: { ...breathe, budgetMs: hand.breathe.budgetMs },
    });
    expect(hand.sway).toEqual(sway);
    expect(conditions.rivalScatter).toBeCloseTo(1.05, 9);
  });

  it("spotlight: a darker room at each level, never past full", () => {
    const dark = [0, 1, 3, 4].map((l) => at("spotlight", l).conditions.dark);
    [0, 0.3, 0.9, 1].forEach((want, i) => {
      expect(dark[i]).toBeCloseTo(want, 9);
    });
  });

  it("trouble the rival too, each of them, more at each level", () => {
    const plain = createBoardGeometry().rings;
    for (const { id } of VENUE_HAZARD_CONTENT) {
      const [one, two] = [at(id, 1), at(id, 2)];
      const harder = (x: typeof one) =>
        x.conditions.rivalScatter > 1 || widthOf(x.theirs.rings.double) < widthOf(plain.double);
      expect(harder(one) && harder(two), id).toBe(true);
      expect(
        two.conditions.rivalScatter > one.conditions.rivalScatter ||
          widthOf(two.theirs.rings.double) < widthOf(one.theirs.rings.double),
        id,
      ).toBe(true);
    }
  });
});

describe("a hazard's strength", () => {
  it("is 1 for every hazard the game deals", () => {
    for (const { id, effect } of HAZARD_CONTENT) {
      expect(effect.strength ?? 1, id).toBe(1);
      expect(at(id, 3, 1), id).toEqual(at(id, 3));
    }
  });

  it("halves what the player feels: level 2 at half strength is level 1", () => {
    for (const { id } of HAZARD_CONTENT) {
      if (id === "jukebox" || id === "shuffled-numbers") continue;
      const [half, one, two] = [at(id, 2, 0.5), at(id, 1), at(id, 2)];
      const { rivalScatter: _, rivalIce: __, ...felt } = half.conditions;
      expect(one.conditions, id).toMatchObject(felt);
      expect(half.hand, id).toEqual(one.hand);
      expect(half.mine, id).toEqual(one.mine);
      // The rival feels all of it, and the level the HUD shows and the save keeps doesn't change.
      expect(half.conditions.rivalScatter, id).toBe(two.conditions.rivalScatter);
      expect(half.conditions.rivalIce, id).toBe(two.conditions.rivalIce);
      expect(half.theirs, id).toEqual(two.theirs);
      expect(half.states, id).toEqual(two.states);
    }
    const { frequencyHz } = DEFAULT_THROW_PARAMS.sway;
    expect(at("jukebox", 2, 0.5).hand.sway.frequencyHz).toBeCloseTo(frequencyHz * 1.25, 9);
    const moved = (strength: number) =>
      (
        at("shuffled-numbers", 4, strength).states["shuffled-numbers"] as HazardState & {
          places: number[];
        }
      ).places.filter((p, i) => p !== i).length;
    expect(moved(0.5)).toBeGreaterThan(0);
    expect(moved(0.5)).toBeLessThanOrEqual(8);
    expect(moved(1)).toBeGreaterThan(moved(0.5));
  });

  it("takes the hazard away from the player at 0, and never from the rival", () => {
    for (const { id } of HAZARD_CONTENT) {
      const [none, full] = [at(id, 3, 0), at(id, 3)];
      const { rivalScatter, rivalIce, ...felt } = none.conditions;
      expect(BASE, id).toMatchObject(felt);
      expect(rivalScatter, id).toBe(full.conditions.rivalScatter);
      expect(rivalIce, id).toBe(full.conditions.rivalIce);
      expect(none.hand, id).toEqual(DEFAULT_THROW_PARAMS);
      expect(none.mine, id).toEqual(createBoardGeometry());
    }
    expect(at("iced-rings", 3, 0).theirs).toEqual(at("iced-rings", 3).theirs);
    expect(at("shrinking-bull", 3, 0).theirs).toEqual(at("shrinking-bull", 3).theirs);
  });

  it("is data: the content can set it, from 0 to 1 and on hazards only", () => {
    const swell = HAZARD_CONTENT.find((d) => d.id === "heavy-swell") as ContentDef;
    const load = (strength: unknown, kind = "hazard") =>
      loadContent([{ ...swell, kind, effect: { ...swell.effect, strength } }], HAZARD_FACTORIES);
    const weak = createPipeline([
      load(0.25).createEffect("heavy-swell", "heavy-swell", { visitsPerLevel: 1 }),
    ]);
    const states = weak.initialStates({ "heavy-swell": { visits: 2, level: 2 } });
    expect(weak.conditions(BASE, states).swellMm).toBe(5);
    for (const bad of [-0.1, 1.1, Number.NaN, "half"]) {
      expect(() => load(bad)).toThrow(/effect.strength must be from 0 to 1/);
    }
    expect(() => load(0.5, "twist")).toThrow(/effect.strength is only for a hazard/);
    expect(() => at("heavy-swell", 1, 2)).toThrow(/strength must be from 0 to 1: 2/);
  });
});
