import { describe, expect, it } from "vitest";
import { checkoutSolver } from "../ai/checkout";
import {
  createBoardGeometry,
  NO_MODIFIERS,
  REGULATION,
  STANDARD_ORDER,
  setSegmentOrder,
} from "../board/geometry";
import type { Effect, EffectState } from "../effects/effect";
import { createPipeline } from "../effects/pipeline";
import { currentLeg, type LegResult, replay, type Visit } from "../match/match";
import { calmConditions, type OcheConditions } from "../play/conditions";
import { createRng } from "../rng";
import { GAME_CONTENT } from "./game";
import { HAZARD_CONTENT, type HazardState, type ShuffleState } from "./hazards";

const IDENTITY: readonly number[] = Array.from({ length: 20 }, (_, i) => i);
const SHUFFLED: readonly number[] = [5, ...IDENTITY.slice(1, 5), 0, ...IDENTITY.slice(6)];
const BASE: OcheConditions = calmConditions(15_000);
const FOUND = checkoutSolver(createBoardGeometry()).targets.find((t) => t.label === "S20");
if (FOUND === undefined) throw new Error("no S20");
const S20 = FOUND.hit;

/** A finished visit of `player` from a two-player match. */
function visitOf(player: 0 | 1): Visit {
  const { state } = replay({ players: 2 }, [S20, S20, S20, S20, S20, S20]);
  const visit = currentLeg(state).visits[player];
  if (visit === undefined) throw new Error("no visit");
  return visit;
}
const MINE = visitOf(0);
const THEIRS = visitOf(1);
const LEG_RESULT = {} as LegResult;

/** A hazard from the game's content, with its numbers changed by `numbers`. */
function hazard(id: string, numbers: Record<string, number> = {}): Effect {
  return GAME_CONTENT.createEffect(id, id, numbers);
}

/**
 * The hazard's state after each of `visits` of the player's (the run's player is 0), from its
 * initial state, drawing from one seeded `Rng`.
 */
function buildUp(effect: Effect, visits: number, seed = "build"): EffectState[] {
  const rng = createRng(seed);
  let state = effect.initialState;
  const states = [state];
  for (let i = 0; i < visits; i++) {
    state = effect.onVisitEnd?.(MINE, { state, rng, owner: 0 }) ?? state;
    states.push(state);
  }
  return states;
}

const levels = (states: EffectState[]) => states.map((s) => (s as HazardState).level);

describe("the hazards", () => {
  it("are seventeen, the first six, one more of the board's and the venues' own, as hazard content the game loads", () => {
    expect(GAME_CONTENT.ofKind("hazard").map((d) => [d.id, d.name])).toEqual([
      ["spinning-board", "Merry-Go-Round"],
      ["shrinking-bull", "Worn-Down Bull"],
      ["power-cut", "Power Cut"],
      ["sticky-floor", "Sticky Floor"],
      ["shuffled-numbers", "Wrong Numbers"],
      ["last-call", "Last Call"],
      ["one-nail", "One Nail"],
      ["jukebox", "Jukebox"],
      ["smoke-bank", "Smoke Break"],
      ["heavy-swell", "Heavy Swell"],
      ["iced-rings", "Black Ice"],
      ["thin-air", "Thin Air"],
      ["spotlight", "Spotlight"],
      ["pub-sign", "Swinging Sign"],
      ["high-tide", "High Tide"],
      ["cuckoo-clock", "Cuckoo Clock"],
      ["boom-mic", "On the Air"],
    ]);
    expect(HAZARD_CONTENT).toHaveLength(17);
  });

  it("start each leg absent, build up a level every two of the player's visits, and stop at the cap", () => {
    for (const def of HAZARD_CONTENT) {
      const states = buildUp(hazard(def.id, { cap: 3, visitsPerLevel: 2 }), 9);
      expect(levels(states), def.id).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 3, 3]);
    }
  });

  it("count only the player's visits, not the opponent's", () => {
    const effect = hazard("last-call", { visitsPerLevel: 1 });
    const rng = createRng("theirs");
    let state = effect.initialState;
    for (let i = 0; i < 5; i++)
      state = effect.onVisitEnd?.(THEIRS, { state, rng, owner: 0 }) ?? state;
    expect(state).toEqual({ visits: 0, level: 0 });
    state = effect.onVisitEnd?.(MINE, { state, rng, owner: 0 }) ?? state;
    expect(state).toEqual({ visits: 1, level: 1 });
  });

  it("are capped by the cap they are given, as a venue gives it", () => {
    expect(levels(buildUp(hazard("power-cut", { cap: 1, visitsPerLevel: 1 }), 6)).at(-1)).toBe(1);
    expect(levels(buildUp(hazard("power-cut", { cap: 5, visitsPerLevel: 1 }), 6)).at(-1)).toBe(5);
    expect(levels(buildUp(hazard("power-cut", { cap: 0, visitsPerLevel: 1 }), 6)).at(-1)).toBe(0);
  });

  it("start again from nothing when the leg ends", () => {
    for (const def of HAZARD_CONTENT) {
      const effect = hazard(def.id);
      const built = buildUp(effect, 6).at(-1);
      expect((built as HazardState).level).toBeGreaterThan(0);
      const after = effect.onLegEnd?.(LEG_RESULT, {
        state: built ?? null,
        rng: createRng("end"),
        owner: 0,
      });
      expect(after, def.id).toEqual(effect.initialState);
    }
  });
});

/** The conditions a condition hazard makes at each level from 0 to 3. */
function conditionsByLevel(id: string, numbers: Record<string, number> = {}): OcheConditions[] {
  const effect = hazard(id, { cap: 3, visitsPerLevel: 1, ...numbers });
  const pipeline = createPipeline([effect]);
  return buildUp(effect, 3).map((state) => pipeline.conditions(BASE, { [id]: state }));
}

describe("each hazard's effect", () => {
  it("spinning board: turns the board 7 degrees a second faster at each level", () => {
    expect(conditionsByLevel("spinning-board").map((c) => c.spinDegPerS)).toEqual([0, 7, 14, 21]);
  });

  it("last call: cuts the visit time to 0.8 of itself at each level", () => {
    const times = conditionsByLevel("last-call").map((c) => c.visitTimeMs);
    expect(times[0]).toBe(15_000);
    expect(times[1]).toBeCloseTo(12_000, 6);
    expect(times[2]).toBeCloseTo(9_600, 6);
    expect(times[3]).toBeCloseTo(7_680, 6);
  });

  it("sticky floor: drags the aim 35 ms further behind the mouse at each level", () => {
    expect(conditionsByLevel("sticky-floor").map((c) => c.aimLagMs)).toEqual([0, 35, 70, 105]);
  });

  it("power cut: flickers the lights harder at each level, never past full", () => {
    expect(conditionsByLevel("power-cut").map((c) => c.flicker)).toEqual([0, 0.34, 0.68, 1]);
    const strong = conditionsByLevel("power-cut", { flickerPerLevel: 0.6 });
    expect(strong.map((c) => c.flicker)).toEqual([0, 0.6, 1, 1]);
  });

  it("shrinking bull: narrows the bull and the 25 to 0.65 of it at each level, leaving the rest", () => {
    const effect = hazard("shrinking-bull", { cap: 3, visitsPerLevel: 1 });
    const pipeline = createPipeline([effect]);
    const boards = buildUp(effect, 3).map((state) =>
      createBoardGeometry(pipeline.board(NO_MODIFIERS, { "shrinking-bull": state })),
    );
    const bull = boards.map((g) => g.rings.bull.outer);
    expect(bull[0]).toBe(REGULATION.bullRadius);
    expect(bull[1]).toBeCloseTo(REGULATION.bullRadius * 0.65, 9);
    expect(bull[3]).toBeCloseTo(REGULATION.bullRadius * 0.65 ** 3, 9);
    const outerBullWidth = boards.map((g) => g.rings.outerBull.outer - g.rings.outerBull.inner);
    expect(outerBullWidth[3]).toBeCloseTo(
      (REGULATION.outerBullRadius - REGULATION.bullRadius) * 0.65 ** 3,
      9,
    );
    for (const g of boards) {
      expect(g.rings.treble).toEqual(boards[0]?.rings.treble);
      expect(g.rings.double).toEqual(boards[0]?.rings.double);
    }
  });

  it("shuffled numbers: swaps two pairs of numbers at each level, keeping every number once", () => {
    const effect = hazard("shuffled-numbers", { cap: 3, visitsPerLevel: 1 });
    const pipeline = createPipeline([effect]);
    const states = buildUp(effect, 3) as ShuffleState[];
    const orders = states.map(
      (state) => pipeline.board(NO_MODIFIERS, { "shuffled-numbers": state }).order,
    );
    expect(orders[0]).toEqual(STANDARD_ORDER);
    const moved = orders.map((o) => o.filter((n, i) => n !== STANDARD_ORDER[i]).length);
    // Each level swaps two more pairs: up to 4 more numbers out of place (fewer when a swap
    // undoes another), and the swaps add up.
    expect(moved[0]).toBe(0);
    expect(moved[1]).toBeGreaterThan(0);
    expect(moved[1]).toBeLessThanOrEqual(4);
    expect(moved[3]).toBeGreaterThanOrEqual(moved[1] ?? 0);
    expect(moved[3]).toBeLessThanOrEqual(12);
    for (const order of orders)
      expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    // A visit that doesn't raise the level swaps nothing.
    const slow = buildUp(hazard("shuffled-numbers", { cap: 3, visitsPerLevel: 2 }), 3);
    expect(levels(slow)).toEqual([0, 0, 1, 1]);
    expect((slow[3] as ShuffleState).places).toEqual((slow[2] as ShuffleState).places);
  });

  it("shuffled numbers: draws its swaps from the run's rng, so a seed replays them", () => {
    const effect = hazard("shuffled-numbers", { cap: 3, visitsPerLevel: 1 });
    const placesOf = (seed: string) => (buildUp(effect, 3, seed).at(-1) as ShuffleState).places;
    expect(placesOf("a")).toEqual(placesOf("a"));
    expect(placesOf("a")).not.toEqual(placesOf("b"));
  });

  it("shuffled numbers: shuffles whatever order the board already has", () => {
    const effect = hazard("shuffled-numbers", { cap: 3, visitsPerLevel: 1 });
    const pipeline = createPipeline([effect]);
    const state = buildUp(effect, 1).at(-1) as ShuffleState;
    const reversed = [...STANDARD_ORDER].reverse();
    const order = pipeline.board(setSegmentOrder(NO_MODIFIERS, reversed), {
      "shuffled-numbers": state,
    }).order;
    expect(order).toEqual(state.places.map((p) => reversed[p]));
  });

  it("does nothing at level 0", () => {
    for (const def of HAZARD_CONTENT) {
      const effect = hazard(def.id);
      const pipeline = createPipeline([effect]);
      const states = { [def.id]: effect.initialState };
      expect(pipeline.conditions(BASE, states), def.id).toBe(BASE);
      expect(pipeline.board(NO_MODIFIERS, states), def.id).toBe(NO_MODIFIERS);
    }
  });
});

describe("hazard states from a save", () => {
  /** Reads `state` as hazard `id`'s slot, as play reads a save. */
  const read =
    (id: string, state: unknown, numbers: Record<string, number> = {}) =>
    () =>
      createPipeline([hazard(id, numbers)]).initialStates({ [id]: state as EffectState });

  it("take only what the hazard's own visits build up to, up to its cap", () => {
    for (const id of HAZARD_CONTENT.map((d) => d.id)) {
      const hang = id === "one-nail" ? { hang: 0 } : {};
      const places = id === "shuffled-numbers" ? { places: [...SHUFFLED] } : hang;
      const unshuffled = id === "shuffled-numbers" ? { places: [...IDENTITY] } : hang;
      expect(read(id, { visits: 0, level: 0, ...unshuffled }), id).not.toThrow();
      expect(read(id, { visits: 5, level: 2, ...places }), id).not.toThrow();
      expect(read(id, { visits: 40, level: 3, ...places }), id).not.toThrow();
      expect(read(id, { visits: 40, level: 2, ...places }, { cap: 2 }), id).not.toThrow();
      expect(read(id, { visits: 40, level: 3, ...places }, { cap: 2 }), id).toThrow(/must be 2/);
      expect(read(id, { visits: 5, level: 1, ...places }), id).toThrow(/level must be 2 after 5/);
      expect(read(id, { visits: 2, level: 1e308, ...places }), id).toThrow(/level must be 1/);
      expect(read(id, { visits: -2, level: 0, ...places }), id).toThrow(/visits must be/);
      expect(read(id, { visits: 20_001, level: 3, ...places }), id).toThrow(/visits must be/);
      expect(read(id, { visits: 2, level: 1, ...places, more: 1 }), id).toThrow(/more isn't/);
      expect(read(id, [2, 1]), id).toThrow(/must be an object/);
    }
  });

  it("shuffled numbers: every place once, and none moved before the first level", () => {
    const at = (places: unknown, level = 1) =>
      read("shuffled-numbers", { visits: level * 2, level, places });
    expect(at(SHUFFLED)).not.toThrow();
    expect(at(IDENTITY, 0)).not.toThrow();
    expect(at(SHUFFLED, 0)).toThrow(/before the first level/);
    expect(at([...IDENTITY.slice(0, 19), 0])).toThrow(/each place/);
    expect(at(IDENTITY.slice(0, 19))).toThrow(/each place/);
    expect(at([...IDENTITY, 20])).toThrow(/each place/);
    expect(at(IDENTITY.map((p) => String(p)))).toThrow(/each place/);
    expect(read("shuffled-numbers", { visits: 2, level: 1 })).toThrow(/each place/);
  });
});

describe("hazard caps from outside the content", () => {
  it("are checked like the content's own numbers", () => {
    expect(() => GAME_CONTENT.createEffect("power-cut", "power-cut", { cap: 7 })).toThrow(
      /cap must be from 0 to 6/,
    );
    expect(() => GAME_CONTENT.createEffect("power-cut", "power-cut", { cap: 1.5 })).toThrow(
      /whole number/,
    );
    expect(() => GAME_CONTENT.createEffect("power-cut", "power-cut", { volume: 1 })).toThrow(
      /isn't a number power-cut takes/,
    );
  });
});
