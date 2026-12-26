import { describe, expect, it } from "vitest";
import { boardTargets } from "../ai/targets";
import { createBoardGeometry, NO_MODIFIERS, STANDARD_ORDER } from "../board/geometry";
import type { EffectState } from "../effects/effect";
import { createPipeline } from "../effects/pipeline";
import type { Visit } from "../match/match";
import { calmConditions } from "../play/conditions";
import {
  DEFAULT_OPPONENT,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  leadAim,
  type PlayConfig,
  startPlay,
  stepPlay,
} from "../play/play";
import { createRng } from "../rng";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { GAME_CONTENT } from "./game";
import { type OneNailState, sideOf } from "./one-nail";

const BASE = calmConditions(15_000);
const visit = (player: number, ...segments: (number | null)[]): Visit =>
  ({
    player,
    darts: segments.map((segment) => ({ hit: { ring: "single", segment, score: segment ?? 0 } })),
  }) as unknown as Visit;

const effect = GAME_CONTENT.createEffect("one-nail", "one-nail", { cap: 3 });
/** The board after `visits` from `state`. */
function hungAfter(
  visits: readonly Visit[],
  state: EffectState = effect.initialState,
  seed = "nail",
) {
  const rng = createRng(seed);
  return visits.reduce(
    (at, v) => effect.onVisitEnd?.(v, { state: at as never, rng, owner: 0 }) ?? at,
    state,
  ) as OneNailState;
}

describe("a board on one nail", () => {
  it("knows which side of the board a number weighs down", () => {
    const right = STANDARD_ORDER.filter((segment) => sideOf({ segment }) === 1);
    const left = STANDARD_ORDER.filter((segment) => sideOf({ segment }) === -1);
    expect(right).toEqual([1, 18, 4, 13, 6, 10, 15, 2, 17]);
    expect(left).toEqual([19, 7, 16, 8, 11, 14, 9, 12, 5]);
    for (const segment of [20, 3, null]) expect(sideOf({ segment })).toBe(0);
  });

  it("slips a little further with every level, either way, and rocks the more the more it hangs", () => {
    const ways = new Set<number>();
    for (let n = 0; n < 12; n++) {
      const two = hungAfter([visit(0, 20, 20, 20), visit(0, 20, 20, 20)], undefined, `way-${n}`);
      expect(two).toMatchObject({ visits: 2, level: 1 });
      expect(Math.abs(two.hang)).toBe(5);
      ways.add(Math.sign(two.hang));
      const four = hungAfter([visit(0, 20), visit(0, 20)], two);
      // On the way it hangs already.
      expect(four.hang).toBe(two.hang * 2);
    }
    expect(ways).toEqual(new Set([-1, 1]));
    const on = (hang: number) =>
      createPipeline([effect]).conditions(BASE, { "one-nail": { visits: 4, level: 2, hang } });
    expect(on(-10)).toMatchObject({ tiltDeg: -10, rockDeg: 4 });
    expect(on(5).rockDeg).toBeLessThan(on(-10).rockDeg);
    expect(on(0)).toEqual(BASE);
  });

  it("is pulled level by darts on the high side, either player's, and never past its worst", () => {
    const crooked: OneNailState = { visits: 3, level: 1, hang: 4 };
    // Three darts on the left pull it back past the middle.
    expect(hungAfter([visit(1, 19, 19, 7)], crooked).hang).toBe(-2);
    expect(hungAfter([visit(1, 19, 20, 7)], crooked).hang).toBe(0);
    expect(hungAfter([visit(1, 18, 18, 18)], crooked).hang).toBe(5);
    // Darts in the middle or off the board pull nothing.
    expect(hungAfter([visit(1, 20, 3, null)], crooked).hang).toBe(4);
    // Nothing hangs crooked before the first level.
    expect(hungAfter([visit(1, 18, 18, 18)]).hang).toBe(0);
  });

  it.each([
    ["knock-first", {}, "S16", 0],
    ["hot-potato", { segment: 16 }, "S16", 2],
    ["closed-for-inspection", {}, "S10", 0],
  ] as const)(
    "is pulled by the darts that stuck, though %s counts nothing for them",
    (id, numbers, label, before) => {
      const STEP = 1000 / 60;
      const other = GAME_CONTENT.createEffect(id, id, numbers);
      const config: PlayConfig = {
        board: NO_MODIFIERS,
        throw: {
          ...DEFAULT_THROW_PARAMS,
          sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 },
          scatterMm: 0,
        },
        effects: createPipeline([effect, other]),
        seats: [HUMAN_SEAT, DEFAULT_OPPONENT],
        match: { startScore: 301 },
        ...DEFAULT_PLAY_TIMING,
      };
      // Hot Potato's number is shut from each player's second visit on.
      const miss = { ring: "miss", segment: null, score: 0 } as const;
      const history = Array.from({ length: 3 * before }, () => miss);
      const states = {
        "one-nail": { visits: 4, level: 2, hang: label === "S16" ? 7 : -7 },
        ...(before > 0 ? { [id]: { own: 1, rival: 1 } } : {}),
      };
      const rng = createRng("stuck");
      let state = startPlay(config, rng, history, states);
      const point = boardTargets(createBoardGeometry()).find((t) => t.label === label)?.aim;
      if (point === undefined) throw new Error(`no ${label}`);
      while (state.phase !== "visit-over") {
        const aim = leadAim(state, config, point, STEP);
        state = stepPlay(state, config, { aim, breathe: false, throw: true }, STEP, rng).state;
      }
      expect(state.darts.map((d) => [d.hit.segment, d.points])).toEqual(
        Array.from({ length: 3 }, () => [Number(label.slice(1)), 0]),
      );
      // Three darts on the high side, two degrees each.
      expect(Math.abs((state.effects["one-nail"] as OneNailState).hang)).toBeCloseTo(1, 9);
    },
  );

  it("refuses a save that hangs further than its level lets it", () => {
    const read = (state: EffectState) => () =>
      createPipeline([effect]).initialStates({ "one-nail": state });
    expect(read({ visits: 4, level: 2, hang: -10 })).not.toThrow();
    for (const hang of [10.5, -11, Number.NaN, "4", null]) {
      expect(read({ visits: 4, level: 2, hang }), String(hang)).toThrow(/hang/);
    }
    expect(read({ visits: 4, level: 2 })).toThrow(/hang/);
  });
});
