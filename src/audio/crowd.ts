import { createRng, type Rng } from "../core/rng";
import type { VenueId } from "../render/venue";
import { type CrowdReaction, REACTION_SOUND_MS } from "./cues";
import {
  addModes,
  addNoise,
  addRoom,
  filter,
  mixInto,
  noiseFrom,
  peakOf,
  rmsOf,
  type Samples,
  type Sound,
  samples,
  scale,
  softenEnds,
} from "./dsp";

/**
 * The crowd, made in code from many small voices: a buzz at the throat through the resonances of a
 * mouth, in syllables that never make a word.
 *
 * **The bed** is what is always there, in three loops the mixer blends by the crowd meter: the
 * `murmur` of people talking, the same people getting `lively`, and the `room` itself (the
 * sea, the fire, the hall). Each loop is written on a circle: what runs past its end goes on
 * at its start, the room's ringing included, so it loops without a seam. The three have different
 * lengths, so together they take many minutes to line up again. What an ear would pick out and know
 * again isn't in a loop:
 *
 * **Bits** are single laughs, glasses and creaks, a few takes of each. When they come, and how high
 * and how loud, is drawn anew each time (`chatter.ts`).
 *
 * **Reactions** are one-off: a cheer, applause and a groan, two takes of each that take turns.
 */

/** The crowd's sample rate. A voice across a room has little left above half of it. */
export const CROWD_RATE = 24_000;

export type BedLayer = "murmur" | "lively" | "room";

export type CrowdBed = Readonly<Record<BedLayer, Sound>>;

/** The loops' lengths in seconds: whole numbers with no common factor. */
export const BED_SECONDS: Readonly<Record<BedLayer, number>> = Object.freeze({
  murmur: 13,
  lively: 11,
  room: 17,
});

/** The loudness each bed loop is brought to: the root mean square of its samples. */
export const BED_LEVEL: Readonly<Record<BedLayer, number>> = Object.freeze({
  murmur: 0.04,
  lively: 0.07,
  room: 0.016,
});

export type ReactionId =
  "cheer-1" | "cheer-2" | "applause-1" | "applause-2" | "groan-1" | "groan-2";

export const REACTION_IDS: readonly ReactionId[] = [
  "cheer-1",
  "cheer-2",
  "applause-1",
  "applause-2",
  "groan-1",
  "groan-2",
];

export const BIT_IDS = [
  "laugh-1",
  "laugh-2",
  "laugh-3",
  "laugh-4",
  "laugh-5",
  "clink-1",
  "clink-2",
  "clink-3",
  "creak-1",
  "creak-2",
] as const;

export type BitId = (typeof BIT_IDS)[number];

/** The loudest sample of each kind of bit, against the loop it plays over (`BED_LEVEL`). */
const BIT_PEAK = { laugh: 0.24, clink: 0.055, creak: 0.03 } as const;

/** The loudest sample of each reaction. */
export const REACTION_PEAK = 0.5;

/** The first three resonances of a mouth, in hertz, by vowel. */
const VOWELS = {
  a: [760, 1250, 2550],
  e: [520, 1850, 2550],
  i: [320, 2250, 2950],
  o: [480, 880, 2450],
  u: [330, 760, 2350],
  er: [500, 1400, 1750],
} as const;
type Vowel = keyof typeof VOWELS;
const TALK: readonly Vowel[] = ["a", "e", "i", "o", "u", "er", "er", "e", "a"];

interface Utterance {
  readonly seconds: number;
  /** The pitch at the start and the end, in hertz. */
  readonly from: number;
  readonly to: number;
  readonly vowel: Vowel;
  /** The vowel it moves to. */
  readonly into: Vowel;
  readonly gain: number;
  /** How breathy it is, from 0 to 1. */
  readonly breath: number;
  readonly attack: number;
  readonly seed: number;
}

/** One vowel, from one mouth. */
function utter(u: Utterance, rate: number): Samples {
  const out = samples(u.seconds, rate);
  const noise = noiseFrom(u.seed);
  const mouth = [0, 1, 2].map(() => filter("band", rate));
  let phase = 0;
  let throat = 0;
  const n = out.length;
  const attack = Math.max(1, u.attack * rate);
  const release = Math.max(1, Math.min(n - attack, 0.45 * n));
  let step = 0;
  for (let i = 0; i < n; i++) {
    if (i % 64 === 0) {
      const t = i / n;
      mouth.forEach((f, k) => {
        const hz = (VOWELS[u.vowel][k] ?? 500) * (1 - t) + (VOWELS[u.into][k] ?? 500) * t;
        f.tune(hz, 5 + 2 * k);
      });
      // A throat isn't steady: the pitch wanders a little.
      const wander = 1 + 0.012 * Math.sin((35 * i) / rate + u.seed);
      step = (u.from * (u.to / u.from) ** t * wander) / rate;
    }
    phase += step;
    if (phase >= 1) phase -= 1;
    // A pulse that opens slowly and shuts fast, softened.
    const pulse = phase < 0.6 ? Math.sin((Math.PI * phase) / 0.6) ** 2 * (0.4 + phase) : 0;
    throat += 0.45 * (pulse - 0.32 + u.breath * 0.7 * noise() - throat);
    let y = 0;
    for (let k = 0; k < 3; k++) y += (mouth[k]?.run(throat) ?? 0) * (1 - 0.28 * k);
    const up = Math.min(1, i / attack);
    const down = Math.min(1, (n - i) / release);
    out[i] = y * u.gain * up * (0.5 - 0.5 * Math.cos(Math.PI * down));
  }
  return out;
}

interface Stage {
  readonly left: Samples;
  readonly right: Samples;
  readonly rate: number;
  readonly loop: boolean;
}

function stage(seconds: number, rate: number, loop: boolean): Stage {
  return { left: samples(seconds, rate), right: samples(seconds, rate), rate, loop };
}

function place(on: Stage, sound: Samples, at: number, gain: number, pan: number): void {
  const start = Math.round(at * on.rate);
  const turn = ((pan + 1) * Math.PI) / 4;
  mixInto(on.left, sound, start, gain * Math.cos(turn), on.loop);
  mixInto(on.right, sound, start, gain * Math.sin(turn), on.loop);
}

/** Someone talking for the whole loop: phrases of syllables, and pauses to listen. */
function talker(on: Stage, seconds: number, rng: Rng, lively: number): void {
  const pitch = (rng.next() < 0.55 ? 105 : 190) * (0.88 + 0.3 * rng.next()) * (1 + 0.25 * lively);
  const pan = rng.next() * 1.8 - 0.9;
  // Most of them are a long way off.
  const near = 0.35 + 0.65 * rng.next() ** 2;
  let at = rng.next() * seconds;
  const end = at + seconds - 0.4;
  while (at < end) {
    const syllables = rng.int(3, 11);
    for (let s = 0; s < syllables && at < end; s++) {
      const length = (0.11 + 0.15 * rng.next()) * (s === syllables - 1 ? 1.5 : 1);
      // A phrase falls as it goes, with a stress here and there.
      const bend = 1.12 - (0.24 * s) / syllables + 0.16 * (rng.next() - 0.5) * (1 + lively);
      const from = pitch * bend;
      place(
        on,
        utter(
          {
            seconds: length,
            from,
            to: from * (0.93 + 0.1 * rng.next()),
            vowel: TALK[rng.int(0, TALK.length - 1)] ?? "er",
            into: TALK[rng.int(0, TALK.length - 1)] ?? "er",
            gain: near * (0.55 + 0.45 * rng.next()),
            breath: 0.25 + 0.3 * rng.next(),
            attack: 0.025,
            seed: rng.int(1, 0x7fffffff),
          },
          on.rate,
        ),
        at % seconds,
        1,
        pan,
      );
      if (rng.next() < 0.22) {
        // An s or a t between two vowels.
        const hiss = samples(0.09, on.rate);
        addNoise(hiss, on.rate, {
          at: 0,
          filter: "band",
          cutoff: 4200 + 2600 * rng.next(),
          q: 1.4,
          seed: rng.int(1, 0x7fffffff),
          gain: 0.09 * near,
          attack: 0.012,
          decay: 0.07,
        });
        place(on, hiss, at % seconds, 1, pan);
      }
      at += length * (0.8 + 0.25 * rng.next());
    }
    at += (0.3 + 1.6 * rng.next()) * (1 - 0.5 * lively);
  }
}

/** Someone laughing: a run of short, falling breaths. */
function laugh(on: Stage, rng: Rng): void {
  const pitch = 190 + 170 * rng.next();
  const pace = 0.14 + 0.06 * rng.next();
  const count = rng.int(4, 7);
  for (let i = 0; i < count; i++) {
    const from = pitch * (1.2 - (0.35 * i) / count);
    const ha = utter(
      {
        seconds: 0.1,
        from,
        to: from * 0.86,
        vowel: "a",
        into: "er",
        gain: 0.9 - (0.5 * i) / count,
        breath: 0.7,
        attack: 0.012,
        seed: rng.int(1, 0x7fffffff),
      },
      on.rate,
    );
    place(on, ha, i * pace, 1, 0);
  }
}

/** How each venue's crowd is: how many talk, how the room rings, and how loud it all is. */
const HOUSES: Readonly<
  Record<
    VenueId,
    {
      readonly talkers: number;
      readonly ring: number;
      readonly bright: number;
      readonly wet: number;
    }
  >
> = {
  "back-room": { talkers: 9, ring: 0.7, bright: 2600, wet: 0.16 },
  "harbour-bar": { talkers: 11, ring: 0.8, bright: 3000, wet: 0.17 },
  "ski-lodge": { talkers: 8, ring: 0.6, bright: 2400, wet: 0.14 },
  "league-final": { talkers: 18, ring: 2.3, bright: 2600, wet: 0.24 },
};

/** Two glasses, or a glass put down. */
function glass(on: Stage, rng: Rng): void {
  const hz = 2100 + 1500 * rng.next();
  const clink = samples(0.6, on.rate);
  addModes(clink, on.rate, 0, [
    [hz, 0.5, 0.5],
    [hz * 1.52, 0.35, 0.35],
    [hz * 2.61, 0.18, 0.2],
  ]);
  place(on, clink, 0, 1, 0);
}

/** The bar's timbers giving with the swell. */
function creak(on: Stage, rng: Rng): void {
  const out = samples(0.8, on.rate);
  const hz = 130 + 60 * rng.next();
  for (let i = 0; i < 16; i++) {
    addModes(out, on.rate, i * (0.028 + 0.012 * Math.sin(i * 0.4)), [
      [hz * 4.1, 0.03, 0.4],
      [hz * 7.3, 0.02, 0.25],
    ]);
  }
  place(on, out, 0, 1, 0);
}

/** Makes one take of a laugh, a clink or a creak, in the middle: the mixer puts it in its place. */
export function renderBit(id: BitId, rate: number = CROWD_RATE): Sound {
  const rng = createRng(`crowd/${id}`);
  const kind = id.slice(0, -2) as keyof typeof BIT_PEAK;
  const on = stage(2.2, rate, false);
  if (kind === "laugh") laugh(on, rng);
  else if (kind === "clink") glass(on, rng);
  else creak(on, rng);
  const channels = [on.left, on.right];
  addRoom(on.left, on.right, rate, { seconds: 0.9, bright: 2800, wet: 0.16 });
  for (const channel of channels) softenEnds(channel, rate, 0.3);
  scale(channels, BIT_PEAK[kind] / peakOf(channels));
  return { rate, channels };
}

/** Noise that swells and sinks a whole number of times round the loop, so it has no seam. */
function weather(
  on: Stage,
  spec: {
    readonly cutoff: number;
    readonly q: number;
    readonly swells: number;
    /** The least it sinks to, from 0 to 1. */
    readonly floor: number;
    readonly gain: number;
    readonly seed: number;
    readonly pan: number;
  },
): void {
  const n = on.left.length;
  const noise = noiseFrom(spec.seed);
  const f = filter(spec.q > 1 ? "band" : "low", on.rate);
  const out = new Float32Array(n);
  // The noise's own end is blended into its start over a second.
  const seam = Math.min(n >> 1, on.rate);
  const raw = new Float32Array(n + seam);
  for (let i = 0; i < raw.length; i++) {
    if (i % 64 === 0) {
      const turn = (2 * Math.PI * spec.swells * i) / n;
      f.tune(spec.cutoff * (1 + 0.35 * Math.sin(turn)), spec.q);
    }
    raw[i] = f.run(noise());
  }
  for (let i = 0; i < n; i++) {
    const turn = (2 * Math.PI * spec.swells * i) / n;
    const swell = spec.floor + (1 - spec.floor) * (0.5 + 0.5 * Math.sin(turn)) ** 2;
    const blend = i < seam ? i / seam : 1;
    const y = (raw[i] ?? 0) * Math.sqrt(blend) + (raw[n + i] ?? 0) * Math.sqrt(1 - blend);
    out[i] = y * swell;
  }
  place(on, out, 0, spec.gain, spec.pan);
}

/** What the room itself sounds like, without the people. */
function roomTone(venue: VenueId, on: Stage, seconds: number, rng: Rng): void {
  const some = (count: number, make: (at: number) => void): void => {
    for (let i = 0; i < count; i++) make(((i + rng.next()) / count) * seconds);
  };
  switch (venue) {
    case "back-room":
      weather(on, { cutoff: 240, q: 0.6, swells: 1, floor: 0.8, gain: 0.5, seed: 1, pan: 0 });
      break;
    case "harbour-bar":
      // The sea against the piles on both sides, a wave at a time.
      weather(on, { cutoff: 620, q: 0.6, swells: 3, floor: 0.12, gain: 0.8, seed: 2, pan: -0.6 });
      weather(on, { cutoff: 900, q: 0.6, swells: 2, floor: 0.12, gain: 0.5, seed: 3, pan: 0.7 });
      break;
    case "ski-lodge":
      // The fire: a low rush, and the wood snapping. The wind is outside.
      weather(on, { cutoff: 330, q: 0.6, swells: 4, floor: 0.6, gain: 0.5, seed: 4, pan: -0.5 });
      weather(on, { cutoff: 760, q: 6, swells: 2, floor: 0.1, gain: 0.5, seed: 5, pan: 0.6 });
      some(64, (at) => {
        const snap = samples(0.05, on.rate);
        addNoise(snap, on.rate, {
          at: 0,
          filter: "band",
          cutoff: 1500 + 3500 * rng.next(),
          q: 1.5,
          seed: rng.int(1, 0x7fffffff),
          gain: 1,
          attack: 0.0006,
          decay: 0.008 + 0.03 * rng.next() ** 3,
        });
        place(on, snap, at, 0.03 + 0.16 * rng.next() ** 5, -0.5 + 0.3 * rng.next());
      });
      break;
    case "league-final":
      weather(on, { cutoff: 420, q: 0.6, swells: 1, floor: 0.7, gain: 0.8, seed: 6, pan: -0.4 });
      weather(on, { cutoff: 520, q: 0.6, swells: 2, floor: 0.7, gain: 0.8, seed: 7, pan: 0.4 });
      break;
  }
}

/** Makes a venue's three bed loops. */
export function renderBed(venue: VenueId, rate: number = CROWD_RATE): CrowdBed {
  const house = HOUSES[venue];
  const make = (layer: BedLayer, fill: (on: Stage, seconds: number, rng: Rng) => void): Sound => {
    const seconds = BED_SECONDS[layer];
    const on = stage(seconds, rate, true);
    fill(on, seconds, createRng(`crowd/${venue}/${layer}`));
    addRoom(
      on.left,
      on.right,
      rate,
      { seconds: house.ring, bright: house.bright, wet: house.wet },
      true,
    );
    const channels = [on.left, on.right];
    scale(channels, BED_LEVEL[layer] / rmsOf(channels));
    return { rate, channels };
  };
  return {
    murmur: make("murmur", (on, seconds, rng) => {
      for (let i = 0; i < house.talkers; i++) talker(on, seconds, rng, 0);
    }),
    lively: make("lively", (on, seconds, rng) => {
      for (let i = 0; i < house.talkers + 4; i++) talker(on, seconds, rng, 1);
    }),
    room: make("room", (on, seconds, rng) => roomTone(venue, on, seconds, rng)),
  };
}

/** Hands: `count` claps spread by `when`, which gives each a moment in seconds. */
function claps(on: Stage, count: number, rng: Rng, when: () => number, gain: number): void {
  for (let i = 0; i < count; i++) {
    const clap = samples(0.05, on.rate);
    const hz = 900 + 1500 * rng.next();
    addNoise(clap, on.rate, {
      at: 0,
      filter: "band",
      cutoff: hz,
      q: 1.5,
      seed: rng.int(1, 0x7fffffff),
      gain: 1,
      attack: 0.0008,
      decay: 0.02 + 0.025 * rng.next(),
    });
    place(on, clap, when(), gain * (0.25 + 0.75 * rng.next() ** 2), rng.next() * 1.8 - 0.9);
  }
}

/** Makes one reaction. */
export function renderReaction(id: ReactionId, rate: number = CROWD_RATE): Sound {
  const rng = createRng(`crowd/${id}`);
  const kind = id.slice(0, -2) as CrowdReaction["kind"];
  const on = stage(REACTION_SOUND_MS[kind] / 1000, rate, false);
  const voice = (at: number, gain: number, u: Omit<Utterance, "seed" | "gain">): void => {
    place(
      on,
      utter({ ...u, gain: 1, seed: rng.int(1, 0x7fffffff) }, rate),
      at,
      gain,
      rng.next() * 1.8 - 0.9,
    );
  };
  if (kind === "cheer") {
    for (let i = 0; i < 34; i++) {
      const pitch = (rng.next() < 0.5 ? 210 : 370) * (0.85 + 0.35 * rng.next());
      const woo = rng.next() < 0.25;
      voice(0.02 + 0.3 * rng.next() ** 1.5, 0.35 + 0.65 * rng.next() ** 2, {
        seconds: 0.9 + 1.3 * rng.next(),
        from: pitch * (woo ? 1.2 : 0.85),
        to: pitch * (woo ? 1.75 : 1.02),
        vowel: woo ? "u" : "e",
        into: woo ? "u" : "a",
        breath: 0.5,
        attack: 0.09,
      });
    }
    claps(on, 190, rng, () => 0.25 + 2.7 * rng.next() ** 1.4, 1.1);
  } else if (kind === "applause") {
    // Hands gathering, and thinning out.
    claps(on, 240, rng, () => 0.04 + 3 * (0.5 * (rng.next() + rng.next())) ** 1.3, 1);
    for (let i = 0; i < 5; i++) {
      const pitch = 170 + 160 * rng.next();
      voice(0.15 + 0.5 * rng.next(), 0.5, {
        seconds: 0.4 + 0.3 * rng.next(),
        from: pitch,
        to: pitch * 0.85,
        vowel: "e",
        into: "er",
        breath: 0.5,
        attack: 0.05,
      });
    }
  } else {
    for (let i = 0; i < 24; i++) {
      const pitch = (rng.next() < 0.6 ? 150 : 250) * (0.85 + 0.35 * rng.next());
      voice(0.02 + 0.22 * rng.next(), 0.4 + 0.6 * rng.next(), {
        seconds: 0.8 + 0.6 * rng.next(),
        from: pitch * 1.12,
        to: pitch * 0.66,
        vowel: "o",
        into: rng.next() < 0.5 ? "u" : "er",
        breath: 0.5,
        attack: 0.12,
      });
    }
  }
  const channels = [on.left, on.right];
  addRoom(on.left, on.right, rate, { seconds: 1, bright: 3000, wet: 0.16 });
  for (const channel of channels) softenEnds(channel, rate, 0.3);
  scale(channels, REACTION_PEAK / peakOf(channels));
  return { rate, channels };
}
