import type { Vec2 } from "../vec2";
import type { OcheConditions } from "./conditions";
import { smoothstep } from "./cover";

/**
 * What gets between the player and the board: the pub sign that swings across it and the microphone
 * that dips over its top. A dart that meets one of them drops to the floor and scores nothing
 * (`play.ts` asks `blockerAt` as the dart arrives).
 *
 * As with what covers the board (`cover.ts`), where they are follows from the leg's clock alone, and
 * play, the renderer, the AI, the simulator's bot and the tests all read it here. Points are where the
 * player sees them, on the board's plane, in millimetres from where its centre hangs at rest.
 *
 * Neither is in the way for good: the sign spends most of each swing past the board's edges, and the
 * microphone goes up again. Nor do they ever hide all of it. Reduced motion changes neither: they
 * decide where a dart can go.
 */
export interface Blocker {
  readonly kind: "sign" | "mic";
  readonly centre: Vec2;
  readonly half: Vec2;
}

export const PUB_SIGN = Object.freeze({
  /** How far to either side it swings: just past the numbers. */
  reachMm: 300,
  /** There and back. */
  swingMs: 8400,
  /** Its middle at the bottom of the swing, and how much higher it is at the ends. */
  lowMm: 62,
  riseMm: 55,
  /** Half its size: the smallest, and how much a full build-up adds. */
  half: Object.freeze({ x: 48, y: 52 }),
  grows: Object.freeze({ x: 46, y: 30 }),
});

export const BOOM_MIC = Object.freeze({
  half: Object.freeze({ x: 44, y: 62 }),
  /** Where its lower end is while it is up, clear of the board. */
  upMm: 285,
  /** Where its lower end gets to: at the first sign of it, and how much lower at the full build-up. */
  lowMm: 122,
  dipsMm: 88,
  /** From one dip to the next, and the share of it that the microphone is up. */
  roundMs: 7600,
  upShare: 0.42,
  /** How far it wanders to either side while it hovers, and over how long. */
  wanderMm: 42,
  wanderMs: 5300,
});

/** The sign at `timeMs` of the leg, when the hazard is `sign` far built up, or null without one. */
export function pubSign(sign: number, timeMs: number): Blocker | null {
  if (sign <= 0) return null;
  const { reachMm, swingMs, lowMm, riseMm, half, grows } = PUB_SIGN;
  // It starts every leg out on the left.
  const swing = -Math.cos((2 * Math.PI * timeMs) / swingMs);
  return {
    kind: "sign",
    centre: { x: reachMm * swing, y: lowMm + riseMm * swing * swing },
    half: { x: half.x + grows.x * sign, y: half.y + grows.y * sign },
  };
}

/** The microphone at `timeMs` of the leg, when the hazard is `mic` far built up, or null without one. */
export function boomMic(mic: number, timeMs: number): Blocker | null {
  if (mic <= 0) return null;
  const { half, upMm, lowMm, dipsMm, roundMs, upShare, wanderMm, wanderMs } = BOOM_MIC;
  const round = (timeMs % roundMs) / roundMs;
  const move = (1 - upShare) * 0.32;
  const down = smoothstep(upShare, upShare + move, round) * (1 - smoothstep(1 - move, 1, round));
  const low = upMm + (lowMm - dipsMm * mic - upMm) * down;
  return {
    kind: "mic",
    centre: { x: wanderMm * Math.sin((2 * Math.PI * timeMs) / wanderMs), y: low + half.y },
    half,
  };
}

type InTheWay = Pick<OcheConditions, "sign" | "mic">;

/** What a dart that arrives at `point` at `timeMs` of the leg meets, or null for a clear way. */
export function blockerAt(
  point: Vec2,
  { sign, mic }: InTheWay,
  timeMs: number,
): Blocker["kind"] | null {
  for (const blocker of [pubSign(sign, timeMs), boomMic(mic, timeMs)]) {
    if (blocker !== null && covers(blocker, point)) return blocker.kind;
  }
  return null;
}

/** Whether `point` is on the blocker: a plain rectangle, but for the microphone's round ends. */
function covers({ kind, centre, half }: Blocker, point: Vec2): boolean {
  const x = Math.abs(point.x - centre.x);
  const y = Math.abs(point.y - centre.y);
  if (kind === "sign") return x <= half.x && y <= half.y;
  const straight = half.y - half.x;
  return x <= half.x && Math.hypot(x, Math.max(0, y - straight)) <= half.x;
}
