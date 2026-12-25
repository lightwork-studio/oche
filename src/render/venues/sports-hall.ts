import * as THREE from "three";
import type { MissSurface } from "../../audio/cues";
import { createRng, type Rng } from "../../core/rng";
import { TOUR_SKIN } from "../board/skins";
import {
  BOARD_CENTRE_HEIGHT,
  type CrowdArea,
  type Venue,
  type VenueOptions,
  WALL_Z,
} from "../venue";
import { boardLamp, createVenueKit, type VenueKit } from "./kit";
import { drawHalo } from "./surfaces";

/**
 * The sports hall: a leisure centre on a tournament day, where the tour does its work. The board hangs on
 * a partition between two others, on four of the gym's foam mats. Behind it the hall goes on: more
 * partitions with their boards, strip lights, the wall bars, a basketball hoop that somebody has folded
 * away. Its silhouette is the square of mats with their jigsaw edges.
 *
 * It has no hazard and nothing near the board moves. One tube at the back of the hall is on its way out.
 */

/** The four mats behind the board: how far they reach from its centre, and how thick they are. */
const MAT_REACH = 0.318;
const MAT_FRONT = -0.012;
const TOOTH = 0.019;

/** The partition the board hangs on. */
const PANEL = { half: 0.5, top: 0.405, front: -0.034, depth: 0.026 };

/** The hall behind it, in metres of the real room. */
const HALL = { half: 7.5, back: -13.5, height: 6.2, lights: 3.55 };
/** Where the other partitions stand, and their board's centre along x. */
const LANES = { z: -5.4, xs: [-6.3, -4.3, -2.3, 2.3, 4.3, 6.3] as const, half: 0.82, top: 2.3 };

const CROWD: readonly CrowdArea[] = [
  { name: "the front row's left", min: [-0.36, 0, 0.62], max: [-0.2, 1.5, 1.2] },
  { name: "the front row's middle", min: [-0.2, 0, 0.62], max: [0.2, 1.46, 1.2] },
  { name: "the front row's right", min: [0.2, 0, 0.62], max: [0.36, 1.5, 1.2] },
  { name: "the players on the left", min: [-7.2, 0, -4.4], max: [-1.4, 2.2, -2.6] },
  { name: "the players on the right", min: [1.4, 0, -4.4], max: [7.2, 2.2, -2.6] },
];

export function createSportsHall({ createCanvas }: VenueOptions): Venue {
  const kit = createVenueKit("sports-hall", createCanvas);
  const { room, own } = kit;
  const rng = createRng("venue:sports-hall");
  const centre = BOARD_CENTRE_HEIGHT;

  const tube = buildHall(kit, rng);
  buildLanes(kit, rng);

  // The partition: grey-blue felt in an aluminium frame, on its feet somewhere below.
  const felt = own(
    new THREE.MeshLambertMaterial({
      map: kit.texture(512, 512, (ctx, w, h) => drawFelt(ctx, w, h, rng, [138, 143, 136]), {
        repeat: [1, 1],
      }),
    }),
  );
  const alloy = own(
    new THREE.MeshStandardMaterial({ color: 0xb9c2c4, metalness: 0.55, roughness: 0.42 }),
  );
  const panelHeight = 1.4;
  const panel = kit.box(PANEL.half * 2, panelHeight, PANEL.depth, felt);
  panel.name = "wall";
  panel.position.set(0, centre + PANEL.top - panelHeight / 2, PANEL.front - PANEL.depth / 2);
  for (const side of [-1, 1]) {
    const post = kit.mesh(new THREE.CylinderGeometry(0.017, 0.017, panelHeight + 0.05, 16), alloy);
    post.name = "post";
    post.castShadow = true;
    post.receiveShadow = true;
    post.position.set(side * PANEL.half, centre + PANEL.top - panelHeight / 2 + 0.025, PANEL.front);
    const cap = kit.mesh(new THREE.SphereGeometry(0.021, 14, 8), alloy);
    cap.position.set(side * PANEL.half, centre + PANEL.top + 0.05, PANEL.front);
  }
  const rail = kit.mesh(new THREE.CylinderGeometry(0.0125, 0.0125, PANEL.half * 2, 12), alloy);
  rail.rotation.z = Math.PI / 2;
  rail.position.set(0, centre + PANEL.top, PANEL.front);
  rail.castShadow = true;

  // Four foam mats from the gym, their teeth in each other, and the board on them.
  const foams = [0x2c5c86, 0x234a70].map((color) => own(new THREE.MeshLambertMaterial({ color })));
  const side = MAT_REACH;
  for (const [i, [sx, sy]] of (
    [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ] as const
  ).entries()) {
    const mat = kit.mesh(
      new THREE.ExtrudeGeometry(matShape(sx, sy), {
        depth: MAT_FRONT - PANEL.front,
        bevelEnabled: true,
        bevelSize: 0.002,
        bevelThickness: 0.002,
        bevelSegments: 1,
        curveSegments: 4,
      }),
      foams[i % 2] as THREE.Material,
    );
    mat.name = "surround";
    mat.position.set(0, centre, PANEL.front);
    mat.castShadow = true;
    mat.receiveShadow = true;
  }

  // The number of the board, on its card over it.
  const plate = kit.box(
    0.15,
    0.082,
    0.012,
    own(
      new THREE.MeshLambertMaterial({
        map: kit.texture(256, 140, (ctx, w, h) => drawNumber(ctx, w, h, "7", "#e2a93b", "#1f2f38")),
      }),
    ),
  );
  plate.name = "number";
  plate.position.set(0, centre + PANEL.top + 0.012, PANEL.front + 0.02);

  buildDesk(kit, rng, alloy);
  buildChairs(kit, alloy);

  const hemi = new THREE.HemisphereLight(0xdcefe6, 0x6b5842, 0.95);
  kit.light(hemi);
  boardLamp(kit, {
    colour: 0xfff3e0,
    intensity: 9.2,
    at: [0, centre + 0.82, 1.0],
    target: [0, centre - 0.03, 0],
    angleDeg: 31,
    penumbra: 1,
  });
  const strip = new THREE.PointLight(0xd8f2e8, 27, 0, 2);
  strip.position.set(0, 4.4, -8.4);
  kit.light(strip);

  return {
    id: "sports-hall",
    object: room,
    skin: TOUR_SKIN,
    background: 0x10191c,
    environmentIntensity: 0.3,
    crowd: CROWD,
    surfaceZAt(x, y) {
      if (Math.max(Math.abs(x), Math.abs(y)) < side) return MAT_FRONT;
      if (Math.abs(x) < PANEL.half && y < PANEL.top) return PANEL.front;
      // The net that divides the hall hangs right behind the partition.
      return WALL_Z;
    },
    show({ timeMs, level, reducedMotion }) {
      tube.gain = faultyTube(timeMs, reducedMotion);
      kit.dim(level);
    },
    dispose: () => kit.dispose(),
  };

  function matShape(sx: number, sy: number): THREE.Shape {
    // Round the outer corner first, then along the two inner edges, where each mat's teeth are the
    // other's gaps.
    const teeth = 5;
    const points: [number, number][] = [];
    const step = side / teeth;
    // Along the bottom edge (y = 0) from the middle outwards, then up the outer side, and back.
    const edge = (along: number, out: number): number => (Math.floor(along) % 2 === 0 ? out : -out);
    for (let i = 0; i < teeth; i++) {
      const by = edge(i, TOOTH / 2) * sx * sy;
      points.push([i * step, by], [(i + 1) * step, by]);
    }
    for (let i = 0; i < teeth; i++) {
      const by = side + (i % 2 === 0 ? 0 : TOOTH * 0.8);
      points.push([by, i * step], [by, (i + 1) * step]);
    }
    for (let i = teeth - 1; i >= 0; i--) {
      const by = side + (i % 2 === 0 ? 0 : TOOTH * 0.8);
      points.push([(i + 1) * step, by], [i * step, by]);
    }
    for (let i = teeth - 1; i >= 0; i--) {
      const by = -edge(i, TOOTH / 2) * sx * sy;
      points.push([by, (i + 1) * step], [by, i * step]);
    }
    const placed = points.map(([x, y]) => new THREE.Vector2(x * sx, y * sy));
    return new THREE.Shape(sx * sy > 0 ? placed : placed.reverse());
  }
}

/** What a dart that misses the board hits: the foam, the felt, or the frame's rail and the net. */
export function matMaterial(): MissSurface {
  return "cloth";
}

/** The strip lights are far off and hang over the board's sides: bright, but never what one looks at. */
const TUBE = 0xcfe0d4;

/** How bright the hall's one bad tube is: it dips for a moment every few seconds, softly. */
export function faultyTube(timeMs: number, reducedMotion: boolean): number {
  if (reducedMotion) return 0.8;
  const s = (timeMs / 1000) % 11;
  const dip = (at: number, wide: number): number => Math.max(0, 1 - Math.abs(s - at) / wide);
  return 1 - 0.55 * Math.max(dip(3.1, 0.35), 0.7 * dip(4.1, 0.3), dip(8.4, 0.5));
}

/** The room itself. Gives back the tube that is on its way out. */
function buildHall(kit: VenueKit, rng: Rng): { gain: number } {
  const { own, room } = kit;
  const { half, back, height } = HALL;
  const blocks = kit.texture(512, 512, (ctx, w, h) => drawBlocks(ctx, w, h, rng), {
    repeat: [6, 2.5],
  });
  const wall = kit.mesh(
    new THREE.PlaneGeometry(half * 2.6, height),
    own(new THREE.MeshLambertMaterial({ map: blocks, color: 0xf3ead0 })),
  );
  wall.name = "far-wall";
  wall.position.set(0, height / 2, back);
  // Green gloss paint up to where a ball hits it.
  const gloss = kit.mesh(
    new THREE.PlaneGeometry(half * 2.6, 2.05),
    own(new THREE.MeshLambertMaterial({ map: blocks, color: 0x4f9a86 })),
  );
  gloss.position.set(0, 1.025, back + 0.02);
  const stripe = kit.mesh(
    new THREE.PlaneGeometry(half * 2.6, 0.09),
    own(new THREE.MeshLambertMaterial({ color: 0xe2a93b })),
  );
  stripe.position.set(0, 2.09, back + 0.03);
  const floor = kit.mesh(
    new THREE.PlaneGeometry(half * 2.6, 16),
    own(
      new THREE.MeshLambertMaterial({
        map: kit.texture(1024, 1024, (ctx, w, h) => drawFloor(ctx, w, h, rng)),
      }),
    ),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, back + 8);

  // High windows, with the last of a grey afternoon in them.
  const day = kit.glow({ map: kit.texture(512, 128, drawPanes), color: 0x9fc4cc });
  const panes = new THREE.PlaneGeometry(3.5, 0.95);
  for (const x of [-5.7, -1.9, 1.9, 5.7]) {
    const pane = kit.mesh(panes, day.material);
    pane.position.set(x, 4.05, back + 0.04);
  }

  // The wall bars.
  const timber = own(new THREE.MeshLambertMaterial({ color: 0xc98a4a }));
  const bars = own(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), timber, 4 * 14));
  own(bars.geometry);
  bars.name = "wall-bars";
  const place = new THREE.Object3D();
  let n = 0;
  for (const x of [-4.05, -2.95, 2.95, 4.05]) {
    for (let i = 0; i < 14; i++) {
      const upright = i < 2;
      place.position.set(
        upright ? x + (i === 0 ? -0.5 : 0.5) : x,
        upright ? 1.45 : 0.35 + (i - 2) * 0.205,
        back + 0.12,
      );
      place.scale.set(upright ? 0.07 : 1, upright ? 2.7 : 0.05, 0.07);
      place.updateMatrix();
      bars.setMatrixAt(n++, place.matrix);
    }
  }
  room.add(bars);

  // The strip lights: battens across the hall, one behind the other.
  const batten = own(new THREE.BoxGeometry(1.55, 0.07, 0.16));
  const housing = own(new THREE.MeshLambertMaterial({ color: 0xdde5de }));
  const tubes = own(new THREE.CylinderGeometry(0.045, 0.045, 1.5, 8));
  tubes.rotateZ(Math.PI / 2);
  const spots: [number, number][] = [];
  for (const z of [-6.4, -8.6, -10.8, -12.6]) {
    for (const x of [-5.6, -3.4, -1.2, 1.2, 3.4, 5.6]) spots.push([x, z]);
  }
  const housings = own(new THREE.InstancedMesh(batten, housing, spots.length));
  housings.name = "battens";
  const on = kit.glow({ color: TUBE });
  const lit = own(new THREE.InstancedMesh(tubes, on.material, spots.length - 1));
  lit.name = "tubes";
  const halo = kit.glow({
    map: kit.texture(128, 128, drawHalo),
    color: 0x4a605a,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shine = own(
    new THREE.InstancedMesh(own(new THREE.PlaneGeometry(2.6, 0.9)), halo.material, spots.length),
  );
  shine.name = "tube-light";
  place.scale.setScalar(1);
  const bad = 9;
  spots.forEach(([x, z], i) => {
    place.position.set(x, HALL.lights + 0.06, z);
    place.updateMatrix();
    housings.setMatrixAt(i, place.matrix);
    place.position.set(x, HALL.lights, z + 0.05);
    place.updateMatrix();
    if (i !== bad) lit.setMatrixAt(i > bad ? i - 1 : i, place.matrix);
    place.position.z = z + 0.1;
    place.updateMatrix();
    shine.setMatrixAt(i, place.matrix);
  });
  room.add(housings, lit, shine);
  const dying = kit.glow({ color: TUBE });
  const [bx, bz] = spots[bad] ?? [0, 0];
  const last = kit.mesh(tubes, dying.material);
  last.position.set(bx, HALL.lights, bz + 0.05);

  // The hoop, folded up against the wall for the day.
  const board = kit.mesh(
    new THREE.PlaneGeometry(1.5, 0.95),
    own(new THREE.MeshLambertMaterial({ map: kit.texture(256, 160, drawBackboard) })),
  );
  board.position.set(-3.5, 3.55, back + 0.5);
  const ring = kit.mesh(
    new THREE.TorusGeometry(0.23, 0.02, 6, 20),
    own(new THREE.MeshLambertMaterial({ color: 0xe0632c })),
  );
  ring.position.set(-3.5, 3.05, back + 0.72);
  ring.rotation.x = -1.2;
  return dying;
}

/** The partitions across the hall, each with its board, and the net in front of them. */
function buildLanes(kit: VenueKit, rng: Rng): void {
  const { own, room } = kit;
  const { xs, half, top, z } = LANES;
  const place = new THREE.Object3D();
  const cloth = own(
    new THREE.MeshLambertMaterial({
      map: kit.texture(256, 256, (ctx, w, h) => drawFelt(ctx, w, h, rng, [128, 134, 128])),
    }),
  );
  const many = (
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    at: readonly (readonly [number, number, number])[],
  ): void => {
    const mesh = own(new THREE.InstancedMesh(own(geometry), material, at.length));
    mesh.name = name;
    at.forEach(([x, y, zz], i) => {
      place.position.set(x, y, zz);
      place.scale.setScalar(1);
      place.updateMatrix();
      mesh.setMatrixAt(i, place.matrix);
    });
    room.add(mesh);
  };
  many(
    "partitions",
    new THREE.BoxGeometry(half * 2, top - 0.25, 0.05),
    cloth,
    xs.map((x) => [x, (top + 0.25) / 2, z] as const),
  );
  const alloy = own(new THREE.MeshLambertMaterial({ color: 0xaeb8b8 }));
  many(
    "partition-posts",
    new THREE.CylinderGeometry(0.035, 0.035, top + 0.06, 8),
    alloy,
    xs.flatMap((x) => [-1, 1].map((s) => [x + s * half, top / 2 + 0.03, z + 0.02] as const)),
  );
  many(
    "far-mats",
    new THREE.BoxGeometry(0.72, 0.72, 0.03),
    own(new THREE.MeshLambertMaterial({ color: 0x2a567e })),
    xs.map((x) => [x, BOARD_CENTRE_HEIGHT, z + 0.045] as const),
  );
  many(
    "far-boards",
    new THREE.CircleGeometry(0.226, 28),
    own(new THREE.MeshLambertMaterial({ map: kit.texture(256, 256, drawSmallBoard) })),
    xs.map((x) => [x, BOARD_CENTRE_HEIGHT, z + 0.065] as const),
  );
  xs.forEach((x, i) => {
    const number = kit.mesh(
      new THREE.PlaneGeometry(0.42, 0.24),
      own(
        new THREE.MeshLambertMaterial({
          map: kit.texture(128, 72, (ctx, w, h) =>
            drawNumber(ctx, w, h, String(i < 3 ? i + 4 : i + 5), "#e2a93b", "#1f2f38"),
          ),
        }),
      ),
    );
    number.position.set(x, top + 0.04, z + 0.05);
  });
  // The net that divides the hall: only just there.
  const net = kit.mesh(
    new THREE.PlaneGeometry(4.4, 2.2),
    own(
      new THREE.MeshLambertMaterial({
        map: kit.texture(128, 128, drawNet, { repeat: [130, 65] }),
        transparent: true,
        opacity: 0.13,
        depthWrite: false,
      }),
    ),
  );
  net.name = "net";
  net.position.set(0, BOARD_CENTRE_HEIGHT, WALL_Z);
}

/** The referee's desk at the right of the board: a trestle with the scorer's things on it. */
function buildDesk(kit: VenueKit, rng: Rng, alloy: THREE.Material): void {
  const { own } = kit;
  const desk = new THREE.Group();
  desk.name = "desk";
  desk.position.set(0.73, BOARD_CENTRE_HEIGHT - 0.36, 0.13);
  desk.rotation.y = -0.16;
  kit.room.add(desk);
  const top = own(
    new THREE.MeshStandardMaterial({
      map: kit.texture(256, 128, (ctx, w, h) => drawDeskTop(ctx, w, h, rng)),
      roughness: 0.6,
    }),
  );
  const slab = kit.box(0.38, 0.018, 0.2, top);
  const cloth = kit.box(
    0.365,
    0.22,
    0.012,
    own(new THREE.MeshLambertMaterial({ color: 0x2b6a5e })),
  );
  cloth.position.set(0, -0.119, 0.088);
  const hem = kit.mesh(
    new THREE.PlaneGeometry(0.365, 0.012),
    own(new THREE.MeshLambertMaterial({ color: 0xe2a93b })),
  );
  hem.position.set(0, -0.028, 0.0955);
  // The scorer's screen, with nothing on it but two sums.
  const casing = own(new THREE.MeshStandardMaterial({ color: 0x2a3134, roughness: 0.5 }));
  const screen = new THREE.Group();
  const back = kit.box(0.17, 0.115, 0.012, casing);
  const shows = kit.glow({ map: kit.texture(256, 170, drawScorer), color: 0xcfe8dc });
  const face = kit.mesh(new THREE.PlaneGeometry(0.156, 0.101), shows.material);
  face.position.z = 0.0068;
  screen.add(back, face);
  screen.position.set(-0.062, 0.076, -0.02);
  screen.rotation.set(-0.16, 0.12, 0);
  const foot = kit.box(0.07, 0.012, 0.06, casing);
  foot.position.set(-0.062, 0.014, -0.025);
  // A lamp of their own, a mug and the sheets.
  const lamp = kit.mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.17, 8), alloy);
  lamp.position.set(0.135, 0.09, -0.04);
  const shade = kit.mesh(
    new THREE.ConeGeometry(0.044, 0.05, 20, 1, true),
    own(new THREE.MeshLambertMaterial({ color: 0xd2622f, side: THREE.DoubleSide })),
  );
  shade.position.set(0.12, 0.176, -0.03);
  shade.rotation.z = -0.35;
  shade.castShadow = true;
  const bulb = kit.glow({ color: 0xffe2a8 });
  const bead = kit.mesh(new THREE.SphereGeometry(0.014, 10, 8), bulb.material);
  bead.position.set(0.113, 0.156, -0.026);
  const mug = kit.mesh(
    new THREE.CylinderGeometry(0.019, 0.017, 0.043, 18),
    own(new THREE.MeshStandardMaterial({ color: 0xf1e8d2, roughness: 0.5 })),
  );
  mug.position.set(0.062, 0.03, 0.035);
  mug.castShadow = true;
  const sheets = kit.box(
    0.075,
    0.008,
    0.055,
    own(new THREE.MeshLambertMaterial({ color: 0xf6f0dc })),
  );
  sheets.position.set(-0.01, 0.013, 0.05);
  sheets.rotation.y = 0.25;
  desk.add(slab, cloth, hem, screen, foot, lamp, shade, bead, mug, sheets);
}

/** Folding chairs that nobody has sat down on yet: a tube bent to a hoop, with a plastic back in it. */
function buildChairs(kit: VenueKit, alloy: THREE.Material): void {
  const { own } = kit;
  const plastic = own(new THREE.MeshStandardMaterial({ color: 0xd8702c, roughness: 0.55 }));
  const hoop = new THREE.CatmullRomCurve3(
    (
      [
        [-0.07, -0.24, 0.02],
        [-0.07, -0.04, 0],
        [-0.055, -0.004, 0],
        [0.055, -0.004, 0],
        [0.07, -0.04, 0],
        [0.07, -0.24, 0.02],
      ] as const
    ).map((p) => new THREE.Vector3(...p)),
    false,
    "catmullrom",
    0.25,
  );
  const frame = new THREE.TubeGeometry(hoop, 28, 0.0055, 8);
  const back = roundedPlate(0.118, 0.07, 0.016, 0.006);
  const seat = roundedPlate(0.125, 0.11, 0.02, 0.008);
  for (const [x, z, turn] of [
    [-0.66, 0.34, 0.24],
    [-0.475, 0.36, 0.06],
    [-0.29, 0.35, -0.1],
    [0.32, 0.36, 0.12],
  ] as const) {
    const chair = new THREE.Group();
    chair.name = "chair";
    chair.position.set(x, BOARD_CENTRE_HEIGHT - 0.365, z);
    chair.rotation.y = turn;
    const tube = kit.mesh(frame, alloy);
    const rest = kit.mesh(back, plastic);
    rest.position.set(0, -0.052, -0.003);
    const sit = kit.mesh(seat, plastic);
    sit.position.set(0, -0.15, -0.06);
    sit.rotation.x = -Math.PI / 2;
    for (const part of [tube, rest]) {
      part.castShadow = true;
      part.receiveShadow = true;
    }
    chair.add(tube, rest, sit);
    kit.room.add(chair);
  }
}

/** A plate with round corners, its middle at the origin. */
function roundedPlate(w: number, h: number, r: number, depth: number): THREE.ExtrudeGeometry {
  const [x, y] = [w / 2, h / 2];
  const shape = new THREE.Shape();
  shape.moveTo(-x + r, -y);
  shape.lineTo(x - r, -y);
  shape.quadraticCurveTo(x, -y, x, -y + r);
  shape.lineTo(x, y - r);
  shape.quadraticCurveTo(x, y, x - r, y);
  shape.lineTo(-x + r, y);
  shape.quadraticCurveTo(-x, y, -x, y - r);
  shape.lineTo(-x, -y + r);
  shape.quadraticCurveTo(-x, -y, -x + r, -y);
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 4 });
}

type Ctx = CanvasRenderingContext2D;

/** Painted breeze blocks: big, plain and a little uneven. */
function drawBlocks(ctx: Ctx, w: number, h: number, rng: Rng): void {
  const [rows, cols] = [5, 3];
  ctx.fillStyle = "#9a968a";
  ctx.fillRect(0, 0, w, h);
  for (let r = 0; r < rows; r++) {
    for (let c = -1; c < cols; c++) {
      const tone = 214 + Math.round(rng.next() * 26);
      ctx.fillStyle = `rgb(${tone}, ${tone}, ${tone - 6})`;
      ctx.fillRect(
        ((c + (r % 2) / 2) * w) / cols + 3,
        (r * h) / rows + 3,
        w / cols - 6,
        h / rows - 6,
      );
    }
  }
}

/** The gym's floor: narrow boards and the lines of five games on top of each other. */
function drawFloor(ctx: Ctx, w: number, h: number, rng: Rng): void {
  for (let x = 0; x < w; x += 16) {
    const t = 0.85 + rng.next() * 0.25;
    ctx.fillStyle = `rgb(${Math.round(196 * t)}, ${Math.round(126 * t)}, ${Math.round(66 * t)})`;
    ctx.fillRect(x, 0, 16, h);
  }
  ctx.lineWidth = 7;
  for (const [colour, x, y, ww, hh] of [
    ["#f6f0dc", 60, 60, 904, 904],
    ["#2f6fa8", 200, 180, 624, 664],
    ["#e2b93b", 330, 40, 364, 700],
  ] as const) {
    ctx.strokeStyle = colour;
    ctx.strokeRect(x, y, ww, hh);
  }
  ctx.strokeStyle = "#c8432f";
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 150, 0, Math.PI * 2);
  ctx.stroke();
}

function drawPanes(ctx: Ctx, w: number, h: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#8fb9c6");
  sky.addColorStop(1, "#e8dcc0");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#3a4a4a";
  for (let i = 0; i <= 5; i++) ctx.fillRect((i * w) / 5 - 5, 0, 10, h);
  ctx.fillRect(0, 0, w, 9);
  ctx.fillRect(0, h - 9, w, 9);
}

function drawBackboard(ctx: Ctx, w: number, h: number): void {
  ctx.fillStyle = "#f3eee0";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#c8432f";
  ctx.lineWidth = 9;
  ctx.strokeRect(5, 5, w - 10, h - 10);
  ctx.strokeRect(w * 0.34, h * 0.42, w * 0.32, h * 0.4);
}

/** Felt that has carried notices before: pinholes and a worn patch or two. */
function drawFelt(
  ctx: Ctx,
  w: number,
  h: number,
  rng: Rng,
  [r, g, b]: readonly [number, number, number],
): void {
  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = rng.next() < 0.5 ? "rgba(0, 0, 0, 0.09)" : "rgba(210, 235, 245, 0.07)";
    ctx.fillRect(rng.next() * w, rng.next() * h, 1 + rng.next() * 7, 1);
  }
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = "rgba(10, 20, 28, 0.5)";
    ctx.fillRect(rng.next() * w, rng.next() * h, 2, 2);
  }
}

/** A board far away: its beds, in the tour's colours. */
function drawSmallBoard(ctx: Ctx, w: number): void {
  const c = w / 2;
  const mm = c / 226;
  ctx.fillStyle = "#131211";
  ctx.fillRect(0, 0, w, w);
  const ring = (i: number, r: number, colour: string): void => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(c, c);
    const from = ((i - 0.5) * Math.PI) / 10;
    ctx.arc(c, c, r * mm, from, from + Math.PI / 10);
    ctx.fill();
  };
  for (let i = 0; i < 20; i++) {
    const dark = i % 2 === 1;
    ring(i, 170, dark ? "#bf392d" : "#17765a");
    ring(i, 162, dark ? "#181614" : "#e6d6b0");
    ring(i, 107, dark ? "#bf392d" : "#17765a");
    ring(i, 99, dark ? "#181614" : "#e6d6b0");
  }
  for (const [r, colour] of [
    [16, "#17765a"],
    [7, "#bf392d"],
  ] as const) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(c, c, r * mm, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A board's number on its card. */
function drawNumber(
  ctx: Ctx,
  w: number,
  h: number,
  number: string,
  card: string,
  ink: string,
): void {
  ctx.fillStyle = card;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = ink;
  ctx.lineWidth = h * 0.05;
  ctx.strokeRect(h * 0.07, h * 0.07, w - h * 0.14, h - h * 0.14);
  ctx.fillStyle = ink;
  ctx.font = `700 ${Math.round(h * 0.74)}px "Oche UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(number, w / 2, h * 0.54);
}

/** A mesh of cord, a square to the tile. */
function drawNet(ctx: Ctx, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = "#eef4ec";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, h);
  ctx.stroke();
}

function drawDeskTop(ctx: Ctx, w: number, h: number, rng: Rng): void {
  ctx.fillStyle = "#d8b98a";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = rng.next() < 0.5 ? "rgba(90, 56, 24, 0.16)" : "rgba(255, 240, 210, 0.16)";
    ctx.fillRect(0, rng.next() * h, w, 1 + rng.next() * 3);
  }
}

/** What the scorer's screen shows: two columns of a leg under way. */
function drawScorer(ctx: Ctx, w: number, h: number): void {
  ctx.fillStyle = "#16302e";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#2b6a5e";
  ctx.fillRect(0, 0, w, h * 0.2);
  ctx.fillStyle = "#f2ead2";
  ctx.font = `700 ${Math.round(h * 0.36)}px "Oche UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("241", w * 0.27, h * 0.45);
  ctx.fillText("180", w * 0.73, h * 0.45);
  ctx.fillStyle = "rgba(242, 234, 210, 0.45)";
  for (let i = 0; i < 3; i++) {
    for (const x of [0.13, 0.59]) ctx.fillRect(w * x, h * (0.7 + i * 0.09), w * 0.28, h * 0.035);
  }
  ctx.fillRect(w * 0.497, h * 0.26, w * 0.008, h * 0.66);
}
