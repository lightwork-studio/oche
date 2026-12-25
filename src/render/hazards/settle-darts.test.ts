import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBoardGeometry } from "../../core/board/geometry";
import type { Hit } from "../../core/board/hit-test";
import type { PlayState, ThrownDart } from "../../core/play/play";
import { dartPoses, flightPath, poseDart } from "../dart";
import { DROP_MS } from "./room-pieces";
import { showDarts } from "./settle-darts";

const REST = { turnDeg: 0, shift: { x: 0, y: 0 } };
const MISS: Hit = { ring: "miss", segment: null, score: 0 };
const HAND = new THREE.Vector3(0, -0.2, 2);
const T20: Hit = { ring: "treble", segment: 20, score: 60 };

const dart = (hit: Hit, landing: { x: number; y: number }): ThrownDart => ({
  reticle: landing,
  landing,
  ...REST,
  hit,
  points: hit.score,
  stuck: true,
  outcome: "scored",
  timedOut: false,
});

/** Where the darts are drawn, and whether they are, `phaseMs` into `phase`, with the board turned by 90. */
function settled(darts: readonly ThrownDart[], phase: PlayState["phase"], phaseMs: number) {
  const models = darts.map(() => new THREE.Object3D());
  showDarts(
    models,
    { darts, geometry: createBoardGeometry(), phase, phaseMs },
    {
      poses: dartPoses({ darts, phaseMs }, 400, darts.length),
      pathFor: (_, { x, y }) => flightPath(HAND, new THREE.Vector3(x / 1000, y / 1000, 0)),
      sizeAt: (progress) => 3 - 2 * progress,
    },
    {
      centre: new THREE.Vector3(),
      pose: { turnDeg: 90, shift: { x: 30, y: 0 } },
      radius: 0.225,
      swingRadius: 0.35,
    },
  );
  return models.map((m) => ({
    shown: m.visible,
    x: m.position.x,
    y: m.position.y,
    size: m.scale.x,
  }));
}

describe("the darts of a visit", () => {
  const top = { x: 0, y: 103 };
  const near = (at: number) => expect.closeTo(at, 2);

  it("go with the board, or with what swings along, and stay put beyond", () => {
    const [stuck, beside, wide] = settled(
      [dart(T20, top), dart(MISS, { x: 0, y: 300 }), dart(MISS, { x: 0, y: 500 })],
      "aiming",
      100,
    );
    expect(stuck?.x).toBeCloseTo(0.133, 2);
    expect(stuck?.y).toBeCloseTo(0, 2);
    expect(beside).toEqual({ shown: true, x: near(0.03), y: near(0.3), size: 1 });
    expect(wide).toEqual({ shown: true, x: near(0), y: near(0.5), size: 1 });
  });

  it("fly on their own, whatever the board does, and get to their size on the way", () => {
    const [flying] = settled([{ ...dart(T20, top), stuck: false }], "flight", 200);
    const path = flightPath(HAND, new THREE.Vector3(top.x / 1000, top.y / 1000, 0));
    const model = new THREE.Object3D();
    poseDart(model, path, 0.5, 0);
    expect(flying).toEqual({ shown: true, x: model.position.x, y: model.position.y, size: 2 });
  });

  it("fall to the floor when something was in the way, and stay gone", () => {
    // Over the treble 20, but it scored nothing: it met the sign.
    const met = dart(MISS, top);
    const [falling] = settled([met], "aiming", 200);
    expect(falling?.shown).toBe(true);
    expect(falling?.x).toBe(0);
    expect(falling?.y).toBeLessThan(0.103 - 0.1);
    expect(settled([met], "aiming", DROP_MS + 1)[0]?.shown).toBe(false);
    // It doesn't fall again when the next dart lands, nor when the leg ends.
    expect(settled([met, dart(T20, top)], "aiming", 0).map((d) => d.shown)).toEqual([false, true]);
    expect(settled([met], "leg-over", 0)[0]?.shown).toBe(false);
  });
});
