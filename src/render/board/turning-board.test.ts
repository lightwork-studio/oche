import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { NO_MODIFIERS } from "../../core/board/geometry";
import { GAME_CONTENT } from "../../core/content/game";
import type { HazardState, ShuffleState } from "../../core/content/hazards";
import { createPipeline } from "../../core/effects/pipeline";
import {
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayState,
  startPlay,
  stepPlay,
} from "../../core/play/play";
import { createRng } from "../../core/rng";
import { DEFAULT_THROW_PARAMS } from "../../core/throw/thrower";
import type { Vec2 } from "../../core/vec2";
import { flightPath, poseDart, turnWithBoard } from "../dart";
import { type BoardMesh, createBoardMesh, type LabelCanvas, MM } from "./board-mesh";

const STEP = 1000 / 60;
/** The board's centre in the world: the board mesh's object isn't moved in this test. */
const CENTRE = new THREE.Vector3(0, 0, 0);

/** A canvas stand-in for Node. The numbers are told apart by their meshes' names. */
function fakeCanvas(width: number, height: number): LabelCanvas {
  const ctx = {
    font: "",
    fillStyle: "",
    textAlign: "start",
    textBaseline: "alphabetic",
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetY: 0,
    clearRect() {},
    fillText() {},
    measureText: (text: string) => ({ width: text.length * 40 }) as TextMetrics,
  };
  return { width, height, getContext: () => ctx as never };
}

/** The number drawn nearest, by angle, to `point` (board millimetres, in front of the board). */
function drawnNumberAt(board: BoardMesh, point: Vec2): number {
  board.object.updateMatrixWorld(true);
  const face = board.object.getObjectByName("board-face");
  if (face === undefined) throw new Error("no board face");
  // Where the point is on the turned face, in the face's own millimetres.
  const local = face.worldToLocal(new THREE.Vector3(point.x * MM, point.y * MM, 0));
  const angle = Math.atan2(local.y, local.x);
  let best = { gap: Infinity, value: -1 };
  for (const child of face.children) {
    const match = /^number-(\d+)$/.exec(child.name);
    if (match === null) continue;
    const at = Math.atan2(child.position.y, child.position.x);
    const gap = Math.abs(Math.atan2(Math.sin(angle - at), Math.cos(angle - at)));
    if (gap < best.gap) best = { gap, value: Number(match[1]) };
  }
  return best.value;
}

describe("a turning board with its numbers shuffled", () => {
  it("draws every dart in the number play scored it in, as the board goes on turning", () => {
    const built = (level: number): HazardState => ({ visits: level * 2, level });
    const order = Array.from({ length: 20 }, (_, i) => (i * 7) % 20);
    const shuffle: ShuffleState = { ...built(3), places: order };
    const ids = ["spinning-board", "shuffled-numbers"];
    const config: PlayConfig = {
      board: NO_MODIFIERS,
      throw: {
        ...DEFAULT_THROW_PARAMS,
        sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 },
        scatterMm: 0,
      },
      effects: createPipeline(ids.map((id) => GAME_CONTENT.createEffect(id, id, { cap: 3 }))),
      seats: [HUMAN_SEAT],
      match: {},
      ...DEFAULT_PLAY_TIMING,
    };
    const rng = createRng("turning");
    let state: PlayState = startPlay(config, rng, [], {
      "spinning-board": built(3),
      "shuffled-numbers": shuffle,
    });
    const board = createBoardMesh(state.geometry, { createCanvas: fakeCanvas });
    const aims: Vec2[] = [
      { x: 0, y: 103 },
      { x: 60, y: 140 },
      { x: -80, y: 30 },
      { x: -40, y: -120 },
      { x: 100, y: -20 },
      { x: 20, y: -60 },
    ];
    let checked = 0;
    const scored = new Set<number>();
    for (let frame = 0; frame < 900; frame++) {
      const aim = aims[Math.floor(frame / 40) % aims.length] as Vec2;
      const input = { aim, breathe: false, throw: state.phase === "aiming" && state.phaseMs > 200 };
      state = stepPlay(state, config, input, STEP, rng).state;
      // What the scene does every frame: the board as play has it, turned as far as play says.
      board.update(state.geometry);
      board.turn(state.spinDeg);
      for (const dart of state.darts) {
        if (!dart.stuck || dart.hit.segment === null) continue;
        // As the scene draws it: posed where it landed, then turned with the board since.
        const model = new THREE.Object3D();
        const surface = new THREE.Vector3(dart.landing.x * MM, dart.landing.y * MM, 0);
        poseDart(model, flightPath(new THREE.Vector3(0.2, -0.3, 2.3), surface), 1, 0.4);
        turnWithBoard(model, CENTRE, state.spinDeg - dart.turnDeg);
        const tip = { x: model.position.x / MM, y: model.position.y / MM };
        expect(drawnNumberAt(board, tip)).toBe(dart.hit.segment);
        checked++;
        scored.add(dart.hit.segment);
      }
    }
    // Darts in several places, followed through most of a turn.
    expect(scored.size).toBeGreaterThan(3);
    expect(checked).toBeGreaterThan(500);
    expect(state.spinDeg).not.toBe(0);
    board.dispose();
  });
});
