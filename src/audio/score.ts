import { createRng, type Rng } from "../core/rng";
import type { VenueId } from "../render/venue";
import type { Instrument } from "./instruments";

/**
 * The music as written: one tune per venue, our own, in phrases of melody and chords, and an
 * arranger that plays them.
 *
 * **The loop.** A tune is a form of parts, each one phrase long, that comes round after three to
 * four minutes. The phrases are fixed, so a venue has a tune the player learns. How they are
 * played isn't: the comping, the bass, the drums, the ornaments, the timing and, from the second
 * time round, which phrases leave the lead out are drawn for each part from a stream of its own
 * (`createRng("music/…")`). So no two times round are the same, and part `n` of a venue is always
 * the same notes. The game's random stream is never touched.
 *
 * **Two layers.** Every note is in the `base` (the bass, the chords) or in the `full` layer (the
 * tune, the drums). The shop and the menus play the base alone.
 *
 * **Notation.** Bars are split by `|`. A chord bar holds one or two chords that share it. A melody
 * bar holds `note:beats` steps, with `r` for a rest, and always adds up to the bar.
 */

export type Layer = "base" | "full";

/** One note of a part, ready to play. */
export interface Note {
  readonly instrument: Instrument;
  readonly layer: Layer;
  /** Seconds from the start of the part. */
  readonly at: number;
  /** How long it is held, in seconds. */
  readonly seconds: number;
  readonly midi: number;
  readonly gain: number;
  /** From -1, left, to 1, right. */
  readonly pan: number;
}

interface Phrase {
  readonly chords: string;
  readonly melody?: string;
}

export interface Tune {
  /** Beats a minute. The Harbour Bar counts eighths, six to the bar. */
  readonly bpm: number;
  readonly beatsPerBar: number;
  /** Bars in every phrase. */
  readonly bars: number;
  readonly phrases: Readonly<Record<string, Phrase>>;
  /** The phrases in the order they are played, one per part. Then it starts again. */
  readonly form: readonly string[];
  /** The room it is played in: how long it rings and how much of it is heard. */
  readonly room: { readonly seconds: number; readonly bright: number; readonly wet: number };
  /** Brings every tune to the same loudness. */
  readonly gain: number;
  /** Where an eighth between two beats falls: 0.5 is straight, more swings. */
  readonly swing: number;
  readonly arrange: (part: Part) => void;
}

/** A chord on its stretch of the part. */
export interface Chord {
  readonly at: number;
  readonly beats: number;
  /** The root as a pitch class: 0 is C. */
  readonly root: number;
  /** Semitones over the root. */
  readonly tones: readonly number[];
}

/** A step of a melody. */
export interface Step {
  readonly at: number;
  readonly beats: number;
  readonly midi: number;
}

/** A part being arranged. Beats count from the start of the part. */
interface Part {
  readonly name: string;
  /** How many times the form has come round before. */
  readonly round: number;
  readonly bars: number;
  readonly beatsPerBar: number;
  readonly chords: readonly Chord[];
  /** The tune, or empty when this part leaves it out. */
  readonly melody: readonly Step[];
  readonly rng: Rng;
  chordAt(beat: number): Chord;
  /**
   * Adds a note at beat `at`, which the tune's swing may move. `nudge` then moves it off that beat
   * by a few hundredths, as a player does who rolls a chord or slips in a note just before another:
   * the notes of a chord share one `at`, so the swing moves them together.
   */
  add(
    instrument: Instrument,
    layer: Layer,
    at: number,
    beats: number,
    midi: number,
    gain: number,
    pan?: number,
    nudge?: number,
  ): void;
}

const PITCH: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const QUALITIES: Readonly<Record<string, readonly number[]>> = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  "6": [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  "7": [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
  dim7: [0, 3, 6, 9],
};

function pitchClass(letter: string, sign: string): number {
  const base = PITCH[letter] ?? 0;
  return (base + (sign === "#" ? 1 : sign === "b" ? 11 : 0)) % 12;
}

/** Reads a phrase's chords. Throws a `RangeError` for one it doesn't know. */
export function readChords(text: string, beatsPerBar: number): Chord[] {
  return text.split("|").flatMap((bar, b) => {
    const names = bar.trim().split(/\s+/);
    const beats = beatsPerBar / names.length;
    return names.map((name, i) => {
      const m = /^([A-G])([#b]?)(.*)$/.exec(name);
      const tones = QUALITIES[m?.[3] ?? "?"];
      if (m === null || tones === undefined) throw new RangeError(`unknown chord "${name}"`);
      return {
        at: b * beatsPerBar + i * beats,
        beats,
        root: pitchClass(m[1] ?? "", m[2] ?? ""),
        tones,
      };
    });
  });
}

/** Reads a phrase's melody. Throws a `RangeError` for a step it can't read or a bar that's off. */
export function readMelody(text: string, beatsPerBar: number): Step[] {
  const steps: Step[] = [];
  text.split("|").forEach((bar, b) => {
    let at = b * beatsPerBar;
    for (const token of bar.trim().split(/\s+/)) {
      const m = /^(?:([A-G])([#b]?)(\d)|r):([\d.]+)$/.exec(token);
      if (m === null) throw new RangeError(`can't read the step "${token}"`);
      const beats = Number(m[4]);
      if (m[1] !== undefined) {
        const midi = 12 * (Number(m[3]) + 1) + pitchClass(m[1], m[2] ?? "");
        steps.push({ at, beats, midi });
      }
      at += beats;
    }
    if (Math.abs(at - (b + 1) * beatsPerBar) > 1e-9) {
      throw new RangeError(`bar ${b + 1} of "${text}" is off by ${at - (b + 1) * beatsPerBar}`);
    }
  });
  return steps;
}

/** The note of pitch class `pc` in the octave that starts at `low`. */
function within(pc: number, low: number): number {
  return low + ((((pc - low) % 12) + 12) % 12);
}

/** A chord's notes packed into the octave over `low`, so chords move as little as they can. */
function voicing(chord: Chord, low: number): number[] {
  return chord.tones.map((t) => within(chord.root + t, low)).sort((a, b) => a - b);
}

function fifthOf(chord: Chord): number {
  return chord.root + (chord.tones[2] ?? 7);
}

function pick<T>(rng: Rng, items: readonly [T, ...T[]]): T {
  return items[rng.int(0, items.length - 1)] ?? items[0];
}

/** The Back Room: a slow, swung piano after hours, with an upright bass and brushes. */
function backRoom(part: Part): void {
  const { rng, chords, bars } = part;
  chords.forEach((chord, i) => {
    const root = within(chord.root, 28);
    part.add("upright", "base", chord.at, 1.6, root, 0.5);
    const next = chords[i + 1];
    if (chord.beats >= 4) {
      part.add("upright", "base", chord.at + 2, 1.4, within(fifthOf(chord), 28), 0.4);
    }
    if (next !== undefined && rng.next() < 0.4) {
      // Step into the next root from a semitone away.
      const to = within(next.root, 28) + (rng.next() < 0.5 ? -1 : 1);
      part.add(
        "upright",
        "base",
        chord.at + chord.beats - (rng.next() < 0.5 ? 1 : 0.5),
        0.6,
        to,
        0.3,
      );
    }
  });
  const comping: readonly [readonly number[], ...(readonly number[])[]] = [
    [1, 3],
    [0, 2.5],
    [1, 2.5],
    [0.5, 3],
    [0, 1.5, 3],
  ];
  for (let bar = 0; bar < bars; bar++) {
    for (const beat of pick(rng, comping)) {
      const at = bar * 4 + beat;
      const gain = 0.13 + 0.05 * rng.next();
      voicing(part.chordAt(at), 52).forEach((midi, n) => {
        part.add("piano", "base", at, 1, midi, gain, -0.25, n * 0.012);
      });
    }
    for (let beat = 0; beat < 4; beat++) {
      part.add("brush", "full", bar * 4 + beat, 1, 0, 0.17, 0.3);
      if (beat % 2 === 1) part.add("brush-tap", "full", bar * 4 + beat, 1, 0, 0.13, 0.35);
    }
    if (rng.next() < 0.3) part.add("brush-tap", "full", bar * 4 + 3.5, 1, 0, 0.08, 0.35);
  }
  // The middle strain goes to the vibes.
  const lead: Instrument = part.name.startsWith("C") ? "vibes" : "piano";
  for (const step of part.melody) {
    if (part.round > 0 && rng.next() < 0.08) continue;
    const gain = (lead === "vibes" ? 0.3 : 0.52) + 0.08 * rng.next();
    if (lead === "piano" && step.at > 0 && step.beats >= 1 && rng.next() < 0.18) {
      // A crushed note just before.
      part.add("piano", "full", step.at, 0.1, step.midi - 1, gain * 0.45, 0.12, -0.09);
    }
    part.add(lead, "full", step.at, step.beats, step.midi, gain, 0.12);
    if (step.beats >= 1.5 && rng.next() < 0.3) {
      const under = voicing(part.chordAt(step.at), step.midi - 12).filter(
        (m) => step.midi - m >= 3,
      );
      const third = under.at(-1);
      if (third !== undefined)
        part.add(lead, "full", step.at, step.beats, third, gain * 0.55, 0.12);
    }
  }
}

/** The Harbour Bar: a rolling six-eight on concertina, whistle and guitar, with boots and hands. */
function harbourBar(part: Part): void {
  const { rng, bars, name } = part;
  const lift = name.startsWith("B") || name.startsWith("C");
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 6;
    const chord = part.chordAt(at);
    const low = within(chord.root, 40);
    part.add("upright", "base", at, 2.5, within(chord.root, 28), 0.42);
    if (rng.next() < 0.7) part.add("upright", "base", at + 3, 2, within(fifthOf(chord), 28), 0.3);
    part.add("guitar", "base", at, 2, low, 0.34, -0.3);
    part.add("guitar", "base", at + 3, 2, within(fifthOf(chord), 40), 0.28, -0.3);
    const strums = pick(rng, [
      [2, 5],
      [2, 4, 5],
      [1, 2, 5],
      [2, 5],
    ] as const);
    for (const beat of strums) {
      const up = beat % 2 === 0;
      const notes = voicing(chord, 55);
      (up ? notes : notes.reverse()).forEach((midi, n) => {
        const gain = 0.17 + 0.04 * rng.next();
        part.add("guitar", "base", at + beat, 1, midi, gain, -0.3, n * 0.05);
      });
    }
    // The bellows under it all: a bare fifth that breathes with every other bar.
    if (bar % 2 === 0) {
      for (const midi of [within(chord.root, 50), within(fifthOf(chord), 50)]) {
        part.add(
          "concertina",
          "base",
          at,
          name === "D" ? 5.6 : 5,
          midi,
          name === "D" ? 0.2 : 0.12,
          0.2,
        );
      }
    }
    part.add("stomp", "full", at, 1, 0, 0.36);
    if (lift || rng.next() < 0.5) part.add("stomp", "full", at + 3, 1, 0, 0.2);
    if (lift) part.add("clap", "full", at + 3, 1, 0, 0.17, 0.25);
    if (bar === bars - 1 && rng.next() < 0.6) {
      for (const beat of [4, 5]) part.add("stomp", "full", at + beat, 1, 0, 0.16);
    }
  }
  const whistle = name.startsWith("B") !== (part.round % 2 === 1);
  for (const step of part.melody) {
    if (part.round > 0 && step.beats === 1 && rng.next() < 0.1) continue;
    const gain = 0.4 + 0.08 * rng.next();
    if (whistle) {
      part.add("whistle", "full", step.at, step.beats * 0.94, step.midi + 12, gain * 0.62, 0.15);
      part.add("concertina", "full", step.at, step.beats * 0.9, step.midi, gain * 0.42, 0.2);
    } else {
      // A quick turn over a long note, as a box player can't help adding.
      if (step.beats >= 3 && rng.next() < 0.35) {
        part.add("concertina", "full", step.at, 0.3, step.midi + 2, gain * 0.55, 0.2, -0.3);
      }
      part.add("concertina", "full", step.at, step.beats * 0.94, step.midi, gain, 0.2);
      if (name.startsWith("C")) {
        part.add("concertina", "full", step.at, step.beats * 0.94, step.midi - 12, gain * 0.6, 0.1);
      }
    }
  }
}

/** The Ski Lodge: a small waltz by the fire, on a picked guitar and a celesta. */
function skiLodge(part: Part): void {
  const { rng, chords, bars, name } = part;
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 3;
    const chord = part.chordAt(at);
    const low = within(chord.root, 43);
    part.add("upright", "base", at, 2.4, within(chord.root, 31), 0.36);
    const [a = low, b = low, c = low, d = c] = voicing(chord, 55);
    const top = chord.tones.length > 3 ? d : c;
    const figure = pick(rng, [
      [low, a, b, top, b, a],
      [low, b, top, b, a, b],
      [low, a, top, b, top, a],
      [low, top, b, a, b, top],
    ]);
    figure.forEach((midi, n) => {
      if (n > 0 && rng.next() < 0.07) return;
      part.add(
        "guitar",
        "base",
        at + n * 0.5,
        1,
        midi,
        (n === 0 ? 0.36 : 0.22) + 0.05 * rng.next(),
        -0.2,
      );
    });
    if (!name.startsWith("C") && !name.startsWith("D")) {
      part.add("sleigh", "full", at + 1, 1, 0, 0.09, 0.35);
      part.add("sleigh", "full", at + 2, 1, 0, 0.12, 0.35);
    }
  }
  for (const chord of chords) {
    if (Math.round(chord.at / 3) % 2 === 1) continue;
    voicing(chord, 55).forEach((midi, n) => {
      part.add("pad", "full", chord.at, 5.6, midi, 0.14, n % 2 === 0 ? -0.5 : 0.5);
    });
  }
  const vibes = part.round % 2 === 1 && name.startsWith("B");
  for (const step of part.melody) {
    if (part.round > 0 && rng.next() < 0.07) continue;
    const gain = 0.36 + 0.07 * rng.next();
    part.add(vibes ? "vibes" : "celesta", "full", step.at, step.beats, step.midi, gain, 0.2);
    if (step.beats >= 2 && rng.next() < 0.4) {
      // An echo of a long note, an octave up.
      part.add("celesta", "full", step.at + 1, 1, step.midi + 12, gain * 0.35, -0.3);
    }
  }
}

/** The League Final: low strings that never sit still, big drums, and horns over the top. */
function leagueFinal(part: Part): void {
  const { rng, bars, name } = part;
  const lift = name.startsWith("B");
  const waiting = name.startsWith("T");
  const figure = pick(rng, [
    [0, 0, 7, 0, 12, 0, 7, 0],
    [0, 0, 12, 7, 0, 0, 12, 7],
    [0, 7, 0, 12, 0, 7, 0, 12],
    [0, 0, 0, 7, 0, 0, 12, 0],
  ]);
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 4;
    const chord = part.chordAt(at);
    const low = within(chord.root, 38);
    figure.forEach((up, n) => {
      const step = up === 7 ? (chord.tones[2] ?? 7) : up;
      const gain = (n % 4 === 0 ? 0.62 : 0.42) + 0.06 * rng.next();
      part.add("spiccato", "base", at + n * 0.5, 0.4, low + step, gain, -0.25);
      if (lift) part.add("spiccato", "full", at + n * 0.5, 0.4, low + step + 12, gain * 0.5, 0.3);
    });
    part.add("pad", "base", at, 3.6, within(chord.root, 26), 0.26);
    part.add("pad", "base", at, 3.6, within(fifthOf(chord), 33), 0.2);
    // The clock goes on through everything.
    for (let n = 0; n < 4; n++)
      part.add("clock", "full", at + n, 1, 0, n % 2 === 0 ? 0.3 : 0.18, 0.4);
    const hits = waiting
      ? [[0, 0.5]]
      : pick(rng, [
          [
            [0, 0.8],
            [1.5, 0.4],
            [2.5, 0.6],
          ],
          [
            [0, 0.8],
            [2, 0.5],
            [3.5, 0.45],
          ],
          [
            [0, 0.8],
            [0.75, 0.35],
            [2.5, 0.6],
            [3, 0.4],
          ],
        ]);
    for (const [beat = 0, gain = 0] of hits)
      part.add("drum", "full", at + beat, 1, 38, gain * 0.5, 0);
    if (bar === bars - 1) {
      // A roll into the next phrase.
      for (let n = 0; n < 4; n++)
        part.add("drum", "full", at + 3 + n * 0.25, 1, 43, 0.12 + 0.05 * n, 0.2);
    }
  }
  if (lift || name === "A2") {
    for (const chord of part.chords) {
      voicing(chord, 57).forEach((midi, n) => {
        part.add("pad", "full", chord.at, chord.beats * 0.95, midi, 0.15, n % 2 === 0 ? -0.6 : 0.6);
      });
    }
  }
  for (const step of part.melody) {
    const gain = 0.2 + 0.03 * rng.next();
    part.add("horns", "full", step.at, step.beats * 0.96, step.midi, gain, 0.1);
    if (lift || part.round % 2 === 1) {
      part.add("horns", "full", step.at, step.beats * 0.96, step.midi - 12, gain * 0.6, -0.1);
    }
  }
}

export const TUNES: Readonly<Record<VenueId, Tune>> = {
  "back-room": {
    bpm: 70,
    beatsPerBar: 4,
    bars: 4,
    swing: 0.64,
    room: { seconds: 1.1, bright: 2600, wet: 0.13 },
    gain: 1,
    arrange: backRoom,
    phrases: {
      V1: { chords: "F6 | F6 | Bb6 | C7" },
      V2: { chords: "Gm7 | C7 | Am7 | D7" },
      A1: {
        chords: "F6 | D7 | Gm7 | C7",
        melody:
          "r:1 C5:.5 D5:.5 F5:1.5 D5:.5 | C5:1.5 A4:.5 F#4:2 | r:.5 G4:.5 Bb4:.5 D5:.5 F5:1 D5:1 | E5:1.5 D5:.5 C5:2",
      },
      A2: {
        chords: "F6 | Bb6 Bdim7 | F6 D7 | Gm7 C7",
        melody:
          "r:1 C5:.5 D5:.5 F5:1 A5:1 | G5:1.5 F5:.5 D5:1 F5:1 | C5:1.5 A4:.5 C5:1 A4:1 | Bb4:1 A4:.5 G4:.5 E4:1 r:1",
      },
      B1: {
        chords: "Bb6 | Bbm6 | F6 | D7",
        melody:
          "D5:2 F5:1 G5:1 | F5:1.5 Db5:.5 Bb4:2 | C5:1 D5:.5 C5:.5 A4:2 | r:1 F#4:.5 A4:.5 C5:1 D5:1",
      },
      B2: {
        chords: "G7 | G7 | Gm7 | C7",
        melody:
          "B4:1.5 D5:.5 F5:2 | E5:1 D5:.5 B4:.5 G4:2 | Bb4:1 D5:1 F5:1.5 G5:.5 | E5:.5 F5:.5 E5:.5 D5:.5 C5:1 r:1",
      },
      C1: {
        chords: "Dm7 | Gm6 | A7 | Dm7",
        melody:
          "A4:1 D5:1 F5:1.5 E5:.5 | D5:1.5 Bb4:.5 G4:1 Bb4:1 | A4:1 C#5:1 E5:1 G5:1 | F5:1.5 D5:.5 A4:2",
      },
      C2: {
        chords: "Bb6 | F6 D7 | Gm7 C7 | F6",
        melody:
          "r:1 D5:.5 F5:.5 G5:1 F5:1 | C5:1.5 A4:.5 F#4:1 A4:1 | Bb4:1 D5:1 C5:.5 Bb4:.5 E4:1 | F4:3 r:1",
      },
    },
    form: "V1 A1 A2 A1 A2 B1 B2 A2 V2 C1 C2 C1 C2 V1 B1 B2".split(" "),
  },
  "harbour-bar": {
    bpm: 246,
    beatsPerBar: 6,
    bars: 8,
    swing: 0.5,
    room: { seconds: 0.9, bright: 3200, wet: 0.11 },
    gain: 0.62,
    arrange: harbourBar,
    phrases: {
      D: { chords: "Dm | Dm | Bb | C | Dm | Dm | Gm | A" },
      A1: {
        chords: "Dm | Dm | C | Am | Bb | F | Gm | A",
        melody:
          "D4:2 F4:1 A4:2 F4:1 | D5:3 A4:2 r:1 | G4:2 E4:1 C4:2 E4:1 | A4:3 E4:3 | F4:2 D4:1 F4:1 G4:1 A4:1 | C5:2 A4:1 F4:3 | G4:2 Bb4:1 A4:2 G4:1 | E4:3 C#4:2 r:1",
      },
      A2: {
        chords: "Dm | F | C | Gm | Dm | Bb | A | Dm",
        melody:
          "D4:2 F4:1 A4:2 D5:1 | C5:3 A4:2 F4:1 | E4:2 G4:1 C5:2 G4:1 | Bb4:3 G4:2 A4:1 | A4:2 F4:1 D4:2 F4:1 | D5:2 Bb4:1 F4:2 G4:1 | A4:2 G4:1 E4:2 C#4:1 | D4:5 r:1",
      },
      B1: {
        chords: "F | C | Dm | Bb | F | C | Bb | C",
        melody:
          "F5:3 C5:2 A4:1 | G4:2 C5:1 E5:3 | F5:2 E5:1 D5:2 A4:1 | Bb4:3 D5:3 | C5:2 A4:1 F4:2 A4:1 | G4:3 E4:2 G4:1 | F4:2 Bb4:1 D5:2 Bb4:1 | C5:3 E5:2 r:1",
      },
      B2: {
        chords: "F | C | Dm | Am | Bb | Gm | A | Dm",
        melody:
          "F5:3 C5:2 A4:1 | E5:2 D5:1 C5:3 | D5:2 A4:1 F4:2 A4:1 | C5:3 A4:2 E4:1 | D5:2 C5:1 Bb4:2 F4:1 | G4:2 Bb4:1 D5:2 Bb4:1 | A4:2 C#5:1 E5:2 C#5:1 | D5:5 r:1",
      },
      C1: {
        chords: "Dm | Gm | Dm | C | Bb | F | Gm | A",
        melody:
          "A4:5 G4:1 | Bb4:3 D5:3 | F4:5 E4:1 | C4:3 E4:2 G4:1 | F4:3 Bb4:3 | A4:3 C5:3 | Bb4:3 G4:3 | A4:5 r:1",
      },
    },
    form: "D A1 A2 A1 A2 B1 B2 C1 A2 D B1 B2 A1 A2 C1 A2".split(" "),
  },
  "ski-lodge": {
    bpm: 94,
    beatsPerBar: 3,
    bars: 8,
    swing: 0.5,
    room: { seconds: 1.3, bright: 3400, wet: 0.15 },
    gain: 0.85,
    arrange: skiLodge,
    phrases: {
      D1: { chords: "G | G | C | C | Em7 | Am7 | C | D" },
      A1: {
        chords: "G | Em7 | C | D | G | Bm | C | D",
        melody:
          "B4:1 D5:1 G5:1 | G5:1.5 F#5:.5 E5:1 | E5:1 G5:1 E5:1 | D5:2 A4:1 | B4:1 D5:1 B5:1 | A5:1.5 F#5:.5 D5:1 | E5:1 D5:.5 C5:.5 E5:1 | D5:1 F#5:1 r:1",
      },
      A2: {
        chords: "G | Em7 | C | D | Em7 | C | D | G",
        melody:
          "D5:1.5 C5:.5 B4:1 | E5:1 B5:1 G5:1 | A5:1 G5:1 E5:1 | F#5:2 D5:1 | G5:1 E5:1 B4:1 | C5:1 E5:1 G5:1 | F#5:1 E5:.5 D5:.5 A4:1 | G5:2 r:1",
      },
      B1: {
        chords: "Em7 | Bm | C | G | Am7 | Em7 | C | D",
        melody:
          "r:1 E5:1 G5:1 | F#5:2 D5:1 | E5:1 C5:1 G4:1 | B4:2 D5:1 | C5:1 E5:1 A5:1 | G5:1.5 E5:.5 B4:1 | C5:1 D5:1 E5:1 | F#5:2 A5:1",
      },
      B2: {
        chords: "C | Cm6 | G | E7 | Am7 | D | G | G",
        melody:
          "G5:2 E5:1 | G5:1 Eb5:1 C5:1 | D5:2 B4:1 | E5:1 G#5:1 B5:1 | A5:1.5 G5:.5 E5:1 | F#5:1 D5:1 A4:1 | B4:1 D5:1 G5:1 | G5:2 r:1",
      },
      C1: {
        chords: "G | Am7 | Bm | C | Em7 | Am7 | C | D",
        melody: "B4:3 | C5:2 E5:1 | D5:3 | E5:2 G5:1 | G5:3 | E5:2 C5:1 | E5:1 D5:1 C5:1 | D5:3",
      },
    },
    form: "D1 A1 A2 B1 B2 A1 A2 D1 C1 C1 B1 B2 A1 A2".split(" "),
  },
  "league-final": {
    bpm: 104,
    beatsPerBar: 4,
    bars: 8,
    swing: 0.5,
    room: { seconds: 1.9, bright: 2800, wet: 0.17 },
    gain: 0.8,
    arrange: leagueFinal,
    phrases: {
      T1: { chords: "Dm | Dm | Dm | Dm | Eb | Eb | A | A" },
      T2: { chords: "Gm | Gm | Dm | Dm | Bb | Bb | A | A" },
      A1: {
        chords: "Dm | Dm | Bb | Bb | Gm | Gm | A | A",
        melody:
          "D4:3 E4:1 | F4:4 | D4:3 F4:1 | Bb3:4 | G4:3 F4:1 | D4:2 Bb3:2 | C#4:2 E4:2 | A4:3 r:1",
      },
      A2: {
        chords: "Dm | C | Bb | F | Gm | Dm | A | Dm",
        melody:
          "A4:3 G4:1 | E4:3 G4:1 | F4:2 D4:2 | C5:4 | Bb4:3 A4:1 | F4:2 A4:2 | G4:2 E4:1 C#4:1 | D4:3 r:1",
      },
      B1: {
        chords: "Bb | C | Dm | Dm | Bb | C | F | A",
        melody:
          "D5:2 F5:2 | E5:2 C5:2 | D5:3 A4:1 | F4:4 | D5:2 Bb4:2 | C5:2 G4:2 | A4:2 C5:2 | C#5:3 r:1",
      },
    },
    form: "T1 A1 A2 T1 B1 A2 T2 A1 B1 T1 A2 B1".split(" "),
  },
};

/** How long one part of a venue's tune lasts, in seconds: where the next one starts. */
export function partSeconds(venue: VenueId): number {
  const { bpm, beatsPerBar, bars } = TUNES[venue];
  return (bars * beatsPerBar * 60) / bpm;
}

/** How long the tune takes to come round, in seconds. */
export function loopSeconds(venue: VenueId): number {
  return partSeconds(venue) * TUNES[venue].form.length;
}

/** How often, from the second time round, a part leaves the tune to the player's memory. */
const REST_SHARE = 0.25;
/** How far off the beat the players are at most, in seconds. */
const LOOSE_S = 0.009;

/** The notes of part `index` of a venue's music, counting on for as long as it plays. */
export function arrangePart(venue: VenueId, index: number): Note[] {
  if (!Number.isSafeInteger(index) || index < 0) {
    throw new RangeError(`a part's index must be a whole number from 0: ${index}`);
  }
  const tune = TUNES[venue];
  const { beatsPerBar, bars } = tune;
  const round = Math.floor(index / tune.form.length);
  const name = tune.form[index % tune.form.length] ?? "";
  const phrase = tune.phrases[name];
  if (phrase === undefined) throw new RangeError(`${venue} has no phrase "${name}"`);
  const rng = createRng(`music/${venue}/${index}`);
  const chords = readChords(phrase.chords, beatsPerBar);
  const resting = round > 0 && rng.next() < REST_SHARE;
  const melody =
    phrase.melody === undefined || resting ? [] : readMelody(phrase.melody, beatsPerBar);
  const beat = 60 / tune.bpm;
  const notes: Note[] = [];
  tune.arrange({
    name,
    round,
    bars,
    beatsPerBar,
    chords,
    melody,
    rng,
    chordAt(at) {
      const chord = chords.filter((c) => c.at <= at + 1e-9).at(-1) ?? chords[0];
      if (chord === undefined) throw new RangeError(`${name} has no chords`);
      return chord;
    },
    add(instrument, layer, at, beats, midi, gain, pan = 0, nudge = 0) {
      const off = at - Math.floor(at);
      const swung = Math.abs(off - 0.5) < 1e-6 ? Math.floor(at) + tune.swing : at;
      notes.push({
        instrument,
        layer,
        at: Math.max(0, (swung + nudge) * beat + (rng.next() * 2 - 1) * LOOSE_S),
        seconds: beats * beat,
        midi,
        gain,
        pan,
      });
    },
  });
  return notes;
}
