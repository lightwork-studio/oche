import { checkoutSolver } from "../core/ai/checkout";
import { createBoardGeometry } from "../core/board/geometry";
import { DEFAULT_THROW_PARAMS, type ThrowParams } from "../core/throw/thrower";
import type { Vec2 } from "../core/vec2";
import { createThrowScene } from "../render/throw-scene";
import type { SceneFactory } from "../render/view";
import { scripted } from "./scripted-input";

/** When the first dart is thrown. The hand has drawn back by then. */
const THROWN_AT_MS = 900;

/** A hand without sway or scatter, so a scripted dart lands where it is aimed. */
const STEADY: ThrowParams = {
  ...DEFAULT_THROW_PARAMS,
  sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 },
  scatterMm: 0,
};

/**
 * The player's first dart, aimed at `at` and thrown at `THROWN_AT_MS`. After the throw the player
 * aims at the double 5, so the reticle doesn't cover where the dart lands.
 */
function firstDart(at: Vec2): SceneFactory {
  return scripted(createThrowScene({ throw: STEADY }), {
    aims: [
      { fromMs: 0, at },
      { fromMs: THROWN_AT_MS + 100, at: { x: -51, y: 158 } },
    ],
    throwsAtMs: [THROWN_AT_MS],
  });
}

/** Where to aim for a bed, by its label. */
function bed(label: string): Vec2 {
  const target = checkoutSolver(createBoardGeometry()).targets.find((t) => t.label === label);
  if (target === undefined) throw new Error(`no bed ${label}`);
  return target.aim;
}

/** The first dart of the leg, thrown at the treble 20: the hand before, at and after the release. */
export const handThrow = (): SceneFactory => firstDart(bed("T20"));

export const landingSingle = (): SceneFactory => firstDart(bed("S6"));
export const landingDouble = (): SceneFactory => firstDart(bed("D16"));
export const landingTreble = (): SceneFactory => firstDart(bed("T20"));
export const landingOuterBull = (): SceneFactory => firstDart(bed("25"));
export const landingBull = (): SceneFactory => firstDart(bed("Bull"));
/** Beside the board, on the back of the cabinet. */
export const landingMiss = (): SceneFactory => firstDart({ x: 205, y: -165 });
