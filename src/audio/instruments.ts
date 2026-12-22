import {
  addModes,
  addNoise,
  addSaw,
  addTone,
  type Mode,
  midiHz,
  noiseFrom,
  type Samples,
  samples,
  softenEnds,
} from "./dsp";

/**
 * The band: every instrument the music is played on, made in code. Each gives one note as mono
 * samples at about the same loudness, dry. The arrangement (`score.ts`) decides how loud a note is
 * and where it sits, and the music renderer adds the room.
 *
 * The strings and bells ring out by themselves, so their notes ignore `seconds`. The reeds, the
 * whistle, the bowed strings and the horns hold for `seconds` and then let go.
 */

export type Instrument =
  | "piano"
  | "vibes"
  | "upright"
  | "guitar"
  | "concertina"
  | "whistle"
  | "celesta"
  | "pad"
  | "spiccato"
  | "horns"
  | "brush"
  | "brush-tap"
  | "stomp"
  | "clap"
  | "sleigh"
  | "drum"
  | "clock";

/** The instruments without a pitch: their notes have none, and they always play the same. */
export const UNPITCHED: readonly Instrument[] = [
  "brush",
  "brush-tap",
  "stomp",
  "clap",
  "sleigh",
  "clock",
];

/** Below this a note is a bass note: a laptop's speakers play little of its first partials. */
const BASS_HZ = 110;
/** The bows of a bass note held: their pitches as shares of the note's, and their levels. */
const BASSES_AND_CELLOS: readonly (readonly [ratio: number, gain: number])[] = [
  [1, 0.12],
  [1.9916, 0.11],
  [2.0092, 0.11],
  [4.006, 0.05],
];

type Player = (hz: number, seconds: number, rate: number) => Samples;

const PLAYERS: Readonly<Record<Instrument, Player>> = {
  // A pub upright: slightly stretched partials, and two strings that disagree a little.
  piano(hz, _, rate) {
    const ring = Math.min(5.5, Math.max(0.9, 5.5 * (220 / hz) ** 0.55));
    const out = samples(ring + 0.05, rate);
    const modes: Mode[] = [];
    for (let n = 1; n <= 16; n++) {
      const partial = n * hz * Math.sqrt(1 + 0.00042 * n * n);
      if (partial > 9000) break;
      // The hammer strikes an eighth of the way along, which thins every eighth partial.
      const level =
        (0.34 * Math.abs(Math.sin((n * Math.PI) / 8.3)) * Math.exp(-0.17 * n)) / n ** 0.35;
      const decay = ring / (1 + 0.28 * (n - 1));
      modes.push([partial * 0.9988, decay, level], [partial * 1.0014, decay * 0.82, level * 0.8]);
    }
    addModes(out, rate, 0, modes);
    addNoise(out, rate, {
      at: 0,
      filter: "low",
      cutoff: 900,
      seed: 5,
      gain: 0.07,
      attack: 0.001,
      decay: 0.045,
    });
    return out;
  },
  vibes(hz, _, rate) {
    const out = samples(4.1, rate);
    addModes(out, rate, 0, [
      [hz, 4, 0.5],
      [hz * 3.98, 0.7, 0.09],
      [hz * 9.9, 0.12, 0.04],
    ]);
    // The motor turns the discs over the tubes: a slow, shallow tremolo.
    for (let i = 0; i < out.length; i++) {
      out[i] = (out[i] ?? 0) * (0.86 + 0.14 * Math.cos((2 * Math.PI * 4.6 * i) / rate));
    }
    return out;
  },
  upright(hz, _, rate) {
    const out = samples(2.3, rate);
    addTone(out, rate, {
      at: 0,
      hz: hz * 1.012,
      toHz: hz,
      glide: 0.06,
      harmonics: [1, 0.55, 0.3, 0.16, 0.09, 0.05],
      gain: 0.42,
      attack: 0.012,
      hold: 0.05,
      decay: 2.2,
    });
    addNoise(out, rate, {
      at: 0,
      filter: "band",
      cutoff: 750,
      seed: 7,
      gain: 0.07,
      attack: 0.002,
      decay: 0.03,
    });
    return out;
  },
  // A gut-strung guitar: a plucked string that loses its brightness as it goes round.
  guitar(hz, _, rate) {
    const out = samples(1.9, rate);
    const period = rate / hz;
    const whole = Math.floor(period - 0.5);
    // Reading between two samples keeps the pitch true; the averaging below adds the other half.
    const part = 1 - (period - 0.5 - whole);
    const line = new Float32Array(whole + 1);
    const next = noiseFrom(Math.round(hz * 100));
    let was = 0;
    for (let i = 0; i < line.length; i++) {
      // A soft fingertip: the pluck itself is dull.
      was += 0.42 * (next() - was);
      line[i] = was;
    }
    let mean = 0;
    for (const x of line) mean += x / line.length;
    for (let i = 0; i < line.length; i++) line[i] = (line[i] ?? 0) - mean;
    const loss = 10 ** (-3 / (1.8 * hz));
    let low = 0;
    let at = 0;
    for (let i = 0; i < out.length; i++) {
      const a = line[at] ?? 0;
      const b = line[at + 1 === line.length ? 0 : at + 1] ?? 0;
      const y = a + part * (b - a);
      out[i] = y * 1.5;
      line[at] = loss * 0.5 * (y + low);
      low = y;
      at = at + 1 === line.length ? 0 : at + 1;
    }
    return out;
  },
  // Two brass reeds a little apart, breathing with the bellows.
  concertina(hz, seconds, rate) {
    const out = samples(seconds + 0.16, rate);
    for (const [detune, gain] of [
      [0.9982, 0.14],
      [1.0021, 0.12],
    ] as const) {
      addTone(out, rate, {
        at: 0,
        hz: hz * detune,
        harmonics: [1, 0.62, 0.7, 0.34, 0.36, 0.2, 0.18, 0.1, 0.09, 0.05],
        vibrato: { hz: 4.1, depth: 0.0012, delay: 0.4 },
        gain,
        attack: 0.045,
        hold: Math.max(0.02, seconds - 0.06),
        decay: 0.16,
      });
    }
    return out;
  },
  whistle(hz, seconds, rate) {
    const out = samples(seconds + 0.14, rate);
    addTone(out, rate, {
      at: 0,
      hz: hz * 0.985,
      toHz: hz,
      glide: 0.05,
      harmonics: [1, 0.22, 0.07, 0.02],
      vibrato: { hz: 5.2, depth: 0.006, delay: 0.35 },
      gain: 0.3,
      attack: 0.03,
      hold: Math.max(0.02, seconds - 0.06),
      decay: 0.13,
    });
    addNoise(out, rate, {
      at: 0,
      filter: "band",
      cutoff: hz * 2,
      q: 2,
      seed: 13,
      gain: 0.05,
      attack: 0.02,
      hold: Math.max(0.02, seconds - 0.06),
      decay: 0.1,
    });
    return out;
  },
  celesta(hz, _, rate) {
    const out = samples(2.1, rate);
    addModes(out, rate, 0, [
      [hz, 2, 0.42],
      [hz * 2.004, 0.9, 0.08],
      [hz * 4.02, 0.5, 0.1],
      [hz * 6.7, 0.12, 0.05],
    ]);
    return out;
  },
  // Many bows a long way off.
  pad(hz, seconds, rate) {
    const out = samples(seconds + 0.9, rate);
    // Under the double basses play cellos, an octave up: they carry the line on small speakers.
    const bass = hz < BASS_HZ;
    const cutoff = bass ? 1400 : Math.min(1500, 420 + hz * 1.4);
    const bows = bass ? BASSES_AND_CELLOS : [0.9958, 1, 1.0046].map((ratio) => [ratio, 0.13]);
    for (const [ratio = 1, gain = 0] of bows) {
      addSaw(out, rate, {
        at: 0,
        hz: hz * ratio,
        filter: "low",
        cutoff,
        q: 0.7,
        gain,
        attack: Math.min(0.7, seconds * 0.4),
        hold: Math.max(0.05, seconds * 0.6 - 0.1),
        decay: 1,
      });
    }
    return out;
  },
  // Low strings, bows bouncing: the basses, and the cellos an octave up with more of the bow.
  spiccato(hz, _, rate) {
    const out = samples(0.4, rate);
    for (const [ratio, gain, toCutoff] of [
      [0.9964, 0.2, 1100],
      [1.004, 0.2, 1100],
      [1.9952, 0.22, 1800],
      [2.0068, 0.22, 1800],
    ] as const) {
      addSaw(out, rate, {
        at: 0,
        hz: hz * ratio,
        filter: "low",
        cutoff: 5200,
        toCutoff,
        q: 0.9,
        gain,
        attack: 0.012,
        hold: 0.03,
        decay: 0.32,
      });
    }
    return out;
  },
  horns(hz, seconds, rate) {
    const out = samples(seconds + 0.4, rate);
    for (const detune of [0.9971, 1.003]) {
      addSaw(out, rate, {
        at: 0,
        hz: hz * detune,
        filter: "low",
        cutoff: Math.min(4200, 1100 + hz * 5),
        toCutoff: 700 + hz * 2.4,
        q: 0.8,
        gain: 0.21,
        attack: 0.09,
        hold: Math.max(0.05, seconds - 0.2),
        decay: 0.5,
      });
    }
    return out;
  },
  // Brushes on a snare: a stir, and a tap.
  brush(_, __, rate) {
    const out = samples(0.5, rate);
    addNoise(out, rate, {
      at: 0,
      filter: "band",
      cutoff: 2600,
      toCutoff: 4200,
      q: 0.7,
      seed: 17,
      gain: 0.3,
      attack: 0.16,
      decay: 0.32,
    });
    return out;
  },
  "brush-tap"(_, __, rate) {
    const out = samples(0.24, rate);
    addNoise(out, rate, {
      at: 0,
      filter: "band",
      cutoff: 3400,
      toCutoff: 2100,
      q: 0.6,
      seed: 19,
      gain: 0.62,
      attack: 0.003,
      decay: 0.16,
    });
    addModes(out, rate, 0, [[190, 0.09, 0.16]]);
    return out;
  },
  // A boot on a deck.
  stomp(_, __, rate) {
    const out = samples(0.45, rate);
    addTone(out, rate, {
      at: 0,
      hz: 118,
      toHz: 54,
      glide: 0.06,
      gain: 0.8,
      attack: 0.002,
      decay: 0.32,
    });
    addModes(out, rate, 0, [
      [232, 0.08, 0.3],
      [410, 0.05, 0.18],
    ]);
    addNoise(out, rate, {
      at: 0,
      filter: "low",
      cutoff: 1100,
      seed: 29,
      gain: 0.28,
      attack: 0.001,
      decay: 0.04,
    });
    return out;
  },
  // A few pairs of hands, never quite together.
  clap(_, __, rate) {
    const out = samples(0.24, rate);
    [0, 0.009, 0.016, 0.027].forEach((at, i) => {
      addNoise(out, rate, {
        at,
        filter: "band",
        cutoff: 1250 + 190 * i,
        q: 1.3,
        seed: 43 + i,
        gain: 0.5,
        attack: 0.0008,
        decay: i === 3 ? 0.13 : 0.03,
      });
    });
    return out;
  },
  sleigh(_, __, rate) {
    const out = samples(0.4, rate);
    [3320, 4180, 4930, 5870, 6790, 8120].forEach((hz, i) => {
      addModes(out, rate, 0.004 * i, [[hz, 0.34 - 0.03 * i, 0.11]]);
      addModes(out, rate, 0.05 + 0.005 * i, [[hz * 1.013, 0.2, 0.05]]);
    });
    return out;
  },
  // A big, low drum.
  drum(hz, _, rate) {
    const out = samples(1.1, rate);
    addTone(out, rate, {
      at: 0,
      hz: hz * 1.9,
      toHz: hz,
      glide: 0.07,
      gain: 0.62,
      attack: 0.002,
      decay: 0.9,
    });
    // The skin over the shell's boom, which is what small speakers have of it.
    addModes(out, rate, 0, [
      [hz * 1.59, 0.4, 0.34],
      [hz * 2.14, 0.34, 0.32],
      [hz * 2.65, 0.28, 0.3],
      [hz * 3.6, 0.22, 0.26],
      [hz * 4.9, 0.16, 0.2],
      [hz * 6.8, 0.1, 0.14],
    ]);
    addNoise(out, rate, {
      at: 0,
      filter: "low",
      cutoff: 2200,
      toCutoff: 500,
      seed: 47,
      gain: 0.42,
      attack: 0.001,
      decay: 0.07,
    });
    return out;
  },
  // The hall's clock, dry and small.
  clock(_, __, rate) {
    const out = samples(0.08, rate);
    addModes(out, rate, 0, [
      [2450, 0.045, 0.3],
      [4100, 0.03, 0.22],
      [6700, 0.015, 0.12],
    ]);
    return out;
  },
};

/** Plays one note: `midi` for the pitched instruments, held for `seconds` where they can hold. */
export function playNote(
  instrument: Instrument,
  midi: number,
  seconds: number,
  rate: number,
): Samples {
  const out = PLAYERS[instrument](midiHz(midi), seconds, rate);
  softenEnds(out, rate);
  return out;
}

/** Whether an instrument's notes last as long as they are held. */
export function holds(instrument: Instrument): boolean {
  return (
    instrument === "concertina" ||
    instrument === "whistle" ||
    instrument === "pad" ||
    instrument === "horns"
  );
}
