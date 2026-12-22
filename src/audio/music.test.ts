import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../platform/settings";
import type { VenueId } from "../render/venue";
import { VENUE_IDS } from "../render/venues";
import { bandOf, powerOf } from "../testing/loudness";
import { effectFor } from "./cues";
import { mixInto, peakOf, rmsOf, type Samples, samples } from "./dsp";
import { renderEffect } from "./effects";
import { levelsOf } from "./engine";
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

  it("leaves the clock's very first tick well over it at the default volumes", {
    timeout: LIMIT_MS,
  }, () => {
    // Where a tick is, and in slices about as long as one.
    const [low, high] = [800, 5000];
    const slices = (channel: Samples, rate: number): number[] => {
      const band = bandOf(channel, rate, low, high);
      const size = Math.round(0.05 * rate);
      return Array.from(
        { length: Math.floor(band.length / size) },
        (_, i) => 10 * Math.log10(powerOf(band, i * size, (i + 1) * size) + 1e-20),
      );
    };
    const first = effectFor({ name: "tick", seconds: 5 });
    const { rate, channels } = renderEffect(first.id);
    const { music, effects } = levelsOf(DEFAULT_SETTINGS);
    const tick = Math.max(...slices(channels[0] ?? samples(1, rate), rate));
    const heard = tick + 20 * Math.log10(first.gain * effects);
    const under = slices(run(venue, 1, 3).left, MUSIC_RATE).sort((a, b) => a - b);
    // Nine slices of the music in ten are at least 4 dB under it.
    const most = under[Math.floor(under.length * 0.9)] ?? 0;
    expect(heard - (most + 20 * Math.log10(music))).toBeGreaterThan(4);
  });
});

describe("the league-final bass", () => {
  it("has overtones a laptop's speakers can play", { timeout: LIMIT_MS }, () => {
    const musician = createMusician();
    let [all, over] = [0, 0];
    for (const index of [0, 2, 4]) {
      // The bass and nothing else: the tune and the drums are in the other layer.
      const [left] = musician.part("league-final", index).layers.base.channels;
      if (left === undefined) throw new Error("no sound");
      all += powerOf(left);
      over += powerOf(bandOf(left, MUSIC_RATE, 200, 5000));
    }
    expect(over / all).toBeGreaterThan(0.38);
  });
});
