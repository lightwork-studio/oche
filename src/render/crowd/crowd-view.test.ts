import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { CrowdReaction } from "../../audio/cues";
import { EYE_HEIGHT, verticalFovDeg } from "../camera";
import { BOARD_CENTRE_HEIGHT, OCHE_DISTANCE, type Venue } from "../venue";
import { createVenue, HALL_IDS, VENUE_IDS } from "../venues";
import { fakeCanvas } from "../venues/fake-canvas";
import { CROWD_START, type CrowdMood, REACTION_MS, react, settle, stepCrowd } from "./crowd-motion";
import { CROWD_AT_REST, type CrowdMoment, type CrowdView, createCrowdView } from "./crowd-view";
import { FIGURE } from "./figure";
import { withCrowd } from "./index";
import { CROWDS, standAt } from "./seats";

/** The board's outer edge, in metres. */
const BOARD = 0.226;
const WINDOWS = [
  [1280, 720],
  [1024, 768],
  [800, 600],
  [600, 900],
] as const;
const REACTIONS: readonly CrowdReaction[] = [
  { kind: "cheer", size: 1 },
  { kind: "applause", size: 0.8 },
  { kind: "groan", size: 0.8 },
];

const room = (id: Venue["id"]): Venue =>
  createVenue(id, { boardRadius: BOARD, createCanvas: fakeCanvas });
const at = (timeMs = 0, reducedMotion = false) => ({ timeMs, level: 1, reducedMotion });
const mood = (part: Partial<CrowdMood>): CrowdMoment => ({
  mood: { ...CROWD_START, ...part },
  fanfares: [],
});

function meshesOf(root: THREE.Object3D): THREE.InstancedMesh[] {
  const found: THREE.InstancedMesh[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) found.push(o);
  });
  return found;
}

/** Every corner of every figure in the world. */
function* corners(root: THREE.Object3D): Generator<THREE.Vector3> {
  const place = new THREE.Matrix4();
  const corner = new THREE.Vector3();
  for (const mesh of meshesOf(root)) {
    const position = mesh.geometry.getAttribute("position");
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, place);
      if (place.determinant() === 0) continue;
      for (let k = 0; k < position.count; k++) {
        yield corner.fromBufferAttribute(position, k).applyMatrix4(place);
      }
    }
  }
}

interface DrawnArm {
  readonly elbow: THREE.Vector3;
  readonly hand: THREE.Vector3;
  /** Where the forearm points. */
  readonly points: THREE.Vector3;
}

/** Every arm as it is drawn, in metres at life size. */
function armsOf(root: THREE.Object3D, id: Venue["id"]): DrawnArm[] {
  const { places } = CROWDS[id];
  // Two parts come twice for everybody: first the upper arms, then the forearms.
  const forearms = meshesOf(root).filter((m) => m.count === places.length * 2)[1];
  if (forearms === undefined) throw new Error("no forearms");
  const place = new THREE.Matrix4();
  return Array.from({ length: forearms.count }, (_, i) => {
    const size = places[Math.floor(i / 2)]?.size ?? Number.NaN;
    forearms.getMatrixAt(i, place);
    const elbow = new THREE.Vector3().applyMatrix4(place).divideScalar(size);
    const hand = new THREE.Vector3(0, -FIGURE.forearm, 0).applyMatrix4(place).divideScalar(size);
    return { elbow, hand, points: hand.clone().sub(elbow).normalize() };
  });
}

/** What becomes of a crowd at rest: what happens to it, and how many milliseconds in. */
type Story = readonly (readonly [atMs: number, happens: (mood: CrowdMood) => CrowdMood])[];

/**
 * The most any drawn arm does from one step to the next, until `story` is over with everybody. With `begun`
 * it is drawn from just before the last thing that happens, because the way there is another story's.
 */
function quickestArm(
  view: CrowdView,
  id: Venue["id"],
  story: Story,
  { reducedMotion, begun }: { readonly reducedMotion: boolean; readonly begun: boolean },
) {
  const STEP = 1000 / 60;
  const from = begun ? (story[1]?.[0] ?? 0) - 2 * STEP : 0;
  const most = { elbow: 0, hand: 0, turn: 0 };
  let now: CrowdMood = { ...CROWD_START, energy: 1 };
  let last: readonly DrawnArm[] = [];
  let next = 0;
  for (let t = 0; next < story.length || now.reactions.length > 0; t += STEP) {
    for (; t >= (story[next]?.[0] ?? Number.POSITIVE_INFINITY); next++) {
      now = story[next]?.[1](now) ?? now;
    }
    if (t >= from) {
      view.show({ mood: now, fanfares: [] }, at(t, reducedMotion));
      const arms = armsOf(view.object, id);
      last.forEach((was, i) => {
        const is = arms[i] ?? was;
        most.elbow = Math.max(most.elbow, is.elbow.distanceTo(was.elbow));
        most.hand = Math.max(most.hand, is.hand.distanceTo(was.hand));
        most.turn = Math.max(most.turn, is.points.angleTo(was.points));
      });
      last = arms;
    }
    now = stepCrowd(now, { tension: 0, energy: 1 }, STEP);
  }
  return most;
}

/** Where every figure's parts are, as numbers. */
const places = (root: THREE.Object3D): number[][] =>
  meshesOf(root).map((mesh) => [...mesh.instanceMatrix.array].map((n) => n + 0));

const highest = (root: THREE.Object3D): number => {
  let most = 0;
  for (const { y } of corners(root)) most = Math.max(most, y);
  return most;
};

describe.each([...VENUE_IDS, ...HALL_IDS])("the crowd at %s", (id) => {
  it("stands where the venue has room for it", () => {
    const { crowd: areas } = room(id);
    const crowd = createCrowdView(id, BOARD);
    const boxes = areas.map(
      ({ min, max }) => new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)),
    );
    const outside: string[] = [];
    for (const p of corners(crowd.object)) {
      if (!boxes.some((box) => box.containsPoint(p))) {
        outside.push(
          p
            .toArray()
            .map((n) => n.toFixed(3))
            .join(" "),
        );
      }
    }
    expect(outside).toEqual([]);
  });

  it.each([
    ["the board", BOARD],
    ["a larger board", BOARD * 1.1],
  ])("never comes in front of %s, whatever it does", (_, radius) => {
    const crowd = createCrowdView(id, radius);
    let closest = Number.POSITIVE_INFINITY;
    const look = (moment: CrowdMoment, timeMs: number): void => {
      crowd.show(moment, at(timeMs));
      for (const p of corners(crowd.object)) {
        const reach = OCHE_DISTANCE / (OCHE_DISTANCE - p.z);
        const y = EYE_HEIGHT + (p.y - EYE_HEIGHT) * reach - BOARD_CENTRE_HEIGHT;
        closest = Math.min(closest, Math.hypot(p.x * reach, y));
      }
    };
    for (const reaction of REACTIONS) {
      for (let ageMs = 100; ageMs < REACTION_MS[reaction.kind]; ageMs += 170) {
        look(
          mood({ reactions: [{ ...reaction, ageMs, endingMs: null }], lean: 1, energy: 1 }),
          ageMs * 7,
        );
      }
    }
    for (let t = 0; t < 30_000; t += 700) look(mood({ lean: (t / 700) % 2, energy: 1 }), t);
    expect(closest).toBeGreaterThan(radius + 0.015);
  });

  it("is seen in every shape of window", () => {
    for (const [width, height] of WINDOWS) {
      const aspect = width / height;
      const eye = new THREE.Vector3(0, EYE_HEIGHT, OCHE_DISTANCE);
      const centre = new THREE.Vector3(0, BOARD_CENTRE_HEIGHT, 0);
      const camera = new THREE.PerspectiveCamera(
        verticalFovDeg(aspect, eye.distanceTo(centre)),
        aspect,
        0.05,
        30,
      );
      camera.position.copy(eye);
      camera.lookAt(centre);
      camera.updateMatrixWorld();
      const heads = CROWDS[id].places.filter(({ x, y }) => {
        const p = new THREE.Vector3(x, BOARD_CENTRE_HEIGHT + y, 0).project(camera);
        return Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.98;
      });
      expect(heads.length, `heads at ${width}x${height}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("raises its hands for a cheer, and shows the same people the same way every time", () => {
    const [a, b] = [createCrowdView(id, BOARD), createCrowdView(id, BOARD)];
    const resting = highest(a.object);
    const cheer = mood({ reactions: [{ kind: "cheer", size: 1, ageMs: 900, endingMs: null }] });
    b.show(mood({ energy: 1 }), at(12_345));
    for (const view of [a, b]) view.show(cheer, at(5000));
    expect(highest(a.object)).toBeGreaterThan(resting + 0.04);
    expect(places(b.object)).toEqual(places(a.object));
    b.show(
      mood({ reactions: [{ kind: "cheer", size: 1, ageMs: 1000, endingMs: null }] }),
      at(5100),
    );
    expect(places(b.object)).not.toEqual(places(a.object));
  });

  /** Moments all through a reaction: on its way up, at its height and on its way down. */
  const MOMENTS = [60, 120, 200, 400, 700, 1000, 1500, 2100, 2700];
  const stories: readonly (readonly [string, readonly Story[]])[] = REACTIONS.flatMap((first) => {
    const begin = [0, (m: CrowdMood) => react(m, first)] as const;
    return [
      [first.kind, [[begin]]] as const,
      [`${first.kind}, broken off`, MOMENTS.map((ms): Story => [begin, [ms, settle]])] as const,
      ...REACTIONS.map((second) => {
        const story = (ms: number): Story => [begin, [ms, (m) => react(m, second)]];
        return [`${first.kind}, then ${second.kind}`, MOMENTS.map(story)] as const;
      }),
      ...REACTIONS.map((second) => {
        const story = (ms: number): Story => [
          begin,
          [ms, (m) => react(m, second)],
          [ms + 150, settle],
        ];
        return [`${first.kind}, then ${second.kind}, broken off`, [200, 1000].map(story)] as const;
      }),
    ];
  });

  it.each(stories)("draws no arm that jerks: %s", (_, told) => {
    const view = createCrowdView(id, BOARD);
    for (const reducedMotion of [false, true]) {
      const most = told.map((story) =>
        quickestArm(view, id, story, { reducedMotion, begun: story.length > 1 }),
      );
      const [elbow, hand, turn] = (["elbow", "hand", "turn"] as const).map((what) =>
        Math.max(...most.map((m) => m[what])),
      );
      // A fifth of a metre at life size is under a tenth as it is drawn. Raising an arm takes at
      // least ten steps, and a forearm turns half way round in it.
      expect(elbow).toBeLessThan(reducedMotion ? 0.08 : 0.2);
      expect(hand).toBeLessThan(reducedMotion ? 0.08 : 0.2);
      expect(turn).toBeLessThan(((reducedMotion ? 20 : 50) * Math.PI) / 180);
      // The arms were seen moving.
      expect(hand).toBeGreaterThan(0.02);
    }
    view.dispose();
  });

  it("stands still at rest with reduced motion, and throws nothing", () => {
    const view = createCrowdView(id, BOARD);
    const fanfares = [{ kind: "checkout", ageMs: 900 }] as const;
    view.show({ mood: CROWD_START, fanfares }, at(1000, true));
    const before = places(view.object);
    const air = meshesOf(view.object).find((m) => m.name === "fanfare");
    expect(air?.count).toBe(0);
    view.show({ mood: CROWD_START, fanfares }, at(4321, true));
    expect(places(view.object)).toEqual(before);
    view.show({ mood: CROWD_START, fanfares }, at(4321));
    expect(air?.count).toBeGreaterThan(0);
  });

  it("costs few draws and triangles, no light and no shadow", () => {
    const view = createCrowdView(id, BOARD);
    const meshes = meshesOf(view.object);
    expect(meshes.length).toBeLessThanOrEqual(12);
    const triangles = meshes.reduce(
      (sum, m) => sum + ((m.geometry.getIndex()?.count ?? 0) / 3) * m.count,
      0,
    );
    expect(triangles).toBeLessThan(70_000);
    expect(meshes.some((m) => m.castShadow || m.receiveShadow)).toBe(false);
    view.object.traverse((o) => expect(o).not.toBeInstanceOf(THREE.Light));
  });

  it("dims with the room", () => {
    const view = createCrowdView(id, BOARD);
    view.show(CROWD_AT_REST, { timeMs: 0, level: 0.2, reducedMotion: false });
    for (const { material } of meshesOf(view.object)) {
      expect((material as THREE.ShaderMaterial).uniforms.level?.value).toBe(0.2);
    }
  });

  it("is part of its room, and freed with it", () => {
    const venue = withCrowd(room(id), { boardRadius: BOARD });
    const meshes = meshesOf(venue.object).filter(
      (m) => m.name === "crowd-part" || m.name === "fanfare",
    );
    expect(meshes.length).toBeGreaterThan(5);
    const freed = new Set<unknown>();
    const owned = new Set<THREE.EventDispatcher<{ dispose: object }>>();
    for (const mesh of meshes) {
      for (const thing of [mesh, mesh.geometry, mesh.material as THREE.Material]) {
        owned.add(thing as unknown as THREE.EventDispatcher<{ dispose: object }>);
      }
    }
    for (const thing of owned) thing.addEventListener("dispose", () => freed.add(thing));
    venue.show({
      timeMs: 0,
      level: 1,
      reducedMotion: false,
      boardTurnDeg: 0,
      crowd: mood({ reactions: [{ kind: "cheer", size: 1, ageMs: 900, endingMs: null }] }),
    });
    const cheering = places(venue.object);
    venue.show({ timeMs: 0, level: 1, reducedMotion: false, boardTurnDeg: 0 });
    expect(places(venue.object)).not.toEqual(cheering);
    venue.dispose();
    expect([...owned].filter((thing) => !freed.has(thing))).toEqual([]);
    expect(venue.object.children).toHaveLength(0);
  });
});

/** The lowest that anybody's figure reaches, by how far left or right in the room they are. */
const lowest = (view: CrowdView, near: number): number => {
  let least = Number.POSITIVE_INFINITY;
  for (const { x, y, z } of corners(view.object)) {
    if (z < -2 && Math.abs(x - near) < 0.45) least = Math.min(least, y);
  }
  return least;
};

describe("whoever is seen down to the floor", () => {
  it("stands on it: the players at the hall's other boards", () => {
    const view = createCrowdView("sports-hall", BOARD);
    const far = CROWDS["sports-hall"].places.filter(({ z }) => z < 0);
    expect(far).toHaveLength(6);
    for (const place of far) {
      const [x] = standAt(place);
      expect(lowest(view, x)).toBeGreaterThan(0);
      expect(lowest(view, x)).toBeLessThan(0.03);
    }
    view.dispose();
  });
});
