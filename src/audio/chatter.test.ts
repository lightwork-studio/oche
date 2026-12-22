import { describe, expect, it } from "vitest";
import { createRng } from "../core/rng";
import { VENUE_IDS } from "../render/venues";
import { type Bit, HABITS, nextBit } from "./chatter";
import { BED_SECONDS, BIT_IDS } from "./crowd";

/** What one habit does over `seconds`, with the time each sound starts. */
function hour(venue: (typeof VENUE_IDS)[number], habit: number, seed = "chatter") {
  const rng = createRng(seed);
  const h = HABITS[venue][habit];
  if (h === undefined) throw new Error("no such habit");
  const bits: (Bit & { at: number })[] = [];
  for (let at = 0; at < 3600; ) {
    const bit = nextBit(h, rng, bits.at(-1)?.id ?? null);
    at += bit.wait;
    bits.push({ ...bit, at });
  }
  return { bits, habit: h };
}

describe.each(VENUE_IDS)("the single sounds of the crowd at the %s", (venue) => {
  it("never settle into a pattern: every time, take, pitch and place is another", () => {
    HABITS[venue].forEach((_, i) => {
      const { bits, habit } = hour(venue, i);
      const [least, most] = habit.every;
      expect(most / least).toBeGreaterThan(2.5);
      for (const [n, bit] of bits.entries()) {
        expect(bit.wait).toBeGreaterThanOrEqual(least);
        expect(bit.wait).toBeLessThanOrEqual(most);
        if (n > 0) expect(bit.id).not.toBe(bits[n - 1]?.id);
        expect(BIT_IDS).toContain(bit.id);
        expect(Math.abs(bit.pan)).toBeLessThanOrEqual(1);
        expect(bit.gain).toBeGreaterThan(0);
        expect(bit.gain).toBeLessThanOrEqual(1);
      }
      expect(new Set(bits.map((b) => b.id))).toEqual(new Set(habit.takes));
      const speeds = bits.map((b) => b.speed);
      expect(Math.max(...speeds) / Math.min(...speeds)).toBeGreaterThan(1.3);

      // Sounds that come round with a loop would all start at the same few places in it.
      const loop = BED_SECONDS[habit.layer];
      const tenths = new Set(bits.map((b) => Math.floor(((b.at % loop) / loop) * 10)));
      expect(tenths.size).toBe(10);
    });
  });

  it("come from the stream they are given alone", () => {
    expect(hour(venue, 0).bits).toEqual(hour(venue, 0).bits);
    expect(hour(venue, 0, "another").bits).not.toEqual(hour(venue, 0).bits);
  });
});

it("plays its only take again when no other could be made", () => {
  const habit = { layer: "room", takes: ["creak-2"], every: [4, 14] } as const;
  expect(nextBit(habit, createRng("one"), "creak-2").id).toBe("creak-2");
});
