import * as THREE from "three";
import { afterAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_PLAY_TIMING } from "../../core/play/play";
import { MM } from "../board/board-mesh";
import { EYE_HEIGHT, releasePoint, verticalFovDeg } from "../camera";
import { BOARD_CENTRE_HEIGHT, OCHE_DISTANCE } from "../venue";
import { DRAW_BACK_MM, FOLLOW_THROUGH_MM, type HandPose } from "./hand-motion";
import { createHandView, flightScale, handScale } from "./hand-view";

const SIZES = [
  [1280, 720],
  [1024, 768],
  [800, 600],
  [600, 900],
  // Nearly square, where the board leaves the hand the least room.
  [1280, 1024],
  [900, 900],
  [768, 1024],
] as const;
const REST: HandPose = { back: 0, flick: 0, retreat: 0, holding: true };
const POSES: Readonly<Record<string, HandPose>> = {
  rest: REST,
  drawn: { ...REST, back: DRAW_BACK_MM, flick: -0.16 },
  release: { ...REST, back: DRAW_BACK_MM, flick: -0.16, holding: false },
  through: { back: -FOLLOW_THROUGH_MM, flick: 0.5, retreat: 0, holding: false },
  leaving: { back: -FOLLOW_THROUGH_MM, flick: 0.5, retreat: 0.5, holding: false },
  coming: { ...REST, retreat: 0.5 },
};
/** As far as the player can aim towards the board from the hand, and away: the hand follows. */
const limit = DEFAULT_PLAY_TIMING.aimLimitMm;
const AIMS = [
  { x: 0, y: 0 },
  ...[120, 150, 270].map((deg) => ({
    x: limit * Math.cos((deg * Math.PI) / 180),
    y: limit * Math.sin((deg * Math.PI) / 180),
  })),
];

const view = createHandView();
afterAll(() => view.dispose());

/** The oche's camera in a window of this size. */
function eye(width: number, height: number): THREE.PerspectiveCamera {
  const distance = Math.hypot(OCHE_DISTANCE, EYE_HEIGHT - BOARD_CENTRE_HEIGHT);
  const camera = new THREE.PerspectiveCamera(verticalFovDeg(width / height, distance));
  camera.aspect = width / height;
  camera.position.set(0, EYE_HEIGHT, OCHE_DISTANCE);
  camera.lookAt(0, BOARD_CENTRE_HEIGHT, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

describe.each(SIZES)("the hand at %ix%i", (width, height) => {
  const camera = eye(width, height);
  const raycaster = new THREE.Raycaster();
  const face = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  /** How far from the board's centre a point of the screen is on the board's face, in mm. */
  const fromCentre = ({ x, y }: { x: number; y: number }): number => {
    raycaster.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), camera);
    const hit = raycaster.ray.intersectPlane(face, new THREE.Vector3());
    if (hit === null) return Number.POSITIVE_INFINITY;
    return Math.hypot(hit.x, hit.y - BOARD_CENTRE_HEIGHT) / MM;
  };

  it("never covers the board, its numbers or anywhere the reticle can aim", () => {
    view.resize(width / height, camera.fov);
    for (const [name, pose] of Object.entries(POSES)) {
      for (const aim of AIMS) {
        view.show(pose, aim, 0);
        const points = view.footprint(0.015);
        const nearest = Math.min(...points.map(fromCentre));
        expect(nearest, `${name}, aiming at ${aim.x}, ${aim.y}`).toBeGreaterThan(limit);
      }
    }
  });

  it("shows the hand, the wrist and the sleeve, and leaves the view when it drops", () => {
    view.resize(width / height, camera.fov);
    view.show(REST, { x: 0, y: 0 }, 0);
    // It takes up a fair corner of the view, down to the view's edge where the sleeve leaves it.
    const points = view.footprint(0.015);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.12);
    expect(Math.max(...ys, ...xs)).toBeGreaterThan(0.99);
    view.show({ ...REST, retreat: 0.8 }, { x: 0, y: 0 }, 0);
    expect(view.footprint(0.015)).toEqual([]);
  });
});

it("keeps clear of the settings' button, in a window of any shape", () => {
  // The button in the corner (`.hud-gear` in hud.css), from the right and from below, in the HUD's unit.
  const button = { right: 18, bottom: 12, size: 36 };
  const height = 1000;
  // Straight ahead, and as far down and to the right as the aim goes: the nearest to the button.
  const aims = [AIMS[0], AIMS[3], { x: limit * Math.SQRT1_2, y: -limit * Math.SQRT1_2 }] as const;
  for (let aspect = 0.5; aspect < 1.7; aspect = Math.round(aspect * 25 + 1) / 25) {
    const width = aspect * height;
    const unit = Math.min(height / 720, width / 760);
    view.resize(aspect, eye(width, height).fov);
    const nearest = [REST, POSES.drawn ?? REST, POSES.through ?? REST].flatMap((pose) =>
      aims.flatMap((aim) => {
        view.show(pose, aim ?? { x: 0, y: 0 }, 0);
        return view.footprint(0.03).map(({ x, y }) => {
          const fromRight = ((1 - x) * width) / unit;
          const fromBelow = ((1 - y) * height) / unit;
          const away = (at: number, from: number) =>
            Math.max(from - at, at - from - button.size, 0);
          return Math.hypot(away(fromRight, button.right), away(fromBelow, button.bottom));
        });
      }),
    );
    expect(Math.min(...nearest), `in a window of ${aspect}:1`).toBeGreaterThan(3);
  }
}, 30_000);

it("frees every geometry and material of the hand, the sleeve and the held dart", () => {
  const own = createHandView();
  own.show(REST, { x: 0, y: 0 }, 0);
  const drawn: THREE.Object3D[] = [];
  const renderer = {
    autoClear: true,
    clearDepth: () => {},
    render: (s: THREE.Object3D) => drawn.push(s),
  };
  own.render(renderer as unknown as THREE.WebGLRenderer);
  const freed = vi.fn();
  const things = new Set<THREE.BufferGeometry | THREE.Material>();
  drawn[0]?.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    things.add(object.geometry);
    for (const material of [object.material].flat()) things.add(material);
  });
  expect(things.size).toBeGreaterThan(8);
  for (const thing of things) {
    (thing as THREE.EventDispatcher<{ dispose: object }>).addEventListener("dispose", () =>
      freed(thing),
    );
  }
  own.dispose();
  expect(new Set(freed.mock.calls.map(([thing]) => thing))).toEqual(things);
});

describe("the held dart", () => {
  it("has its point where the dart's flight starts, at the size the flight starts with", () => {
    for (const [width, height] of SIZES) {
      const aspect = width / height;
      const { fov } = eye(width, height);
      view.resize(aspect, fov);
      view.show(REST, { x: 0, y: 0 }, 0);
      const { x, y, z } = releasePoint(aspect, fov);
      const half = -z * Math.tan((fov * Math.PI) / 360);
      const at = { x: (1 + x / (half * aspect)) / 2, y: (1 - y / half) / 2 };
      const nearest = Math.min(
        ...view.footprint(0.002).map((p) => Math.hypot(p.x - at.x, p.y - at.y)),
      );
      expect(nearest).toBeLessThan(0.004);
      expect(flightScale(aspect, 0)).toBe(handScale(aspect));
      expect(flightScale(aspect, 1)).toBe(1);
    }
  });
});
