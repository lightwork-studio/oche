import { unit } from "../flicker";

/**
 * How each venue's signature hazard moves: pure functions of the scene's clock, so a moment always
 * looks the same. They are only drawn. Play never reads them.
 *
 * Every one of them is slow or small enough for photosensitive players (WCAG 2.3.1), and calms down
 * with reduced motion: it moves less and more slowly, and the camera flashes stop.
 */

const TAU = Math.PI * 2;

/**
 * How long the Back Room's smoke takes to come round to the same picture, in milliseconds: 14
 * swells, in which each layer drifts a whole, even number of widths of its texture. So its thickest
 * moment is one of these, and `e2e/venues.spec.ts` checks that the board reads through it.
 */
export const SMOKE_LOOP_MS = 182_000;
const SMOKE_SWELLS = 14;
const SMOKE_WIDTHS = { near: 6, far: -4 } as const;

/** The Back Room's smoke, drifting through the lamplight in two layers. */
export interface Smoke {
  /** How far each layer has drifted across, in widths of its texture. It rises half as far. */
  readonly drift: readonly [near: number, far: number];
  /** How thick the smoke is, from 0 to 1. It thickens and thins. */
  readonly density: number;
}

export function smoke(timeMs: number, reducedMotion: boolean): Smoke {
  const loops = (timeMs / SMOKE_LOOP_MS) * (reducedMotion ? 0.25 : 1);
  const swell = 0.5 + 0.5 * Math.sin(TAU * SMOKE_SWELLS * loops + 0.4);
  const density = 0.62 + 0.38 * swell;
  return {
    drift: [loops * SMOKE_WIDTHS.near, loops * SMOKE_WIDTHS.far],
    density: reducedMotion ? density * 0.5 : density,
  };
}

/** How far the Harbour Bar leans with the waves, from -1 (left) to 1 (right). */
export function swell(timeMs: number, reducedMotion: boolean): number {
  const s = (timeMs / 1000) * (reducedMotion ? 0.5 : 1);
  const lean = 0.78 * Math.sin((TAU * s) / 6.2) + 0.22 * Math.sin((TAU * s) / 3.7 + 1.1);
  return lean * (reducedMotion ? 0.2 : 1);
}

/** How long the Ski Lodge's frost takes to creep in and thaw again, in milliseconds. */
export const FROST_CYCLE_MS = 40_000;
/** The share of the cycle in which it creeps in. */
const FROST_GROWS = 0.7;
/** How far the cycle has run when the scene starts, so there is frost from the first frame. */
const FROST_START = 0.35;

/** How far the frost has crept in over the board's edge, from 0 to 1. */
export function frost(timeMs: number, reducedMotion: boolean): number {
  // With reduced motion it doesn't creep: a rim of frost stays where it is.
  if (reducedMotion) return 0.45;
  const at = (timeMs / FROST_CYCLE_MS + FROST_START) % 1;
  const u = at < FROST_GROWS ? at / FROST_GROWS : (1 - at) / (1 - FROST_GROWS);
  return 0.3 + 0.7 * u * u * (3 - 2 * u);
}

/** How far the Ski Lodge's fire and snow run in `timeMs`, in seconds: a third as far with reduced motion. */
export function lodgeSeconds(timeMs: number, reducedMotion: boolean): number {
  return (timeMs / 1000) * (reducedMotion ? 0.3 : 1);
}

/** How the Ski Lodge's fire wavers, from -1 (low) to 1 (high). */
export function fireWaver(timeMs: number, reducedMotion: boolean): number {
  const s = lodgeSeconds(timeMs, reducedMotion);
  const waver = Math.sin(s * 2.3) * 0.6 + Math.sin(s * 3.9 + 1) * 0.4;
  return waver * (reducedMotion ? 0.4 : 1);
}

/**
 * How long the League Final's follow spots take to come round to the same picture, in milliseconds:
 * three sweeps of the left one and four of the right one.
 */
export const SWEEP_LOOP_MS = 28_800;

/**
 * Where the League Final's two follow spots point, each from -1 (left) to 1 (right). They cross the
 * board as they sweep. With reduced motion they rest to its sides and barely move.
 */
export function sweep(
  timeMs: number,
  reducedMotion: boolean,
): readonly [left: number, right: number] {
  const loops = (timeMs / SWEEP_LOOP_MS) * (reducedMotion ? 0.35 : 1);
  const left = Math.sin(TAU * 3 * loops + 0.9);
  const right = Math.sin(TAU * 4 * loops + 3.4);
  return reducedMotion ? [0.1 * left - 0.9, 0.1 * right + 0.9] : [left, right];
}

/** Time is cut into slots, with at most one camera flash in each, so never three in a second. */
export const FLASH_SLOT_MS = 900;
const FLASH_MS = 320;

export interface CameraFlash {
  /** How bright it is, from 0 to 1. It swells and fades, never in a single frame. */
  readonly power: number;
  /** Which seat it comes from: two numbers in [0, 1), the same for the whole flash. */
  readonly seat: readonly [number, number];
}

/** The camera flash in the League Final's crowd now, or null. None at all with reduced motion. */
export function cameraFlash(timeMs: number, reducedMotion: boolean): CameraFlash | null {
  if (reducedMotion || !Number.isFinite(timeMs)) return null;
  const slot = Math.floor(timeMs / FLASH_SLOT_MS);
  if (unit(slot, 11) >= 0.6) return null;
  const start = (FLASH_SLOT_MS - FLASH_MS) * unit(slot, 12);
  const u = (timeMs - slot * FLASH_SLOT_MS - start) / FLASH_MS;
  if (u <= 0 || u >= 1) return null;
  return {
    power: (1 - Math.cos(TAU * u)) / 2,
    seat: [unit(slot, 13), unit(slot, 14)],
  };
}
