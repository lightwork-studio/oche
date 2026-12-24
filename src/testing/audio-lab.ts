import { HABITS, nextBit } from "../audio/chatter";
import type { BitId } from "../audio/crowd";
import { type CrowdReaction, effectFor, type SoundCue } from "../audio/cues";
import {
  bedBuffers,
  createEngine,
  type Duck,
  levelsOf,
  type Mood,
  partBuffers,
  reactionGain,
  toBuffer,
} from "../audio/engine";
import { createSoundMaker, type SoundMaker } from "../audio/maker";
import { createRng } from "../core/rng";
import { DEFAULT_SETTINGS, type Settings } from "../platform/settings";
import type { VenueId } from "../render/venue";

/**
 * Renders the game's sound offline, through the very mixer and the worker the game plays with, and
 * measures what would reach the speakers. Nothing has to be heard for the tests to know the
 * levels, the routing, the ducking and the seams.
 */
export interface AudioRequest {
  readonly seconds: number;
  /** The player's volumes. The defaults for those left out. */
  readonly settings?: Partial<Settings>;
  readonly mood?: Mood;
  /** How full the crowd meter is, from 0 to 1. */
  readonly crowd?: number;
  /** A venue's music, from part `from` on, `count` parts after each other. */
  readonly music?: { readonly venue: VenueId; readonly from: number; readonly count: number };
  /** The venue whose crowd is there. */
  readonly bed?: VenueId;
  /** What happens when, in seconds. It has to be in order. */
  readonly events?: readonly AudioEvent[];
}

export type AudioEvent = { readonly at: number } & (
  | { readonly cue: SoundCue }
  | { readonly react: CrowdReaction }
  | { readonly hush: true }
  | { readonly duck: Duck }
  | { readonly mood: Mood }
  | { readonly crowd: number }
  | { readonly settings: Partial<Settings> }
);

/** What came out, over both channels, in windows of `WINDOW_S`. */
export interface AudioMeasure {
  /** The largest sample. */
  readonly peak: number;
  /** The root mean square of each window. */
  readonly rms: readonly number[];
  /** The largest step between two samples in each window: a click is one far over the others. */
  readonly step: readonly number[];
  /** When each part of the music starts. */
  readonly parts: readonly number[];
}

export const WINDOW_S = 0.05;
const RATE = 48_000;

export async function renderAudio(request: AudioRequest): Promise<AudioMeasure> {
  const maker = createSoundMaker();
  try {
    const { buffer, parts } = await mixOffline(request, maker);
    return { ...measure(buffer), parts };
  } finally {
    maker.dispose();
  }
}

/** Renders a request like `renderAudio`, and returns the sound itself: a 16-bit WAV file, in base64. */
export async function recordAudio(request: AudioRequest): Promise<string> {
  const maker = createSoundMaker();
  try {
    const { buffer } = await mixOffline(request, maker);
    return base64(wavOf(buffer));
  } finally {
    maker.dispose();
  }
}

export async function mixOffline(
  request: AudioRequest,
  maker: SoundMaker,
): Promise<{ buffer: AudioBuffer; parts: number[] }> {
  const { seconds, music, bed, events = [] } = request;
  const ctx = new OfflineAudioContext(2, Math.round(seconds * RATE), RATE);
  let settings: Settings = { ...DEFAULT_SETTINGS, ...request.settings };
  let crowd = request.crowd ?? 0;
  const engine = createEngine(ctx, {
    levels: levelsOf(settings),
    mood: request.mood ?? "play",
    crowd,
  });

  const parts: number[] = [];
  if (music !== undefined) {
    const deck = engine.deck(0);
    let at = 0;
    for (let i = 0; i < music.count; i++) {
      const index = music.from + i;
      const part = there(await maker.make({ kind: "music", venue: music.venue, index }));
      deck.play(await partBuffers(ctx, part), at);
      parts.push(at);
      at += part.seconds;
    }
  }
  if (bed !== undefined) {
    const loops = there(await maker.make({ kind: "bed", venue: bed }));
    const playing = engine.bed(await bedBuffers(ctx, loops), 0);
    const rng = createRng(`audio-lab/${bed}`);
    for (const habit of HABITS[bed]) {
      let before: BitId | null = null;
      for (let next = 0; next < seconds; ) {
        const bit = nextBit(habit, rng, before);
        next += bit.wait;
        before = bit.id;
        if (next >= seconds) break;
        const sound = there(await maker.make({ kind: "bit", id: bit.id }));
        playing.bit(habit.layer, await toBuffer(ctx, sound), bit, next);
      }
    }
  }
  for (const event of events) {
    const { at } = event;
    if ("cue" in event) {
      const play = effectFor(event.cue);
      const sound = there(await maker.make({ kind: "effect", id: play.id }));
      engine.effect(await toBuffer(ctx, sound), play, at);
    } else if ("react" in event) {
      const { kind, size } = event.react;
      const sound = there(await maker.make({ kind: "reaction", id: `${kind}-1` }));
      engine.reaction(await toBuffer(ctx, sound), reactionGain(size, crowd), at);
    } else if ("hush" in event) {
      engine.hush(at);
    } else if ("duck" in event) {
      engine.duck(event.duck, at);
    } else if ("mood" in event) {
      engine.setMood(event.mood, at);
    } else if ("crowd" in event) {
      crowd = event.crowd;
      engine.setCrowd(crowd, at);
    } else {
      settings = { ...settings, ...event.settings };
      engine.setLevels(levelsOf(settings), at);
    }
  }
  return { buffer: await ctx.startRendering(), parts };
}

function there<T>(made: T | null): T {
  if (made === null) throw new Error("the audio lab got no sound from the audio worker");
  return made;
}

function measure(buffer: AudioBuffer): Omit<AudioMeasure, "parts"> {
  const size = Math.round(WINDOW_S * buffer.sampleRate);
  const windows = Math.ceil(buffer.length / size);
  const squares = new Array<number>(windows).fill(0);
  const step = new Array<number>(windows).fill(0);
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c);
    let last = channel[0] ?? 0;
    for (let i = 0; i < channel.length; i++) {
      const x = channel[i] ?? 0;
      const w = Math.floor(i / size);
      peak = Math.max(peak, Math.abs(x));
      squares[w] = (squares[w] ?? 0) + x * x;
      step[w] = Math.max(step[w] ?? 0, Math.abs(x - last));
      last = x;
    }
  }
  return {
    peak,
    rms: squares.map((s) => Math.sqrt(s / (size * buffer.numberOfChannels))),
    step,
  };
}

/** The buffer as a WAV file with 16-bit samples, its channels interleaved. */
function wavOf(buffer: AudioBuffer): Uint8Array {
  const { numberOfChannels: channels, sampleRate, length } = buffer;
  const frame = channels * 2;
  const wav = new DataView(new ArrayBuffer(44 + length * frame));
  const word = (at: number, letters: string): void => {
    for (let i = 0; i < letters.length; i++) wav.setUint8(at + i, letters.charCodeAt(i));
  };
  word(0, "RIFF");
  wav.setUint32(4, 36 + length * frame, true);
  word(8, "WAVEfmt ");
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, channels, true);
  wav.setUint32(24, sampleRate, true);
  wav.setUint32(28, sampleRate * frame, true);
  wav.setUint16(32, frame, true);
  wav.setUint16(34, 16, true);
  word(36, "data");
  wav.setUint32(40, length * frame, true);
  for (let c = 0; c < channels; c++) {
    const samples = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) {
      const x = Math.min(1, Math.max(-1, samples[i] ?? 0));
      wav.setInt16(44 + i * frame + c * 2, Math.round(x * 0x7fff), true);
    }
  }
  return new Uint8Array(wav.buffer);
}

function base64(bytes: Uint8Array): string {
  let text = "";
  // In pieces, since a call takes only so many arguments.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}
