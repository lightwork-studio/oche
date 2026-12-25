import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { apart, linearOf } from "../../testing/colour-vision";
import type { Entrance, HallId, RoomMoment, Venue } from "../venue";
import { WALK_ON_MS } from "../walk-on";
import type { StageId } from "./big-stage";
import { fakeCanvas } from "./fake-canvas";
import { createVenue, HALL_IDS, soundsLike, VENUE_IDS } from "./index";
import { faultyTube } from "./sports-hall";

const build = (id: HallId): Venue =>
  createVenue(id, { boardRadius: 0.226, createCanvas: fakeCanvas });
const at = (moment: Partial<RoomMoment> = {}): RoomMoment => ({
  timeMs: 0,
  level: 1,
  reducedMotion: false,
  boardTurnDeg: 0,
  ...moment,
});
const STAGES = HALL_IDS.filter((id): id is StageId => id !== "sports-hall");

/** Everything about a room that a frame can change: what glows, the lights, and where things are. */
function pictureOf(venue: Venue): string {
  const seen: unknown[] = [];
  venue.object.updateMatrixWorld(true);
  venue.object.traverse((o) => {
    seen.push(o.visible, o.matrixWorld.elements);
    if (o instanceof THREE.InstancedMesh) seen.push([...o.instanceMatrix.array]);
    if (o instanceof THREE.Light) seen.push(o.intensity, o.color.toArray());
    if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) {
      seen.push(o.material.color.toArray());
    }
  });
  return JSON.stringify(seen);
}

describe("the tour's halls", () => {
  it("aren't on the ladder, and sound like one of its rooms", () => {
    expect(HALL_IDS).toHaveLength(5);
    for (const id of HALL_IDS) {
      expect(VENUE_IDS).not.toContain(id);
      expect(VENUE_IDS).toContain(soundsLike(id));
    }
    for (const id of VENUE_IDS) expect(soundsLike(id)).toBe(id);
  });

  it("share one board", () => {
    expect(new Set(HALL_IDS.map((id) => build(id).skin)).size).toBe(1);
  });
});

describe("the sports hall's bad tube", () => {
  it("dips softly and never goes out, and stands still with reduced motion", () => {
    let last = faultyTube(0, false);
    let least = 1;
    for (let ms = 10; ms <= 30_000; ms += 10) {
      const now = faultyTube(ms, false);
      expect(Math.abs(now - last)).toBeLessThan(0.02);
      expect(now).toBeLessThanOrEqual(1);
      expect(faultyTube(ms, true)).toBe(faultyTube(0, true));
      least = Math.min(least, now);
      last = now;
    }
    expect(least).toBeGreaterThan(0.4);
    expect(least).toBeLessThan(0.7);
  });
});

describe("the big stage", () => {
  it("is dressed differently for every kind of event, from one build", () => {
    const rooms = STAGES.map(build);
    const enamel = rooms.map((room) => {
      const mesh = room.object.getObjectByName("enamel");
      if (!(mesh instanceof THREE.Mesh)) throw new Error("no enamel");
      return (mesh.material as THREE.MeshStandardMaterial).color.getHex();
    });
    enamel.forEach((a, i) => {
      for (const b of enamel.slice(i + 1)) {
        expect(apart("normal", a, b)).toBeGreaterThan(10);
      }
    });
    expect(linearOf(0)).toEqual([0, 0, 0]);
  });

  describe.each(STAGES)("%s", (id) => {
    const colour = "#28455e";
    const entrance = (share: number, ms = 2000): Entrance => ({ colour, share, ms });

    it("stands still while a match is on", () => {
      const venue = build(id);
      venue.show(at());
      const still = pictureOf(venue);
      for (let timeMs = 500; timeMs < 20_000; timeMs += 1700) {
        venue.show(at({ timeMs }));
        expect(pictureOf(venue)).toBe(still);
      }
    });

    it("goes over to a player's colour, and back to exactly what it was", () => {
      const venue = build(id);
      venue.show(at());
      const before = pictureOf(venue);
      const beams = venue.object.getObjectByName("beams");
      expect(beams?.visible).toBe(false);
      venue.show(at({ entrance: entrance(1) }));
      const lit = pictureOf(venue);
      expect(lit).not.toBe(before);
      expect(beams?.visible).toBe(true);
      venue.show(at({ entrance: entrance(1, WALK_ON_MS / 3) }));
      expect(pictureOf(venue)).not.toBe(lit);
      venue.show(at({ entrance: entrance(0) }));
      expect(pictureOf(venue)).toBe(before);
      venue.show(at({ entrance: null }));
      expect(pictureOf(venue)).toBe(before);
    });
  });
});
