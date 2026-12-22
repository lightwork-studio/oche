import { createRng } from "../core/rng";
import type { SettingsStore } from "../platform/settings";
import type { VenueId } from "../render/venue";
import { BIT_IDS, type BitId, REACTION_IDS, type ReactionId } from "./crowd";
import { type CrowdPlayer, createCrowdPlayer } from "./crowd-player";
import { type CrowdReaction, effectFor, type SoundCue, type SoundName } from "./cues";
import type { Sound } from "./dsp";
import { EFFECT_IDS, type EffectId } from "./effects";
import {
  createEngine,
  DUCKS,
  type Engine,
  levelsOf,
  type Mood,
  reactionGain,
  toBuffer,
} from "./engine";
import { createSoundMaker, type SoundMaker } from "./maker";
import { createMusicPlayer, type MusicPlayer, type MusicStatus } from "./music-player";

/**
 * The game's sound: the effects, each venue's music and its crowd, through one mixer
 * (`engine.ts`). Every sound is made in code, off the main thread (`maker.ts`), before it is
 * needed: the effects when the page starts, a venue's music and crowd when the player gets there.
 * So playing one only starts a buffer that is already there. A sound asked for before it is made is
 * left out rather than played late.
 *
 * Browsers only let a page start audio from a user gesture, so the `AudioContext` is made on the
 * player's first real (trusted) press or release of a mouse button, touch or key, not before.
 * Sounds asked for before that are logged but not played. The browser can suspend a running
 * context later (another tab takes the audio device, the system sleeps). Then the next gesture
 * resumes it, and a context the browser closes is replaced on the next gesture. While the page is
 * hidden the context is suspended here, so a minimized game is silent and costs nothing, and the
 * music goes on from the same note when the page is back.
 *
 * Sound must never break the game, change it or slow it down. Without Web Audio (Node, an old
 * browser), when the context can't be made, or while the browser keeps it suspended, everything
 * still logs and returns quietly, and no error escapes. Nothing here reads the game's random
 * stream or feeds anything back into the game.
 */
export interface AudioOut {
  /** Plays `cue` now. `atMs` is the game clock when it was asked for, for the log. */
  play(cue: SoundCue, atMs: number): void;
  /**
   * Has the crowd react now. The match's own moments come as `Cues.crowd` (`render/juice.ts`), so
   * a crowd that is drawn can react to the very same ones.
   */
  react(reaction: CrowdReaction, atMs: number): void;
  /**
   * Has the crowd break its reaction off, fading out, as when the game pauses in the middle of a
   * cheer. The room's murmur goes on.
   */
  hush(atMs: number): void;
  /**
   * Says where the player is, which picks the music, the crowd and their moods. Callers may say so
   * every frame: when nothing changed it costs nothing.
   */
  setScene(scene: AudioScene): void;
  /** The most recent sounds asked for, oldest first, up to `SOUND_LOG_LIMIT`. */
  sounds(): readonly SoundRecord[];
  status(): AudioStatus;
  /** What is playing, for the test hook. */
  summary(): AudioSummary;
  dispose(): void;
}

/** Where the player is, as far as the sound needs it. */
export interface AudioScene {
  readonly venue: VenueId;
  readonly mood: Mood;
  /** How full the crowd meter is, from 0 to 1. */
  readonly crowd: number;
}

/** A sound that was asked for, and when on the game clock. */
export interface SoundRecord {
  readonly name: SoundName | "crowd" | "crowd-hush";
  readonly atMs: number;
  /** For a thunk, the ring the dart hit. */
  readonly ring?: string;
  /** For a thunk that missed, what it hit. */
  readonly surface?: string;
  /** For a hazard, its content ID. */
  readonly hazard?: string;
  /** For the crowd, how it reacted. */
  readonly reaction?: CrowdReaction["kind"];
}

/**
 * - `waiting`: no gesture yet, so no context.
 * - `running`: sounds play.
 * - `suspended`: the browser holds the context, or the page is hidden.
 * - `unavailable`: there is no Web Audio, or it failed. Sounds are only logged.
 */
export type AudioStatus = "waiting" | "running" | "suspended" | "unavailable";

export interface AudioSummary {
  readonly status: AudioStatus;
  readonly scene: AudioScene | null;
  /** The effects and reactions ready to play. */
  readonly ready: number;
  readonly music: MusicStatus | null;
  /** The venue whose crowd is on, or null. */
  readonly crowd: VenueId | null;
}

/** The log keeps this many of the latest sounds, so a long session doesn't grow it forever. */
export const SOUND_LOG_LIMIT = 256;

/** The same effect again within this time is left out, in seconds: it would only be louder. */
const REPEAT_S = 0.02;

/** How long the fade before suspending a hidden page's context takes, in milliseconds. */
const SLEEP_MS = 120;

/** The part of `EventTarget` that hears the player's gestures. */
export type GestureTarget = Pick<EventTarget, "addEventListener" | "removeEventListener">;

/** The page, as far as its being hidden goes. */
export interface AudioPage {
  /** Where `visibilitychange` arrives. */
  readonly events: GestureTarget;
  hidden(): boolean;
}

export interface AudioOptions {
  readonly settings: SettingsStore;
  /** Where the player's first gesture is heard: the window. */
  readonly target: GestureTarget;
  /** The page, whose hiding silences the sound. None by default. */
  readonly page?: AudioPage;
  /** Makes the context. By default the browser's `AudioContext`, or null when there is none. */
  readonly createContext?: () => AudioContext | null;
  /** Makes the sounds. By default in the audio worker. */
  readonly maker?: SoundMaker;
}

/**
 * The gestures that may start sound. A touch only counts as a user activation when it ends, so
 * `pointerup` is there for the first tap on a touch screen.
 */
export const GESTURES = ["pointerdown", "pointerup", "keydown"] as const;

/** What lives as long as one context. */
interface Live {
  readonly ctx: AudioContext;
  readonly engine: Engine;
  readonly music: MusicPlayer;
  readonly crowd: CrowdPlayer;
  /** The effects and reactions handed to the context so far. */
  readonly buffers: Map<EffectId | ReactionId, AudioBuffer>;
}

export function createAudio(options: AudioOptions): AudioOut {
  const { settings, target, page } = options;
  const makeContext = options.createContext ?? browserContext;
  const canPlay = options.createContext !== undefined || contextClass() !== null;
  const maker = options.maker ?? (canPlay ? createSoundMaker() : createSoundMaker(() => null));
  const log: SoundRecord[] = [];
  let live: Live | null = null;
  let scene: AudioScene | null = null;
  let failed = false;
  let listening = false;
  let disposed = false;
  let sleep: ReturnType<typeof setTimeout> | undefined;
  /** When each effect last started, in the context's seconds. */
  const last = new Map<EffectId, number>();
  /** Reactions so far, so the two takes of each take turns. */
  let reactions = 0;

  // The effects are made as soon as the page starts, so they are there by the first click.
  const made = new Map<EffectId | ReactionId, Promise<Sound | null>>();
  const bits = new Map<BitId, Promise<Sound | null>>();
  /** The crowd's own random stream: when someone laughs, and who. */
  const crowdRng = createRng("sound/crowd");
  if (canPlay) {
    for (const id of EFFECT_IDS) made.set(id, maker.make({ kind: "effect", id }));
    for (const id of REACTION_IDS) made.set(id, maker.make({ kind: "reaction", id }));
    for (const id of BIT_IDS) bits.set(id, maker.make({ kind: "bit", id }));
  }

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
    withLive(({ engine, ctx }) => engine.setLevels(levelsOf(settings.get()), ctx.currentTime));
  });

  /** Does `act` on what is playing, and leaves it out when there is nothing or the context fails. */
  function withLive(act: (l: Live) => void): void {
    if (live === null) return;
    try {
      act(live);
    } catch {
      // A sound that fails is left out. The game goes on.
    }
  }

  function fail(): void {
    failed = true;
    listen(false);
    const dead = live;
    live = null;
    if (dead !== null) quietly(() => dead.ctx.close());
  }

  /** Listens for gestures again whenever the context stops running, and stops once it runs. */
  function onStateChange(): void {
    if (live === null || disposed || failed) return;
    const { ctx } = live;
    if (ctx.state === "running") {
      listen(false);
      return;
    }
    if (ctx.state === "closed") {
      // Closed by the browser, not by us: the next gesture makes a new one.
      ctx.removeEventListener("statechange", onStateChange);
      live = null;
    }
    listen(true);
  }

  /** Makes the context on the first gesture, and asks a suspended one to resume. */
  function start(): void {
    if (failed || disposed) return;
    try {
      if (live === null) {
        const ctx = makeContext();
        if (ctx === null) {
          fail();
          return;
        }
        try {
          live = open(ctx);
        } catch (error) {
          quietly(() => ctx.close());
          throw error;
        }
      }
      const { ctx } = live;
      if (ctx.state === "running") {
        listen(false);
        return;
      }
      wake();
    } catch {
      fail();
    }
  }

  /** The mixer on a new context, with the scene's music and crowd on their way. */
  function open(ctx: AudioContext): Live {
    const engine = createEngine(ctx, {
      levels: levelsOf(settings.get()),
      mood: scene?.mood ?? "calm",
      crowd: scene?.crowd ?? 0,
    });
    const opened: Live = {
      ctx,
      engine,
      music: createMusicPlayer(engine, maker),
      crowd: createCrowdPlayer(engine, maker, (id) => bits.get(id), crowdRng),
      buffers: new Map(),
    };
    last.clear();
    ctx.addEventListener("statechange", onStateChange);
    void load(opened).catch(() => {});
    if (scene !== null) enter(opened, scene.venue);
    return opened;
  }

  /** Hands the effects and the reactions to the context as they are made. */
  async function load(to: Live): Promise<void> {
    for (const [id, making] of made) {
      const sound = await making;
      if (live !== to) return;
      if (sound !== null) to.buffers.set(id, await toBuffer(to.ctx, sound));
    }
  }

  /** Moves the music and the crowd to `venue`. */
  function enter(l: Live, venue: VenueId): void {
    l.music.play(venue);
    l.crowd.play(venue);
  }

  function wake(): void {
    clearTimeout(sleep);
    withLive(({ ctx, engine }) => {
      if (page?.hidden() === true) return;
      engine.setAwake(true, ctx.currentTime);
      if (ctx.state === "running") return;
      quietly(() =>
        ctx.resume().then(() => {
          if (!disposed && ctx.state === "running") listen(false);
        }),
      );
    });
  }

  const onVisibility = (): void => {
    if (page?.hidden() !== true) {
      wake();
      return;
    }
    withLive(({ ctx, engine }) => {
      engine.setAwake(false, ctx.currentTime);
      clearTimeout(sleep);
      sleep = setTimeout(() => quietly(() => ctx.suspend()), SLEEP_MS);
    });
  };
  page?.events.addEventListener("visibilitychange", onVisibility);

  const note = (record: SoundRecord): void => {
    log.push(record);
    if (log.length > SOUND_LOG_LIMIT) log.splice(0, log.length - SOUND_LOG_LIMIT);
  };

  const status = (): AudioStatus => {
    if (failed) return "unavailable";
    if (live === null) return "waiting";
    return live.ctx.state === "running" ? "running" : "suspended";
  };

  return {
    play(cue, atMs) {
      note(recordOf(cue, atMs));
      withLive(({ ctx, engine, buffers }) => {
        const { master, effects } = levelsOf(settings.get());
        if (ctx.state !== "running" || master * effects === 0) return;
        const now = ctx.currentTime;
        const effect = effectFor(cue);
        const buffer = buffers.get(effect.id);
        if (buffer === undefined || now - (last.get(effect.id) ?? -1) < REPEAT_S) return;
        last.set(effect.id, now);
        engine.effect(buffer, effect, now);
        const duck = DUCKS[cue.name];
        if (duck !== undefined) engine.duck(duck, now);
      });
    },
    react(reaction, atMs) {
      note({ name: "crowd", atMs, reaction: reaction.kind });
      const take = `${reaction.kind}-${(reactions++ % 2) + 1}` as ReactionId;
      withLive(({ ctx, engine, buffers }) => {
        const { master, crowd } = levelsOf(settings.get());
        const buffer = buffers.get(take);
        if (ctx.state !== "running" || master * crowd === 0 || buffer === undefined) return;
        engine.reaction(buffer, reactionGain(reaction.size, scene?.crowd ?? 0), ctx.currentTime);
      });
    },
    hush(atMs) {
      note({ name: "crowd-hush", atMs });
      withLive(({ ctx, engine }) => engine.hush(ctx.currentTime));
    },
    setScene(next) {
      const was = scene;
      if (was?.venue === next.venue && was.mood === next.mood && was.crowd === next.crowd) return;
      scene = { venue: next.venue, mood: next.mood, crowd: next.crowd };
      withLive((l) => {
        const now = l.ctx.currentTime;
        if (was?.mood !== next.mood) l.engine.setMood(next.mood, now);
        if (was?.crowd !== next.crowd) l.engine.setCrowd(next.crowd, now);
        if (was?.venue !== next.venue) enter(l, next.venue);
      });
    },
    sounds: () => log.map((r) => ({ ...r })),
    status,
    summary: () => ({
      status: status(),
      scene,
      ready: live?.buffers.size ?? 0,
      music: live?.music.status ?? null,
      crowd: live?.crowd.venue ?? null,
    }),
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(sleep);
      listen(false);
      unsubscribe();
      page?.events.removeEventListener("visibilitychange", onVisibility);
      maker.dispose();
      const dead = live;
      live = null;
      if (dead !== null) {
        quietly(() => {
          dead.music.stop();
          dead.crowd.stop();
          dead.ctx.removeEventListener("statechange", onStateChange);
          return dead.ctx.close();
        });
      }
    },
  };
}

function recordOf(cue: SoundCue, atMs: number): SoundRecord {
  switch (cue.name) {
    case "thunk":
      return cue.ring === "miss"
        ? { name: cue.name, atMs, ring: cue.ring, surface: cue.surface ?? "wood" }
        : { name: cue.name, atMs, ring: cue.ring };
    case "hazard":
      return { name: cue.name, atMs, hazard: cue.hazard };
    default:
      return { name: cue.name, atMs };
  }
}

/** Runs `fn`, swallowing what it throws and what its promise rejects with. */
function quietly(fn: () => Promise<unknown> | undefined): void {
  try {
    fn()?.catch(() => {});
  } catch {
    // Nothing to do: sound is optional.
  }
}

function contextClass(): typeof AudioContext | null {
  const scope = globalThis as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Context = scope.AudioContext ?? scope.webkitAudioContext;
  return typeof Context === "function" ? Context : null;
}

function browserContext(): AudioContext | null {
  const Context = contextClass();
  return Context === null ? null : new Context({ latencyHint: "interactive" });
}
