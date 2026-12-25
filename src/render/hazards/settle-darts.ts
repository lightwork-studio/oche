import type * as THREE from "three";
import type { BoardPose } from "../../core/play/board-motion";
import { dropped, type PlayState, poseOf } from "../../core/play/play";
import { MM } from "../board/board-mesh";
import { type DartPose, moveWithBoard, placeDarts, swingWithBoard } from "../dart";
import { dropDart } from "./room-pieces";

export interface BoardOnShow {
  /** Where the board's centre hangs at rest, in the world. */
  readonly centre: THREE.Vector3;
  /** How the board hangs as it is drawn now. */
  readonly pose: BoardPose;
  /** How far from its middle the board goes, and what swings along with it, in metres. */
  readonly radius: number;
  readonly swingRadius: number;
}

export interface DartsDrawn {
  /** Each dart as it landed, or as far as it has flown. */
  readonly poses: readonly (DartPose | null)[];
  /** A dart's path, kept while it stays in. */
  readonly pathFor: Parameters<typeof placeDarts>[2];
  /** A dart's size so far along its flight. */
  readonly sizeAt: (progress: number) => number;
}

/** Draws the visit's darts as they are now: those in the air on their way, the others where the board took them. */
export function showDarts(
  models: readonly THREE.Object3D[],
  state: Parameters<typeof settleDarts>[1],
  { poses, pathFor, sizeAt }: DartsDrawn,
  board: BoardOnShow,
): void {
  placeDarts(models, poses, pathFor);
  models.forEach((model, i) => {
    model.scale.setScalar(sizeAt(poses[i]?.progress ?? 1));
  });
  settleDarts(models, state, board);
}

/**
 * Moves the visit's darts on from where they landed. A dart in the board
 * goes with it, one in a surround that swings with the board swings too, and one that missed both stays
 * where it is. One that met something on its way falls to the floor and is gone.
 */
function settleDarts(
  models: readonly THREE.Object3D[],
  { darts, geometry, phase, phaseMs }: Pick<PlayState, "darts" | "geometry" | "phase" | "phaseMs">,
  { centre, pose, radius, swingRadius }: BoardOnShow,
): void {
  darts.forEach((dart, i) => {
    const model = models[i];
    if (model === undefined || !dart.stuck) return;
    if (dropped(dart, geometry)) {
      // Only the dart thrown last can still be falling.
      const falls = i === darts.length - 1 && phase !== "leg-over";
      dropDart(model, falls ? phaseMs : Number.POSITIVE_INFINITY);
      return;
    }
    const then = poseOf(dart);
    const { x, y } = dart.landing;
    const away = Math.hypot(x - then.shift.x, y - then.shift.y) * MM;
    if (away <= radius) moveWithBoard(model, centre, then, pose);
    else if (away <= swingRadius) swingWithBoard(model, then.shift, pose.shift);
  });
}
