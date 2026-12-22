import { describe, expect, it } from "vitest";
import { VENUE_IDS } from "../render/venues";
import {
  BED_LEVEL,
  BED_SECONDS,
  type BedLayer,
  BIT_IDS,
  CROWD_RATE,
  REACTION_IDS,
  REACTION_PEAK,
  renderBed,
  renderBit,
  renderReaction,
} from "./crowd";
import { type CrowdReaction, REACTION_SOUND_MS } from "./cues";
import { peakOf, rmsOf } from "./dsp";

const LIMIT_MS = 120_000;
const LAYERS = Object.keys(BED_SECONDS) as BedLayer[];

describe("the crowd", () => {
  it.each(VENUE_IDS)(
    "murmurs at the %s in loops without a seam",
    { timeout: LIMIT_MS },
    (venue) => {
      const bed = renderBed(venue);
      for (const layer of LAYERS) {
        const { rate, channels } = bed[layer];
        expect(rate).toBe(CROWD_RATE);
        for (const channel of channels) {
          expect(channel.length).toBe(Math.round(BED_SECONDS[layer] * CROWD_RATE));
          expect(channel.every(Number.isFinite)).toBe(true);
          let most = 0;
          for (let i = 1; i < channel.length; i++) {
            most = Math.max(most, Math.abs((channel[i] ?? 0) - (channel[i - 1] ?? 0)));
          }
          // From the last sample to the first is a step like any other in the loop.
          expect(Math.abs((channel[0] ?? 0) - (channel.at(-1) ?? 0)), layer).toBeLessThan(most);
          // Nor does it die down at the seam.
          const around = rate / 2;
          const seam = Math.hypot(
            rmsOf([channel], 0, around),
            rmsOf([channel], channel.length - around),
          );
          expect(seam / Math.SQRT2, layer).toBeGreaterThan(rmsOf([channel]) / 3);
        }
        expect(rmsOf(channels), layer).toBeGreaterThan(BED_LEVEL[layer] / 2);
        expect(peakOf(channels), layer).toBeLessThan(0.9);
      }
    },
  );

  it("uses loops of lengths that don't come round together for a long time", () => {
    const [a = 1, b = 1, c = 1] = LAYERS.map((layer) => BED_SECONDS[layer]);
    let at = a;
    while (at % b !== 0 || at % c !== 0) at += a;
    expect(at).toBeGreaterThan(30 * 60);
  });

  it.each(REACTION_IDS)("reacts with %s, from silence to silence", { timeout: LIMIT_MS }, (id) => {
    const { rate, channels } = renderReaction(id);
    const kind = id.slice(0, -2) as CrowdReaction["kind"];
    expect(((channels[0]?.length ?? 0) / rate) * 1000).toBeCloseTo(REACTION_SOUND_MS[kind], 0);
    expect(peakOf(channels)).toBeCloseTo(REACTION_PEAK, 2);
    expect(rmsOf(channels)).toBeGreaterThan(0.02);
    for (const channel of channels) {
      expect(channel.every(Number.isFinite)).toBe(true);
      expect(Math.abs(channel[0] ?? 1)).toBeLessThan(0.01);
      expect(Math.abs(channel.at(-1) ?? 1)).toBeLessThan(0.01);
    }
  });

  it("has takes of a laugh, a clink and a creak that differ, from silence to silence", {
    timeout: LIMIT_MS,
  }, () => {
    const takes = BIT_IDS.map((id) => renderBit(id).channels);
    takes.forEach((channels, i) => {
      const id = BIT_IDS[i];
      // Heard over the loop it plays in, but never louder than the people in it.
      expect(peakOf(channels), id).toBeGreaterThan(BED_LEVEL.room);
      expect(peakOf(channels), id).toBeLessThan(4 * BED_LEVEL.lively);
      for (const channel of channels) {
        expect(channel.every(Number.isFinite)).toBe(true);
        expect(Math.abs(channel[0] ?? 1), id).toBeLessThan(0.002);
        expect(Math.abs(channel.at(-1) ?? 1), id).toBeLessThan(0.002);
      }
      for (const other of takes.slice(0, i)) expect(other[0]).not.toEqual(channels[0]);
    });
  });

  it("has two different takes of each reaction", { timeout: LIMIT_MS }, () => {
    for (const kind of ["cheer", "applause", "groan"] as const) {
      expect(REACTION_IDS).toContain(`${kind}-1`);
      expect(REACTION_IDS).toContain(`${kind}-2`);
      expect(renderReaction(`${kind}-1`).channels[0]).not.toEqual(
        renderReaction(`${kind}-2`).channels[0],
      );
    }
  });
});
