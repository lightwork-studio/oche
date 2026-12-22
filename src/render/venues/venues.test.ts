import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { BASE_FOV_DEG, EYE_HEIGHT } from "../camera";
import {
  BOARD_CENTRE_HEIGHT,
  OCHE_DISTANCE,
  type RoomMoment,
  type Venue,
  type VenueId,
  WALL_Z,
} from "../venue";
import { createVenue, VENUE_IDS, venueIdOf } from "./index";
import { FLASH_SIZE, FLASH_Z, flashSeat } from "./league-final";

const BOARD = 0.226;

/** A canvas stand-in for Node. It takes any drawing call and draws nothing. */
function fakeCanvas(width: number, height: number): HTMLCanvasElement {
  const ctx: Record<string, unknown> = {
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  };
  const context = new Proxy(ctx, {
    get: (target, key) => target[String(key)] ?? (() => {}),
  });
  return { width, height, getContext: () => context } as unknown as HTMLCanvasElement;
}

const build = (id: VenueId): Venue =>
  createVenue(id, { boardRadius: BOARD, createCanvas: fakeCanvas });

const at = (moment: Partial<RoomMoment> = {}): RoomMoment => ({
  timeMs: 0,
  level: 1,
  reducedMotion: false,
  boardTurnDeg: 0,
  ...moment,
});

function meshes(venue: Venue): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  venue.object.traverse((o) => {
    if (o instanceof THREE.Mesh) found.push(o);
  });
  return found;
}

function lights(venue: Venue): THREE.Light[] {
  const found: THREE.Light[] = [];
  venue.object.traverse((o) => {
    if (o instanceof THREE.Light) found.push(o);
  });
  return found;
}

/** Whether `object` belongs to the venue's hazard, which is light and air, not a thing. */
function isHazard(object: THREE.Object3D | null): boolean {
  return object !== null && (object.name.startsWith("hazard-") || isHazard(object.parent));
}

/** Everything the venue's meshes hold on the GPU. */
function resources(venue: Venue): Set<THREE.EventDispatcher<{ dispose: object }>> {
  const found = new Set<THREE.EventDispatcher<{ dispose: object }>>();
  for (const mesh of meshes(venue)) {
    found.add(mesh.geometry);
    if (mesh instanceof THREE.InstancedMesh) found.add(mesh);
    for (const material of [mesh.material].flat()) {
      found.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) found.add(value);
      }
    }
  }
  return found;
}

describe("the venues", () => {
  it("has a scene for every venue on the ladder, and the League Final besides", () => {
    const ladder = PLACEHOLDER_LADDER.venues.map((v) => venueIdOf(v.id));
    expect(ladder).toEqual(["back-room", "harbour-bar", "ski-lodge"]);
    expect(VENUE_IDS).toEqual([...ladder, "league-final"]);
    expect(() => venueIdOf("moon-base")).toThrow(/no scene/);
  });

  it("gives each its own board skin", () => {
    const skins = VENUE_IDS.map((id) => build(id).skin);
    expect(new Set(skins).size).toBe(VENUE_IDS.length);
  });

  it("lights each its own way: by colour alone, and light by light", () => {
    const looks = VENUE_IDS.map((id) => {
      const venue = build(id);
      venue.show(at());
      return lights(venue).map((light) => {
        const ground = light instanceof THREE.HemisphereLight ? light.groundColor.getHex() : null;
        return {
          hue: JSON.stringify([light.type, light.color.getHex(), ground]),
          intensity: light.intensity,
          position: light.position.toArray(),
        };
      });
    });
    const palettes = looks.map((venue) => venue.map((l) => l.hue).sort());
    expect(new Set(palettes.map((p) => p.join())).size).toBe(VENUE_IDS.length);
    // No light is one another venue has too: same type, colour, strength and place.
    const all = looks.flat().map((light) => JSON.stringify(light));
    expect(new Set(all).size).toBe(all.length);
  });

  describe.each(VENUE_IDS)("%s", (id) => {
    it("stays lean: few draws, few triangles, one shadow and three lights", () => {
      const venue = build(id);
      let draws = 0;
      let triangles = 0;
      for (const mesh of meshes(venue)) {
        const copies = mesh instanceof THREE.InstancedMesh ? mesh.count : 1;
        const { index, attributes } = mesh.geometry;
        triangles += ((index?.count ?? attributes.position?.count ?? 0) / 3) * copies;
        const passes = Array.isArray(mesh.material) ? mesh.geometry.groups.length : 1;
        draws += passes * (mesh.castShadow ? 2 : 1);
      }
      expect(draws).toBeLessThan(100);
      expect(triangles).toBeLessThan(40_000);
      expect(lights(venue)).toHaveLength(3);
      expect(lights(venue).filter((l) => l.castShadow)).toHaveLength(1);
    });

    it("dims every light and everything that glows in a power cut", () => {
      const venue = build(id);
      const brightness = (level: number): number[] => {
        venue.show(at({ timeMs: 2500, level }));
        const glows = new Set<THREE.MeshBasicMaterial>();
        for (const mesh of meshes(venue)) {
          if (mesh.material instanceof THREE.MeshBasicMaterial) glows.add(mesh.material);
        }
        expect(glows.size).toBeGreaterThan(0);
        return [...lights(venue).map((l) => l.intensity), ...[...glows].map((g) => g.color.r)];
      };
      const full = brightness(1);
      const dim = brightness(0.2);
      expect(full.some((v) => v > 0)).toBe(true);
      full.forEach((v, i) => {
        expect(dim[i]).toBeCloseTo(v * 0.2, 9);
      });
    });

    it("frees everything it made", () => {
      const venue = build(id);
      const all = resources(venue);
      const freed = new Set<unknown>();
      for (const thing of all) thing.addEventListener("dispose", () => freed.add(thing));
      expect(all.size).toBeGreaterThan(20);
      venue.dispose();
      expect([...all].filter((thing) => !freed.has(thing))).toEqual([]);
      expect(venue.object.children).toHaveLength(0);
    });

    it("keeps its things out of the places for a crowd", () => {
      const venue = build(id);
      venue.show(at());
      venue.object.updateMatrixWorld(true);
      expect(venue.crowd.length).toBeGreaterThanOrEqual(2);
      for (const area of venue.crowd) {
        const free = new THREE.Box3(new THREE.Vector3(...area.min), new THREE.Vector3(...area.max));
        for (const mesh of meshes(venue).filter((m) => !isHazard(m))) {
          const box = new THREE.Box3().setFromObject(mesh);
          expect(box.intersectsBox(free), `${mesh.name || "a mesh"} in ${area.name}`).toBe(false);
        }
      }
    });

    it("puts the crowd in view, and never in front of the board or its surround", () => {
      const venue = build(id);
      const camera = new THREE.PerspectiveCamera(24, 16 / 9, 0.05, 30);
      camera.position.set(0, EYE_HEIGHT, OCHE_DISTANCE);
      camera.lookAt(0, BOARD_CENTRE_HEIGHT, 0);
      camera.updateMatrixWorld();
      const eye = camera.position;
      for (const { name, min, max } of venue.crowd) {
        let seen = false;
        const steps = [0, 0.25, 0.5, 0.75, 1];
        for (const u of steps) {
          for (const v of steps) {
            for (const w of steps) {
              const p = new THREE.Vector3(
                THREE.MathUtils.lerp(min[0], max[0], u),
                THREE.MathUtils.lerp(min[1], max[1], v),
                THREE.MathUtils.lerp(min[2], max[2], w),
              );
              const screen = p.clone().project(camera);
              seen ||= Math.abs(screen.x) < 1 && Math.abs(screen.y) < 1;
              // Where the line of sight through this point meets the board's plane.
              const reach = eye.z / (eye.z - p.z);
              const behind = p.sub(eye).multiplyScalar(reach).add(eye);
              const off = Math.hypot(behind.x, behind.y - BOARD_CENTRE_HEIGHT);
              expect(off, `${name} hides the board`).toBeGreaterThan(0.38);
            }
          }
        }
        expect(seen, `${name} is out of view`).toBe(true);
      }
    });

    it("sticks a missed dart in a surface near the wall, whatever it hits", () => {
      const venue = build(id);
      for (let x = -0.9; x <= 0.9; x += 0.03) {
        for (let y = -0.5; y <= 0.5; y += 0.03) {
          const z = venue.surfaceZAt(x, y);
          expect(z).toBeGreaterThan(WALL_Z - 0.09);
          expect(z).toBeLessThan(0.25);
        }
      }
    });
  });
});

describe("where a dart sticks", () => {
  it("is the Back Room's back panel, frame, open doors, brick or panelling", () => {
    const { surfaceZAt } = build("back-room");
    const panel = surfaceZAt(0.25, -0.15);
    expect(panel).toBeLessThan(0);
    expect(panel).toBeGreaterThan(WALL_Z);
    const frame = surfaceZAt(0.295, 0);
    expect(frame).toBeGreaterThan(0);
    // An open door comes further forward away from its hinge.
    const near = surfaceZAt(-0.32, 0);
    expect(near).toBeGreaterThan(frame);
    expect(surfaceZAt(-0.45, 0)).toBeGreaterThan(near);
    expect(surfaceZAt(0, 0.5)).toBe(WALL_Z);
    expect(surfaceZAt(0.9, 0)).toBe(WALL_Z);
    expect(surfaceZAt(0, -0.5)).toBeGreaterThan(WALL_Z);
  });

  it("is the Harbour Bar's lifebuoy, highest along the middle of its ring", () => {
    const { surfaceZAt } = build("harbour-bar");
    const middle = surfaceZAt(0.29, 0);
    expect(middle).toBeGreaterThan(0.02);
    expect(surfaceZAt(0, 0.25)).toBeLessThan(middle);
    expect(surfaceZAt(0.45, 0)).toBe(WALL_Z);
  });

  it("is the Ski Lodge's slice, or the logs, round from one to the next", () => {
    const { surfaceZAt } = build("ski-lodge");
    expect(surfaceZAt(0.26, 0)).toBeGreaterThan(WALL_Z);
    const heights = Array.from({ length: 40 }, (_, i) => surfaceZAt(0.6, -0.4 + i * 0.02));
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.025);
  });

  it("is the League Final's octagon, wider across its corners than its sides", () => {
    const { surfaceZAt } = build("league-final");
    const corner = Math.PI / 8;
    const r = 0.36;
    expect(surfaceZAt(r, 0)).toBeLessThan(0);
    expect(surfaceZAt(r * Math.cos(corner), r * Math.sin(corner))).toBeGreaterThan(0);
  });
});

describe("the League Final's camera flashes", () => {
  /** The first flash at its brightest, in milliseconds. */
  const FIRST_FLASH_MS = 435;

  it("go off in the hall at a known time, and never with reduced motion", () => {
    const venue = build("league-final");
    const flash = venue.object.getObjectByName("hazard-flash");
    if (!(flash instanceof THREE.Mesh)) throw new Error("the hall has no flash");
    const { color } = flash.material as THREE.MeshBasicMaterial;
    venue.show(at({ timeMs: 0 }));
    expect(flash.visible).toBe(false);
    venue.show(at({ timeMs: FIRST_FLASH_MS }));
    expect(flash.visible).toBe(true);
    expect(color.r).toBeGreaterThan(0.6);
    for (let timeMs = 0; timeMs < 60_000; timeMs += 50) {
      venue.show(at({ timeMs, reducedMotion: true }));
      expect(flash.visible, `a flash at ${timeMs} ms`).toBe(false);
    }
  });

  it("are clear of the board, and all in view above the line of help", () => {
    const eye = EYE_HEIGHT - BOARD_CENTRE_HEIGHT;
    // How much larger a flash looks than a thing of its size on the board's plane.
    const near = OCHE_DISTANCE / (OCHE_DISTANCE - FLASH_Z);
    // What the view shows of the board's plane, up and down from its centre, and across at 16:9.
    const high = OCHE_DISTANCE * Math.tan(THREE.MathUtils.degToRad(BASE_FOV_DEG / 2));
    const wide = (high * 16) / 9;
    const half = (FLASH_SIZE / 2) * near;
    for (let i = 0; i <= 20; i++) {
      for (const up of [0, 0.5, 0.999]) {
        const [x, y] = flashSeat([i / 20.001, up]);
        // Where it appears against the board's plane.
        const [seenX, seenY] = [x * near, eye + (y - eye) * near];
        expect(Math.hypot(seenX, seenY)).toBeGreaterThan(BOARD + 0.16);
        expect(Math.abs(seenX) + half).toBeLessThan(wide);
        // The help's text starts 40 of the window's 720 rows above its bottom edge.
        expect(-seenY + half).toBeLessThan(high * (1 - 80 / 720));
      }
    }
  });
});
