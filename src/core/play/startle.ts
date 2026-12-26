import { smoothstep } from "./cover";

/**
 * The cuckoo clock: every few seconds the bird comes out, and every hand in the room jumps. It is out
 * for longer the further the hazard has built up. When it calls follows from the leg's clock alone, so
 * the player can time it: play (the hand), the renderer (the bird) and the simulator's bot read it here.
 */
export const CUCKOO = Object.freeze({
  /** From one call to the next. The bird comes out at the end of each round. */
  roundMs: 7000,
  /** How long it is out, and how much longer at the full build-up. */
  outMs: 1100,
  longerMs: 1500,
  /** How long the hand takes to jump and to settle, in milliseconds. */
  jumpMs: 160,
  settleMs: 450,
  /** The little door opens this long before the bird is out. */
  doorMs: 700,
  /** How many times as wide the hand sways while the bird is out, on top of its own sway. */
  sway: 1.3,
  swayGrows: 1.5,
});

/** How far out the bird is at `timeMs` of the leg, from 0 (in) to 1, and with it the hand's jump. */
export function cuckooOut(cuckoo: number, timeMs: number): number {
  if (cuckoo <= 0) return 0;
  const { roundMs, outMs, longerMs, jumpMs, settleMs } = CUCKOO;
  const at = timeMs % roundMs;
  const from = roundMs - outMs - longerMs * cuckoo;
  return smoothstep(from, from + jumpMs, at) * (1 - smoothstep(roundMs - settleMs, roundMs, at));
}

/** How far open its door is at `timeMs`, from 0 to 1: a moment ahead of the bird. */
export function cuckooDoor(cuckoo: number, timeMs: number): number {
  if (cuckoo <= 0) return 0;
  const { roundMs, outMs, longerMs, settleMs, doorMs } = CUCKOO;
  const at = timeMs % roundMs;
  const from = roundMs - outMs - longerMs * cuckoo;
  return (
    smoothstep(from - doorMs, from - doorMs / 2, at) *
    (1 - smoothstep(roundMs - settleMs / 2, roundMs, at))
  );
}

/** How many times as wide as usual the hand sways at `timeMs`: 1 while the bird is in. */
export function startledSway(cuckoo: number, timeMs: number): number {
  return 1 + (CUCKOO.sway + CUCKOO.swayGrows * cuckoo) * cuckooOut(cuckoo, timeMs);
}
