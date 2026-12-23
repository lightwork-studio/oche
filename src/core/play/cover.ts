import type { Vec2 } from "../vec2";
import type { OcheConditions } from "./conditions";

/**
 * What covers the board: the bank of smoke that drifts over it, and the dark outside the pool of
 * light that sweeps it. Play itself never reads this: a covered dart lands and scores as any other.
 * It is worked out here, from the leg's clock alone, so the renderer draws it, the simulator's bot
 * squints through it and the tests measure how long it hides a number, all from one place.
 *
 * Points are where the player sees them, in front of the board, in millimetres from where its
 * centre hangs at rest. Both move over the wall, not with the board.
 *
 * Neither hides anything for good. The smoke crosses the board in one pass and leaves it clear
 * for the rest of its round. The pool of light comes by every number, and even the dark leaves the
 * numbers readable (`MOST_DARK`). Reduced motion draws the same cover on the board at the same
 * moments, so it is as hard, and leaves out the smoke's churn and the light's sweep over the room.
 */

/** The most of the board the thickest smoke hides, as an opacity. */
export const MOST_SMOKE = 0.94;
/** The most light the dark takes away, as an opacity of black. */
export const MOST_DARK = 0.44;

/** The bank of smoke: how big it is, how far out it starts and how long a pass and a round take. */
export const SMOKE_BANK = Object.freeze({
  /** Half its width and height, where it has thinned to nothing. */
  halfWidthMm: 135,
  halfHeightMm: 250,
  /** The share of that where it is still at its thickest. */
  core: 0.35,
  /** How far left and right of the centre a pass starts and ends: clear of the numbers. */
  reachMm: 380,
  /** From one pass to the next. The board is clear while the bank is out past the numbers. */
  roundMs: 9000,
  /** How far up and down it wanders, and over how long. */
  wanderMm: 60,
  wanderMs: 23_000,
});

/** The pool of light: its size and the slow loop it sweeps. */
export const LIGHT_POOL = Object.freeze({
  /** Full light out to here, */
  coreMm: 105,
  /** and none of it from here. */
  edgeMm: 185,
  across: Object.freeze({ mm: 105, ms: 11_000 }),
  up: Object.freeze({ mm: 100, ms: 7700 }),
});

/** Where the middle of the bank of smoke is at `timeMs` of the leg. */
export function smokeCentre(timeMs: number): Vec2 {
  const { reachMm, roundMs, wanderMm, wanderMs } = SMOKE_BANK;
  const pass = (timeMs % roundMs) / roundMs;
  return {
    x: reachMm * (2 * pass - 1),
    y: wanderMm * Math.sin((2 * Math.PI * timeMs) / wanderMs),
  };
}

/** Where the middle of the pool of light is at `timeMs` of the leg. */
export function lightCentre(timeMs: number): Vec2 {
  const { across, up } = LIGHT_POOL;
  return {
    x: across.mm * Math.sin((2 * Math.PI * timeMs) / across.ms),
    y: up.mm * Math.sin((2 * Math.PI * timeMs) / up.ms),
  };
}

/** How much of `point` smoke this thick hides at `timeMs`, from 0 to `MOST_SMOKE`. */
export function smokeOver(point: Vec2, smoke: number, timeMs: number): number {
  if (smoke === 0) return 0;
  const centre = smokeCentre(timeMs);
  const away = Math.hypot(
    (point.x - centre.x) / SMOKE_BANK.halfWidthMm,
    (point.y - centre.y) / SMOKE_BANK.halfHeightMm,
  );
  return smoke * MOST_SMOKE * (1 - smoothstep(SMOKE_BANK.core, 1, away));
}

/** How much light a room this dark takes from `point` at `timeMs`, from 0 to `MOST_DARK`. */
export function darkOver(point: Vec2, dark: number, timeMs: number): number {
  if (dark === 0) return 0;
  const centre = lightCentre(timeMs);
  const away = Math.hypot(point.x - centre.x, point.y - centre.y);
  return dark * MOST_DARK * smoothstep(LIGHT_POOL.coreMm, LIGHT_POOL.edgeMm, away);
}

/** How much of `point` is hidden at `timeMs` in all, from 0 (clear) to below 1. */
export function coverOver(
  point: Vec2,
  conditions: Pick<OcheConditions, "smoke" | "dark">,
  timeMs: number,
): number {
  const smoke = smokeOver(point, conditions.smoke, timeMs);
  const dark = darkOver(point, conditions.dark, timeMs);
  return 1 - (1 - smoke) * (1 - dark);
}

/** 0 up to `from`, 1 from `to`, and a smooth rise between them. */
export function smoothstep(from: number, to: number, value: number): number {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
}
