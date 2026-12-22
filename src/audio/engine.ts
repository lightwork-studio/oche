import type { Settings } from "../platform/settings";
import type { BedLayer, CrowdBed } from "./crowd";
import type { SoundName } from "./cues";
import type { Sound } from "./dsp";
import { nextTask } from "./maker";
import type { MusicPart } from "./music";
import type { Layer } from "./score";

/**
 * The mixer: every node between a made sound and the speakers, on any audio context, so the tests
 * render the very same mixer offline.
 *
 * ```
 * effects ─────────────────────────────────────── effects ─┐
 * music: base ─┬─ tone ─ mood ─ duck ──────────── music ───┼─ master ─ awake ─ limiter ─ ceiling ─ out
 *        full ─┘                                           │
 * crowd: bed layers ─ mood ─┬──────────────────── crowd ───┘
 *        reactions ─────────┘
 * ```
 *
 * The crowd's laughs, glasses and creaks go through the layer they belong to.
 *
 * - **Channels.** Effects, music and crowd each have the volume the player gave them, then the
 *   master volume, which is 0 when muted. They change over a few milliseconds, so a slider never
 *   crackles.
 * - **The mood** is where the player is. At the oche the music plays in full. In the shop and the
 *   menus the tune and the drums drop out, the rest is softer and rounder and the crowd steps
 *   back. In a pause all of it is behind a door.
 * - **Ducking.** A big moment pushes the music down while it sounds, and lets it back slowly.
 * - **The limiter** holds the peaks when many sounds land together, and the ceiling, a curve that
 *   is straight up to `CEILING_KNEE` and never passes `CEILING`, makes clipping impossible.
 *
 * Every time (`at`) is in the context's own seconds.
 */

export type Mood = "play" | "calm" | "paused";

/** The channel volumes as gains, from 0 up. */
export interface Levels {
  readonly master: number;
  readonly effects: number;
  readonly music: number;
  readonly crowd: number;
}

/** The loudest the master gain goes. */
export const MAX_GAIN = 0.9;

/** A volume from 0 to 100 as a gain from 0 to 1, on a curve that sounds even across the slider. */
export function volumeGain(volume: number): number {
  const v = Math.min(100, Math.max(0, volume)) / 100;
  return v * v;
}

export function levelsOf(
  settings: Pick<Settings, "volume" | "effects" | "music" | "crowd" | "muted">,
): Levels {
  return {
    master: settings.muted ? 0 : MAX_GAIN * volumeGain(settings.volume),
    effects: volumeGain(settings.effects),
    music: volumeGain(settings.music),
    crowd: volumeGain(settings.crowd),
  };
}

interface MoodMix {
  readonly music: number;
  /** The level of the tune and the drums over the bass and the chords. */
  readonly full: number;
  /** The music's highs stop here, in hertz. */
  readonly cutoff: number;
  readonly crowd: number;
}

export const MOODS: Readonly<Record<Mood, MoodMix>> = Object.freeze({
  play: { music: 1, full: 1, cutoff: 15_000, crowd: 1 },
  calm: { music: 0.8, full: 0, cutoff: 2600, crowd: 0.5 },
  paused: { music: 0.3, full: 0, cutoff: 650, crowd: 0.15 },
});

/** How far a cue pushes the music down, and for how long, in seconds. */
export interface Duck {
  readonly to: number;
  readonly hold: number;
}

/** The big moments, which the music makes room for. */
export const DUCKS: Partial<Readonly<Record<SoundName, Duck>>> = Object.freeze({
  checkout: { to: 0.18, hold: 2.4 },
  maximum: { to: 0.22, hold: 2 },
  bust: { to: 0.35, hold: 1.3 },
  "time-up": { to: 0.45, hold: 0.7 },
});

/** The level of each bed loop for how full the crowd meter is, from 0 to 1. */
export function bedMix(crowd: number): Readonly<Record<BedLayer, number>> {
  const c = Math.min(1, Math.max(0, crowd));
  return { room: 1, murmur: 0.45 + 0.4 * c, lively: 0.62 * c ** 1.4 };
}

/** How quickly a gain follows a change, as a time constant in seconds. */
const FOLLOW = {
  level: 0.015,
  mood: 0.35,
  crowd: 0.7,
  duck: 0.035,
  release: 0.55,
  awake: 0.02,
  hush: 0.12,
};

/** Below the knee the ceiling changes nothing. Nothing gets past the ceiling itself. */
export const CEILING_KNEE = 0.75;
export const CEILING = 0.97;
/** The largest input the ceiling's curve covers. Anything past it comes out at the ceiling. */
const CEILING_INPUT = 4;

/** How long a venue's music and crowd take to fade in and out when the venue changes, in seconds. */
export const VENUE_FADE_S = 1.6;

export interface BufferPlay {
  readonly speed: number;
  readonly gain: number;
  readonly delay: number;
}

/** One venue's crowd: its loops, and the single sounds over them. */
export interface Bed {
  /**
   * Plays a sound once at `at`, at the level of the loop it belongs to. `ended` is called once it
   * has rung out.
   */
  bit(
    layer: BedLayer,
    buffer: AudioBuffer,
    play: Omit<BufferPlay, "delay"> & { readonly pan: number },
    at: number,
    ended?: () => void,
  ): void;
  /** Fades it out and lets go of it. */
  stop(at: number): void;
}

/** One venue's music under way. */
export interface Deck {
  /** Starts a part at `at`, both layers on the same sample. `ended` is called once it has rung out. */
  play(part: Readonly<Record<Layer, AudioBuffer>>, at: number, ended?: () => void): void;
  /** Fades it out and lets go of it. */
  stop(at: number): void;
}

export interface Engine {
  readonly ctx: BaseAudioContext;
  effect(buffer: AudioBuffer, play: BufferPlay, at: number): void;
  /** Plays a crowd reaction, on the crowd's channel. */
  reaction(buffer: AudioBuffer, gain: number, at: number): void;
  /** Fades out every reaction under way. The crowd's bed goes on. */
  hush(at: number): void;
  /** Starts a venue's crowd bed, fading in. */
  bed(loops: Readonly<Record<BedLayer, AudioBuffer>>, at: number): Bed;
  deck(at: number): Deck;
  setLevels(levels: Levels, at: number): void;
  setMood(mood: Mood, at: number): void;
  /** Sets how full the crowd meter is, from 0 to 1. */
  setCrowd(level: number, at: number): void;
  duck(duck: Duck, at: number): void;
  /** Fades everything out, before the context is suspended, or back in. */
  setAwake(awake: boolean, at: number): void;
}

export interface EngineStart {
  readonly levels: Levels;
  readonly mood: Mood;
  readonly crowd: number;
}

export function createEngine(ctx: BaseAudioContext, start: EngineStart): Engine {
  const gain = (value: number, to: AudioNode): GainNode => {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(to);
    return node;
  };
  const ease = (param: AudioParam, to: number, at: number, follow: number): void => {
    param.cancelScheduledValues(at);
    param.setTargetAtTime(to, at, follow);
  };

  const ceiling = ctx.createWaveShaper();
  ceiling.curve = ceilingCurve();
  ceiling.connect(ctx.destination);
  const intoCeiling = gain(1 / CEILING_INPUT, ceiling);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 8;
  limiter.ratio.value = 10;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.2;
  limiter.connect(intoCeiling);
  const awake = gain(1, limiter);
  const mix = MOODS[start.mood];
  const master = gain(start.levels.master, awake);
  const effects = gain(start.levels.effects, master);

  const music = gain(start.levels.music, master);
  const ducked = gain(1, music);
  const mood = gain(mix.music, ducked);
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = mix.cutoff;
  tone.Q.value = 0;
  tone.connect(mood);
  const layers: Readonly<Record<Layer, GainNode>> = {
    base: gain(1, tone),
    full: gain(mix.full, tone),
  };

  const crowd = gain(start.levels.crowd, master);
  const crowdMood = gain(mix.crowd, crowd);
  const first = bedMix(start.crowd);
  const beds: Readonly<Record<BedLayer, GainNode>> = {
    murmur: gain(first.murmur, crowdMood),
    lively: gain(first.lively, crowdMood),
    room: gain(first.room, crowdMood),
  };

  const source = (buffer: AudioBuffer, to: AudioNode): AudioBufferSourceNode => {
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(to);
    return node;
  };
  const once = (buffer: AudioBuffer, level: number, to: AudioNode): AudioBufferSourceNode => {
    const own = gain(level, to);
    const node = source(buffer, own);
    node.onended = () => own.disconnect();
    return node;
  };
  /** The crowd's reactions under way, each with its own level. */
  const reactions = new Map<AudioBufferSourceNode, GainNode>();

  return {
    ctx,
    effect(buffer, play, at) {
      const node = once(buffer, play.gain, effects);
      node.playbackRate.value = play.speed;
      node.start(at + play.delay);
    },
    reaction(buffer, level, at) {
      const own = gain(level, crowd);
      const node = source(buffer, own);
      reactions.set(node, own);
      node.onended = () => {
        reactions.delete(node);
        own.disconnect();
      };
      node.start(at);
    },
    hush(at) {
      for (const [node, own] of reactions) {
        ease(own.gain, 0, at, FOLLOW.hush);
        node.stop(at + FOLLOW.hush * 8);
      }
    },
    bed(loops, at) {
      const loop = (name: BedLayer): { fade: GainNode; node: AudioBufferSourceNode } => {
        const fade = gain(0, beds[name]);
        fade.gain.setTargetAtTime(1, at, VENUE_FADE_S / 3);
        const node = source(loops[name], fade);
        node.loop = true;
        node.start(at);
        return { fade, node };
      };
      const playing: Readonly<Record<BedLayer, ReturnType<typeof loop>>> = {
        murmur: loop("murmur"),
        lively: loop("lively"),
        room: loop("room"),
      };
      const bits = new Set<AudioBufferSourceNode>();
      return {
        bit(layer, buffer, play, when, ended) {
          const place = ctx.createStereoPanner();
          place.pan.value = play.pan;
          place.connect(playing[layer].fade);
          const own = gain(play.gain, place);
          const node = source(buffer, own);
          node.playbackRate.value = play.speed;
          bits.add(node);
          node.onended = () => {
            bits.delete(node);
            place.disconnect();
            ended?.();
          };
          node.start(when);
        },
        stop(end) {
          for (const { fade, node } of Object.values(playing)) {
            ease(fade.gain, 0, end, VENUE_FADE_S / 5);
            node.onended = () => fade.disconnect();
            node.stop(end + VENUE_FADE_S);
          }
          for (const node of bits) node.stop(end + VENUE_FADE_S);
        },
      };
    },
    deck(from) {
      const fades: Readonly<Record<Layer, GainNode>> = {
        base: gain(0, layers.base),
        full: gain(0, layers.full),
      };
      for (const fade of Object.values(fades)) {
        fade.gain.setTargetAtTime(1, from, VENUE_FADE_S / 12);
      }
      const playing = new Set<AudioBufferSourceNode>();
      return {
        play(part, at, ended) {
          for (const layer of ["base", "full"] as const) {
            const node = source(part[layer], fades[layer]);
            playing.add(node);
            node.onended = () => {
              playing.delete(node);
              node.disconnect();
              if (layer === "base") ended?.();
            };
            node.start(at);
          }
        },
        stop(at) {
          for (const fade of Object.values(fades)) ease(fade.gain, 0, at, VENUE_FADE_S / 5);
          for (const node of playing) node.stop(at + VENUE_FADE_S);
        },
      };
    },
    setLevels(levels, at) {
      ease(master.gain, levels.master, at, FOLLOW.level);
      ease(effects.gain, levels.effects, at, FOLLOW.level);
      ease(music.gain, levels.music, at, FOLLOW.level);
      ease(crowd.gain, levels.crowd, at, FOLLOW.level);
    },
    setMood(next, at) {
      const to = MOODS[next];
      ease(mood.gain, to.music, at, FOLLOW.mood);
      ease(layers.full.gain, to.full, at, FOLLOW.mood);
      ease(tone.frequency, to.cutoff, at, FOLLOW.mood);
      ease(crowdMood.gain, to.crowd, at, FOLLOW.mood);
    },
    setCrowd(level, at) {
      const to = bedMix(level);
      for (const name of Object.keys(beds) as BedLayer[]) {
        ease(beds[name].gain, to[name], at, FOLLOW.crowd);
      }
    },
    duck({ to, hold }, at) {
      ducked.gain.cancelScheduledValues(at);
      ducked.gain.setTargetAtTime(to, at, FOLLOW.duck);
      ducked.gain.setTargetAtTime(1, at + hold, FOLLOW.release);
    },
    setAwake(on, at) {
      ease(awake.gain, on ? 1 : 0, at, FOLLOW.awake);
    },
  };
}

/** The ceiling's curve: straight up to the knee, then bending over and never past the ceiling. */
function ceilingCurve(): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(8193);
  const middle = (curve.length - 1) / 2;
  const room = CEILING - CEILING_KNEE;
  for (let i = 0; i < curve.length; i++) {
    const x = ((i - middle) / middle) * CEILING_INPUT;
    const size = Math.abs(x);
    const y =
      size <= CEILING_KNEE ? size : CEILING_KNEE + room * Math.tanh((size - CEILING_KNEE) / room);
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

/** The level a reaction plays at, for how big the moment is and how full the crowd meter is. */
export function reactionGain(size: number, crowd: number): number {
  const clamp = (x: number): number => Math.min(1, Math.max(0, x));
  return (0.5 + 1.1 * clamp(size)) * (0.6 + 0.4 * clamp(crowd));
}

/**
 * Hands made samples to the context. A part of the music is a few megabytes, so each channel is
 * copied in a task of its own, and the page can draw in between.
 */
export async function toBuffer(ctx: BaseAudioContext, sound: Sound): Promise<AudioBuffer> {
  const length = sound.channels[0]?.length ?? 1;
  const buffer = ctx.createBuffer(Math.max(1, sound.channels.length), length, sound.rate);
  for (const [i, channel] of sound.channels.entries()) {
    if (i > 0) await nextTask();
    buffer.copyToChannel(channel, i);
  }
  return buffer;
}

export async function bedBuffers(
  ctx: BaseAudioContext,
  bed: CrowdBed,
): Promise<Record<BedLayer, AudioBuffer>> {
  return {
    murmur: await toBuffer(ctx, bed.murmur),
    lively: await toBuffer(ctx, bed.lively),
    room: await toBuffer(ctx, bed.room),
  };
}

export async function partBuffers(
  ctx: BaseAudioContext,
  part: MusicPart,
): Promise<Record<Layer, AudioBuffer>> {
  return {
    base: await toBuffer(ctx, part.layers.base),
    full: await toBuffer(ctx, part.layers.full),
  };
}
