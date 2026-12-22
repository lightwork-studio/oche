/**
 * The small signal processing kit every sound of the game is made with: tones, struck modes,
 * filtered noise, saws, a room and the measures the tests use. It is plain TypeScript on arrays of
 * samples, with no Web Audio, so it runs in the audio worker, and in Node for the tests.
 *
 * Everything adds into an array that is already there, so a sound is built up in layers. Nothing
 * reads a clock or draws a random number that isn't seeded here: the same call gives the same
 * samples every time.
 */

export type Samples = Float32Array<ArrayBuffer>;

/** A finished sound: one channel for mono, two for stereo, all the same length. */
export interface Sound {
  /** Samples per second. */
  readonly rate: number;
  readonly channels: readonly Samples[];
}

export function samples(seconds: number, rate: number): Samples {
  return new Float32Array(Math.max(1, Math.ceil(seconds * rate)));
}

/** White noise from -1 to 1 (xorshift32), the same for the same seed. */
export function noiseFrom(seed: number): () => number {
  let x = seed | 0 || 0x2f6b1d3;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return x / 0x80000000;
  };
}

/** The frequency of a MIDI note number: 69 is A4, 440 Hz. */
export function midiHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/**
 * How a layer's loudness moves: up over `attack` seconds, level for `hold`, then away
 * exponentially, 60 dB down after another `decay`.
 */
export interface Shape {
  readonly gain: number;
  readonly attack: number;
  readonly hold?: number;
  readonly decay: number;
}

const LN_60DB = Math.log(1000);

function shapeAt(shape: Shape, t: number): number {
  if (t < shape.attack) return (shape.gain * t) / shape.attack;
  const after = t - shape.attack - (shape.hold ?? 0);
  return after <= 0 ? shape.gain : shape.gain * Math.exp((-LN_60DB * after) / shape.decay);
}

/** How long a shape sounds, in seconds. */
function shapeLength(shape: Shape): number {
  return shape.attack + (shape.hold ?? 0) + shape.decay;
}

export interface Tone extends Shape {
  /** When it starts, in seconds from the start of `out`. */
  readonly at: number;
  readonly hz: number;
  /** The pitch it glides to, over `glide` seconds. The same pitch when left out. */
  readonly toHz?: number;
  readonly glide?: number;
  readonly vibrato?: { readonly hz: number; readonly depth: number; readonly delay?: number };
  /** The level of each harmonic, from the fundamental up. A pure sine when left out. */
  readonly harmonics?: readonly number[];
}

/** Adds a sine, or a stack of harmonics, that may glide and waver. */
export function addTone(out: Samples, rate: number, tone: Tone): void {
  const start = Math.round(tone.at * rate);
  const end = Math.min(out.length, start + Math.ceil(shapeLength(tone) * rate));
  const to = tone.toHz ?? tone.hz;
  const glide = tone.glide ?? shapeLength(tone);
  const { vibrato } = tone;
  const levels = (tone.harmonics ?? [1]).filter(
    (_, n) => Math.max(tone.hz, to) * (n + 1) < rate * 0.45,
  );
  let phase = 0;
  for (let i = Math.max(0, start); i < end; i++) {
    const t = (i - start) / rate;
    let hz = t >= glide ? to : tone.hz * (to / tone.hz) ** (t / glide);
    if (vibrato !== undefined) {
      const grown = Math.min(1, t / Math.max(0.001, vibrato.delay ?? 0.001));
      hz *= 1 + vibrato.depth * grown * Math.sin(2 * Math.PI * vibrato.hz * t);
    }
    phase += (2 * Math.PI * hz) / rate;
    if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
    let y = 0;
    for (let n = 0; n < levels.length; n++) y += (levels[n] ?? 0) * Math.sin(phase * (n + 1));
    out[i] = (out[i] ?? 0) + y * shapeAt(tone, t);
  }
}

/** One way a struck thing rings: its pitch, how long until it is 60 dB down, and its level. */
export type Mode = readonly [hz: number, decay: number, gain: number];

/**
 * Adds a struck thing (a board, a coin, a bell, a string): each mode is a sine that rings away on
 * its own. All start at zero, so the strike never clicks.
 */
export function addModes(
  out: Samples,
  rate: number,
  at: number,
  modes: readonly Mode[],
  gain = 1,
): void {
  const start = Math.round(at * rate);
  for (const [hz, decay, level] of modes) {
    if (hz >= rate * 0.45) continue;
    const w = (2 * Math.PI * hz) / rate;
    const r = Math.exp(-LN_60DB / (decay * rate));
    const a = 2 * r * Math.cos(w);
    const b = r * r;
    // y[n] = r^n sin(wn), by recurrence: far cheaper than a sine per sample.
    let y1 = -Math.sin(w) / r;
    let y0 = 0;
    const end = Math.min(out.length, start + Math.ceil(decay * rate));
    const amp = gain * level;
    for (let i = start; i < end; i++) {
      if (i >= 0) out[i] = (out[i] ?? 0) + amp * y0;
      const y = a * y0 - b * y1;
      y1 = y0;
      y0 = y;
    }
  }
}

export type FilterKind = "low" | "band" | "high";

/** A two-pole filter that can be moved while it runs (a state variable filter). */
export function filter(kind: FilterKind, rate: number): Filter {
  let ic1 = 0;
  let ic2 = 0;
  let a1 = 0;
  let a2 = 0;
  let a3 = 0;
  let k = 1;
  return {
    tune(hz, q) {
      const g = Math.tan(Math.PI * Math.min(0.45, Math.max(10, hz) / rate));
      k = 1 / q;
      a1 = 1 / (1 + g * (g + k));
      a2 = g * a1;
      a3 = g * a2;
    },
    run(x) {
      const v3 = x - ic2;
      const v1 = a1 * ic1 + a2 * v3;
      const v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1;
      ic2 = 2 * v2 - ic2;
      return kind === "low" ? v2 : kind === "band" ? k * v1 : x - k * v1 - v2;
    },
  };
}

export interface Filter {
  tune(hz: number, q: number): void;
  run(x: number): number;
}

/** How often a moving filter is tuned again, in samples. */
const TUNE_EVERY = 16;

export interface Filtered extends Shape {
  readonly at: number;
  readonly filter: FilterKind;
  /** The filter's frequency, which glides to `toCutoff` over the sound. */
  readonly cutoff: number;
  readonly toCutoff?: number;
  readonly q?: number;
}

export interface Noise extends Filtered {
  readonly seed: number;
}

/** Adds a burst or a breath of filtered noise. */
export function addNoise(out: Samples, rate: number, noise: Noise): void {
  const next = noiseFrom(noise.seed);
  addFiltered(out, rate, noise, next);
}

export interface Saw extends Filtered {
  readonly hz: number;
  readonly toHz?: number;
  readonly glide?: number;
}

/** Adds a filtered saw, for brass, strings and buzzers. Its edges are smoothed so it doesn't alias. */
export function addSaw(out: Samples, rate: number, saw: Saw): void {
  const to = saw.toHz ?? saw.hz;
  const glide = saw.glide ?? shapeLength(saw);
  let phase = 0.5;
  let t = 0;
  addFiltered(out, rate, saw, () => {
    const hz = t >= glide ? to : saw.hz * (to / saw.hz) ** (t / glide);
    t += 1 / rate;
    const step = hz / rate;
    phase += step;
    if (phase >= 1) phase -= 1;
    let y = 2 * phase - 1;
    if (phase < step) {
      const u = phase / step;
      y -= u + u - u * u - 1;
    } else if (phase > 1 - step) {
      const u = (phase - 1) / step;
      y -= u * u + u + u + 1;
    }
    return y;
  });
}

function addFiltered(out: Samples, rate: number, spec: Filtered, source: () => number): void {
  const start = Math.round(spec.at * rate);
  const length = shapeLength(spec);
  const end = Math.min(out.length, start + Math.ceil(length * rate));
  const to = spec.toCutoff ?? spec.cutoff;
  const f = filter(spec.filter, rate);
  for (let i = Math.max(0, start); i < end; i++) {
    const n = i - start;
    const t = n / rate;
    if (n % TUNE_EVERY === 0) {
      f.tune(spec.cutoff * (to / spec.cutoff) ** (t / length), spec.q ?? 0.8);
    }
    out[i] = (out[i] ?? 0) + f.run(source()) * shapeAt(spec, t);
  }
}

/** Adds `source` into `out` from sample `start`. With `wrap`, what runs past the end goes on at the start. */
export function mixInto(
  out: Samples,
  source: Samples,
  start: number,
  gain: number,
  wrap = false,
): void {
  const n = out.length;
  for (let i = 0; i < source.length; i++) {
    let at = start + i;
    if (at >= n) {
      if (!wrap) return;
      at %= n;
    }
    if (at >= 0) out[at] = (out[at] ?? 0) + gain * (source[i] ?? 0);
  }
}

export interface Room {
  /** How long the room rings, in seconds until 60 dB down. */
  readonly seconds: number;
  /** How bright the ringing is: the frequency above which it dies away faster. */
  readonly bright: number;
  /** The level of the ringing against the dry sound. */
  readonly wet: number;
}

/** The room's echo paths, in seconds. Their lengths share no common factor, so no pitch builds up. */
const PATHS = [0.0297, 0.0371, 0.0411, 0.0437, 0.0533, 0.0617, 0.0683, 0.0797] as const;

/**
 * Puts a sound in a room: eight echo paths that feed each other (a feedback delay network). It adds
 * the ringing to `left` and `right` in place. With `loop`, it runs over the sound twice and keeps
 * the second time, so the ringing of a loop's end is already there at its start.
 */
export function addRoom(
  left: Samples,
  right: Samples,
  rate: number,
  room: Room,
  loop = false,
): void {
  const lines = PATHS.map((s) => new Float32Array(Math.round(s * rate)));
  const at = PATHS.map(() => 0);
  const low = PATHS.map(() => 0);
  const loss = PATHS.map((s) => 10 ** ((-3 * s) / room.seconds));
  const damp = 1 - Math.exp((-2 * Math.PI * room.bright) / rate);
  const heard = new Float32Array(PATHS.length);
  const length = left.length;
  for (let pass = loop ? 0 : 1; pass < 2; pass++) {
    for (let i = 0; i < length; i++) {
      const dryL = left[i] ?? 0;
      const dryR = right[i] ?? 0;
      let sum = 0;
      for (let p = 0; p < PATHS.length; p++) {
        const line = lines[p] as Samples;
        const was = low[p] ?? 0;
        const y = was + damp * ((line[at[p] ?? 0] ?? 0) - was);
        low[p] = y;
        heard[p] = y;
        sum += y;
      }
      const shared = (2 / PATHS.length) * sum;
      let wetL = 0;
      let wetR = 0;
      for (let p = 0; p < PATHS.length; p++) {
        const line = lines[p] as Samples;
        const y = heard[p] ?? 0;
        const spot = at[p] ?? 0;
        line[spot] = (y - shared) * (loss[p] ?? 0) + (p % 2 === 0 ? dryL : dryR);
        at[p] = spot + 1 === line.length ? 0 : spot + 1;
        const sign = p % 4 < 2 ? 1 : -1;
        if (p % 2 === 0) wetL += sign * y;
        else wetR += sign * y;
      }
      if (pass === 1) {
        left[i] = dryL + room.wet * wetL;
        right[i] = dryR + room.wet * wetR;
      }
    }
  }
}

/** Fades the first and last moments to nothing, so a sound never starts or stops with a click. */
export function softenEnds(channel: Samples, rate: number, seconds = 0.004): void {
  const n = Math.min(channel.length >> 1, Math.ceil(seconds * rate));
  for (let i = 0; i < n; i++) {
    const end = channel.length - 1 - i;
    channel[end] = (channel[end] ?? 0) * (i / n);
  }
  // The start gets a much shorter fade, so a knock keeps its edge.
  const first = Math.min(n, Math.ceil(0.0005 * rate));
  for (let i = 0; i < first; i++) channel[i] = (channel[i] ?? 0) * (i / first);
}

export function scale(channels: readonly Samples[], gain: number): void {
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) channel[i] = (channel[i] ?? 0) * gain;
  }
}

/** The largest sample, either way, over all channels. */
export function peakOf(channels: readonly Float32Array[]): number {
  let peak = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) peak = Math.max(peak, Math.abs(channel[i] ?? 0));
  }
  return peak;
}

/** The root mean square over all channels, between two samples. */
export function rmsOf(
  channels: readonly Float32Array[],
  from = 0,
  to = channels[0]?.length ?? 0,
): number {
  let sum = 0;
  let count = 0;
  for (const channel of channels) {
    for (let i = Math.max(0, from); i < Math.min(to, channel.length); i++) {
      sum += (channel[i] ?? 0) ** 2;
      count++;
    }
  }
  return count === 0 ? 0 : Math.sqrt(sum / count);
}
