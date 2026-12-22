import { describe, expect, it } from "vitest";
import { VENUE_IDS } from "../render/venues";
import { arrangePart, loopSeconds, partSeconds, readChords, readMelody, TUNES } from "./score";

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

describe("the notation", () => {
  it("rejects a bar that doesn't add up, and names it doesn't know", () => {
    expect(() => readMelody("C4:2 D4:1", 4)).toThrow();
    expect(() => readMelody("H4:4", 4)).toThrow();
    expect(() => readChords("Fwhat", 4)).toThrow();
    expect(() => arrangePart("back-room", -1)).toThrow(RangeError);
    expect(() => arrangePart("back-room", 1.5)).toThrow(RangeError);
  });
});
