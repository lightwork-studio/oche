import type { Settings, SettingsStore } from "../platform/settings";
import { createNoise, playSound, type SoundCue, type SoundName } from "./synth";

/**
 * The game's sound output. Every sound goes through one master gain that the volume setting
 * controls, then a compressor that keeps a pile of sounds from clipping.
 *
 * Browsers only let a page start audio from a user gesture, so the `AudioContext` is made on the
 * player's first real (trusted) press or release of a mouse button, touch or key, not before.
 * Sounds asked for before that are logged but not played. The browser can suspend a running
 * context later (another tab takes the audio device, the system sleeps). Then the next gesture
 * resumes it, and a context the browser closes is replaced on the next gesture.
 *
 * Sound must never break the game. Without Web Audio (Node, an old browser), when the context
 * can't be made, or while the browser keeps it suspended, `play` still logs and returns quietly,
 * and no error escapes.
 */
export interface AudioOut {
  /** Plays `cue` now. `atMs` is the game clock when it was asked for, for the log. */
  play(cue: SoundCue, atMs: number): void;
  /** The most recent sounds asked for, oldest first, up to `SOUND_LOG_LIMIT`. */
  sounds(): readonly SoundRecord[];
  status(): AudioStatus;
  dispose(): void;
}

/** A sound that was asked for, and when on the game clock. */
export interface SoundRecord {
  readonly name: SoundName;
  readonly atMs: number;
  /** For a thunk, the ring the dart hit. */
  readonly ring?: string;
}

/**
 * - `waiting`: no gesture yet, so no context.
 * - `running`: sounds play.
 * - `suspended`: the browser holds the context; a later gesture tries again.
 * - `unavailable`: there is no Web Audio, or it failed. Sounds are only logged.
 */
export type AudioStatus = "waiting" | "running" | "suspended" | "unavailable";

/** The log keeps this many of the latest sounds, so a long session doesn't grow it forever. */
export const SOUND_LOG_LIMIT = 256;

/** The loudest the master gain goes, leaving the compressor some headroom. */
export const MAX_GAIN = 0.9;

/** The master gain for `settings`: none when muted, and a curve that sounds even across the slider. */
export function masterGain(settings: Pick<Settings, "volume" | "muted">): number {
  if (settings.muted) return 0;
  const v = Math.min(100, Math.max(0, settings.volume)) / 100;
  return MAX_GAIN * v * v;
}

/** The part of `EventTarget` that hears the player's gestures. */
export type GestureTarget = Pick<EventTarget, "addEventListener" | "removeEventListener">;

export interface AudioOptions {
  readonly settings: SettingsStore;
  /** Where the player's first gesture is heard: the window. */
  readonly target: GestureTarget;
  /** Makes the context. By default the browser's `AudioContext`, or null when there is none. */
  readonly createContext?: () => AudioContext | null;
}

/**
 * The gestures that may start sound. A touch only counts as a user activation when it ends, so
 * `pointerup` is there for the first tap on a touch screen.
 */
export const GESTURES = ["pointerdown", "pointerup", "keydown"] as const;

export function createAudio(options: AudioOptions): AudioOut {
  const { settings, target } = options;
  const makeContext = options.createContext ?? browserContext;
  const log: SoundRecord[] = [];
  let ctx: AudioContext | null = null;
  let voice: { master: GainNode; out: AudioNode; noise: AudioBuffer } | null = null;
  let failed = false;
  let listening = false;
  let disposed = false;

  const onGesture = (event: Event): void => {
    if (event.isTrusted) start();
  };
  const listen = (on: boolean): void => {
    if (on === listening) return;
    listening = on;
    for (const type of GESTURES) {
      if (on) target.addEventListener(type, onGesture, { capture: true });
      else target.removeEventListener(type, onGesture, { capture: true });
    }
  };
  listen(true);

  const unsubscribe = settings.subscribe(() => {
    if (ctx === null || voice === null) return;
    try {
      voice.master.gain.setTargetAtTime(masterGain(settings.get()), ctx.currentTime, 0.015);
    } catch {
      // A closed context can't change. Nothing to do.
    }
  });

  function fail(): void {
    failed = true;
    voice = null;
    listen(false);
    const dead = ctx;
    ctx = null;
    if (dead !== null) quietly(() => dead.close());
  }

  /** Listens for gestures again whenever the context stops running, and stops once it runs. */
  function onStateChange(): void {
    const context = ctx;
    if (context === null || disposed || failed) return;
    if (context.state === "running") {
      listen(false);
      return;
    }
    if (context.state === "closed") {
      // Closed by the browser, not by us: the next gesture makes a new one.
      context.removeEventListener("statechange", onStateChange);
      ctx = null;
      voice = null;
    }
    listen(true);
  }

  /** Makes the context on the first gesture, and asks a suspended one to resume. */
  function start(): void {
    if (failed || disposed) return;
    try {
      if (ctx === null) {
        ctx = makeContext();
        if (ctx === null) {
          fail();
          return;
        }
        const master = ctx.createGain();
        master.gain.value = masterGain(settings.get());
        const limiter = ctx.createDynamicsCompressor();
        master.connect(limiter).connect(ctx.destination);
        voice = { master, out: master, noise: createNoise(ctx) };
        ctx.addEventListener("statechange", onStateChange);
      }
      const context = ctx;
      if (context.state === "running") {
        listen(false);
        return;
      }
      quietly(() =>
        context.resume().then(() => {
          if (!disposed && context.state === "running") listen(false);
        }),
      );
    } catch {
      fail();
    }
  }

  return {
    play(cue, atMs) {
      log.push(
        cue.name === "thunk" ? { name: cue.name, atMs, ring: cue.ring } : { name: cue.name, atMs },
      );
      if (log.length > SOUND_LOG_LIMIT) log.splice(0, log.length - SOUND_LOG_LIMIT);
      if (ctx === null || voice === null || ctx.state !== "running") return;
      if (masterGain(settings.get()) === 0) return;
      try {
        playSound({ ctx, out: voice.out, noise: voice.noise }, cue, ctx.currentTime);
      } catch {
        // A sound that fails to build is skipped. The game goes on.
      }
    },
    sounds: () => log.map((r) => ({ ...r })),
    status() {
      if (failed) return "unavailable";
      if (ctx === null) return "waiting";
      return ctx.state === "running" ? "running" : "suspended";
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      listen(false);
      unsubscribe();
      const dead = ctx;
      ctx = null;
      voice = null;
      if (dead !== null) {
        quietly(() => {
          dead.removeEventListener("statechange", onStateChange);
          return dead.close();
        });
      }
    },
  };
}

/** Runs `fn`, swallowing what it throws and what its promise rejects with. */
function quietly(fn: () => Promise<unknown> | undefined): void {
  try {
    fn()?.catch(() => {});
  } catch {
    // Nothing to do: sound is optional.
  }
}

function browserContext(): AudioContext | null {
  const scope = globalThis as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Context = scope.AudioContext ?? scope.webkitAudioContext;
  return typeof Context === "function" ? new Context({ latencyHint: "interactive" }) : null;
}
