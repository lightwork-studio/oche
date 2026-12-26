import * as THREE from "three";
import type { MissSurface } from "../../audio/cues";
import { createRng } from "../../core/rng";
import { TOUR_SKIN } from "../board/skins";
import { EYE_HEIGHT } from "../camera";
import {
  BOARD_CENTRE_HEIGHT,
  type CrowdArea,
  type Entrance,
  type HallId,
  OCHE_DISTANCE,
  type Venue,
  type VenueOptions,
  WALL_Z,
} from "../venue";
import { chase } from "../walk-on";
import { STAGE_LOOKS, type StageLook } from "./big-stage-looks";
import { FRONT_ROW } from "./front-row";
import { boardLamp, createVenueKit, type Glow, type VenueKit } from "./kit";
import { drawHalo } from "./surfaces";

/**
 * The big stage, where the tour plays for television: a round board surround with a ring of light, in front
 * of an ornament and a wall of screens, between two towers of lamps, and a dark hall full of people in
 * front of it. One build, and every kind of event dresses it in its own colours, ornament and picture
 * (`big-stage-looks.ts`).
 *
 * It has no hazard, and while a match is on nothing in it moves. Only for a player walking on (`Entrance`)
 * do its lights go over to their colour.
 */
export type StageId = Exclude<HallId, "sports-hall">;

const SURROUND = { gap: 0.008, felt: 0.054, light: 0.012, enamel: 0.05, rim: 0.012 };
const FRONT = 0.006;
const DEPTH = 0.05;
const BACKING_Z = FRONT - DEPTH + 0.006;
/** The ornament stands this far out from the screens. */
const ORNAMENT_Z = WALL_Z + 0.014;

/** The wall of screens: how far it reaches, from the board's centre. */
export const SCREEN = { half: 1.62, top: 0.62, bottom: -0.42 };
/** The front edge of the stage, under the board. */
const STAGE = { top: -0.375, front: 0.3 };
const TOWER = { x: 0.78, z: 0.02, width: 0.13 };

/** The long tables across the hall: how far out from the board they stand, and what is between them. */
const TABLES = [0.765, 1.005] as const;
const TABLE = { half: 1.5, depth: 0.036 };
/** Where each table's top shows against the board's plane, from the board's centre. */
const TABLE_TOPS = [-0.452, -0.5];
const ROWS = [
  [0.52, TABLES[0]],
  [TABLES[0], TABLES[1]],
  [TABLES[1], 1.24],
] as const;

/** The places along the tables: the front row's, cut into a strip for each row. */
const CROWD: readonly CrowdArea[] = ROWS.flatMap(([from, to], i) =>
  FRONT_ROW.flatMap(({ name, min: [left, ...min], max: [right, ...max] }) => {
    // Those at the first table have their chairs drawn up, a little nearer the stage than any front row.
    const middle = left >= -0.2 && right <= 0.2;
    const first = i === 0 && min[1] < ROWS[0][1];
    const near = Math.max(first ? (middle ? 0.56 : 0.555) : min[1], from + TABLE.depth / 2 + 0.002);
    const far = Math.min(max[1], to - TABLE.depth / 2 - 0.002);
    if (far - near < 0.02) return [];
    return [
      {
        name: `${name}, table ${i + 1}`,
        // The outer ones go on past the edge of a usual window, for a wide one.
        min: [left < -0.5 ? -1.6 : left, min[0], near] as const,
        max: [right > 0.5 ? 1.6 : right, first && middle ? 1.427 : max[0], far] as const,
      },
    ];
  }),
);

const outerRadius = (boardRadius: number): number =>
  boardRadius + SURROUND.gap + SURROUND.felt + SURROUND.light + SURROUND.enamel + SURROUND.rim;

export function createBigStage(id: StageId, { boardRadius, createCanvas }: VenueOptions): Venue {
  const look = STAGE_LOOKS[id];
  const kit = createVenueKit(id, createCanvas);
  const { room, own } = kit;
  const rng = createRng(`venue:${id}`);
  const centre = BOARD_CENTRE_HEIGHT;

  // The screens: one picture over all of them, with the seams between the panels.
  const picture = kit.glow({
    map: kit.texture(2048, 658, (ctx, w, h) => {
      look.picture(ctx, w, h, rng);
      drawSeams(ctx, w, h);
    }),
  });
  picture.gain = look.screenGain;
  const screens = kit.mesh(
    new THREE.PlaneGeometry(SCREEN.half * 2, SCREEN.top - SCREEN.bottom),
    picture.material,
  );
  screens.name = "wall";
  screens.position.set(0, centre + (SCREEN.top + SCREEN.bottom) / 2, WALL_Z);

  const metal = own(
    new THREE.MeshStandardMaterial({ color: look.metal, metalness: 0.8, roughness: 0.32 }),
  );
  buildOrnament(kit, look, metal);
  const ring = buildSurround(kit, look, boardRadius, metal);
  const lamps = buildTowers(kit, look);
  const edge = buildStage(kit, look, metal);
  const beams = buildBeams(kit);
  buildTables(kit, look);

  kit.light(new THREE.HemisphereLight(look.air, 0x0a0a12, 0.5));
  const spot = boardLamp(kit, {
    colour: 0xfff4e4,
    intensity: 13,
    at: [0, centre + 0.85, look.lampZ],
    target: [0, centre - 0.05, 0],
    angleDeg: 25,
    penumbra: 1,
  });
  const side = new THREE.PointLight(look.side, 0.8, 0, 2);
  side.position.set(1.25, centre - 0.5, 0.95);
  const wash = kit.light(side);
  const [spotFull, washFull] = [spot.full, wash.full];
  const usual = new THREE.Color(look.side);
  const theirs = new THREE.Color();
  const shine = new THREE.Color();

  const outer = outerRadius(boardRadius);
  return {
    id,
    object: room,
    skin: TOUR_SKIN,
    background: 0x05050a,
    environmentIntensity: 0.34,
    crowd: CROWD,
    surfaceZAt(x, y) {
      const r = Math.hypot(x, y);
      if (r < boardRadius + SURROUND.gap) return BACKING_Z;
      if (r < outer) return FRONT;
      return WALL_Z;
    },
    show({ level, entrance = null }) {
      const share = entrance?.share ?? 0;
      picture.gain = look.screenGain * (1 - 0.6 * share);
      spot.full = spotFull * (1 - 0.6 * share);
      wash.full = washFull * (1 + 3 * share);
      kit.dim(level);
      side.color.copy(usual);
      beams.mesh.visible = share > 0;
      if (entrance === null || share === 0) return;
      stageColour(entrance, theirs);
      side.color.lerp(theirs, share);
      const goOver = ({ material }: Glow, bright: number): void => {
        material.color.lerp(shine.copy(theirs).multiplyScalar(bright * level), share);
      };
      goOver(ring, 1.5);
      goOver(edge, 1.5);
      lamps.forEach(({ glass, haze }, i) => {
        const bright = chase(entrance.ms, lamps.length - i, lamps.length);
        goOver(glass, 1.6 * bright);
        goOver(haze, 1.2 * bright);
      });
      beams.glow.material.color.copy(theirs).multiplyScalar(0.8 * share * level);
    },
    dispose: () => kit.dispose(),
  };
}

/** What a dart that misses the board hits: the felt round it, the enamel and its rim, or the set. */
export function stageMaterial(x: number, y: number, boardRadius: number): MissSurface {
  const r = Math.hypot(x, y);
  if (r < boardRadius + SURROUND.gap) return "wood";
  if (r < boardRadius + SURROUND.gap + SURROUND.felt) return "cloth";
  return "metal";
}

/** A walk-on colour as light: a dark one would leave the stage black. */
function stageColour({ colour }: Entrance, into: THREE.Color): void {
  const hsl = { h: 0, s: 0, l: 0 };
  into.set(colour).getHSL(hsl);
  into.setHSL(hsl.h, Math.min(1, hsl.s * 1.35), Math.min(0.72, Math.max(0.5, hsl.l)));
}

/** The beams behind the board that only a walk-on has, in front of the screens. */
function buildBeams(kit: VenueKit): { readonly glow: Glow; readonly mesh: THREE.Mesh } {
  const glow = kit.glow({
    map: kit.texture(1024, 330, drawBeams),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = kit.mesh(
    new THREE.PlaneGeometry(SCREEN.half * 2, SCREEN.top - SCREEN.bottom),
    glow.material,
  );
  mesh.name = "beams";
  mesh.position.set(0, BOARD_CENTRE_HEIGHT + (SCREEN.top + SCREEN.bottom) / 2, WALL_Z + 0.006);
  mesh.visible = false;
  return { glow, mesh };
}

function drawBeams(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const x = w / 2 + side * w * (0.09 + i * 0.075);
      const lean = side * w * (0.03 + i * 0.03) * (i % 2 === 0 ? 1 : -0.7);
      const beam = ctx.createLinearGradient(0, h, 0, 0);
      beam.addColorStop(0, "rgba(255, 255, 255, 0.15)");
      beam.addColorStop(1, "rgba(255, 255, 255, 0.015)");
      ctx.fillStyle = beam;
      // Several over each other, so the edges are soft.
      for (let wide = 1; wide <= 7; wide++) {
        ctx.beginPath();
        ctx.moveTo(x - wide, h);
        ctx.lineTo(x + wide, h);
        ctx.lineTo(x + lean + wide * 7.5, 0);
        ctx.lineTo(x + lean - wide * 7.5, 0);
        ctx.fill();
      }
    }
  }
  ctx.globalCompositeOperation = "source-over";
}

/** Round the board: black felt, a ring of light, enamel with studs, and a metal rim. */
function buildSurround(
  kit: VenueKit,
  look: StageLook,
  boardRadius: number,
  metal: THREE.Material,
): Glow {
  const { own, room } = kit;
  const centre = BOARD_CENTRE_HEIGHT;
  const inner = boardRadius + SURROUND.gap;
  const light = inner + SURROUND.felt;
  const enamel = light + SURROUND.light;
  const rim = enamel + SURROUND.enamel;
  const outer = rim + SURROUND.rim;

  const ring = (
    from: number,
    to: number,
    depth: number,
    material: THREE.Material,
    name: string,
  ): THREE.Mesh => {
    const shape = new THREE.Shape().absarc(0, 0, to, 0, Math.PI * 2, false);
    shape.holes.push(new THREE.Path().absarc(0, 0, from, 0, Math.PI * 2, true));
    const mesh = kit.mesh(
      new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 72 }),
      material,
    );
    mesh.name = name;
    mesh.position.set(0, centre, FRONT - DEPTH);
    mesh.receiveShadow = true;
    return mesh;
  };
  ring(inner, light, DEPTH, own(new THREE.MeshLambertMaterial({ color: 0x15151a })), "surround");
  ring(
    enamel,
    rim,
    DEPTH,
    own(new THREE.MeshStandardMaterial({ color: look.enamel, roughness: 0.5 })),
    "enamel",
  );
  const edge = ring(rim, outer, DEPTH + 0.01, metal, "rim");
  edge.castShadow = true;
  ring(light - 0.002, light + 0.002, DEPTH + 0.004, metal, "lip");

  const glow = kit.glow({ color: look.ring });
  glow.gain = 0.92;
  const lit = kit.mesh(new THREE.RingGeometry(light + 0.002, enamel, 96), glow.material);
  lit.name = "light-ring";
  lit.position.set(0, centre, FRONT - 0.004);

  const backing = kit.mesh(
    new THREE.CircleGeometry(inner + 0.01, 48),
    own(new THREE.MeshLambertMaterial({ color: 0x0a0a0c })),
  );
  backing.position.set(0, centre, BACKING_Z);

  // Studs round the enamel.
  const studs = own(
    new THREE.InstancedMesh(own(new THREE.SphereGeometry(0.0072, 10, 6)), metal, look.studs),
  );
  studs.name = "studs";
  const place = new THREE.Matrix4();
  for (let i = 0; i < look.studs; i++) {
    const a = ((i + 0.5) / look.studs) * Math.PI * 2;
    const r = (enamel + rim) / 2;
    studs.setMatrixAt(
      i,
      place.makeTranslation(Math.cos(a) * r, centre + Math.sin(a) * r, FRONT + 0.001),
    );
  }
  room.add(studs);
  return glow;
}

/** What stands out behind the surround, and gives each event its outline. */
function buildOrnament(kit: VenueKit, look: StageLook, metal: THREE.Material): void {
  const { own } = kit;
  look.ornament.forEach(({ shapes, colour, out }, i) => {
    const material =
      colour === "metal"
        ? metal
        : own(new THREE.MeshStandardMaterial({ color: colour, roughness: 0.55 }));
    const mesh = kit.mesh(
      new THREE.ExtrudeGeometry([...shapes], {
        depth: 0.006,
        bevelEnabled: true,
        bevelSize: 0.0016,
        bevelThickness: 0.0016,
        bevelSegments: 1,
        curveSegments: 10,
      }),
      material,
    );
    mesh.name = `ornament-${i}`;
    mesh.position.set(0, BOARD_CENTRE_HEIGHT, ORNAMENT_Z + out);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
}

/** A row of lamps on the towers: their glass, and their light in the haze. */
interface TowerLamp {
  readonly glass: Glow;
  readonly haze: Glow;
}

/** Two towers of scaffolding at the sides, with their lamps. */
function buildTowers(kit: VenueKit, look: StageLook): TowerLamp[] {
  const { own, room } = kit;
  const centre = BOARD_CENTRE_HEIGHT;
  const tube = own(new THREE.CylinderGeometry(0.0062, 0.0062, 1, 7));
  const steel = own(
    new THREE.MeshStandardMaterial({ color: 0x5a6068, metalness: 0.6, roughness: 0.45 }),
  );
  const bars: [THREE.Vector3, THREE.Vector3][] = [];
  const bar = (x0: number, y0: number, x1: number, y1: number): void => {
    bars.push([new THREE.Vector3(x0, y0, TOWER.z), new THREE.Vector3(x1, y1, TOWER.z)]);
  };
  const [low, high] = [centre + STAGE.top, centre + 0.62];
  const steps = 8;
  for (const side of [-1, 1]) {
    const a = side * (TOWER.x - TOWER.width / 2);
    const b = side * (TOWER.x + TOWER.width / 2);
    bar(a, low, a, high);
    bar(b, low, b, high);
    for (let i = 0; i < steps; i++) {
      const y0 = low + ((high - low) * i) / steps;
      const y1 = low + ((high - low) * (i + 1)) / steps;
      bar(i % 2 ? a : b, y0, i % 2 ? b : a, y1);
      bar(a, y1, b, y1);
    }
  }
  const beams = own(new THREE.InstancedMesh(tube, steel, bars.length));
  beams.name = "towers";
  const place = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  bars.forEach(([a, b], i) => {
    const along = b.clone().sub(a);
    place.position.copy(a).add(b).multiplyScalar(0.5);
    place.scale.set(1, along.length(), 1);
    place.quaternion.setFromUnitVectors(up, along.normalize());
    place.updateMatrix();
    beams.setMatrixAt(i, place.matrix);
  });
  room.add(beams);

  // The lamps on them: a black can, a lens, and its light in the haze.
  const cans = own(new THREE.CylinderGeometry(0.036, 0.03, 0.05, 18));
  cans.rotateX(Math.PI / 2);
  const lens = own(new THREE.CircleGeometry(0.029, 20));
  const bulb = kit.texture(64, 64, drawLens);
  const spread = own(new THREE.PlaneGeometry(0.34, 0.34));
  const halo = kit.texture(128, 128, drawHalo);
  const black = own(new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.5 }));
  const levels = [0.4, 0.2, 0, -0.2];
  const sides = [-1, 1];
  const housings = own(new THREE.InstancedMesh(cans, black, levels.length * sides.length));
  housings.name = "lamps";
  room.add(housings);
  place.quaternion.identity();
  place.scale.setScalar(1);
  return levels.flatMap((y, i) => {
    const colour = look.lamps[i % look.lamps.length] ?? 0xffffff;
    const glass = kit.glow({ color: colour, map: bulb });
    const haze = kit.glow({
      map: halo,
      color: colour,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const lenses = own(new THREE.InstancedMesh(lens, glass.material, sides.length));
    const hazes = own(new THREE.InstancedMesh(spread, haze.material, sides.length));
    lenses.name = "lenses";
    hazes.name = "lamp-light";
    sides.forEach((side, k) => {
      const put = (mesh: THREE.InstancedMesh, index: number, z: number): void => {
        place.position.set(side * TOWER.x, centre + y, TOWER.z + z);
        place.updateMatrix();
        mesh.setMatrixAt(index, place.matrix);
      };
      put(housings, i * sides.length + k, 0.03);
      put(lenses, k, 0.0575);
      put(hazes, k, 0.0615);
    });
    room.add(lenses, hazes);
    // Seen from the side of the eye they are lamps, and no more than that.
    glass.gain = 0.5;
    haze.gain = 0.38;
    return [{ glass, haze }];
  });
}

/** The front of the stage, with a line of light along its edge. */
function buildStage(kit: VenueKit, look: StageLook, metal: THREE.Material): Glow {
  const { own } = kit;
  const centre = BOARD_CENTRE_HEIGHT;
  const depth = STAGE.front - WALL_Z;
  const deck = kit.box(
    SCREEN.half * 2,
    0.03,
    depth,
    own(new THREE.MeshStandardMaterial({ color: look.deck, roughness: 0.28, metalness: 0.1 })),
  );
  deck.name = "deck";
  deck.position.set(0, centre + STAGE.top - 0.015, WALL_Z + depth / 2);
  const front = kit.mesh(
    new THREE.PlaneGeometry(SCREEN.half * 2, 0.4),
    own(new THREE.MeshLambertMaterial({ color: look.enamel })),
  );
  front.position.set(0, centre + STAGE.top - 0.23, STAGE.front - 0.004);
  const edge = kit.glow({ color: look.ring });
  edge.gain = 0.8;
  const line = kit.mesh(new THREE.PlaneGeometry(SCREEN.half * 2, 0.007), edge.material);
  line.position.set(0, centre + STAGE.top - 0.015, STAGE.front + 0.001);
  const trim = kit.box(SCREEN.half * 2, 0.006, 0.006, metal);
  trim.position.set(0, centre + STAGE.top - 0.002, STAGE.front);
  return edge;
}

/**
 * The long tables that the hall sits at, under white cloths, with a small lamp and glasses every so often.
 * All that shows of them is what is between the heads.
 */
function buildTables(kit: VenueKit, look: StageLook): void {
  const { own, room } = kit;
  const centre = BOARD_CENTRE_HEIGHT;
  const linen = own(new THREE.MeshLambertMaterial({ color: 0x57524c }));
  const shade = kit.glow({ color: look.table });
  const warm = kit.glow({
    map: kit.texture(128, 128, drawHalo),
    color: look.table,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  warm.gain = 0.5;
  const each = 11;
  const stand = own(new THREE.CylinderGeometry(0.0055, 0.0115, 0.017, 10));
  const spread = own(new THREE.PlaneGeometry(0.12, 0.1));
  const place = new THREE.Matrix4();
  TABLES.forEach((z, k) => {
    // Where the cloth's far edge shows against the board's plane, and so how high the table is.
    const near = (OCHE_DISTANCE - z) / OCHE_DISTANCE;
    const top = EYE_HEIGHT + (centre + (TABLE_TOPS[k] ?? 0) - EYE_HEIGHT) * near;
    const cloth = kit.mesh(new THREE.BoxGeometry(TABLE.half * 2, 0.07, TABLE.depth), linen);
    cloth.name = "table";
    cloth.position.set(0, top - 0.035, z);
    const lamps = own(new THREE.InstancedMesh(stand, shade.material, each));
    lamps.name = "table-lamps";
    const shine = own(new THREE.InstancedMesh(spread, warm.material, each));
    shine.name = "table-light";
    for (let i = 0; i < each; i++) {
      const x = (i - (each - 1) / 2 + k / 2) * 0.19;
      lamps.setMatrixAt(i, place.makeTranslation(x, top + 0.0145, z));
      shine.setMatrixAt(i, place.makeTranslation(x, top + 0.014, z + 0.013));
    }
    room.add(lamps, shine);
  });
}

/** A lamp's glass: a hot middle, and its colour round it. */
function drawLens(ctx: CanvasRenderingContext2D, w: number): void {
  const c = w / 2;
  const glass = ctx.createRadialGradient(c, c, 0, c, c, c);
  glass.addColorStop(0, "#ffffff");
  glass.addColorStop(0.45, "#e8e8e8");
  glass.addColorStop(0.8, "#8c8c8c");
  glass.addColorStop(1, "#3c3c3c");
  ctx.fillStyle = glass;
  ctx.fillRect(0, 0, w, w);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.22)";
  ctx.lineWidth = 1.5;
  for (const r of [0.35, 0.6, 0.82]) {
    ctx.beginPath();
    ctx.arc(c, c, c * r, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** The seams between the panels of the wall of screens. */
function drawSeams(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const size = h / 5;
  ctx.fillStyle = "rgba(4, 6, 12, 0.5)";
  for (let y = size; y < h; y += size) ctx.fillRect(0, y - 1, w, 2);
  for (let x = (w / 2) % size; x < w; x += size) ctx.fillRect(x - 1, 0, 2, h);
}
