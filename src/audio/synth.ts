import type { Ring } from "../core/board/hit-test";

/**
 * The game's sounds, synthesized with the Web Audio API: no sample files. Each recipe builds a few
 * short-lived nodes, starts them at `at` (in the context's time) and lets them stop by themselves.
 *
 * - **Thunk:** a dart going into sisal. A pitched knock that drops fast (the body), a burst of
 *   filtered noise (the bite) and, for a treble or the bull, a faint ring of the wire. The ring
 *   sets the pitch and brightness: a miss into the wall is dull and low, the bull bright and tight.
 *   Each dart of a visit is tuned a little differently, so three in a row don't sound cloned.
 * - **Bust:** two falling notes, the second sagging further with a wobble, a deflating "wah-wah".
 * - **Checkout:** a bright rising arpeggio with a shimmer on top.
 * - **Maximum:** a short brassy fanfare for a 180.
 */

export type SoundName = "thunk" | "bust" | "checkout" | "maximum";

/** A sound to play. A thunk carries the ring the dart hit and its place in the visit (from 0). */
export type SoundCue =
  | { readonly name: "thunk"; readonly ring: Ring; readonly dart: number }
  | { readonly name: "bust" | "checkout" | "maximum" };

/** What a recipe plays into: the context, the bus to connect to and a shared noise buffer. */
export interface Voice {
  readonly ctx: BaseAudioContext;
  readonly out: AudioNode;
  readonly noise: AudioBuffer;
}

/** A second of white noise. The samples come from a fixed LCG, so every run sounds the same. */
export function createNoise(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x2f6b1d3;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = (seed / 0x100000000) * 2 - 1;
  }
  return buffer;
}

export function playSound(voice: Voice, cue: SoundCue, at: number): void {
  switch (cue.name) {
    case "thunk":
      thunk(voice, cue.ring, cue.dart, at);
      return;
    case "bust":
      bust(voice, at);
      return;
    case "checkout":
      checkout(voice, at);
      return;
    case "maximum":
      maximum(voice, at);
      return;
  }
}

interface ThunkTone {
  /** The body's pitch once it has dropped, in hertz. */
  readonly body: number;
  /** The noise bite's centre, in hertz. */
  readonly bite: number;
  /** The wire's ring, in hertz, for the rings that have one. */
  readonly wire: number | null;
  /** How long the body rings, in seconds. */
  readonly decay: number;
  readonly level: number;
}

/** How each ring sounds. A miss goes into the wall or the cabinet, not the board. */
export const THUNK_TONES: Readonly<Record<Ring, ThunkTone>> = Object.freeze({
  miss: { body: 88, bite: 650, wire: null, decay: 0.16, level: 0.75 },
  single: { body: 148, bite: 1900, wire: null, decay: 0.09, level: 0.9 },
  double: { body: 162, bite: 2300, wire: null, decay: 0.085, level: 0.9 },
  treble: { body: 184, bite: 2700, wire: 2350, decay: 0.08, level: 1 },
  "outer-bull": { body: 172, bite: 2500, wire: null, decay: 0.085, level: 0.95 },
  bull: { body: 204, bite: 3200, wire: 3100, decay: 0.09, level: 1 },
});

/** A small detune by the dart's place in the visit. */
const DART_TUNING = [1, 1.035, 0.972] as const;

function thunk(voice: Voice, ring: Ring, dart: number, at: number): void {
  const { ctx, out } = voice;
  const tone = THUNK_TONES[ring];
  const tune = DART_TUNING[Math.abs(Math.trunc(dart)) % DART_TUNING.length] ?? 1;

  // The body: a knock whose pitch falls fast.
  const body = ctx.createOscillator();
  body.type = "sine";
  body.frequency.setValueAtTime(tone.body * tune * 2, at);
  body.frequency.exponentialRampToValueAtTime(tone.body * tune, at + 0.035);
  const bodyGain = envelope(ctx, at, 0.002, tone.decay, tone.level * 0.65);
  body.connect(bodyGain).connect(out);
  body.start(at);
  body.stop(at + tone.decay + 0.05);

  // The bite: a short burst of filtered noise as the point goes in.
  const bite = ctx.createBufferSource();
  bite.buffer = voice.noise;
  const filter = ctx.createBiquadFilter();
  filter.type = ring === "miss" ? "lowpass" : "bandpass";
  filter.frequency.setValueAtTime(tone.bite * tune, at);
  filter.Q.setValueAtTime(ring === "miss" ? 0.7 : 1.3, at);
  const biteGain = envelope(ctx, at, 0.001, 0.035, tone.level * 0.5);
  bite.connect(filter).connect(biteGain).connect(out);
  // Each dart starts the noise at a different place, so the bites differ too.
  bite.start(at, (0.1 + 0.27 * dart) % 0.8, 0.08);

  // The wire: a faint metallic ring around the narrow beds.
  if (tone.wire !== null) {
    const wire = ctx.createOscillator();
    wire.type = "sine";
    wire.frequency.setValueAtTime(tone.wire * tune, at);
    const wireGain = envelope(ctx, at, 0.002, 0.2, 0.07);
    wire.connect(wireGain).connect(out);
    wire.start(at);
    wire.stop(at + 0.25);
  }
}

function bust(voice: Voice, at: number): void {
  const { ctx, out } = voice;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(1500, at);
  filter.frequency.exponentialRampToValueAtTime(500, at + 0.75);
  filter.connect(out);

  const note = (start: number, from: number, to: number, length: number, wobble: boolean) => {
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + length);
    if (wobble) {
      const lfo = ctx.createOscillator();
      lfo.frequency.setValueAtTime(7, start);
      const depth = ctx.createGain();
      depth.gain.setValueAtTime(5, start);
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(start);
      lfo.stop(start + length + 0.05);
    }
    const gain = envelope(ctx, start, 0.015, length, 0.32);
    osc.connect(gain).connect(filter);
    osc.start(start);
    osc.stop(start + length + 0.05);
  };
  note(at, 311, 277, 0.2, false);
  note(at + 0.22, 262, 147, 0.55, true);
}

function checkout(voice: Voice, at: number): void {
  const { ctx, out } = voice;
  // C6, E6, G6, C7: up the major chord, the last note held.
  const notes = [1046.5, 1318.5, 1568, 2093];
  notes.forEach((freq, i) => {
    const start = at + i * 0.065;
    const length = i === notes.length - 1 ? 0.9 : 0.45;
    for (const [type, mult, level] of [
      ["triangle", 1, 0.2],
      ["sine", 2, 0.05],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq * mult, start);
      const gain = envelope(ctx, start, 0.004, length, level);
      osc.connect(gain).connect(out);
      osc.start(start);
      osc.stop(start + length + 0.05);
    }
  });

  // A shimmer of bright noise over the last note.
  const shimmer = ctx.createBufferSource();
  shimmer.buffer = voice.noise;
  const high = ctx.createBiquadFilter();
  high.type = "highpass";
  high.frequency.setValueAtTime(7000, at);
  const start = at + 0.19;
  const gain = envelope(ctx, start, 0.02, 0.5, 0.05);
  shimmer.connect(high).connect(gain).connect(out);
  shimmer.start(start, 0.3, 0.6);
}

function maximum(voice: Voice, at: number): void {
  const { ctx, out } = voice;
  const brass = ctx.createBiquadFilter();
  brass.type = "lowpass";
  brass.frequency.setValueAtTime(2600, at);
  brass.Q.setValueAtTime(2, at);
  brass.connect(out);
  // G4, B4, D5, then G5 held: a short fanfare.
  const notes = [392, 494, 587, 784];
  notes.forEach((freq, i) => {
    const start = at + i * 0.085;
    const length = i === notes.length - 1 ? 0.7 : 0.12;
    for (const detune of [-6, 6]) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, start);
      osc.detune.setValueAtTime(detune, start);
      const gain = envelope(ctx, start, 0.012, length, 0.15);
      osc.connect(gain).connect(brass);
      osc.start(start);
      osc.stop(start + length + 0.05);
    }
  });
}

/** A gain node that rises to `peak` in `attack` seconds and dies away over `decay`. */
function envelope(
  ctx: BaseAudioContext,
  at: number,
  attack: number,
  decay: number,
  peak: number,
): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(peak, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  return gain;
}
