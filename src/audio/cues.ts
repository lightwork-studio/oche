import type { Ring } from "../core/board/hit-test";
import type { EffectId } from "./effects";

/**
 * What the game asks the sound for, in the game's own words, and which made sound (`effects.ts`)
 * answers it, how loud and how high.
 */

/** What a dart that misses the scoring beds hits: the wood round the board, or what else is there. */
export type MissSurface = "wood" | "metal" | "stone" | "cloth";

/** The cues that need nothing but their name. */
export type PlainSound =
  | "throw"
  | "bust"
  | "checkout"
  | "maximum"
  | "boss-beaten"
  | "gold"
  | "unlock"
  | "buy"
  | "sell"
  | "reroll"
  | "no-money"
  | "hover"
  | "press"
  | "time-up"
  | "breathe-in"
  | "breathe-out";

export type SoundCue =
  | { readonly name: PlainSound }
  | {
      /** A dart landing: the ring it hit and its place in the visit (from 0). */
      readonly name: "thunk";
      readonly ring: Ring;
      readonly dart: number;
      /** For a miss, what it hit. Wood when left out. */
      readonly surface?: MissSurface;
    }
  /** The visit timer running out: the whole seconds left. */
  | { readonly name: "tick"; readonly seconds: number }
  /** The player's heart in a career's big moments: how hard it goes, from 0 to 1. */
  | { readonly name: "heartbeat"; readonly level: number }
  /** The lamp sagging in a power cut, for the first time in the leg or once `again`. */
  | { readonly name: "power-dip"; readonly again: boolean }
  | {
      /** A hazard starting (level 1) or building up. */
      readonly name: "hazard";
      /** The hazard's content ID. One without a sound of its own gets the general one. */
      readonly hazard: string;
      readonly level: number;
      /** Its place among the hazards that move in the same step, so they sound one after another. */
      readonly order: number;
    };

export type SoundName = SoundCue["name"];

/** How the crowd reacts to a moment. */
export interface CrowdReaction {
  readonly kind: "cheer" | "applause" | "groan";
  /** How big a moment it is, from 0 to 1. */
  readonly size: number;
}

/** How long the sound of each reaction is, in milliseconds. */
export const REACTION_SOUND_MS: Readonly<Record<CrowdReaction["kind"], number>> = Object.freeze({
  cheer: 3600,
  applause: 3600,
  groan: 2200,
});

/** A made sound and how to play it for one cue. */
export interface EffectPlay {
  readonly id: EffectId;
  /** Playback speed, which moves the pitch with it. */
  readonly speed: number;
  readonly gain: number;
  /** Seconds to wait before it starts. */
  readonly delay: number;
}

/** A small detune by the dart's place in the visit, so three in a row don't sound cloned. */
const DART_TUNING = [1, 1.035, 0.972] as const;

/** Seconds between two hazards that move in the same step. */
export const HAZARD_GAP_S = 0.45;

/** The hazards with a sound of their own, by content ID. */
export const HAZARD_SOUNDS: Readonly<Record<string, EffectId>> = Object.freeze({
  "spinning-board": "hazard/spinning-board",
  "shrinking-bull": "hazard/shrinking-bull",
  "power-cut": "hazard/power-cut",
  "sticky-floor": "hazard/sticky-floor",
  "shuffled-numbers": "hazard/shuffled-numbers",
  "last-call": "hazard/last-call",
  jukebox: "hazard/jukebox",
  "smoke-bank": "hazard/smoke-bank",
  "heavy-swell": "hazard/heavy-swell",
  "iced-rings": "hazard/iced-rings",
  "thin-air": "hazard/thin-air",
  spotlight: "hazard/spotlight",
});

/** Which made sound answers `cue`. */
export function effectFor(cue: SoundCue): EffectPlay {
  switch (cue.name) {
    case "thunk": {
      const speed = DART_TUNING[Math.abs(Math.trunc(cue.dart)) % DART_TUNING.length] ?? 1;
      const id: EffectId =
        cue.ring === "miss" ? `thunk/miss-${cue.surface ?? "wood"}` : `thunk/${cue.ring}`;
      return { id, speed, gain: 1, delay: 0 };
    }
    case "tick":
      // Tick, tock, and a little louder and higher for each second. The first one has to be heard
      // over the music already.
      return {
        id: "tick",
        speed: (cue.seconds % 2 === 0 ? 0.88 : 1) * (1 + 0.02 * Math.max(0, 5 - cue.seconds)),
        gain: Math.min(1, Math.max(0.5, 1 - 0.045 * (cue.seconds - 1))),
        delay: 0,
      };
    case "heartbeat":
      // Under everything else until it matters, and never as loud as a dart.
      return { id: "heartbeat", speed: 1, gain: 0.35 + 0.65 * clampShare(cue.level), delay: 0 };
    case "power-dip":
      return { id: "power-dip", speed: 1, gain: cue.again ? 0.55 : 1, delay: 0 };
    case "hazard":
      // The higher the level, the louder and the lower.
      return {
        id: HAZARD_SOUNDS[cue.hazard] ?? "hazard/other",
        speed: 1.06 - 0.03 * Math.min(6, Math.max(1, cue.level)),
        gain: Math.min(1, 0.7 + 0.1 * Math.max(1, cue.level)),
        delay: HAZARD_GAP_S * cue.order,
      };
    default:
      return { id: cue.name, speed: 1, gain: 1, delay: 0 };
  }
}

function clampShare(share: number): number {
  return Math.min(1, Math.max(0, share));
}
