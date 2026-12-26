import {
  addModes,
  addNoise,
  addRoom,
  addSaw,
  addTone,
  type Mode,
  peakOf,
  type Samples,
  type Sound,
  samples,
  scale,
  softenEnds,
} from "./dsp";

/**
 * The sound effects, each made in code from struck modes, tones and noise: there are no sample
 * files. A recipe adds its layers into an empty array, and `renderEffect` puts it in a small room,
 * fades its ends and sets its loudest sample to the recipe's `peak`. So how loud the effects are
 * against each other is the `peak` column of this file, and nothing else.
 *
 * - **Thunks.** A dart going into sisal: a low knock whose pitch falls fast (the body) and a short
 *   burst of noise (the bite). The narrow beds add their wire: the treble and the bull ring
 *   faintly. A miss knocks on wood, rings metal, cracks on brick or thumps into a curtain.
 * - **Big moments.** The bust is a horn sagging, the checkout a rising run of bells over a low
 *   thump, the 180 a brass chord in three steps, a beaten boss three pulls on the bar's bell.
 * - **The shop and the money.** Coins, a till, beer mats being shuffled, a dull no.
 * - **The oche.** The arm's swish, a breath in and out, the clock's last seconds, and each hazard
 *   as its own object: a ratchet, a squeezed cork, the mains, something sticky, tin numbers, the
 *   bar's bell.
 */

/** Effects are made at CD rate: their highs matter more than the music's. */
export const EFFECT_RATE = 44_100;

interface Recipe {
  readonly seconds: number;
  /** The loudest sample, from 0 to 1. */
  readonly peak: number;
  /** The level of the room around it. Dry when left out, and then the effect is mono. */
  readonly room?: number;
  /** Adds the layers. One that takes milliseconds yields after each, see `effectSteps`. */
  readonly build: ((out: Samples, rate: number) => void) | ((out: Samples, rate: number) => Steps);
}

/** Work that can stop after every `yield` and go on later. */
type Steps = Generator<void, void>;

/** A dart in sisal: the falling knock, the bite and what else the bed gives. */
function thunk(
  hz: number,
  bite: number,
  wire: readonly Mode[] = [],
): (out: Samples, rate: number) => void {
  return (out, rate) => {
    addTone(out, rate, {
      at: 0,
      hz: hz * 2.1,
      toHz: hz,
      glide: 0.03,
      gain: 0.8,
      attack: 0.0015,
      decay: 0.17,
    });
    // The board's body answers a little lower, through the cabinet.
    addModes(out, rate, 0.002, [
      [hz * 0.62, 0.22, 0.28],
      [hz * 2.76, 0.06, 0.16],
      [hz * 5.1, 0.03, 0.1],
    ]);
    addNoise(out, rate, {
      at: 0,
      filter: "band",
      cutoff: bite * 1.3,
      toCutoff: bite * 0.6,
      q: 0.9,
      seed: 11 + Math.round(bite),
      gain: 0.75,
      attack: 0.0008,
      decay: 0.055,
    });
    addModes(out, rate, 0.001, wire);
  };
}

/** A coin: a bright, uneven ring. */
function coin(out: Samples, rate: number, at: number, pitch: number, gain: number): void {
  addModes(
    out,
    rate,
    at,
    [
      [3140 * pitch, 0.32, 0.5],
      [5230 * pitch, 0.24, 0.42],
      [7480 * pitch, 0.16, 0.3],
      [9820 * pitch, 0.1, 0.16],
    ],
    gain,
  );
  addNoise(out, rate, {
    at,
    filter: "high",
    cutoff: 6000,
    seed: 71 + Math.round(at * 1000),
    gain: 0.2 * gain,
    attack: 0.0005,
    decay: 0.012,
  });
}

/** A bell with a hum, a strike note and its uneven upper partials. */
function bell(out: Samples, rate: number, at: number, hz: number, decay: number, gain = 1): void {
  addModes(
    out,
    rate,
    at,
    [
      [hz * 0.5, decay, 0.22],
      [hz, decay * 0.8, 0.5],
      [hz * 1.19, decay * 0.6, 0.2],
      [hz * 2.01, decay * 0.45, 0.28],
      [hz * 2.74, decay * 0.3, 0.18],
      [hz * 4.1, decay * 0.18, 0.12],
      [hz * 5.43, decay * 0.1, 0.08],
    ],
    gain,
  );
}

/** A brassy note: two saws a hair apart behind a filter that opens and closes. */
function* horn(
  out: Samples,
  rate: number,
  note: {
    readonly at: number;
    readonly hz: number;
    readonly toHz?: number;
    readonly hold: number;
    readonly decay: number;
    readonly gain: number;
    readonly bright: number;
  },
): Steps {
  for (const detune of [0.9972, 1.0028]) {
    addSaw(out, rate, {
      at: note.at,
      hz: note.hz * detune,
      ...(note.toHz === undefined ? {} : { toHz: note.toHz * detune }),
      filter: "low",
      cutoff: note.bright,
      toCutoff: note.bright * 0.35,
      q: 0.9,
      gain: note.gain / 2,
      attack: 0.018,
      hold: note.hold,
      decay: note.decay,
    });
    yield;
  }
}

export const EFFECTS = {
  throw: {
    seconds: 0.26,
    peak: 0.2,
    build(out, rate) {
      // The sleeve and the dart's flight: air, up and past.
      addNoise(out, rate, {
        at: 0,
        filter: "band",
        cutoff: 700,
        toCutoff: 3400,
        q: 1.6,
        seed: 3,
        gain: 1,
        attack: 0.07,
        decay: 0.18,
      });
    },
  },
  "thunk/single": { seconds: 0.4, peak: 0.62, room: 0.05, build: thunk(148, 1900) },
  "thunk/double": {
    seconds: 0.4,
    peak: 0.66,
    room: 0.05,
    build: thunk(164, 2400, [
      [1720, 0.12, 0.1],
      [2890, 0.08, 0.06],
    ]),
  },
  "thunk/treble": {
    seconds: 0.5,
    peak: 0.7,
    room: 0.06,
    build: thunk(188, 2800, [
      [2350, 0.26, 0.15],
      [3710, 0.18, 0.09],
      [5260, 0.1, 0.05],
    ]),
  },
  "thunk/outer-bull": {
    seconds: 0.45,
    peak: 0.66,
    room: 0.06,
    build: thunk(176, 2600, [[2050, 0.16, 0.09]]),
  },
  "thunk/bull": {
    seconds: 0.6,
    peak: 0.72,
    room: 0.07,
    build: thunk(208, 3300, [
      [3100, 0.34, 0.18],
      [4650, 0.24, 0.11],
      [6200, 0.14, 0.06],
    ]),
  },
  "thunk/miss-wood": {
    seconds: 0.45,
    peak: 0.58,
    room: 0.08,
    build(out, rate) {
      // A hollow knock, then the dart settling.
      const knock: readonly Mode[] = [
        [118, 0.2, 0.55],
        [236, 0.13, 0.5],
        [505, 0.075, 0.38],
        [890, 0.05, 0.24],
        [1460, 0.03, 0.14],
      ];
      addModes(out, rate, 0, knock);
      addModes(out, rate, 0.062, knock, 0.16);
      addNoise(out, rate, {
        at: 0,
        filter: "low",
        cutoff: 1500,
        toCutoff: 500,
        seed: 21,
        gain: 0.5,
        attack: 0.001,
        decay: 0.05,
      });
    },
  },
  "thunk/miss-metal": {
    seconds: 0.75,
    peak: 0.52,
    room: 0.07,
    build(out, rate) {
      addModes(out, rate, 0, [
        [174, 0.12, 0.55],
        [820, 0.4, 0.26],
        [1935, 0.5, 0.26],
        [3130, 0.36, 0.2],
        [4615, 0.24, 0.14],
        [6120, 0.14, 0.1],
      ]);
      addNoise(out, rate, {
        at: 0,
        filter: "band",
        cutoff: 3600,
        q: 0.8,
        seed: 23,
        gain: 0.5,
        attack: 0.0006,
        decay: 0.025,
      });
    },
  },
  "thunk/miss-stone": {
    seconds: 0.35,
    peak: 0.75,
    room: 0.08,
    build(out, rate) {
      // A steel point on brick: a hard, dry crack with nothing behind it, and a little grit.
      addModes(out, rate, 0, [
        [165, 0.09, 0.5],
        [310, 0.06, 0.45],
        [1240, 0.035, 0.42],
        [2870, 0.03, 0.4],
        [4730, 0.02, 0.28],
      ]);
      addNoise(out, rate, {
        at: 0,
        filter: "band",
        cutoff: 4200,
        toCutoff: 1800,
        q: 0.7,
        seed: 25,
        gain: 0.8,
        attack: 0.0006,
        decay: 0.06,
      });
      for (const [at, seed] of [
        [0.07, 26],
        [0.115, 27],
      ] as const) {
        addNoise(out, rate, {
          at,
          filter: "band",
          cutoff: 5200,
          q: 1.2,
          seed,
          gain: 0.12,
          attack: 0.001,
          decay: 0.025,
        });
      }
    },
  },
  "thunk/miss-cloth": {
    seconds: 0.4,
    peak: 0.4,
    build(out, rate) {
      // The curtain gives, and the stage wall behind it stops the dart: a soft, dull thump.
      addTone(out, rate, {
        at: 0.004,
        hz: 150,
        toHz: 84,
        glide: 0.05,
        gain: 0.7,
        attack: 0.006,
        decay: 0.2,
      });
      addNoise(out, rate, {
        at: 0,
        filter: "low",
        cutoff: 1100,
        toCutoff: 350,
        q: 0.7,
        seed: 28,
        gain: 0.9,
        attack: 0.005,
        decay: 0.13,
      });
    },
  },
  bust: {
    seconds: 1.5,
    peak: 0.52,
    room: 0.1,
    *build(out, rate) {
      yield* horn(out, rate, {
        at: 0,
        hz: 233,
        toHz: 220,
        hold: 0.12,
        decay: 0.16,
        gain: 0.8,
        bright: 1500,
      });
      yield* horn(out, rate, {
        at: 0.27,
        hz: 196,
        toHz: 104,
        hold: 0.34,
        decay: 0.5,
        gain: 1,
        bright: 1300,
      });
      addTone(out, rate, {
        at: 0.27,
        hz: 98,
        toHz: 52,
        gain: 0.35,
        attack: 0.02,
        hold: 0.3,
        decay: 0.5,
      });
    },
  },
  checkout: {
    seconds: 2.6,
    peak: 0.66,
    room: 0.14,
    *build(out, rate) {
      addTone(out, rate, {
        at: 0,
        hz: 130,
        toHz: 62,
        glide: 0.09,
        gain: 0.7,
        attack: 0.002,
        decay: 0.45,
      });
      // Up a sixth chord, C E G A, to the C above it.
      [523.3, 659.3, 784, 880, 1046.5].forEach((hz, i, all) => {
        const last = i === all.length - 1;
        bell(out, rate, 0.05 + i * 0.075, hz, last ? 2.2 : 0.9, last ? 0.62 : 0.42);
      });
      for (const hz of [261.6, 329.6, 392]) {
        yield* horn(out, rate, { at: 0.35, hz, hold: 0.4, decay: 0.8, gain: 0.26, bright: 2200 });
      }
      addNoise(out, rate, {
        at: 0.35,
        filter: "high",
        cutoff: 7500,
        seed: 31,
        gain: 0.09,
        attack: 0.02,
        decay: 1,
      });
    },
  },
  maximum: {
    seconds: 2.3,
    peak: 0.68,
    room: 0.13,
    *build(out, rate) {
      function* chord(at: number, notes: readonly number[], hold: number, decay: number): Steps {
        for (const hz of notes) {
          yield* horn(out, rate, { at, hz, hold, decay, gain: 0.4, bright: 3400 });
        }
      }
      // F, B flat, C, the last one held: short, short, long.
      yield* chord(0, [174.6, 220, 261.6, 349.2], 0.07, 0.1);
      yield* chord(0.17, [174.6, 233.1, 293.7, 349.2], 0.07, 0.1);
      yield* chord(0.34, [196, 261.6, 329.6, 392, 523.3], 0.62, 0.8);
      for (const at of [0, 0.17, 0.34]) {
        addTone(out, rate, {
          at,
          hz: 150,
          toHz: 65,
          glide: 0.07,
          gain: 0.8,
          attack: 0.002,
          decay: 0.32,
        });
      }
      addNoise(out, rate, {
        at: 0.34,
        filter: "high",
        cutoff: 5200,
        seed: 37,
        gain: 0.16,
        attack: 0.002,
        decay: 1.4,
      });
    },
  },
  "boss-beaten": {
    seconds: 2.8,
    peak: 0.68,
    room: 0.16,
    *build(out, rate) {
      // Three pulls on the bell over the bar, and the brass under the last one: G, then C.
      for (const [at, gain] of [
        [0, 0.6],
        [0.26, 0.7],
        [0.52, 1],
      ] as const) {
        bell(out, rate, at, 698.5, at === 0.52 ? 2.1 : 0.7, gain);
        addTone(out, rate, {
          at,
          hz: 120,
          toHz: 58,
          glide: 0.08,
          gain: 0.6 * gain,
          attack: 0.002,
          decay: 0.35,
        });
      }
      for (const hz of [196, 246.9, 293.7]) {
        yield* horn(out, rate, { at: 0.26, hz, hold: 0.14, decay: 0.12, gain: 0.36, bright: 2600 });
      }
      for (const hz of [130.8, 261.6, 329.6, 392, 523.3]) {
        yield* horn(out, rate, { at: 0.52, hz, hold: 0.75, decay: 0.95, gain: 0.4, bright: 3200 });
      }
    },
  },
  gold: {
    seconds: 0.5,
    peak: 0.2,
    build(out, rate) {
      coin(out, rate, 0, 1, 0.8);
      coin(out, rate, 0.07, 1.12, 1);
    },
  },
  unlock: {
    seconds: 1.5,
    peak: 0.34,
    room: 0.08,
    build(out, rate) {
      // A key turns in the trophy cabinet, and three small bells go up.
      addModes(out, rate, 0, [
        [1450, 0.03, 0.5],
        [2600, 0.02, 0.35],
      ]);
      bell(out, rate, 0.08, 784, 0.7, 0.6);
      bell(out, rate, 0.2, 988, 0.7, 0.6);
      bell(out, rate, 0.32, 1319, 1, 0.8);
    },
  },
  buy: {
    seconds: 1.1,
    peak: 0.42,
    room: 0.05,
    build(out, rate) {
      // The till: its lever, its bell, the drawer.
      addModes(out, rate, 0, [
        [310, 0.07, 0.7],
        [760, 0.05, 0.5],
        [1900, 0.03, 0.4],
      ]);
      bell(out, rate, 0.07, 1760, 0.95, 0.75);
      addNoise(out, rate, {
        at: 0.13,
        filter: "band",
        cutoff: 900,
        toCutoff: 1800,
        seed: 41,
        gain: 0.25,
        attack: 0.05,
        decay: 0.12,
      });
      addModes(out, rate, 0.27, [
        [150, 0.12, 0.7],
        [420, 0.06, 0.4],
      ]);
    },
  },
  sell: {
    seconds: 0.85,
    peak: 0.36,
    room: 0.05,
    build(out, rate) {
      // Coins counted onto the bar, one after another.
      [1.18, 1.06, 0.94, 0.84].forEach((pitch, i) => {
        const at = i * 0.085;
        coin(out, rate, at, pitch, 0.9 - i * 0.08);
        addModes(out, rate, at, [[260 - i * 14, 0.06, 0.35]]);
      });
    },
  },
  reroll: {
    seconds: 0.75,
    peak: 0.36,
    build(out, rate) {
      // Beer mats riffled, then squared up on the counter.
      for (let i = 0; i < 9; i++) {
        addNoise(out, rate, {
          at: 0.012 + i * 0.038 + (i % 3) * 0.004,
          filter: "band",
          cutoff: 1900 + 170 * i,
          q: 1.4,
          seed: 51 + i,
          gain: 0.4 + 0.045 * i,
          attack: 0.001,
          decay: 0.045,
        });
      }
      for (const at of [0.42, 0.53]) {
        addModes(out, rate, at, [
          [190, 0.09, 0.9],
          [470, 0.05, 0.5],
          [1150, 0.025, 0.3],
        ]);
      }
    },
  },
  "no-money": {
    seconds: 0.45,
    // Well under the shop's other sounds: it is heard again with every press that can't be answered.
    peak: 0.13,
    build(out, rate) {
      // An empty box, knocked twice, lower the second time.
      [174, 138].forEach((hz, i) => {
        addTone(out, rate, {
          at: i * 0.14,
          hz,
          toHz: hz * 0.92,
          harmonics: [1, 0, 0.32, 0, 0.12],
          gain: 0.8,
          attack: 0.004,
          hold: 0.04,
          decay: 0.13,
        });
      });
    },
  },
  hover: {
    seconds: 0.06,
    peak: 0.07,
    build(out, rate) {
      addModes(out, rate, 0, [
        [1250, 0.028, 0.8],
        [2600, 0.016, 0.3],
      ]);
    },
  },
  press: {
    seconds: 0.16,
    peak: 0.28,
    build(out, rate) {
      // A brass switch: down, then the click back.
      addModes(out, rate, 0, [
        [320, 0.05, 0.8],
        [1480, 0.025, 0.5],
        [3300, 0.014, 0.35],
      ]);
      addModes(
        out,
        rate,
        0.055,
        [
          [540, 0.03, 0.8],
          [2100, 0.018, 0.6],
        ],
        0.4,
      );
    },
  },
  tick: {
    seconds: 0.12,
    peak: 0.55,
    build(out, rate) {
      // A wall clock.
      addModes(out, rate, 0, [
        [1080, 0.05, 0.7],
        [2330, 0.035, 0.6],
        [4150, 0.018, 0.4],
      ]);
      addNoise(out, rate, {
        at: 0,
        filter: "band",
        cutoff: 3000,
        seed: 61,
        gain: 0.35,
        attack: 0.0005,
        decay: 0.012,
      });
    },
  },
  "time-up": {
    seconds: 0.8,
    peak: 0.42,
    build(out, rate) {
      // The clock's buzzer, muffled by its case.
      for (const [at, hold] of [
        [0, 0.1],
        [0.2, 0.26],
      ] as const) {
        for (const hz of [146.8, 155.6]) {
          addSaw(out, rate, {
            at,
            hz,
            filter: "low",
            cutoff: 1300,
            toCutoff: 800,
            q: 1.2,
            gain: 0.5,
            attack: 0.006,
            hold,
            decay: 0.09,
          });
        }
      }
    },
  },
  "breathe-in": {
    seconds: 0.62,
    peak: 0.17,
    build: (out, rate) => breath(out, rate, 0.42, 0.16, 1, 81),
  },
  "breathe-out": {
    seconds: 0.85,
    peak: 0.15,
    build: (out, rate) => breath(out, rate, 0.12, 0.68, -1, 83),
  },
  "power-dip": {
    seconds: 0.75,
    peak: 0.1,
    build(out, rate) {
      // The lamp sags: its hum drops and comes back, and the filament ticks.
      addTone(out, rate, {
        at: 0,
        hz: 100,
        toHz: 82,
        harmonics: [0.5, 1, 0.3, 0.55, 0.1, 0.3],
        gain: 0.5,
        attack: 0.12,
        hold: 0.15,
        decay: 0.42,
      });
      addModes(
        out,
        rate,
        0.02,
        [
          [4300, 0.05, 0.6],
          [6900, 0.03, 0.4],
        ],
        0.5,
      );
    },
  },
  "cuckoo-door": {
    seconds: 0.22,
    peak: 0.1,
    room: 0.1,
    build(out, rate) {
      // The clock's little door springs open: a catch, and thin wood knocking against the case.
      addModes(out, rate, 0, [
        [1250, 0.02, 0.45],
        [2100, 0.012, 0.25],
      ]);
      addModes(out, rate, 0.07, [
        [480, 0.05, 0.6],
        [910, 0.03, 0.35],
      ]);
    },
  },
  cuckoo: {
    seconds: 0.62,
    peak: 0.11,
    room: 0.1,
    build(out, rate) {
      // The clock's bird on every round: the same falling third as when the hazard builds up, short and far off.
      for (const [at, hz] of [
        [0, 740],
        [0.24, 587],
      ] as const) {
        addTone(out, rate, {
          at,
          hz,
          harmonics: [1, 0.1, 0.03],
          gain: 0.7,
          attack: 0.02,
          hold: 0.07,
          decay: 0.15,
        });
        addNoise(out, rate, {
          at,
          filter: "band",
          cutoff: hz * 2,
          q: 2,
          seed: 191,
          gain: 0.1,
          attack: 0.015,
          decay: 0.1,
        });
      }
    },
  },
  "hazard/spinning-board": {
    seconds: 1.3,
    peak: 0.4,
    room: 0.07,
    build(out, rate) {
      // A loose hanger: a ratchet that gets going, and the wood creaking with it.
      let at = 0;
      for (let i = 0; i < 12; i++) {
        addModes(
          out,
          rate,
          at,
          [
            [640 + 18 * i, 0.04, 0.8],
            [1710 + 40 * i, 0.03, 0.5],
            [3350, 0.015, 0.3],
          ],
          0.5 + 0.04 * i,
        );
        at += 0.15 * 0.87 ** i;
      }
      addSaw(out, rate, {
        at: 0.05,
        hz: 74,
        toHz: 118,
        filter: "band",
        cutoff: 620,
        toCutoff: 1150,
        q: 5,
        gain: 0.6,
        attack: 0.3,
        hold: 0.3,
        decay: 0.5,
      });
    },
  },
  "hazard/shrinking-bull": {
    seconds: 0.85,
    peak: 0.34,
    room: 0.05,
    build(out, rate) {
      // A cork squeezed: three squeaks, each smaller, and a pop.
      [0, 0.17, 0.32].forEach((at, i) => {
        addTone(out, rate, {
          at,
          hz: 540 + 260 * i,
          toHz: 860 + 420 * i,
          vibrato: { hz: 38, depth: 0.05 },
          harmonics: [1, 0.35, 0.18],
          gain: 0.55 - 0.1 * i,
          attack: 0.02,
          hold: 0.05,
          decay: 0.07,
        });
      });
      addTone(out, rate, {
        at: 0.47,
        hz: 320,
        toHz: 920,
        glide: 0.035,
        gain: 0.9,
        attack: 0.002,
        decay: 0.07,
      });
    },
  },
  "hazard/power-cut": {
    seconds: 1.4,
    peak: 0.4,
    room: 0.06,
    build(out, rate) {
      // The mains: a crackle, a heavy switch, and the hum running down.
      [0, 0.05, 0.11, 0.13, 0.2].forEach((at, i) => {
        addNoise(out, rate, {
          at,
          filter: "high",
          cutoff: 3200,
          seed: 91 + i,
          gain: 0.6 - 0.07 * i,
          attack: 0.0005,
          decay: 0.022,
        });
      });
      addModes(out, rate, 0.27, [
        [95, 0.24, 1],
        [270, 0.12, 0.6],
        [830, 0.05, 0.35],
      ]);
      addTone(out, rate, {
        at: 0.27,
        hz: 200,
        toHz: 46,
        glide: 0.95,
        harmonics: [1, 0.2, 0.5, 0.1, 0.32, 0.08, 0.2],
        gain: 0.45,
        attack: 0.01,
        hold: 0.3,
        decay: 0.65,
      });
    },
  },
  "hazard/sticky-floor": {
    seconds: 0.85,
    peak: 0.36,
    build(out, rate) {
      // A shoe peeled off spilt cider.
      addNoise(out, rate, {
        at: 0,
        filter: "band",
        cutoff: 330,
        toCutoff: 1500,
        q: 5,
        seed: 101,
        gain: 1,
        attack: 0.13,
        hold: 0.05,
        decay: 0.2,
      });
      [0.24, 0.31, 0.36, 0.43].forEach((at, i) => {
        addTone(out, rate, {
          at,
          hz: 230 + 70 * i,
          toHz: 620 + 90 * i,
          glide: 0.045,
          gain: 0.5 - 0.08 * i,
          attack: 0.004,
          decay: 0.05,
        });
      });
      addModes(out, rate, 0.55, [
        [105, 0.13, 0.7],
        [260, 0.06, 0.35],
      ]);
    },
  },
  "hazard/shuffled-numbers": {
    seconds: 1.15,
    peak: 0.36,
    room: 0.05,
    build(out, rate) {
      // Tin numbers taken down and hung up again.
      [0, 0.11, 0.17, 0.3, 0.39, 0.52, 0.66].forEach((at, i) => {
        const pitch = [1, 1.27, 0.86, 1.11, 0.94, 1.38, 0.78][i] ?? 1;
        addModes(
          out,
          rate,
          at,
          [
            [930 * pitch, 0.2, 0.5],
            [2210 * pitch, 0.24, 0.5],
            [3480 * pitch, 0.15, 0.32],
            [5150 * pitch, 0.08, 0.2],
          ],
          0.75,
        );
      });
    },
  },
  "hazard/last-call": {
    seconds: 2.2,
    peak: 0.4,
    room: 0.1,
    build(out, rate) {
      // The brass bell over the bar, twice.
      bell(out, rate, 0, 932, 1.5, 0.85);
      bell(out, rate, 0.36, 932, 1.8, 1);
    },
  },
  "hazard/jukebox": {
    seconds: 1.7,
    peak: 0.36,
    room: 0.05,
    build(out, rate) {
      // A coin drops, the needle crackles, and a record starts up to its speed.
      coin(out, rate, 0, 0.8, 0.5);
      for (const [i, at] of [0.3, 0.36, 0.45, 0.49, 0.58].entries()) {
        addNoise(out, rate, {
          at,
          filter: "high",
          cutoff: 2600,
          seed: 111 + i,
          gain: 0.22,
          attack: 0.0005,
          decay: 0.012,
        });
      }
      for (const [at, hz, toHz] of [
        [0.55, 150, 220],
        [0.85, 262, 277],
        [1.1, 330, 330],
      ] as const) {
        addTone(out, rate, {
          at,
          hz,
          toHz,
          glide: 0.2,
          vibrato: { hz: 6, depth: 0.012 },
          harmonics: [1, 0.4, 0.25, 0.1],
          gain: 0.5,
          attack: 0.02,
          hold: 0.08,
          decay: 0.3,
        });
      }
    },
  },
  "hazard/smoke-bank": {
    seconds: 1.7,
    peak: 0.34,
    room: 0.04,
    build(out, rate) {
      // A match struck, catching, and a long breath out.
      addNoise(out, rate, {
        at: 0,
        filter: "band",
        cutoff: 2400,
        toCutoff: 5200,
        q: 1.1,
        seed: 121,
        gain: 0.8,
        attack: 0.03,
        decay: 0.16,
      });
      addNoise(out, rate, {
        at: 0.16,
        filter: "band",
        cutoff: 1500,
        toCutoff: 600,
        q: 0.8,
        seed: 122,
        gain: 0.5,
        attack: 0.04,
        decay: 0.3,
      });
      addNoise(out, rate, {
        at: 0.62,
        filter: "band",
        cutoff: 1250,
        toCutoff: 520,
        q: 1.5,
        seed: 123,
        gain: 0.7,
        attack: 0.22,
        hold: 0.1,
        decay: 0.6,
      });
    },
  },
  "hazard/heavy-swell": {
    seconds: 2.4,
    peak: 0.42,
    room: 0.06,
    build(out, rate) {
      // A big wave against the wall, and the timbers groaning after it.
      addNoise(out, rate, {
        at: 0,
        filter: "low",
        cutoff: 260,
        toCutoff: 1100,
        q: 0.8,
        seed: 131,
        gain: 1,
        attack: 0.45,
        hold: 0.1,
        decay: 1.1,
      });
      addModes(out, rate, 0.5, [
        [62, 0.5, 0.9],
        [124, 0.28, 0.4],
      ]);
      addSaw(out, rate, {
        at: 0.75,
        hz: 66,
        toHz: 92,
        filter: "band",
        cutoff: 480,
        toCutoff: 760,
        q: 6,
        gain: 0.7,
        attack: 0.25,
        hold: 0.25,
        decay: 0.55,
      });
    },
  },
  "hazard/iced-rings": {
    seconds: 1.5,
    peak: 0.36,
    room: 0.1,
    build(out, rate) {
      // Ice running over wire: a string of hard ticks, each higher, and one long crack.
      [0, 0.09, 0.16, 0.21, 0.25, 0.28].forEach((at, i) => {
        addModes(
          out,
          rate,
          at,
          [
            [2100 + 420 * i, 0.12, 0.4],
            [4700 + 610 * i, 0.07, 0.25],
          ],
          0.55,
        );
      });
      addNoise(out, rate, {
        at: 0.42,
        filter: "band",
        cutoff: 5200,
        toCutoff: 1500,
        q: 1.4,
        seed: 141,
        gain: 0.8,
        attack: 0.001,
        decay: 0.22,
      });
      addTone(out, rate, {
        at: 0.42,
        hz: 1900,
        toHz: 380,
        glide: 0.3,
        gain: 0.4,
        attack: 0.002,
        decay: 0.4,
      });
    },
  },
  "hazard/thin-air": {
    seconds: 2,
    peak: 0.34,
    room: 0.08,
    build(out, rate) {
      // Wind over a ridge, whistling up and falling away.
      addNoise(out, rate, {
        at: 0,
        filter: "band",
        cutoff: 620,
        toCutoff: 1700,
        q: 7,
        seed: 151,
        gain: 1,
        attack: 0.5,
        hold: 0.15,
        decay: 0.9,
      });
      addTone(out, rate, {
        at: 0.35,
        hz: 760,
        toHz: 1080,
        glide: 0.6,
        vibrato: { hz: 5, depth: 0.03 },
        gain: 0.12,
        attack: 0.3,
        hold: 0.1,
        decay: 0.7,
      });
    },
  },
  "hazard/spotlight": {
    seconds: 1.4,
    peak: 0.4,
    room: 0.12,
    build(out, rate) {
      // The big switch of a stage lamp, and its hum coming up in the empty hall.
      addModes(out, rate, 0, [
        [140, 0.22, 1],
        [410, 0.1, 0.6],
        [1320, 0.05, 0.4],
      ]);
      addNoise(out, rate, {
        at: 0,
        filter: "band",
        cutoff: 2600,
        q: 0.8,
        seed: 161,
        gain: 0.6,
        attack: 0.0006,
        decay: 0.03,
      });
      addTone(out, rate, {
        at: 0.08,
        hz: 96,
        toHz: 100,
        harmonics: [1, 0.5, 0.3, 0.2, 0.12],
        gain: 0.35,
        attack: 0.3,
        hold: 0.2,
        decay: 0.7,
      });
    },
  },
  "hazard/one-nail": {
    seconds: 1.3,
    peak: 0.38,
    room: 0.05,
    build(out, rate) {
      // A nail giving in the plaster, and the board knocking against the wall as it settles.
      addSaw(out, rate, {
        at: 0,
        hz: 118,
        toHz: 176,
        filter: "band",
        cutoff: 900,
        toCutoff: 1700,
        q: 7,
        gain: 0.6,
        attack: 0.05,
        hold: 0.08,
        decay: 0.18,
      });
      [0.36, 0.62, 0.8].forEach((at, i) => {
        addModes(
          out,
          rate,
          at,
          [
            [150, 0.16, 0.7],
            [390, 0.08, 0.35],
            [820, 0.04, 0.2],
          ],
          0.9 - 0.27 * i,
        );
      });
    },
  },
  "hazard/pub-sign": {
    seconds: 1.9,
    peak: 0.36,
    room: 0.06,
    build(out, rate) {
      // A rusty hinge, there and back, and the chain it hangs on.
      for (const [at, hz, toHz] of [
        [0, 520, 760],
        [0.72, 700, 480],
      ] as const) {
        addSaw(out, rate, {
          at,
          hz,
          toHz,
          filter: "band",
          cutoff: 1900,
          toCutoff: 2500,
          q: 8,
          gain: 0.55,
          attack: 0.12,
          hold: 0.16,
          decay: 0.22,
        });
      }
      for (const at of [0.5, 0.57, 1.24, 1.33]) {
        addModes(
          out,
          rate,
          at,
          [
            [2350, 0.1, 0.4],
            [4120, 0.08, 0.3],
          ],
          0.5,
        );
      }
    },
  },
  "hazard/high-tide": {
    seconds: 2.4,
    peak: 0.4,
    room: 0.05,
    build(out, rate) {
      // Water running up over the boards, with a few drops behind it.
      addNoise(out, rate, {
        at: 0,
        filter: "band",
        cutoff: 420,
        toCutoff: 1500,
        q: 0.8,
        seed: 171,
        gain: 1,
        attack: 0.7,
        hold: 0.1,
        decay: 1,
      });
      [0.95, 1.2, 1.32, 1.62].forEach((at, i) => {
        const hz = [610, 820, 540, 700][i] ?? 600;
        addTone(out, rate, {
          at,
          hz,
          toHz: hz * 1.7,
          glide: 0.05,
          gain: 0.35,
          attack: 0.004,
          decay: 0.08,
        });
      });
    },
  },
  "hazard/cuckoo-clock": {
    seconds: 1.6,
    peak: 0.36,
    room: 0.1,
    build(out, rate) {
      // The little door, and the two notes everybody knows a falling third apart.
      addModes(out, rate, 0, [
        [480, 0.04, 0.5],
        [1250, 0.03, 0.3],
      ]);
      for (const [at, hz] of [
        [0.16, 740],
        [0.52, 587],
      ] as const) {
        addTone(out, rate, {
          at,
          hz,
          harmonics: [1, 0.12, 0.05],
          gain: 0.7,
          attack: 0.025,
          hold: 0.12,
          decay: 0.22,
        });
        addNoise(out, rate, {
          at,
          filter: "band",
          cutoff: hz * 2,
          q: 2,
          seed: 181,
          gain: 0.12,
          attack: 0.02,
          decay: 0.16,
        });
      }
    },
  },
  "hazard/boom-mic": {
    seconds: 1.5,
    peak: 0.34,
    room: 0.05,
    build(out, rate) {
      // Somebody taps the microphone twice, and it answers with a hum.
      for (const at of [0, 0.24]) {
        addModes(
          out,
          rate,
          at,
          [
            [92, 0.12, 0.9],
            [310, 0.05, 0.4],
          ],
          1,
        );
      }
      addTone(out, rate, {
        at: 0.5,
        hz: 980,
        toHz: 1240,
        glide: 0.5,
        harmonics: [1, 0.08],
        gain: 0.22,
        attack: 0.3,
        hold: 0.05,
        decay: 0.3,
      });
    },
  },
  "hazard/other": {
    seconds: 1.4,
    peak: 0.38,
    room: 0.1,
    build(out, rate) {
      // For a hazard without its own sound yet: a low, uneasy knell.
      bell(out, rate, 0.06, 196, 1.3, 1);
      addTone(out, rate, { at: 0, hz: 88, toHz: 70, gain: 0.5, attack: 0.05, decay: 1 });
    },
  },
} as const satisfies Record<string, Recipe>;

/** A breath through the teeth: noise through two formants that open or close. */
function breath(
  out: Samples,
  rate: number,
  attack: number,
  decay: number,
  way: 1 | -1,
  seed: number,
): void {
  const [from, to] = way === 1 ? [0.75, 1.35] : [1.2, 0.6];
  for (const [hz, q, gain] of [
    [900, 1.6, 1],
    [2300, 1.8, 0.7],
    [5200, 1, 0.22],
  ] as const) {
    addNoise(out, rate, {
      at: 0,
      filter: "band",
      cutoff: hz * from,
      toCutoff: hz * to,
      q,
      seed,
      gain,
      attack,
      decay,
    });
  }
}

export type EffectId = keyof typeof EFFECTS;

export const EFFECT_IDS = Object.keys(EFFECTS) as readonly EffectId[];

/** Makes one effect. */
export function renderEffect(id: EffectId, rate: number = EFFECT_RATE): Sound {
  const steps = effectSteps(id, rate);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * Makes one effect a few milliseconds at a time, for a page that has to make them between its
 * frames (`maker.ts`).
 */
export function* effectSteps(id: EffectId, rate: number = EFFECT_RATE): Generator<void, Sound> {
  const recipe: Recipe = EFFECTS[id];
  const left = samples(recipe.seconds, rate);
  const steps = recipe.build(left, rate);
  if (steps) yield* steps;
  yield;
  const channels = [left];
  if (recipe.room !== undefined) {
    const right = left.slice();
    addRoom(left, right, rate, { seconds: 0.55, bright: 3800, wet: recipe.room });
    channels.push(right);
  }
  for (const channel of channels) softenEnds(channel, rate, 0.02);
  const peak = peakOf(channels);
  if (peak > 0) scale(channels, recipe.peak / peak);
  return { rate, channels };
}
