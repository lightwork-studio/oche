import type * as THREE from "three";
import type { BoardPose } from "../../core/play/board-motion";
import { dropped, type PlayState, poseOf } from "../../core/play/play";
import { MM } from "../board/board-mesh";
import { moveWithBoard, swingWithBoard } from "../dart";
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

/**
 * Moves the visit's darts on from where they landed, once `placeDarts` has them there. A dart in the board
 * goes with it, one in a surround that swings with the board swings too, and one that missed both stays
 * where it is. One that met something on its way falls to the floor and is gone.
 */
export function settleDarts(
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
