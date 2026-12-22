import * as THREE from "three";
import type { MissSurface } from "../../audio/cues";
import { createRng, type Rng } from "../../core/rng";
import { CLASSIC_SKIN } from "../board/skins";
import {
  BOARD_CENTRE_HEIGHT,
  type CrowdArea,
  type Venue,
  type VenueOptions,
  WALL_Z,
} from "../venue";
import { smoke } from "./ambience";
import { FRONT_ROW } from "./front-row";
import { boardLamp, createVenueKit } from "./kit";
import { drawBoards, drawBricks, drawGrain, drawSmoke } from "./surfaces";

/**
 * The Back Room: where the league's first legs are played. Old brick over dark panelling, the
 * board in an oak cabinet with its chalk panels open, and one warm lamp. Its silhouette is the
 * cabinet with its two doors.
 *
 * **Signature hazard: smoke** drifts through the lamplight between the player and the board. It
 * veils the board but never covers it.
 */

/** The cabinet's size, in metres. Its back panel reaches this far past the board's edge. */
const CABINET_MARGIN = 0.055;
const FRAME_DEPTH = 0.1;
const FRAME_THICKNESS = 0.024;
const BACK_DEPTH = 0.016;
/** How far the doors stand open, in degrees from closed. */
const DOOR_OPEN_DEG = 148;

/** The rail on top of the panelling, below the board's centre, and how far it stands out. */
const RAIL_Y = -0.4;
const PANEL_DEPTH = 0.012;

/**
 * How much of what is behind it the thickest smoke may hide, in each of its two layers. Where both
 * are at their thickest, the weakest number still reads at 3.1:1, and thicker smoke would take it
 * under 3:1 (`e2e/venues.spec.ts`).
 */
const SMOKE_OPACITY = 0.24;
/** A neutral grey, darker than the lamplight, so numbers and the darts' mustard flights stand out. */
const SMOKE_COLOUR = 0xa8a8a4;

const CROWD: readonly CrowdArea[] = [
  { name: "by the left wall", min: [-1.5, 0, 0.35], max: [-0.62, 1.95, 1] },
  { name: "by the right wall", min: [0.62, 0, 0.35], max: [1.5, 1.95, 1] },
  ...FRONT_ROW,
];

export function createBackRoom({ boardRadius, createCanvas }: VenueOptions): Venue {
  const kit = createVenueKit("back-room", createCanvas);
  const { room, own } = kit;
  const rng = createRng("venue:back-room");
  const centre = BOARD_CENTRE_HEIGHT;

  // The wall: brick above, painted panelling with a rail below.
  const wallSize = { width: 7, height: 4 };
  const tile = { width: 1.2, height: 0.6 };
  const repeat = [wallSize.width / tile.width, wallSize.height / tile.height] as const;
  const bricks = (brick: readonly [number, number, number] | null) =>
    kit.texture(
      1020,
      510,
      (ctx, w, h) => drawBricks(ctx, w, h, createRng("venue:back-room/brick"), brick),
      { colour: brick !== null, repeat },
    );
  const brickMap = bricks([88, 44, 34]);
  const brickBump = bricks(null);
  const wall = kit.mesh(
    new THREE.PlaneGeometry(wallSize.width, wallSize.height),
    own(new THREE.MeshLambertMaterial({ map: brickMap, bumpMap: brickBump, bumpScale: 1.6 })),
  );
  wall.name = "wall";
  wall.position.set(0, wallSize.height / 2, WALL_Z);
  wall.receiveShadow = true;

  const oak = own(
    new THREE.MeshStandardMaterial({
      map: kit.texture(512, 512, (ctx, w, h) => drawGrain(ctx, w, h, rng, [92, 52, 28])),
      roughness: 0.55,
    }),
  );
  const railTop = centre + RAIL_Y;
  const panelling = kit.mesh(
    new THREE.PlaneGeometry(wallSize.width, railTop),
    own(
      new THREE.MeshLambertMaterial({
        map: kit.texture(
          1024,
          256,
          (ctx, w, h) =>
            drawBoards(ctx, w, h, rng, {
              boards: 10,
              paint: [58, 40, 26],
              under: [96, 66, 40],
              wear: 0.5,
            }),
          { repeat: [wallSize.width / 1.1, 1] },
        ),
      }),
    ),
  );
  panelling.position.set(0, railTop / 2, WALL_Z + PANEL_DEPTH);
  panelling.receiveShadow = true;
  const rail = kit.box(wallSize.width, 0.035, 0.03, oak);
  rail.position.set(0, railTop, WALL_Z + 0.015);

  // The cabinet: a back panel, a frame around it and two open doors with chalk panels inside.
  const half = boardRadius + CABINET_MARGIN;
  const outer = half + FRAME_THICKNESS;
  const cabinet = new THREE.Group();
  cabinet.name = "cabinet";
  cabinet.position.set(0, centre, 0);
  room.add(cabinet);
  const backing = own(new THREE.MeshStandardMaterial({ color: 0x2c1f17, roughness: 0.9 }));
  const back = kit.box(half * 2, half * 2, BACK_DEPTH, backing);
  back.position.z = WALL_Z + BACK_DEPTH / 2;
  cabinet.add(back);
  for (const side of [-1, 1]) {
    const upright = kit.box(FRAME_THICKNESS, outer * 2, FRAME_DEPTH, oak);
    upright.position.set(side * (half + FRAME_THICKNESS / 2), 0, WALL_Z + FRAME_DEPTH / 2);
    const beam = kit.box(outer * 2, FRAME_THICKNESS, FRAME_DEPTH, oak);
    beam.position.set(0, side * (half + FRAME_THICKNESS / 2), WALL_Z + FRAME_DEPTH / 2);
    cabinet.add(upright, beam);
  }
  const slate = own(
    new THREE.MeshLambertMaterial({
      map: kit.texture(512, 1024, (ctx, w, h) => drawChalkPanel(ctx, w, h, rng)),
    }),
  );
  const doorThickness = 0.018;
  for (const side of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.position.set(side * outer, 0, WALL_Z + FRAME_DEPTH);
    hinge.rotation.y = (side * DOOR_OPEN_DEG * Math.PI) / 180;
    // Box faces are +x, -x, +y, -y, +z, -z. A closed door's -z face looks at the board, so the
    // chalk panel goes there and faces the room once the door is open.
    const door = kit.box(outer, outer * 2, doorThickness, [oak, oak, oak, oak, oak, slate]);
    door.position.set((-side * outer) / 2, 0, doorThickness / 2);
    hinge.add(door);
    cabinet.add(hinge);
  }

  kit.light(new THREE.HemisphereLight(0x6e5038, 0x100a07, 0.36));
  boardLamp(kit, {
    colour: 0xffdcae,
    intensity: 11.5,
    at: [0, centre + 0.75, 0.85],
    target: [0, centre - 0.04, 0],
    angleDeg: 30,
    penumbra: 1,
  });
  const barLight = new THREE.PointLight(0xff9a4a, 0.5, 0, 2);
  barLight.position.set(1.7, 2.3, 1.2);
  kit.light(barLight);

  // The smoke: the lamp's cone of light, filled by billows that drift through it.
  const cone = kit.texture(256, 256, drawLampCone);
  const layers = ([0.62, 0.3] as const).map((z, i) => {
    const billows = kit.texture(256, 256, (ctx, w, h) => drawSmoke(ctx, w, h, rng), {
      colour: false,
      repeat: i === 0 ? [0.75, 0.7] : [1.1, 0.9],
    });
    const glow = kit.glow({
      color: SMOKE_COLOUR,
      map: cone,
      alphaMap: billows,
      transparent: true,
      depthWrite: false,
    });
    const sheet = kit.mesh(new THREE.PlaneGeometry(1.7, 1.15), glow.material);
    sheet.name = "hazard-smoke";
    sheet.position.set(0, centre, z);
    return { billows, material: glow.material };
  });

  return {
    id: "back-room",
    object: room,
    skin: CLASSIC_SKIN,
    background: 0x080605,
    environmentIntensity: 0.2,
    crowd: CROWD,
    surfaceZAt: (x, y) => cabinetSurfaceZ(x, y, boardRadius),
    show({ timeMs, level, reducedMotion }) {
      const { drift, density } = smoke(timeMs, reducedMotion);
      layers.forEach(({ billows, material }, i) => {
        const along = drift[i] ?? 0;
        billows.offset.set(along, along * -0.5 + i * 0.37);
        material.opacity = SMOKE_OPACITY * density;
      });
      kit.dim(level);
    },
    dispose: () => kit.dispose(),
  };
}

/**
 * The z of the first surface a dart flying at the cabinet meets: its back panel, the front of its
 * frame, the chalk panel of an open door, the panelling or the brick.
 */
export function cabinetSurfaceZ(x: number, y: number, boardRadius: number): number {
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
  return y < RAIL_Y ? WALL_Z + PANEL_DEPTH : WALL_Z;
}

/** What that surface is: brick where the wall is bare, wood everywhere else. */
export function cabinetMaterial(x: number, y: number, boardRadius: number): MissSurface {
  return cabinetSurfaceZ(x, y, boardRadius) === WALL_Z ? "stone" : "wood";
}

/** A slate score panel in an oak frame: ruled columns, old chalk wiped off, and a few tallies. */
function drawChalkPanel(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rng: Rng,
): void {
  const inset = 34;
  ctx.fillStyle = "#5c341c";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#222b28";
  ctx.fillRect(inset, inset, width - inset * 2, height - inset * 2);
  for (let i = 0; i < 30; i++) {
    const x = inset + rng.next() * (width - inset * 2);
    const y = inset + rng.next() * (height - inset * 2);
    const r = 30 + rng.next() * 90;
    const dust = ctx.createRadialGradient(x, y, 0, x, y, r);
    dust.addColorStop(0, "rgba(220, 225, 215, 0.08)");
    dust.addColorStop(1, "rgba(220, 225, 215, 0)");
    ctx.fillStyle = dust;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.fillStyle = "#5c341c";
  ctx.fillRect(0, 0, width, inset);
  ctx.fillRect(0, height - inset, width, inset);
  ctx.fillRect(0, 0, inset, height);
  ctx.fillRect(width - inset, 0, inset, height);
  ctx.strokeStyle = "rgba(228, 230, 220, 0.6)";
  ctx.lineCap = "round";
  ctx.lineWidth = 4;
  const header = inset + 90;
  ctx.beginPath();
  ctx.moveTo(inset + 24, header);
  ctx.lineTo(width - inset - 24, header);
  ctx.moveTo(width / 2, header);
  ctx.lineTo(width / 2, height - inset - 40);
  ctx.stroke();
  // Tallies of legs won: four strokes and one across. Marks, not numbers, so nothing here can be
  // taken for the score.
  ctx.lineWidth = 6;
  for (const column of [0, 1]) {
    const groups = 2 + rng.int(0, 2);
    for (let g = 0; g < groups; g++) {
      const x = (column === 0 ? inset + 45 : width / 2 + 40) + rng.next() * 12;
      const y = header + 60 + g * 130 + rng.next() * 16;
      const strokes = g === groups - 1 ? rng.int(1, 4) : 5;
      ctx.beginPath();
      for (let s = 0; s < Math.min(4, strokes); s++) {
        ctx.moveTo(x + s * 26 + rng.next() * 6, y);
        ctx.lineTo(x + s * 26 + rng.next() * 8 - 4, y + 78);
      }
      if (strokes === 5) {
        ctx.moveTo(x - 14, y + 62);
        ctx.lineTo(x + 98, y + 14);
      }
      ctx.stroke();
    }
  }
}

/** The shape of the lamp's light in the smoke: narrow at the top, wide and fading below. */
function drawLampCone(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.clearRect(0, 0, width, height);
  for (let y = 0; y < height; y++) {
    const down = y / height;
    const reach = width * (0.24 + 0.26 * down);
    const strength = Math.min(1, down * 8 + 0.5) * Math.min(1, (1 - down) * 3.2);
    const row = ctx.createLinearGradient(width / 2 - reach, 0, width / 2 + reach, 0);
    row.addColorStop(0, "rgba(255, 255, 255, 0)");
    row.addColorStop(0.3, `rgba(255, 255, 255, ${strength * 0.8})`);
    row.addColorStop(0.5, `rgba(255, 255, 255, ${strength})`);
    row.addColorStop(0.7, `rgba(255, 255, 255, ${strength * 0.8})`);
    row.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = row;
    ctx.fillRect(width / 2 - reach, y, reach * 2, 1);
  }
}
