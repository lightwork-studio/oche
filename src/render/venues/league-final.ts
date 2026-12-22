import * as THREE from "three";
import type { MissSurface } from "../../audio/cues";
import { createRng, type Rng } from "../../core/rng";
import { FINAL_SKIN } from "../board/skins";
import {
  BOARD_CENTRE_HEIGHT,
  type CrowdArea,
  type Venue,
  type VenueOptions,
  WALL_Z,
} from "../venue";
import { cameraFlash, sweep } from "./ambience";
import { boardLamp, createVenueKit } from "./kit";
import { drawHalo } from "./surfaces";

/**
 * The League Final hall: the town hall's stage, borrowed for the last night of the season. Still
 * the league, in its best clothes: a claret velvet curtain, the board in an eight-sided
 * surround of light bulbs, and the cups waiting at the sides. Its silhouette is the octagon.
 *
 * It isn't on the ladder yet. M4.T5 adds the fourth venue's legs.
 *
 * **Signature hazard: the show.** Two follow spots sweep across the stage and over the board, and
 * cameras flash in the crowd. The beams are faint enough to read the board through. The flashes are
 * small, off the board, never more than one in any slot of 0.9 s, and stop with reduced motion.
 */

/** The curtain's folds: how deep they are, and how many to the metre. */
const FOLD_DEPTH = 0.028;
const FOLDS_PER_M = 8.5;

const SURROUND_GAP = 0.008;
const SURROUND_WIDTH = 0.108;
const SURROUND_FRONT = 0.012;
const SURROUND_DEPTH = 0.05;
/** The board's dark backing, inside the surround. */
const BACKING_Z = SURROUND_FRONT - SURROUND_DEPTH + 0.004;
const BULBS_PER_SIDE = 4;

/** Where the follow spots hang, out of view, and how far they swing, in radians. */
const SPOTS = { x: 0.95, y: 0.86, z: 0.5, aim: 0.8, swing: 0.34, length: 2.3 };
/**
 * The most light a beam adds, as a share of full white. Where both cross the same number it still
 * reads at 3.2:1. At 0.06 it would fall under 3:1.
 */
const BEAM_LIGHT = 0.05;

const CROWD: readonly CrowdArea[] = [
  { name: "left of the stage", min: [-1.5, 0, 0.45], max: [-0.62, 1.8, 1.2] },
  { name: "right of the stage", min: [0.62, 0, 0.45], max: [1.5, 1.8, 1.2] },
  { name: "the front row", min: [-0.62, 0, 0.7], max: [0.62, 1.4, 1.2] },
];

export function createLeagueFinal({ boardRadius, createCanvas }: VenueOptions): Venue {
  const kit = createVenueKit("league-final", createCanvas);
  const { room, own } = kit;
  const rng = createRng("venue:league-final");
  const centre = BOARD_CENTRE_HEIGHT;

  // The curtain: real folds, so the lamp shades them.
  const cloth = new THREE.PlaneGeometry(5, 4, 420, 1);
  const position = cloth.getAttribute("position");
  const shade = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const z = foldZ(position.getX(i));
    position.setZ(i, z);
    // Little light reaches the back of a fold.
    shade.fill(1 + (0.78 * z) / FOLD_DEPTH, i * 3, i * 3 + 3);
  }
  cloth.setAttribute("color", new THREE.BufferAttribute(shade, 3));
  cloth.computeVertexNormals();
  const curtain = kit.mesh(
    cloth,
    own(
      new THREE.MeshLambertMaterial({
        map: kit.texture(256, 256, (ctx, w, h) => drawVelvet(ctx, w, h, rng), { repeat: [12, 6] }),
        vertexColors: true,
      }),
    ),
  );
  curtain.name = "wall";
  curtain.position.set(0, 2, WALL_Z);
  curtain.receiveShadow = true;
  const pelmet = kit.mesh(
    new THREE.PlaneGeometry(2.4, 0.34),
    own(
      new THREE.MeshLambertMaterial({
        map: kit.texture(2048, 290, (ctx, w, h) => drawPelmet(ctx, w, h, rng)),
        alphaTest: 0.5,
      }),
    ),
  );
  pelmet.name = "pelmet";
  pelmet.position.set(0, centre + 0.43, WALL_Z + 0.06);

  // The surround: an enamel octagon with a brass edge and bulbs along its sides.
  const inner = boardRadius + SURROUND_GAP;
  const apothem = inner + SURROUND_WIDTH;
  const enamel = own(
    new THREE.MeshStandardMaterial({ color: 0x14264a, roughness: 0.62, metalness: 0 }),
  );
  const brass = own(
    new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.8, roughness: 0.32 }),
  );
  const plate = kit.mesh(octagon(apothem - 0.008, inner, SURROUND_DEPTH), enamel);
  plate.name = "surround";
  plate.position.set(0, centre, SURROUND_FRONT - SURROUND_DEPTH);
  plate.castShadow = true;
  plate.receiveShadow = true;
  const edge = kit.mesh(octagon(apothem + 0.004, apothem - 0.012, SURROUND_DEPTH + 0.008), brass);
  edge.position.copy(plate.position);
  edge.castShadow = true;
  const backing = kit.mesh(
    new THREE.CircleGeometry(inner + 0.01, 48),
    own(new THREE.MeshLambertMaterial({ color: 0x0b0810 })),
  );
  backing.position.set(0, centre, BACKING_Z);
  // Every other bulb is in one of two sets, and the light passes slowly from one to the other.
  const additive = {
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  } as const;
  const haloMap = kit.texture(128, 128, drawHalo);
  const bulbHalo = own(new THREE.PlaneGeometry(0.11, 0.11));
  const bulb = own(new THREE.SphereGeometry(0.0105, 12, 8));
  const count = BULBS_PER_SIDE * 8;
  const chase = [0, 1].map((set) => {
    const glow = kit.glow({ color: 0xffd58a });
    const bulbs = own(new THREE.InstancedMesh(bulb, glow.material, count / 2));
    bulbs.name = "bulbs";
    const place = new THREE.Matrix4();
    for (let i = 0; i < count / 2; i++) {
      const [x, y] = octagonPoint((i * 2 + set + 0.5) / count, apothem - 0.036);
      bulbs.setMatrixAt(i, place.makeTranslation(x, centre + y, SURROUND_FRONT + 0.004));
    }
    room.add(bulbs);
    // The light each bulb throws on the enamel round it.
    const shine = kit.glow({ color: 0xc07a28, map: haloMap, ...additive });
    const halos = own(new THREE.InstancedMesh(bulbHalo, shine.material, count / 2));
    halos.name = "bulb-light";
    for (let i = 0; i < count / 2; i++) {
      bulbs.getMatrixAt(i, place);
      halos.setMatrixAt(i, place);
    }
    halos.position.z = -0.002;
    room.add(halos);
    return [glow, shine];
  });

  // The cups: the winner's on the right, the runner-up's on the left, each on a draped stand.
  const cup = new THREE.LatheGeometry(
    CUP.map(([r, y]) => new THREE.Vector2(r, y)),
    32,
  );
  const handle = new THREE.TorusGeometry(0.034, 0.0055, 8, 20, Math.PI * 1.2);
  const velvet = own(new THREE.MeshLambertMaterial({ color: 0x1d2b4a }));
  for (const { side, scale } of [
    { side: 1, scale: 1 },
    { side: -1, scale: 0.78 },
  ]) {
    const stand = new THREE.Group();
    stand.name = "cup";
    stand.position.set(side * 0.7, centre - 0.42, 0.12);
    const trophy = new THREE.Group();
    trophy.scale.setScalar(scale);
    const bowl = kit.mesh(cup, brass);
    bowl.castShadow = true;
    trophy.add(bowl);
    for (const arm of [-1, 1]) {
      const grip = kit.mesh(handle, brass);
      grip.position.set(arm * 0.058, 0.19, 0);
      grip.rotation.z = arm > 0 ? -Math.PI * 0.6 : Math.PI * 0.4;
      trophy.add(grip);
    }
    const top = kit.box(0.24, 0.02, 0.2, velvet);
    top.position.y = -0.01;
    const skirt = kit.box(0.22, 0.6, 0.18, velvet);
    skirt.position.y = -0.32;
    const trim = kit.box(0.244, 0.006, 0.204, brass);
    trim.position.y = -0.023;
    stand.add(trophy, top, skirt, trim);
    room.add(stand);
  }

  kit.light(new THREE.HemisphereLight(0x7a6296, 0x12080f, 0.42));
  boardLamp(kit, {
    colour: 0xfff0d6,
    intensity: 19,
    at: [0, centre + 0.85, 1.25],
    target: [0, centre - 0.05, 0],
    angleDeg: 24,
    penumbra: 1,
  });
  const stage = new THREE.PointLight(0x8a5cff, 0.6, 0, 2);
  stage.position.set(1.3, 1.1, 0.9);
  kit.light(stage);

  // The follow spots: a beam from each top corner, with the pool it throws on the stage.
  const beamMap = kit.texture(256, 512, drawBeam);
  const beamShape = new THREE.PlaneGeometry(0.62, SPOTS.length);
  beamShape.translate(0, -SPOTS.length / 2, 0);
  const poolShape = new THREE.PlaneGeometry(0.66, 0.8);
  const beams = [-1, 1].map((side) => {
    const color = side < 0 ? 0xffe2b0 : 0xb9c8ff;
    const beam = kit.glow({ color, map: beamMap, ...additive });
    beam.gain = BEAM_LIGHT;
    const pool = kit.glow({ color, map: haloMap, ...additive });
    pool.gain = BEAM_LIGHT;
    const pivot = new THREE.Group();
    pivot.name = "hazard-beam";
    pivot.position.set(side * SPOTS.x, centre + SPOTS.y, SPOTS.z);
    const shaft = kit.mesh(beamShape, beam.material);
    const spot = kit.mesh(poolShape, pool.material);
    spot.position.y = -1.25;
    pivot.add(shaft, spot);
    room.add(pivot);
    return { pivot, side };
  });

  // A camera flash: a star in the crowd, out until one goes off.
  const star = kit.glow({ map: kit.texture(128, 128, drawStar), color: 0xeaf2ff, ...additive });
  const flash = kit.mesh(new THREE.PlaneGeometry(FLASH_SIZE, FLASH_SIZE), star.material);
  flash.name = "hazard-flash";
  flash.visible = false;

  return {
    id: "league-final",
    object: room,
    skin: FINAL_SKIN,
    background: 0x07040a,
    environmentIntensity: 0.3,
    crowd: CROWD,
    surfaceZAt(x, y) {
      if (Math.hypot(x, y) < inner) return BACKING_Z;
      if (octagonDistance(x, y) < apothem) return SURROUND_FRONT;
      return WALL_Z + foldZ(x);
    },
    show({ timeMs, level, reducedMotion }) {
      const at = sweep(timeMs, reducedMotion);
      beams.forEach(({ pivot, side }, i) => {
        // In towards the board, and a swing to both sides of that.
        pivot.rotation.z = -side * SPOTS.aim + (at[i] ?? 0) * SPOTS.swing;
      });
      const pass = reducedMotion ? 0 : Math.sin((timeMs / 1600) * Math.PI);
      chase.forEach((glows, i) => {
        for (const glow of glows) glow.gain = 0.85 + 0.5 * pass * (i === 0 ? 1 : -1);
      });
      const shot = cameraFlash(timeMs, reducedMotion);
      flash.visible = shot !== null;
      if (shot !== null) {
        const [x, y] = flashSeat(shot.seat);
        flash.position.set(x, centre + y, FLASH_Z);
        star.gain = shot.power;
      }
      kit.dim(level);
    },
    dispose: () => kit.dispose(),
  };
}

/** How large a flash's star is, and how far in front of the board it hangs, in metres. */
export const FLASH_SIZE = 0.16;
export const FLASH_Z = 0.7;

/**
 * Where a camera in the crowd goes off, from the board's centre: at the sides of the stage, or held
 * up in the front row to the left and right of the board. Always clear of the board and its
 * surround, and all of it in view above the line of help at the bottom.
 */
export function flashSeat([across, up]: readonly [number, number]): readonly [number, number] {
  const side = across < 0.5 ? -1 : 1;
  const out = 0.18 + Math.abs(across * 2 - 1) * 0.37;
  return [side * out, out > 0.42 ? -0.1 - up * 0.14 : -0.24];
}

/**
 * What a dart that misses the board hits: the backing board in the gap round it, the enamel plate
 * with the bulbs, or the curtain.
 */
export function hallMaterial(x: number, y: number, boardRadius: number): MissSurface {
  const inner = boardRadius + SURROUND_GAP;
  if (Math.hypot(x, y) < inner) return "wood";
  return octagonDistance(x, y) < inner + SURROUND_WIDTH ? "metal" : "cloth";
}

/** How far the curtain stands out from its plane at x: folds of different widths, never forward. */
function foldZ(x: number): number {
  const turn = x * FOLDS_PER_M * Math.PI * 2;
  const wave = 0.7 * Math.sin(turn + 1.3 * Math.sin(x * 5.1)) + 0.3 * Math.sin(turn * 0.47 + 2);
  return (FOLD_DEPTH * (wave - 1)) / 2;
}

/** How far (x, y) is from the middle, measured to the nearest side of an upright octagon. */
function octagonDistance(x: number, y: number): number {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  return Math.max(ax, ay, (ax + ay) * Math.SQRT1_2);
}

/** A point on an octagon with this apothem, from 0 to 1 once round. */
function octagonPoint(along: number, apothem: number): readonly [number, number] {
  const side = Math.floor(along * 8);
  const u = along * 8 - side - 0.5;
  const middle = (side * Math.PI) / 4;
  const slide = u * 2 * apothem * Math.tan(Math.PI / 8);
  return [
    apothem * Math.cos(middle) - slide * Math.sin(middle),
    apothem * Math.sin(middle) + slide * Math.cos(middle),
  ];
}

/** An octagonal plate with a hole in it: round for the board, or an octagon for an edging. */
function octagon(apothem: number, hole: number, depth: number): THREE.ExtrudeGeometry {
  const corners = (a: number): THREE.Vector2[] =>
    Array.from({ length: 8 }, (_, i) => {
      const at = ((i + 0.5) * Math.PI) / 4;
      const r = a / Math.cos(Math.PI / 8);
      return new THREE.Vector2(r * Math.cos(at), r * Math.sin(at));
    });
  const shape = new THREE.Shape(corners(apothem));
  shape.holes.push(
    apothem - hole > 0.03
      ? new THREE.Path().absarc(0, 0, hole, 0, Math.PI * 2, true)
      : new THREE.Path(corners(hole).reverse()),
  );
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 48 });
}

/** A two-handled cup, as radius and height in metres. */
const CUP: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.052, 0],
  [0.052, 0.022],
  [0.04, 0.028],
  [0.018, 0.045],
  [0.012, 0.07],
  [0.019, 0.082],
  [0.012, 0.094],
  [0.02, 0.112],
  [0.048, 0.142],
  [0.06, 0.18],
  [0.064, 0.235],
  [0.069, 0.24],
  [0.064, 0.243],
  [0.056, 0.236],
  [0.05, 0.18],
  [0, 0.15],
];

function drawVelvet(ctx: CanvasRenderingContext2D, width: number, height: number, rng: Rng): void {
  ctx.fillStyle = "#781b2d";
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = rng.next() < 0.5 ? "rgba(0, 0, 0, 0.1)" : "rgba(255, 130, 130, 0.06)";
    ctx.fillRect(rng.next() * width, rng.next() * height, 1, 4 + rng.next() * 20);
  }
}

/** The gathered cloth along the top of the stage, in deep swags with a gold fringe. */
function drawPelmet(ctx: CanvasRenderingContext2D, width: number, height: number, rng: Rng): void {
  ctx.clearRect(0, 0, width, height);
  const swags = 6;
  const w = width / swags;
  for (let i = 0; i < swags; i++) {
    for (let x = 0; x < w; x += 2) {
      const u = x / w;
      const drop = height * (0.42 + 0.4 * Math.sin(Math.PI * u));
      const pleat = 0.72 + 0.28 * Math.sin(u * Math.PI * 14 + Math.sin(u * Math.PI) * 3);
      const [r, g, b] = [78, 16, 30].map((v) => Math.round(v * pleat));
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(i * w + x, 0, 2, drop);
      ctx.fillStyle = rng.next() < 0.3 ? "#8a6220" : "#d9a441";
      ctx.fillRect(i * w + x, drop - 4, 2, 26 + rng.next() * 8);
    }
    ctx.fillStyle = "#d9a441";
    ctx.beginPath();
    ctx.arc(i * w, height * 0.4, 16, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** A beam from the top, spreading and fading as it falls, with soft sides. */
function drawBeam(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.clearRect(0, 0, width, height);
  for (let y = 0; y < height; y++) {
    const down = y / height;
    const half = width * (0.05 + 0.4 * down);
    const strength = 0.95 * (1 - down) ** 0.7;
    const row = ctx.createLinearGradient(width / 2 - half, 0, width / 2 + half, 0);
    row.addColorStop(0, "rgba(255, 255, 255, 0)");
    row.addColorStop(0.28, `rgba(255, 255, 255, ${strength * 0.8})`);
    row.addColorStop(0.5, `rgba(255, 255, 255, ${strength})`);
    row.addColorStop(0.72, `rgba(255, 255, 255, ${strength * 0.8})`);
    row.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = row;
    ctx.fillRect(width / 2 - half, y, half * 2, 1);
  }
}

/** A camera flash: a hard point with four rays. */
function drawStar(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  drawHalo(ctx, width, height);
  const c = width / 2;
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
  ] as const) {
    const ray = ctx.createLinearGradient(c - dx * c, c - dy * c, c + dx * c, c + dy * c);
    ray.addColorStop(0, "rgba(255, 255, 255, 0)");
    ray.addColorStop(0.5, "rgba(255, 255, 255, 1)");
    ray.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = ray;
    ctx.fillRect(dx ? 0 : c - 1.5, dy ? 0 : c - 1.5, dx ? width : 3, dy ? height : 3);
  }
}
