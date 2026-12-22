import { describe, expect, it } from "vitest";
import { createBoardGeometry } from "../board/geometry";
import { hitTest } from "../board/hit-test";
import { createRng } from "../rng";
import { swayOffset } from "./sway";
import {
  assertThrowParams,
  DEFAULT_THROW_PARAMS,
  releaseDart,
  reticleAt,
  startThrower,
  stepThrower,
  swayScale,
  type ThrowerState,
  type ThrowParams,
} from "./thrower";

const STEP = 1000 / 60;
const P = DEFAULT_THROW_PARAMS;
const GEOMETRY = createBoardGeometry();

/** Steps `state` for `ms` with the breathe key held or not. */
function run(state: ThrowerState, ms: number, held: boolean, params: ThrowParams = P) {
  let s = state;
  for (let t = 0; t < ms - 1e-9; t += STEP) s = stepThrower(s, params, held, STEP);
  return s;
}

describe("thrower", () => {
  it("starts a visit with a full breath and no steadiness", () => {
    const s = startThrower(P, createRng("start"));
    expect(s.breath).toEqual({ steadiness: 0, leftMs: P.breathe.budgetMs });
    expect(s.swayTimeS).toBe(0);
  });

  it("puts the reticle at the aim plus the sway offset", () => {
    const s = run(startThrower(P, createRng("reticle")), 700, false);
    const offset = swayOffset(s.pattern, P.sway, s.swayTimeS);
    const aim = { x: 10, y: 103 };
    expect(reticleAt(s, P, aim)).toEqual({ x: aim.x + offset.x, y: aim.y + offset.y });
    expect(Math.hypot(offset.x, offset.y)).toBeGreaterThan(0);
  });

  it("keeps swaying while the breathe key is up", () => {
    const s = run(startThrower(P, createRng("sway")), 1000, false);
    expect(s.swayTimeS).toBeCloseTo(1, 9);
    expect(s.breath).toEqual({ steadiness: 0, leftMs: P.breathe.budgetMs });
    expect(swayScale(s, P)).toBe(1);
  });

  it("settles a held breath in, damping and slowing the sway", () => {
    const start = startThrower(P, createRng("breathe"));
    const settling = run(start, P.breathe.settleMs / 2, true);
    expect(settling.breath.steadiness).toBeGreaterThan(0.3);
    expect(settling.breath.steadiness).toBeLessThan(0.7);

    const settled = run(start, 600, true);
    expect(settled.breath.steadiness).toBe(1);
    expect(swayScale(settled, P)).toBeCloseTo(1 - P.breathe.damping, 9);
    expect(settled.breath.leftMs).toBeCloseTo(P.breathe.budgetMs - 600, 6);

    // Sway time runs slower once settled.
    const later = run(settled, 1000 / 6, true);
    expect((later.swayTimeS - settled.swayTimeS) * 6).toBeCloseTo(1 - P.breathe.slowing, 6);
  });

  it("runs out after the visit's budget, even with the key still held", () => {
    const held = run(startThrower(P, createRng("budget")), P.breathe.budgetMs, true);
    expect(held.breath.leftMs).toBeCloseTo(0, 6);
    const after = run(held, P.breathe.settleMs + 50, true);
    expect(after.breath.leftMs).toBe(0);
    expect(after.breath.steadiness).toBe(0);
    expect(swayScale(after, P)).toBe(1);
  });

  it("only spends breath while the key is held, across several holds", () => {
    let s = startThrower(P, createRng("holds"));
    s = run(s, 500, true);
    s = run(s, 1000, false);
    expect(s.breath.leftMs).toBeCloseTo(P.breathe.budgetMs - 500, 6);
    expect(s.breath.steadiness).toBe(0);
    s = run(s, 500, true);
    expect(s.breath.leftMs).toBeCloseTo(P.breathe.budgetMs - 1000, 6);
    expect(s.breath.steadiness).toBe(1);
  });

  it("refills the breath at the start of the next visit", () => {
    const rng = createRng("refill");
    const spent = run(startThrower(P, rng), P.breathe.budgetMs + 100, true);
    expect(spent.breath.leftMs).toBe(0);
    expect(startThrower(P, rng).breath.leftMs).toBe(P.breathe.budgetMs);
  });

  it("lands at the reticle plus a Gaussian scatter and scores the landing", () => {
    const s = run(startThrower(P, createRng("release")), 900, false);
    const aim = { x: 0, y: 103 };
    const reticle = reticleAt(s, P, aim);

    const rng = createRng("scatter");
    const expected = createRng("scatter");
    const release = releaseDart(s, P, aim, rng, GEOMETRY);
    expect(release.reticle).toEqual(reticle);
    expect(release.landing.x).toBeCloseTo(reticle.x + expected.gaussian(0, P.scatterMm), 9);
    expect(release.landing.y).toBeCloseTo(reticle.y + expected.gaussian(0, P.scatterMm), 9);
    expect(release.hit).toEqual(hitTest(release.landing, GEOMETRY));

    const exact = releaseDart(s, { ...P, scatterMm: 0 }, aim, createRng("x"), GEOMETRY);
    expect(exact.landing).toEqual(reticle);
  });

  it("replays exactly from the seed", () => {
    const visit = (seed: string) => {
      const rng = createRng(seed);
      const s = run(startThrower(P, rng), 1234, false);
      return releaseDart(s, P, { x: -40, y: 20 }, rng, GEOMETRY);
    };
    expect(visit("replay")).toEqual(visit("replay"));
    expect(visit("replay")).not.toEqual(visit("replay-2"));
  });

  it("rejects parameters it can't use", () => {
    const bad: ThrowParams[] = [
      { ...P, sway: { ...P.sway, amplitudeMm: -1 } },
      { ...P, sway: { ...P.sway, frequencyHz: Number.NaN } },
      { ...P, breathe: { ...P.breathe, damping: 1.2 } },
      { ...P, breathe: { ...P.breathe, slowing: -0.1 } },
      { ...P, breathe: { ...P.breathe, budgetMs: Number.POSITIVE_INFINITY } },
      { ...P, breathe: { ...P.breathe, settleMs: 0 } },
      { ...P, scatterMm: -0.5 },
    ];
    for (const params of bad) expect(() => assertThrowParams(params)).toThrow(RangeError);
    expect(() => assertThrowParams(P)).not.toThrow();
    expect(() => stepThrower(startThrower(P, createRng("1")), P, false, -1)).toThrow(RangeError);
  });
});
