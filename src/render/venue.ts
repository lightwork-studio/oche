import type * as THREE from "three";
import type { BoardSkin } from "./board/skins";
import type { CrowdMoment } from "./crowd/crowd-view";

/**
 * What a venue is: the room around the board, with its board skin, its lights and its signature
 * visual hazard. The four venues are in `venues/`, one file each, and `venues/index.ts` finds one
 * by its ID.
 *
 * Units are metres. The floor is y = 0, the board face is the plane z = 0 with its centre at
 * (0, BOARD_CENTRE_HEIGHT, 0), the wall is the plane z = WALL_Z, and the player's eye is at
 * z = OCHE_DISTANCE. At 16:9 the view covers about 0.92 m either side of the board's centre and
 * 0.52 m above and below it at the wall, so what makes a venue its own has to be in there. The HUD
 * covers the left edge from the top to just below the middle, the top right corner in a run, and
 * the middle of the top edge.
 */

/** Regulation height of the board's centre above the floor, in metres. */
export const BOARD_CENTRE_HEIGHT = 1.73;
/** Regulation distance from the board face to the oche, along the floor, in metres. */
export const OCHE_DISTANCE = 2.37;
/** How far the wall sits behind the board face, in metres. */
export const WALL_Z = -0.062;

/** The four venues. A ladder's venues refer to their scenes by these IDs. */
export type VenueId = "back-room" | "harbour-bar" | "ski-lodge" | "league-final";

/**
 * The halls a career's tour plays in: the leisure centre, and the big stage as each kind of event dresses
 * it. They aren't on the ladder, and have no hazard of their own.
 */
export type HallId =
  "sports-hall" | "stage-tour" | "stage-thursday" | "stage-seaside" | "stage-world";

/** Every room with a board in it. */
export type RoomId = VenueId | HallId;

/** How far something has moved across the wall, in metres. */
export interface Shift {
  readonly x: number;
  readonly y: number;
}

/** What the room shows in one frame. */
export interface RoomMoment {
  /**
   * The scene's clock in milliseconds: fixed steps since the page started. It runs on under a
   * menu, and stands still while the game is paused.
   */
  readonly timeMs: number;
  /** The share of full brightness the room's lights have, from 0 to 1 (`flicker.ts`). */
  readonly level: number;
  readonly reducedMotion: boolean;
  /** How far the board is turned from rest, in degrees clockwise. */
  readonly boardTurnDeg: number;
  /** How far the board has swung from where it hangs, in metres. Not at all when left out. */
  readonly boardShift?: Shift;
  /** What the crowd is up to (`crowd/`). At rest when left out. */
  readonly crowd?: CrowdMoment;
  /** Somebody walking on, before the match. Only the big stage has lights for it. */
  readonly entrance?: Entrance | null;
}

/** The room's lights in a player's own colour, while they walk on. */
export interface Entrance {
  /** The colour, as "#rrggbb". */
  readonly colour: string;
  /** How far the lights have gone over to it, from 0 to 1. */
  readonly share: number;
  /** How long it has gone on, in milliseconds. */
  readonly ms: number;
}

/** A box in the room, in metres, that a venue keeps free of its own things. */
export interface CrowdArea {
  readonly name: string;
  readonly min: readonly [x: number, y: number, z: number];
  readonly max: readonly [x: number, y: number, z: number];
}

export interface Venue {
  readonly id: RoomId;
  /** Everything in the room but the board and the darts, its lights included. */
  readonly object: THREE.Object3D;
  /** How the board looks here. */
  readonly skin: BoardSkin;
  /** The colour of the dark beyond the room's walls. */
  readonly background: number;
  /** How strong the room's reflections and glow are at full light (`Scene.environmentIntensity`). */
  readonly environmentIntensity: number;
  /**
   * Where the crowd stands (`crowd/seats.ts`): in view, clear of everything the venue builds, and
   * never between the player's eye and the board or its surround.
   */
  readonly crowd: readonly CrowdArea[];
  /**
   * The z of the first surface a dart that misses the board meets at (x, y), in metres from the
   * board's centre: the surround or the wall. It only says how deep the drawn dart sticks. Where a
   * dart lands is the core's decision, the same at every venue. `shift` is how far the board has
   * swung by then, for a surround that swings with it.
   */
  surfaceZAt(x: number, y: number, shift?: Shift): number;
  /**
   * How far out from the board's centre things swing with it, in metres. Left out where only the
   * board does.
   */
  readonly swingRadius?: number;
  /** Sets the lights, what moves and the signature hazard for one frame. A pure function of `at`. */
  show(at: RoomMoment): void;
  /** Frees every geometry, material, texture and light the venue owns. */
  dispose(): void;
}

/** What a canvas for a texture needs. A DOM canvas in the game, a stand-in in unit tests. */
export type TextureCanvas = (width: number, height: number) => HTMLCanvasElement;

export interface VenueOptions {
  /** The board's outer edge in metres, which sizes the surround. */
  readonly boardRadius: number;
  /** Makes the canvases the textures are drawn on. Defaults to a DOM canvas. */
  readonly createCanvas?: TextureCanvas;
}
