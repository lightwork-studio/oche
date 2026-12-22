import * as THREE from "three";
import { createRng, type Rng } from "../../core/rng";
import { LODGE_SKIN } from "../board/skins";
import {
  BOARD_CENTRE_HEIGHT,
  type CrowdArea,
  type Venue,
  type VenueOptions,
  WALL_Z,
} from "../venue";
import { frost } from "./ambience";
import { FRONT_ROW } from "./front-row";
import { boardLamp, createVenueKit } from "./kit";
import { drawGrain, drawHalo } from "./surfaces";

/**
 * The Ski Lodge: high up and snowed in, at the third venue. A wall of round logs, the board on a
 * slice of pine over two crossed skis, firewood by the hearth on one side and the blizzard at the
 * window on the other. Its silhouette is the cross of the skis.
 *
 * **Signature hazard: the frost** creeps in over the board's edge from all sides, across the
 * numbers and up to the doubles, then thaws and starts again. The ice is thin: everything under it
 * still reads. The snow falls at the window.
 */

const LOG_RADIUS = 0.085;
/** The logs are hewn flatter than round: how deep they are against how tall. */
const LOG_FLATTEN = 0.5;
const LOGS_FROM = 0.6;
const LOG_COUNT = 13;

const SLICE_MARGIN = 0.072;
const SLICE_DEPTH = 0.034;
/** The slice stands off the wall, to make room for the skis behind it. */
const SLICE_FRONT = -0.006;

const SKI = { length: 1.4, width: 0.074, leanDeg: 42 };
const WINDOW = { x: 0.75, y: -0.08, width: 0.27, height: 0.4 };

/** The most the ice hides of what is under it. */
const FROST_OPACITY = 0.8;
/** How far in from the board's edge the longest ice ferns reach, in metres: up to the doubles. */
const FROST_REACH = 0.064;
/** How far it also spreads out over the slice, in metres. */
const FROST_SPREAD = 0.05;

const CROWD: readonly CrowdArea[] = [
  { name: "by the hearth", min: [-1.5, 0, 0.4], max: [-0.62, 1.95, 1.05] },
  { name: "by the window", min: [0.62, 0, 0.4], max: [1.5, 1.95, 1.05] },
  ...FRONT_ROW,
];

export function createSkiLodge({ boardRadius, createCanvas }: VenueOptions): Venue {
  const kit = createVenueKit("ski-lodge", createCanvas);
  const { room, own } = kit;
  const rng = createRng("venue:ski-lodge");
  const centre = BOARD_CENTRE_HEIGHT;

  // The wall: round logs with pale chinking between them.
  const chinking = kit.mesh(
    new THREE.PlaneGeometry(7, 4),
    own(new THREE.MeshLambertMaterial({ color: 0x7c7264 })),
  );
  chinking.name = "wall";
  chinking.position.set(0, 2, WALL_Z - LOG_RADIUS * LOG_FLATTEN * 0.7);
  const logShape = own(new THREE.CylinderGeometry(LOG_RADIUS, LOG_RADIUS, 7, 14, 1, true));
  logShape.rotateZ(Math.PI / 2);
  logShape.scale(1, 1, LOG_FLATTEN);
  const logGrain = kit.texture(
    512,
    1024,
    (ctx, w, h) => {
      // The grain runs along the log, which is the texture's y.
      ctx.save();
      ctx.translate(w, 0);
      ctx.rotate(Math.PI / 2);
      drawGrain(ctx, h, w, rng, [104, 68, 42], 120);
      ctx.restore();
      for (let i = 0; i < 9; i++) drawKnot(ctx, rng.next() * w, rng.next() * h, 7 + rng.next() * 9);
    },
    { repeat: [1, 4] },
  );
  const logs = own(
    new THREE.InstancedMesh(
      logShape,
      own(new THREE.MeshLambertMaterial({ map: logGrain })),
      LOG_COUNT,
    ),
  );
  logs.name = "logs";
  logs.receiveShadow = true;
  const place = new THREE.Object3D();
  const tone = new THREE.Color();
  for (let i = 0; i < LOG_COUNT; i++) {
    place.position.set(
      (rng.next() - 0.5) * 2.4,
      LOGS_FROM + i * LOG_RADIUS * 2,
      WALL_Z - LOG_RADIUS * LOG_FLATTEN,
    );
    place.updateMatrix();
    logs.setMatrixAt(i, place.matrix);
    logs.setColorAt(i, tone.setScalar(0.72 + rng.next() * 0.36));
  }
  room.add(logs);

  // The skis, crossed behind the slice.
  const ski = own(
    new THREE.ExtrudeGeometry(skiShape(), { depth: 0.01, bevelEnabled: false, curveSegments: 10 }),
  );
  fitUv(ski, SKI.width, SKI.length);
  [-1, 1].forEach((side, i) => {
    const paint = own(
      new THREE.MeshStandardMaterial({
        map: kit.texture(64, 1024, (ctx, w, h) =>
          drawSki(ctx, w, h, rng, side < 0 ? "#a8323a" : "#2c5f94"),
        ),
        roughness: 0.42,
      }),
    );
    const board = kit.mesh(ski, paint);
    board.name = "ski";
    board.position.set(0, centre, WALL_Z + 0.001 + i * 0.0105);
    board.rotation.z = (side * SKI.leanDeg * Math.PI) / 180;
    board.castShadow = true;
    board.receiveShadow = true;
  });

  // The slice of pine: bark round the edge, year rings on its face.
  const sliceRadius = boardRadius + SLICE_MARGIN;
  const sliceGeometry = new THREE.CylinderGeometry(sliceRadius, sliceRadius, SLICE_DEPTH, 96, 1);
  roughen(sliceGeometry, sliceRadius, 0.0055);
  sliceGeometry.rotateX(Math.PI / 2);
  const bark = own(new THREE.MeshLambertMaterial({ color: 0x3c2618 }));
  const face = own(
    new THREE.MeshStandardMaterial({
      map: kit.texture(512, 512, (ctx, w, h) => drawSlice(ctx, w, h, rng)),
      roughness: 0.75,
    }),
  );
  const slice = kit.mesh(sliceGeometry, [bark, face, face]);
  slice.name = "slice";
  slice.position.set(0, centre, SLICE_FRONT - SLICE_DEPTH / 2);
  slice.castShadow = true;
  slice.receiveShadow = true;

  // The window: a mountain in the moonlight, snow falling past it, and snow on the sill.
  const night = kit.glow({
    map: kit.texture(256, 384, (ctx, w, h) => drawMountain(ctx, w, h, rng)),
    color: 0xa9cbea,
  });
  const at = new THREE.Vector3(WINDOW.x, centre + WINDOW.y, WALL_Z + 0.006);
  const pane = kit.mesh(new THREE.PlaneGeometry(WINDOW.width, WINDOW.height), night.material);
  pane.position.copy(at);
  const flakes = [0.55, 0.9].map((scale, i) => {
    const map = kit.texture(256, 256, (ctx, w, h) => drawFlakes(ctx, w, h, rng, 26 - i * 10), {
      repeat: [scale, scale * 1.4],
    });
    const glow = kit.glow({ map, transparent: true, depthWrite: false });
    const sheet = kit.mesh(pane.geometry, glow.material);
    sheet.name = "snow";
    sheet.position.copy(at).setZ(at.z + 0.002 * (i + 1));
    return map;
  });
  const timber = own(
    new THREE.MeshStandardMaterial({
      map: kit.texture(256, 256, (ctx, w, h) => drawGrain(ctx, w, h, rng, [84, 48, 26])),
      roughness: 0.7,
    }),
  );
  const bars: readonly (readonly [x: number, y: number, width: number, height: number])[] = [
    [0, WINDOW.height / 2, WINDOW.width + 0.06, 0.032],
    [0, -WINDOW.height / 2, WINDOW.width + 0.09, 0.036],
    [-WINDOW.width / 2, 0, 0.032, WINDOW.height],
    [WINDOW.width / 2, 0, 0.032, WINDOW.height],
    [0, 0, 0.012, WINDOW.height],
    [0, 0.05, WINDOW.width, 0.012],
  ];
  for (const [x, y, w, h] of bars) {
    const bar = kit.box(w, h, 0.03, timber);
    bar.position.set(at.x + x, at.y + y, WALL_Z + 0.015);
  }
  const snow = own(
    new THREE.MeshStandardMaterial({ color: 0xdfeaf4, roughness: 0.95, emissive: 0x0c1420 }),
  );
  const drift = kit.mesh(new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), snow);
  drift.scale.set(WINDOW.width / 2 + 0.02, 0.034, 0.022);
  drift.position.set(at.x, at.y - WINDOW.height / 2 + 0.014, WALL_Z + 0.028);

  // Firewood by the hearth, low on the left, stacked in rows.
  const cut = own(
    new THREE.MeshLambertMaterial({
      map: kit.texture(128, 128, (ctx, w, h) => drawSlice(ctx, w, h, rng)),
    }),
  );
  const billet = own(new THREE.CylinderGeometry(0.042, 0.042, 0.13, 14));
  billet.rotateX(Math.PI / 2);
  const rows = 5;
  const perRow = 5;
  const firewood = own(new THREE.InstancedMesh(billet, [bark, cut, cut], rows * perRow));
  firewood.name = "firewood";
  firewood.castShadow = true;
  firewood.receiveShadow = true;
  for (let i = 0; i < rows * perRow; i++) {
    const row = Math.floor(i / perRow);
    place.position.set(
      -0.98 + (i % perRow) * 0.086 + (row % 2) * 0.043,
      centre - 0.55 + row * 0.073,
      WALL_Z + 0.07 + rng.next() * 0.025,
    );
    place.rotation.set(0, 0, rng.next() * Math.PI * 2);
    place.scale.setScalar(0.9 + rng.next() * 0.16);
    place.updateMatrix();
    firewood.setMatrixAt(i, place.matrix);
    firewood.setColorAt(i, tone.setScalar(0.75 + rng.next() * 0.35));
  }
  room.add(firewood);

  const moonlight = kit.glow({
    map: kit.texture(128, 128, drawHalo),
    color: 0x1d4468,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const cold = kit.mesh(new THREE.PlaneGeometry(1.1, 1.3), moonlight.material);
  cold.name = "window-glow";
  cold.position.set(at.x, at.y, WALL_Z + 0.05);

  kit.light(new THREE.HemisphereLight(0x6684ac, 0x1c1008, 0.42));
  boardLamp(kit, {
    colour: 0xfff0dc,
    intensity: 11,
    at: [0, centre + 0.8, 0.9],
    target: [0, centre - 0.03, 0],
    angleDeg: 30,
    penumbra: 1,
  });
  // The hearth, out of view at the lower left.
  const hearth = new THREE.PointLight(0xff7a2a, 0.9, 0, 2);
  hearth.position.set(-1.1, 1.05, 0.75);
  const fire = kit.light(hearth);
  const fireFull = fire.full;

  const reach = { value: 0 };
  const ice = own(frostMaterial(reach));
  ice.map = kit.texture(1024, 1024, (ctx, w) => drawFrost(ctx, w, rng, boardRadius), {
    colour: false,
  });
  const rime = kit.mesh(
    new THREE.RingGeometry(boardRadius - FROST_REACH, boardRadius + FROST_SPREAD, 96, 1),
    ice,
  );
  rime.name = "hazard-frost";
  rime.position.set(0, centre, 0.0022);

  return {
    id: "ski-lodge",
    object: room,
    skin: LODGE_SKIN,
    background: 0x05070b,
    environmentIntensity: 0.24,
    crowd: CROWD,
    surfaceZAt(x, y) {
      if (Math.hypot(x, y) < sliceRadius) return SLICE_FRONT;
      return logSurfaceZ(centre + y);
    },
    show({ timeMs, level, reducedMotion, boardTurnDeg }) {
      reach.value = frost(timeMs, reducedMotion);
      // The ice sits on the board, so it turns with it.
      rime.rotation.z = (-boardTurnDeg * Math.PI) / 180;
      const s = (timeMs / 1000) * (reducedMotion ? 0.3 : 1);
      flakes.forEach((map, i) => {
        map.offset.set(s * (0.03 + 0.03 * i), s * (0.11 + 0.08 * i));
      });
      // The fire wavers a little, slowly.
      const waver = Math.sin(s * 2.3) * 0.6 + Math.sin(s * 3.9 + 1) * 0.4;
      fire.full = fireFull * (1 + 0.14 * waver);
      kit.dim(level);
    },
    dispose: () => kit.dispose(),
  };
}

/** The front of the log wall at a height above the floor. */
function logSurfaceZ(y: number): number {
  const up = (y - LOGS_FROM) / (LOG_RADIUS * 2);
  const off = (up - Math.round(up)) * LOG_RADIUS * 2;
  const bulge = Math.sqrt(Math.max(0, LOG_RADIUS ** 2 - off ** 2)) * LOG_FLATTEN;
  return WALL_Z - LOG_RADIUS * LOG_FLATTEN + bulge;
}

/** A ski lying along y: square at the tail, waisted, with a pointed tip. */
function skiShape(): THREE.Shape {
  const half = SKI.width / 2;
  const end = SKI.length / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-half * 0.92, -end);
  shape.lineTo(half * 0.92, -end);
  shape.quadraticCurveTo(half * 0.74, 0, half, end - 0.15);
  shape.quadraticCurveTo(half * 1.02, end - 0.05, 0, end);
  shape.quadraticCurveTo(-half * 1.02, end - 0.05, -half, end - 0.15);
  shape.quadraticCurveTo(-half * 0.74, 0, -half * 0.92, -end);
  return shape;
}

/** Stretches a flat shape's texture once over its width and height, centred on the origin. */
function fitUv(geometry: THREE.BufferGeometry, width: number, height: number): void {
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) / width + 0.5, position.getY(i) / height + 0.5);
  }
}

/** Pushes a cylinder's rim in and out, so a slice of a tree isn't a perfect circle. */
function roughen(geometry: THREE.BufferGeometry, radius: number, by: number): void {
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    if (Math.hypot(x, z) < radius * 0.99) continue;
    const a = Math.atan2(z, x);
    const out =
      1 + (by / radius) * (Math.sin(a * 5 + 1) + 0.7 * Math.sin(a * 11) + Math.sin(a * 2));
    position.setX(i, x * out);
    position.setZ(i, z * out);
  }
}

/**
 * The ice. Its texture holds how early the frost gets to each point (red, bright where it comes
 * first) and how thick it is there (green), so one number grows the ferns inwards.
 */
function frostMaterial(reach: { value: number }): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({
    color: 0xa9d2ee,
    transparent: true,
    depthWrite: false,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.frostReach = reach;
    shader.fragmentShader = `uniform float frostReach;\n${shader.fragmentShader}`.replace(
      "#include <map_fragment>",
      `vec4 frost = texture2D( map, vMapUv );
      float grown = smoothstep( 1.0 - frostReach, 1.12 - frostReach, frost.r );
      diffuseColor.a *= grown * frost.g * ${FROST_OPACITY.toFixed(3)};`,
    );
  };
  material.customProgramCacheKey = () => "oche-frost";
  return material;
}

/**
 * Ice ferns growing in from the board's edge, and a few out over the slice, on a rim of rime. The
 * texture covers the board and `FROST_SPREAD` around it. See `frostMaterial`.
 */
function drawFrost(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: Rng,
  boardRadius: number,
): void {
  const c = size / 2;
  const scale = c / (boardRadius + FROST_SPREAD);
  const edge = boardRadius * scale;
  const reach = FROST_REACH * scale;
  const spread = FROST_SPREAD * scale;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = "lighten";
  // The rim, thick at the board's very edge.
  const rim = ctx.createRadialGradient(c, c, edge - reach, c, c, c);
  const at = reach / (reach + spread);
  rim.addColorStop(0, "rgb(0, 0, 0)");
  rim.addColorStop(at * 0.55, "rgb(120, 26, 0)");
  rim.addColorStop(at, "rgb(255, 200, 0)");
  rim.addColorStop(at + (1 - at) * 0.3, "rgb(255, 90, 0)");
  rim.addColorStop(1, "rgb(0, 0, 0)");
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = "round";
  const ink = (depth: number, thick: number): string =>
    `rgb(${Math.round(255 * (1 - 0.85 * Math.min(1, Math.max(0, depth))))}, ${Math.round(255 * thick)}, 0)`;
  const fern = (
    x: number,
    y: number,
    heading: number,
    length: number,
    width: number,
    branches: boolean,
  ): void => {
    const step = 5;
    let px = x;
    let py = y;
    let turn = heading;
    for (let along = 0; along < length; along += step) {
      turn += rng.gaussian(0, 0.035);
      const nx = px + Math.cos(turn) * step;
      const ny = py + Math.sin(turn) * step;
      const depth = (edge - Math.hypot(nx - c, ny - c)) / reach;
      if (depth > 1 || -depth * reach > spread) return;
      const taper = 1 - along / length;
      ctx.strokeStyle = ink(depth, 0.5 + 0.5 * taper);
      ctx.lineWidth = Math.max(1, width * taper);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(nx, ny);
      ctx.stroke();
      px = nx;
      py = ny;
      if (branches && along % (step * 2) === 0) {
        for (const side of [-1, 1]) {
          fern(px, py, turn + (side * Math.PI) / 3, length * 0.3 * taper + 4, 2, false);
        }
      }
    }
  };
  for (let i = 0; i < 64; i++) {
    const a = ((i + rng.next()) / 64) * Math.PI * 2;
    const length = reach * (0.55 + 0.6 * rng.next());
    const inwards = a + Math.PI + rng.gaussian(0, 0.35);
    const x = c + Math.cos(a) * edge;
    const y = c + Math.sin(a) * edge;
    fern(x, y, inwards, length, 5, true);
    fern(x, y, inwards + Math.PI, spread * (0.4 + 0.6 * rng.next()), 6, true);
  }
  ctx.globalCompositeOperation = "source-over";
}

function drawKnot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  for (let i = 4; i > 0; i--) {
    ctx.fillStyle = `rgba(48, 24, 10, ${0.18 + (4 - i) * 0.14})`;
    ctx.beginPath();
    ctx.ellipse(x, y, (r * i) / 4, (r * 1.6 * i) / 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The end of a cut tree: bark, pale sapwood and year rings. */
function drawSlice(ctx: CanvasRenderingContext2D, width: number, height: number, rng: Rng): void {
  const c = width / 2;
  const wood = ctx.createRadialGradient(c, c, 0, c, c, c);
  wood.addColorStop(0, "#84502c");
  wood.addColorStop(0.6, "#9c6a3c");
  wood.addColorStop(0.93, "#b88a58");
  wood.addColorStop(0.955, "#4a2e1c");
  wood.addColorStop(1, "#33200f");
  ctx.fillStyle = wood;
  ctx.fillRect(0, 0, width, height);
  for (let r = c * 0.06; r < c * 0.93; r += c * (0.022 + rng.next() * 0.028)) {
    ctx.strokeStyle = `rgba(92, 50, 22, ${0.25 + rng.next() * 0.35})`;
    ctx.lineWidth = Math.max(1, (width / 512) * (1 + rng.next() * 2));
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** A painted wooden ski: a varnished base with a colour block at each end and stripes. */
function drawSki(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rng: Rng,
  paint: string,
): void {
  ctx.fillStyle = "#99693a";
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = "rgba(70, 38, 16, 0.2)";
    ctx.fillRect(rng.next() * width, 0, 1 + rng.next() * 2, height);
  }
  ctx.fillStyle = paint;
  ctx.fillRect(0, 0, width, height * 0.17);
  ctx.fillRect(0, height * 0.87, width, height * 0.13);
  ctx.fillStyle = "#cfc2a4";
  for (const y of [0.185, 0.205, 0.825, 0.845]) ctx.fillRect(0, height * y, width, height * 0.009);
  ctx.fillRect(width * 0.46, 0, width * 0.08, height);
}

/** A mountain by moonlight, with firs at its foot. */
function drawMountain(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rng: Rng,
): void {
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#0f2747");
  sky.addColorStop(1, "#4b7ba6");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  const slope = (points: readonly (readonly [number, number])[], fill: string): void => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    points.forEach(([x, y], i) => {
      if (i === 0) ctx.moveTo(x * width, y * height);
      else ctx.lineTo(x * width, y * height);
    });
    ctx.fill();
  };
  slope(
    [
      [0, 1],
      [0, 0.62],
      [0.22, 0.42],
      [0.34, 0.5],
      [0.6, 0.2],
      [0.76, 0.42],
      [0.86, 0.36],
      [1, 0.5],
      [1, 1],
    ],
    "#dbeafb",
  );
  // The mountain's far side, in shade.
  slope(
    [
      [0.6, 0.2],
      [0.76, 0.42],
      [0.86, 0.36],
      [1, 0.5],
      [1, 0.86],
      [0.72, 0.7],
      [0.62, 0.52],
      [0.66, 0.42],
    ],
    "#7fa3c9",
  );
  slope(
    [
      [0, 1],
      [0, 0.8],
      [0.4, 0.74],
      [1, 0.84],
      [1, 1],
    ],
    "#b4cfe8",
  );
  for (let i = 0; i < 16; i++) {
    const x = rng.next() * width;
    const foot = height * (0.84 + rng.next() * 0.14);
    const h = height * (0.1 + rng.next() * 0.08);
    ctx.fillStyle = "#12283a";
    ctx.beginPath();
    ctx.moveTo(x, foot - h);
    ctx.lineTo(x + h * 0.24, foot);
    ctx.lineTo(x - h * 0.24, foot);
    ctx.fill();
  }
}

function drawFlakes(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  rng: Rng,
  count: number,
): void {
  ctx.clearRect(0, 0, width, height);
  for (let i = 0; i < count; i++) {
    const r = 2 + rng.next() * 3.5;
    ctx.fillStyle = `rgba(255, 255, 255, ${0.6 + rng.next() * 0.4})`;
    ctx.beginPath();
    ctx.arc(r + rng.next() * (width - 2 * r), r + rng.next() * (height - 2 * r), r, 0, Math.PI * 2);
    ctx.fill();
  }
}
