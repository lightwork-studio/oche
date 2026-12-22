import * as THREE from "three";
import { createRng, type Rng } from "../core/rng";

/**
 * The first venue blockout: a brick back wall, a wooden cabinet with its doors open and chalk
 * score panels inside them, and the board light. Every texture is drawn on a canvas here, so the
 * scene needs no asset files.
 *
 * Units are metres. The wall is the plane z = 0 minus the cabinet's depth, and x = 0 is the
 * middle of the board.
 */

/** Regulation height of the board's centre above the floor, in metres. */
export const BOARD_CENTRE_HEIGHT = 1.73;
/** Regulation distance from the board face to the oche, along the floor, in metres. */
export const OCHE_DISTANCE = 2.37;
/** How far the wall sits behind the board face, in metres. */
export const WALL_Z = -0.062;

/** The cabinet's size, in metres. Its back panel reaches this far past the board's edge. */
const CABINET_MARGIN = 0.055;
const FRAME_DEPTH = 0.1;
const FRAME_THICKNESS = 0.024;
const BACK_DEPTH = 0.016;
/** How far the doors stand open, in degrees from closed. */
const DOOR_OPEN_DEG = 148;

/**
 * The z of the first surface a dart flying at the wall meets at (x, y), in metres from the board
 * centre: the board face (z = 0), the cabinet's back panel, the front of its frame, the chalk
 * panel of an open door, or the wall. `boardRadius` is the board's outer edge in metres, as for
 * `createVenue`.
 */
export function surfaceZAt(x: number, y: number, boardRadius: number): number {
  if (Math.hypot(x, y) <= boardRadius) return 0;
  const half = boardRadius + CABINET_MARGIN;
  const outer = half + FRAME_THICKNESS;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  if (ax <= half && ay <= half) return WALL_Z + BACK_DEPTH;
  if (ax <= outer && ay <= outer) return WALL_Z + FRAME_DEPTH;
  if (ay <= outer && ax > outer) {
    // The doors swing out into the room from hinges on the frame's front edge, as wide as the
    // frame, and slope towards the player.
    const open = ((180 - DOOR_OPEN_DEG) * Math.PI) / 180;
    const reach = ax - outer;
    if (reach <= outer * Math.cos(open)) return WALL_Z + FRAME_DEPTH + reach * Math.tan(open);
  }
  return WALL_Z;
}

export interface Venue {
  readonly object: THREE.Object3D;
  dispose(): void;
}

/**
 * Builds the venue around a board centred at (0, BOARD_CENTRE_HEIGHT, 0). `boardRadius` is the
 * board's outer edge in metres, which sizes the cabinet.
 *
 * The textures use their own fixed seed rather than the scene's `rng`. The room is set dressing,
 * not game state: it should look the same in every run, and drawing it must not take numbers
 * from the run's stream, or adding a brick would change every later throw.
 */
export function createVenue(boardRadius: number): Venue {
  const object = new THREE.Group();
  object.name = "venue";
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(thing: T): T => {
    owned.push(thing);
    return thing;
  };
  const rng = createRng("venue:back-room");

  // Back wall.
  const brick = drawBricks(rng);
  const brickMap = own(canvasTexture(brick.colour, true));
  const brickBump = own(canvasTexture(brick.bump, false));
  const wallSize = { width: 7, height: 4 };
  for (const texture of [brickMap, brickBump]) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(wallSize.width / BRICK_TILE.width, wallSize.height / BRICK_TILE.height);
  }
  const wall = new THREE.Mesh(
    own(new THREE.PlaneGeometry(wallSize.width, wallSize.height)),
    own(
      new THREE.MeshStandardMaterial({
        map: brickMap,
        bumpMap: brickBump,
        bumpScale: 1.6,
        roughness: 0.95,
      }),
    ),
  );
  wall.name = "back-wall";
  wall.position.set(0, wallSize.height / 2, WALL_Z);
  wall.receiveShadow = true;
  object.add(wall);

  // Cabinet: a back panel, a frame around it and two open doors.
  const wood = own(
    new THREE.MeshStandardMaterial({
      map: own(canvasTexture(drawWood(rng), true)),
      roughness: 0.55,
      metalness: 0,
    }),
  );
  const backing = own(new THREE.MeshStandardMaterial({ color: 0x1b1512, roughness: 0.9 }));
  const half = boardRadius + CABINET_MARGIN;
  const frameDepth = FRAME_DEPTH;
  const frameThickness = FRAME_THICKNESS;
  const backDepth = BACK_DEPTH;
  const cabinet = new THREE.Group();
  cabinet.name = "cabinet";
  cabinet.position.set(0, BOARD_CENTRE_HEIGHT, 0);
  object.add(cabinet);

  const box = (
    w: number,
    h: number,
    d: number,
    material: THREE.Material | THREE.Material[],
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(own(new THREE.BoxGeometry(w, h, d)), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  const back = box(half * 2, half * 2, backDepth, backing);
  back.position.z = WALL_Z + backDepth / 2;
  cabinet.add(back);

  const frontZ = WALL_Z + frameDepth;
  const frameZ = WALL_Z + frameDepth / 2;
  const outer = half + frameThickness;
  for (const side of [-1, 1]) {
    const upright = box(frameThickness, outer * 2, frameDepth, wood);
    upright.position.set(side * (half + frameThickness / 2), 0, frameZ);
    cabinet.add(upright);
    const rail = box(outer * 2, frameThickness, frameDepth, wood);
    rail.position.set(0, side * (half + frameThickness / 2), frameZ);
    cabinet.add(rail);
  }

  const chalk = own(
    new THREE.MeshStandardMaterial({
      map: own(canvasTexture(drawChalkPanel(rng), true)),
      roughness: 0.92,
    }),
  );
  const doorWidth = outer;
  const doorThickness = 0.018;
  // Box faces are +x, -x, +y, -y, +z, -z. A closed door's -z face looks at the board, so the
  // chalk panel goes there and faces the room once the door is open.
  const doorFaces = [wood, wood, wood, wood, wood, chalk];
  const openDeg = DOOR_OPEN_DEG;
  for (const side of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.position.set(side * outer, 0, frontZ);
    hinge.rotation.y = (side * openDeg * Math.PI) / 180;
    const door = box(doorWidth, outer * 2, doorThickness, doorFaces);
    door.position.set(-side * (doorWidth / 2), 0, doorThickness / 2);
    hinge.add(door);
    cabinet.add(hinge);
  }

  return {
    object,
    dispose() {
      for (const thing of owned) thing.dispose();
      owned.length = 0;
      object.clear();
    },
  };
}

/** The size of the wall that one brick texture covers, in metres. */
const BRICK_TILE = { width: 1.2, height: 0.6 };
const PX_PER_M = 850;

function canvas(
  width: number,
  height: number,
): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d");
  if (!ctx) {
    throw new Error("no 2D canvas context for the venue textures");
  }
  return { canvas: c, ctx };
}

function canvasTexture(source: HTMLCanvasElement, colour: boolean): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(source);
  if (colour) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  texture.anisotropy = 8;
  return texture;
}

/** Old, dark brick in running bond: a colour map and a bump map that sinks the mortar. */
function drawBricks(rng: Rng): { colour: HTMLCanvasElement; bump: HTMLCanvasElement } {
  const width = Math.round(BRICK_TILE.width * PX_PER_M);
  const height = Math.round(BRICK_TILE.height * PX_PER_M);
  const colour = canvas(width, height);
  const bump = canvas(width, height);
  const courses = 8;
  const perCourse = 5;
  const brickW = width / perCourse;
  const brickH = height / courses;
  const mortar = Math.round(0.011 * PX_PER_M);

  colour.ctx.fillStyle = "#2a2624";
  colour.ctx.fillRect(0, 0, width, height);
  bump.ctx.fillStyle = "#000";
  bump.ctx.fillRect(0, 0, width, height);

  for (let row = 0; row < courses; row++) {
    const offset = row % 2 === 0 ? 0 : brickW / 2;
    // One extra brick per course, so the half bricks wrap across the tile's edge.
    for (let i = -1; i < perCourse; i++) {
      const x = offset + i * brickW + mortar / 2;
      const y = row * brickH + mortar / 2;
      const w = brickW - mortar;
      const h = brickH - mortar;
      const tone = rng.next();
      const r = Math.round(70 + tone * 34);
      const g = Math.round(34 + tone * 16 + rng.next() * 6);
      const b = Math.round(26 + tone * 10);
      colour.ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      colour.ctx.fillRect(x, y, w, h);
      const lift = Math.round(170 + rng.next() * 60);
      bump.ctx.fillStyle = `rgb(${lift}, ${lift}, ${lift})`;
      bump.ctx.fillRect(x, y, w, h);
      // Pitting and soot.
      for (let k = 0; k < 40; k++) {
        const px = x + rng.next() * w;
        const py = y + rng.next() * h;
        const size = 1 + rng.next() * 3;
        const dark = rng.next() < 0.6;
        colour.ctx.fillStyle = dark ? "rgba(20, 12, 10, 0.35)" : "rgba(170, 120, 95, 0.25)";
        colour.ctx.fillRect(px, py, size, size);
        bump.ctx.fillStyle = dark ? "rgba(0, 0, 0, 0.5)" : "rgba(255, 255, 255, 0.3)";
        bump.ctx.fillRect(px, py, size, size);
      }
    }
  }
  return { colour: colour.canvas, bump: bump.canvas };
}

/** Dark stained wood with a soft grain running along its length. */
function drawWood(rng: Rng): HTMLCanvasElement {
  const { canvas: c, ctx } = canvas(512, 512);
  ctx.fillStyle = "#4a2a17";
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 90; i++) {
    const y = rng.next() * 512;
    const light = rng.next() < 0.5;
    ctx.strokeStyle = light ? "rgba(140, 86, 48, 0.22)" : "rgba(28, 14, 6, 0.3)";
    ctx.lineWidth = 1 + rng.next() * 4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    const wobble = 1 + rng.next() * 3;
    for (let x = 0; x <= 512; x += 32) {
      ctx.lineTo(x, y + Math.sin(x / 140 + i) * wobble);
    }
    ctx.stroke();
  }
  return c;
}

/** A slate score panel with faint chalk dust and ruled columns, empty for now. */
function drawChalkPanel(rng: Rng): HTMLCanvasElement {
  const { canvas: c, ctx } = canvas(512, 1024);
  ctx.fillStyle = "#4a2a17";
  ctx.fillRect(0, 0, 512, 1024);
  const inset = 34;
  ctx.fillStyle = "#1d2321";
  ctx.fillRect(inset, inset, 512 - inset * 2, 1024 - inset * 2);
  // Old chalk wiped off.
  for (let i = 0; i < 26; i++) {
    const x = inset + rng.next() * (512 - inset * 2);
    const y = inset + rng.next() * (1024 - inset * 2);
    const r = 30 + rng.next() * 90;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
    gradient.addColorStop(0, "rgba(220, 225, 215, 0.07)");
    gradient.addColorStop(1, "rgba(220, 225, 215, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.strokeStyle = "rgba(225, 228, 218, 0.55)";
  ctx.lineWidth = 4;
  // Two score columns under a header line.
  const header = inset + 90;
  ctx.beginPath();
  ctx.moveTo(inset + 24, header);
  ctx.lineTo(512 - inset - 24, header);
  ctx.moveTo(256, header);
  ctx.lineTo(256, 1024 - inset - 40);
  ctx.stroke();
  return c;
}
