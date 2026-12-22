import { describe, expect, it } from "vitest";
import type { Ring } from "../core/board/hit-test";
import { GAME_CONTENT } from "../core/content/game";
import { effectFor, HAZARD_GAP_S, HAZARD_SOUNDS, type PlainSound, type SoundCue } from "./cues";
import { peakOf, rmsOf, type Sound } from "./dsp";
import { EFFECT_IDS, EFFECT_RATE, EFFECTS, type EffectId, renderEffect } from "./effects";
import { CEILING } from "./engine";

/** Every plain cue. A new one that is missing here doesn't compile. */
const PLAIN: Record<PlainSound, true> = {
  throw: true,
  bust: true,
  checkout: true,
  maximum: true,
  gold: true,
  buy: true,
  sell: true,
  reroll: true,
  "no-money": true,
  hover: true,
  press: true,
  "time-up": true,
  "breathe-in": true,
  "breathe-out": true,
  "power-dip": true,
};
const RINGS: Record<Ring, true> = {
  miss: true,
  single: true,
  double: true,
  treble: true,
  "outer-bull": true,
  bull: true,
};
const HAZARDS = GAME_CONTENT.ofKind("hazard").map((def) => def.id);

const CUES: readonly SoundCue[] = [
  ...(Object.keys(PLAIN) as PlainSound[]).map((name) => ({ name })),
  ...(Object.keys(RINGS) as Ring[]).map((ring) => ({ name: "thunk", ring, dart: 0 }) as const),
  { name: "thunk", ring: "miss", dart: 0, surface: "metal" },
  { name: "tick", seconds: 3 },
  ...HAZARDS.map((hazard) => ({ name: "hazard", hazard, level: 1, order: 0 }) as const),
  { name: "hazard", hazard: "one to come", level: 1, order: 0 },
];

const made = new Map<EffectId, Sound>(EFFECT_IDS.map((id) => [id, renderEffect(id)]));
const sound = (id: EffectId): Float32Array => made.get(id)?.channels[0] ?? new Float32Array();

describe("the sound effects", () => {
  it("has a sound for every cue, and a cue for every sound", () => {
    const played = CUES.map((cue) => effectFor(cue).id);
    expect(new Set(played)).toEqual(new Set(EFFECT_IDS));
  });

  it("gives every hazard in the game a sound of its own", () => {
    expect(HAZARDS.length).toBeGreaterThanOrEqual(6);
    expect([...HAZARDS].sort()).toEqual(Object.keys(HAZARD_SOUNDS).sort());
    expect(new Set(Object.values(HAZARD_SOUNDS)).size).toBe(HAZARDS.length);
  });

  it("tells every ring and both surfaces apart", () => {
    const thunks = EFFECT_IDS.filter((id) => id.startsWith("thunk/"));
    expect(thunks).toHaveLength(7);
    for (const a of thunks) {
      for (const b of thunks) {
        if (a >= b) continue;
        const [x, y] = [sound(a), sound(b)];
        let [xy, xx, yy] = [0, 0, 0];
        for (let i = 0; i < Math.min(x.length, y.length); i++) {
          xy += (x[i] ?? 0) * (y[i] ?? 0);
          xx += (x[i] ?? 0) ** 2;
          yy += (y[i] ?? 0) ** 2;
        }
        expect(Math.abs(xy) / Math.sqrt(xx * yy), `${a} and ${b}`).toBeLessThan(0.9);
      }
    }
  });

  it.each(EFFECT_IDS)("%s is heard, never clips, and starts and ends without a click", (id) => {
    const channel = sound(id);
    const { peak } = EFFECTS[id];
    expect(channel.every(Number.isFinite)).toBe(true);
    expect(peak).toBeLessThan(CEILING);
    expect(peakOf([channel])).toBeLessThanOrEqual(peak + 1e-6);
    // Softening the very start can take a little off a peak that comes at once.
    expect(peakOf([channel])).toBeGreaterThan(peak * 0.9);
    expect(rmsOf([channel])).toBeGreaterThan(0.002);
    expect(channel.length / EFFECT_RATE).toBeLessThan(4.5);
    // It opens and closes at silence.
    expect(Math.abs(channel[0] ?? 1)).toBeLessThan(0.01);
    expect(Math.abs(channel.at(-1) ?? 1)).toBeLessThan(0.002);
  });

  it("lands a dart's thunk at once, not after a pause", () => {
    for (const id of EFFECT_IDS.filter((i) => i.startsWith("thunk/") || i === "press")) {
      const channel = sound(id);
      const loud = channel.findIndex((x) => Math.abs(x) > EFFECTS[id].peak / 4);
      expect(loud / EFFECT_RATE, id).toBeLessThan(0.012);
    }
  });

  it("is the same every time it is made", () => {
    for (const id of ["thunk/treble", "bust", "hazard/sticky-floor"] as const) {
      expect(renderEffect(id).channels[0], id).toEqual(sound(id));
    }
  });
});

describe("how a cue is played", () => {
  it("detunes a visit's darts a little, so three in a row aren't clones", () => {
    const speeds = [0, 1, 2].map(
      (dart) => effectFor({ name: "thunk", ring: "single", dart }).speed,
    );
    expect(new Set(speeds).size).toBe(3);
    for (const speed of speeds) expect(Math.abs(speed - 1)).toBeLessThan(0.06);
  });

  it("ticks louder and higher as the seconds run out", () => {
    const [five, three, one] = [5, 3, 1].map((seconds) => effectFor({ name: "tick", seconds }));
    expect(one?.gain).toBeGreaterThan(three?.gain ?? 1);
    expect(three?.gain).toBeGreaterThan(five?.gain ?? 1);
    expect(one?.speed).toBeGreaterThan(five?.speed ?? 2);
  });

  it("plays hazards that move together one after another, louder as they build up", () => {
    const at = (level: number, order: number) =>
      effectFor({ name: "hazard", hazard: "last-call", level, order });
    expect(at(1, 0).delay).toBe(0);
    expect(at(1, 2).delay).toBeCloseTo(2 * HAZARD_GAP_S, 9);
    expect(at(3, 0).gain).toBeGreaterThan(at(1, 0).gain);
    expect(at(9, 0).gain).toBeLessThanOrEqual(1);
  });
});
