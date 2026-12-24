import type { SoundRecord } from "../../src/audio/audio";
import { TRAILER, type TrailerShot } from "../../src/scenarios/store/trailer";
import { CLIPS_DIR } from "./paths";

/** Frames a second: 30, or 60 with `STORE_FPS=60`, the two rates Steam takes. */
export const FPS = framesPerSecond();

function framesPerSecond(): 30 | 60 {
  const asked = process.env.STORE_FPS ?? "30";
  if (asked === "30") return 30;
  if (asked === "60") return 60;
  throw new Error(`STORE_FPS must be 30 or 60, got "${asked}"`);
}

/** How many frames a shot has. */
export function framesOf(shot: TrailerShot): number {
  return Math.round((shot.ms * FPS) / 1000);
}

/** Where a shot's film and its notes are, without the ending. */
export function clipOf(shot: TrailerShot): string {
  return `${CLIPS_DIR}${String(TRAILER.indexOf(shot) + 1).padStart(2, "0")}-${shot.name}`;
}

/** What is noted down beside a shot's film. */
export interface ClipNotes {
  readonly fps: number;
  readonly frames: number;
  /** The sounds the game asked for in it, with `atMs` from the start of the shot. */
  readonly sounds: readonly SoundRecord[];
}
