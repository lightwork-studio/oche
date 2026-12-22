import { describe, expect, it } from "vitest";
import { VENUE_IDS } from "../render/venues";
import {
  arrangePart,
  loopSeconds,
  type Note,
  partSeconds,
  readChords,
  readMelody,
  TUNES,
} from "./score";

describe.each(VENUE_IDS)("the %s tune", (venue) => {
  const tune = TUNES[venue];

  it("is written out in full: every phrase fills its bars and every part of the form exists", () => {
    const beats = tune.bars * tune.beatsPerBar;
    for (const [name, phrase] of Object.entries(tune.phrases)) {
      const chords = readChords(phrase.chords, tune.beatsPerBar);
      expect(
        chords.reduce((sum, c) => sum + c.beats, 0),
        `${name} chords`,
      ).toBeCloseTo(beats, 9);
      if (phrase.melody === undefined) continue;
      expect(phrase.melody.split("|"), `${name} melody`).toHaveLength(tune.bars);
      for (const step of readMelody(phrase.melody, tune.beatsPerBar)) {
        expect(step.at + step.beats, name).toBeLessThanOrEqual(beats + 1e-9);
      }
    }
    for (const name of tune.form) expect(Object.keys(tune.phrases)).toContain(name);
    expect(new Set(tune.form)).toEqual(new Set(Object.keys(tune.phrases)));
  });

  it("comes round after minutes, not seconds", () => {
    expect(loopSeconds(venue)).toBeGreaterThan(150);
    expect(loopSeconds(venue)).toBeLessThan(300);
  });

  it("arranges a part the same way every time, and no two parts alike for an hour", () => {
    const parts = Math.ceil(3600 / partSeconds(venue));
    const seen = new Set<string>();
    for (let i = 0; i < parts; i++) seen.add(JSON.stringify(arrangePart(venue, i)));
    expect(seen.size).toBe(parts);
    expect(arrangePart(venue, 5)).toEqual(arrangePart(venue, 5));
  });

  it("keeps every note in its part, with something in both layers over the form", () => {
    const layers = new Set<string>();
    for (let i = 0; i < tune.form.length; i++) {
      const notes = arrangePart(venue, i);
      expect(notes.some((n) => n.layer === "base")).toBe(true);
      for (const note of notes) {
        layers.add(note.layer);
        expect(note.at).toBeGreaterThanOrEqual(0);
        expect(note.at).toBeLessThan(partSeconds(venue));
        expect(note.gain).toBeGreaterThan(0);
        expect(Math.abs(note.pan)).toBeLessThanOrEqual(1);
      }
    }
    expect([...layers].sort()).toEqual(["base", "full"]);
  });
});

/** Parts enough to hear every phrase three times round. */
const ROUNDS = 3;
/** Notes that start closer together than this, on one instrument, are one chord. */
const TOGETHER_S = 0.13;

/** The chords the band plays under the tune: the notes of each, in the order they start. */
function chordsOf(venue: (typeof VENUE_IDS)[number], index: number): Note[][] {
  const under = arrangePart(venue, index).filter(
    (n) => n.layer === "base" || n.instrument === "pad",
  );
  const chords: Note[][] = [];
  for (const instrument of new Set(under.map((n) => n.instrument))) {
    let last: Note | null = null;
    for (const note of under
      .filter((n) => n.instrument === instrument)
      .sort((a, b) => a.at - b.at)) {
      if (last !== null && note.at - last.at < TOGETHER_S) chords.at(-1)?.push(note);
      else chords.push([note]);
      last = note;
    }
  }
  return chords.filter((notes) => notes.length > 1);
}

describe("a chord", () => {
  it.each(VENUE_IDS)("starts together in the %s tune, on the beat and off it", (venue) => {
    let count = 0;
    for (let i = 0; i < TUNES[venue].form.length * ROUNDS; i++) {
      for (const notes of chordsOf(venue, i)) {
        count++;
        const spread = (notes.at(-1)?.at ?? 0) - (notes[0]?.at ?? 0);
        expect(spread, `part ${i}, at ${notes[0]?.at.toFixed(2)} s`).toBeLessThan(0.06);
      }
    }
    expect(count).toBeGreaterThan(50);
  });

  it("swings as a whole in the Back Room", () => {
    const { bpm, swing, form } = TUNES["back-room"];
    let off = 0;
    for (let i = 0; i < form.length * ROUNDS; i++) {
      const piano = chordsOf("back-room", i).filter((notes) => notes[0]?.instrument === "piano");
      for (const notes of piano) {
        expect(notes.length).toBeGreaterThanOrEqual(3);
        for (const note of notes) {
          const beat = (note.at * bpm) / 60;
          const past = beat - Math.floor(beat + 0.02);
          // Every voice is on the beat or on the swung eighth, give or take the roll of the hand.
          const late = Math.min(Math.abs(past), Math.abs(past - swing));
          expect(late, `part ${i}, beat ${beat.toFixed(2)}`).toBeLessThan(0.06);
        }
        const start = ((notes[0]?.at ?? 0) * bpm) / 60;
        if (start % 1 > 0.5 && start % 1 < 0.9) off++;
      }
    }
    expect(off).toBeGreaterThan(20);
  });

  it("has a crushed note slip in just ahead of the tune, never on it", () => {
    let crushed = 0;
    for (let i = 0; i < TUNES["back-room"].form.length * ROUNDS; i++) {
      const lead = arrangePart("back-room", i).filter(
        (n) => n.layer === "full" && n.instrument === "piano",
      );
      for (const note of lead.filter((n) => n.seconds < 0.1)) {
        crushed++;
        const main = lead.find((n) => n.midi === note.midi + 1 && Math.abs(n.at - note.at) < 0.2);
        const ahead = (main?.at ?? 0) - note.at;
        expect(ahead).toBeGreaterThan(0.05);
        expect(ahead).toBeLessThan(0.11);
      }
    }
    expect(crushed).toBeGreaterThan(5);
  });
});

describe("the notation", () => {
  it("rejects a bar that doesn't add up, and names it doesn't know", () => {
    expect(() => readMelody("C4:2 D4:1", 4)).toThrow();
    expect(() => readMelody("H4:4", 4)).toThrow();
    expect(() => readChords("Fwhat", 4)).toThrow();
    expect(() => arrangePart("back-room", -1)).toThrow(RangeError);
    expect(() => arrangePart("back-room", 1.5)).toThrow(RangeError);
  });
});
