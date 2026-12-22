import { describe, expect, it } from "vitest";
import type { VenueId } from "../render/venue";
import { VENUE_IDS } from "../render/venues";
import { mixInto, peakOf, rmsOf, type Samples, samples } from "./dsp";
import { createMusician, MUSIC_RATE, TAIL_S } from "./music";
import { partSeconds, TUNES } from "./score";

/** A part takes some tenths of a second to make, and far longer on a busy machine. */
const LIMIT_MS = 120_000;

/** The parts from `from`, each laid over the end of the last as the player does, both layers. */
function run(venue: VenueId, from: number, count: number): { left: Samples; seams: number[] } {
  const musician = createMusician();
  const step = Math.round(partSeconds(venue) * MUSIC_RATE);
  const left = samples(partSeconds(venue) * count + TAIL_S + 1, MUSIC_RATE);
  const seams: number[] = [];
  for (let i = 0; i < count; i++) {
    const { layers } = musician.part(venue, from + i);
    for (const layer of [layers.base, layers.full]) {
      const channel = layer.channels[0];
      if (channel !== undefined) mixInto(left, channel, i * step, 1);
    }
    if (i > 0) seams.push(i * step);
  }
  return { left, seams };
}

/** The largest step from one sample to the next, between two samples. */
function steepest(channel: Samples, from: number, to: number): number {
  let most = 0;
  for (let i = from + 1; i < to; i++) {
    most = Math.max(most, Math.abs((channel[i] ?? 0) - (channel[i - 1] ?? 0)));
  }
  return most;
}

describe.each(VENUE_IDS)("the %s music", (venue) => {
  it("rings each part out to silence over the start of the next", { timeout: LIMIT_MS }, () => {
    const part = createMusician().part(venue, 1);
    for (const { rate, channels } of [part.layers.base, part.layers.full]) {
      expect(rate).toBe(MUSIC_RATE);
      expect(channels).toHaveLength(2);
      for (const channel of channels) {
        expect(channel.length).toBeGreaterThanOrEqual(
          Math.floor((partSeconds(venue) + TAIL_S) * MUSIC_RATE),
        );
        expect(channel.every(Number.isFinite)).toBe(true);
        expect(Math.abs(channel[0] ?? 1)).toBeLessThan(1e-3);
        expect(Math.abs(channel.at(-1) ?? 1)).toBeLessThan(1e-3);
      }
    }
    expect(rmsOf(part.layers.base.channels)).toBeGreaterThan(0.01);
  });

  it("goes on through its seams, and where it comes round, with no gap and no click", {
    timeout: LIMIT_MS,
  }, () => {
    // The last two parts of the form and the first two of the next round.
    const { left, seams } = run(venue, TUNES[venue].form.length - 2, 4);
    const ms = MUSIC_RATE / 1000;
    const end = Math.round(partSeconds(venue) * 4 * MUSIC_RATE);
    const anywhere = steepest(left, 0, end);
    for (const seam of seams) {
      // No jump right at the seam that the music doesn't make by itself elsewhere.
      expect(steepest(left, seam - 2, seam + 2)).toBeLessThan(anywhere / 2);
      // The room never falls silent: the last chord is still ringing as the next one starts.
      for (let at = seam - 400 * ms; at < seam + 400 * ms; at += 100 * ms) {
        expect(rmsOf([left], at, at + 200 * ms)).toBeGreaterThan(0.005);
      }
    }
  });

  it("plays at the same loudness as the other venues, and leaves the effects room", {
    timeout: LIMIT_MS,
  }, () => {
    const { left } = run(venue, 0, 4);
    const db = 20 * Math.log10(rmsOf([left]));
    expect(db).toBeGreaterThan(-29);
    expect(db).toBeLessThan(-22);
    expect(peakOf([left])).toBeLessThan(0.85);
  });
});
