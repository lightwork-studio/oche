import * as THREE from "three";
import { createRng, type Rng } from "../../core/rng";
import { HARBOUR_SKIN } from "../board/skins";
import {
  BOARD_CENTRE_HEIGHT,
  type CrowdArea,
  type Venue,
  type VenueOptions,
  WALL_Z,
} from "../venue";
import { swell } from "./ambience";
import { FRONT_ROW } from "./front-row";
import { boardLamp, createVenueKit } from "./kit";
import { drawBoards, drawHalo } from "./surfaces";

/**
 * The Harbour Bar: a bar on the water, at the second venue. Teal boards worn by the salt, the
 * board hung in an old lifebuoy, two portholes on the moonlit sea and a net along the top. Its
 * silhouette is round where the Back Room's is square.
 *
 * **Signature hazard: the swell.** The bar rides the waves. The lamp over the board and the two
 * lanterns swing, so the light and every shadow slide from side to side, and the horizon tips in the
 * portholes. That is only the room: the board hangs still.
 *
 * In a leg with the Heavy Swell hazard the board does swing, and the lifebuoy with it: the ring, its
 * line and the backing are one piece with the board, so the gap round it never closes. How far is
 * the leg's to say (`RoomMoment.boardShift`), not this room's.
 */

/** The lifebuoy: the gap between the board and the ring, and the ring's thickness. */
const BUOY_GAP = 0.016;
const BUOY_TUBE = 0.048;
/** The board's round backing, in front of the wall. */
const BACKING_DEPTH = 0.012;

/** How far the board's lamp swings to each side, in metres. Its light stays aimed at the board. */
const LAMP_SWING = 0.3;
/** How far the lanterns swing, in radians. */
const LANTERN_SWING = 0.17;
/** How far the horizon tips in the portholes, in radians. */
const HORIZON_ROLL = 0.2;

const AT_REST = Object.freeze({ x: 0, y: 0 });

const PORTHOLES = { x: 0.68, y: -0.3, radius: 0.12 };
const LANTERNS = { x: 0.42, y: 0.19, z: 0.16, cord: 0.6 };

const CROWD: readonly CrowdArea[] = [
  { name: "along the left rail", min: [-1.5, 0, 0.4], max: [-0.62, 1.9, 1.05] },
  { name: "along the right rail", min: [0.62, 0, 0.4], max: [1.5, 1.9, 1.05] },
  ...FRONT_ROW,
];

export function createHarbourBar({ boardRadius, createCanvas }: VenueOptions): Venue {
  const kit = createVenueKit("harbour-bar", createCanvas);
  const { room, own } = kit;
  const rng = createRng("venue:harbour-bar");
  const centre = BOARD_CENTRE_HEIGHT;

  const wall = kit.mesh(
    new THREE.PlaneGeometry(7, 4),
    own(
      new THREE.MeshLambertMaterial({
        map: kit.texture(
          1024,
          1024,
          (ctx, w, h) =>
            drawBoards(ctx, w, h, rng, {
              boards: 9,
              paint: [34, 74, 80],
              under: [112, 108, 92],
              wear: 1,
            }),
          { repeat: [7 / 1.05, 4 / 1.4] },
        ),
      }),
    ),
  );
  wall.name = "wall";
  wall.position.set(0, 2, WALL_Z);
  wall.receiveShadow = true;

  // The lifebuoy round the board, its bands painted along the ring. It swings with the board.
  const float = new THREE.Group();
  float.name = "float";
  room.add(float);
  const tubeAt = boardRadius + BUOY_GAP + BUOY_TUBE;
  const backing = kit.mesh(
    new THREE.CylinderGeometry(tubeAt, tubeAt, BACKING_DEPTH, 64),
    own(new THREE.MeshStandardMaterial({ color: 0x0c1a22, roughness: 0.9 })),
  );
  backing.rotation.x = Math.PI / 2;
  backing.position.set(0, centre, WALL_Z + BACKING_DEPTH / 2);
  backing.receiveShadow = true;
  const buoy = kit.mesh(
    new THREE.TorusGeometry(tubeAt, BUOY_TUBE, 18, 96),
    own(
      new THREE.MeshStandardMaterial({
        map: kit.texture(2048, 64, (ctx, w, h) => drawBuoy(ctx, w, h, rng)),
        roughness: 0.62,
      }),
    ),
  );
  buoy.name = "lifebuoy";
  buoy.position.set(0, centre, WALL_Z + BUOY_TUBE);
  buoy.castShadow = true;
  buoy.receiveShadow = true;
  const rope = own(new THREE.MeshLambertMaterial({ color: 0xb79a68 }));
  const line = kit.mesh(new THREE.TubeGeometry(grabLine(tubeAt + BUOY_TUBE), 160, 0.006, 6), rope);
  line.position.set(0, centre, WALL_Z + BUOY_TUBE * 0.7);
  line.castShadow = true;
  float.add(backing, buoy, line);

  // The portholes: brass rims with bolts, and the night sea behind the glass.
  const brass = own(
    new THREE.MeshStandardMaterial({ color: 0xc08a3a, metalness: 0.75, roughness: 0.36 }),
  );
  const sea = kit.texture(256, 256, (ctx, w, h) => drawSea(ctx, w, h, rng));
  sea.center.set(0.5, 0.5);
  sea.repeat.set(0.8, 0.8);
  const glass = kit.glow({ map: sea, color: 0xb8d4e6 });
  const rim = new THREE.TorusGeometry(PORTHOLES.radius + 0.012, 0.019, 12, 48);
  const pane = new THREE.CircleGeometry(PORTHOLES.radius, 40);
  const bolts = own(
    new THREE.InstancedMesh(own(new THREE.SphereGeometry(0.0055, 8, 6)), brass, 16),
  );
  const place = new THREE.Matrix4();
  [-1, 1].forEach((side, p) => {
    const window = kit.mesh(pane, glass.material);
    window.position.set(side * PORTHOLES.x, centre + PORTHOLES.y, WALL_Z + 0.004);
    const ring = kit.mesh(rim, brass);
    ring.position.set(side * PORTHOLES.x, centre + PORTHOLES.y, WALL_Z + 0.008);
    ring.castShadow = true;
    for (let i = 0; i < 8; i++) {
      const at = ((i + 0.5) * Math.PI) / 4;
      const r = PORTHOLES.radius + 0.014;
      place.makeTranslation(
        side * PORTHOLES.x + r * Math.cos(at),
        centre + PORTHOLES.y + r * Math.sin(at),
        WALL_Z + 0.028,
      );
      bolts.setMatrixAt(p * 8 + i, place);
    }
  });
  room.add(bolts);

  // The net, hung along the top with cork floats on its lower edge.
  const net = kit.mesh(
    new THREE.PlaneGeometry(2.4, 0.5),
    own(
      new THREE.MeshLambertMaterial({
        map: kit.texture(2048, 428, (ctx, w, h) => drawNet(ctx, w, h, rng)),
        alphaTest: 0.35,
        side: THREE.DoubleSide,
      }),
    ),
  );
  net.position.set(0, centre + 0.42, WALL_Z + 0.03);

  // The lanterns, each on a cord from above the view, and their light on the boards behind them.
  const flame = kit.glow({ color: 0xffb95a });
  flame.gain = 1.5;
  const halo = kit.glow({
    map: kit.texture(128, 128, drawHalo),
    color: 0x9a5a22,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lanternBody = lanternGeometry();
  const lanternGlass = new THREE.CylinderGeometry(0.022, 0.026, 0.062, 14);
  const cord = new THREE.CylinderGeometry(0.003, 0.003, LANTERNS.cord, 6);
  const spot = new THREE.PlaneGeometry(0.75, 0.75);
  const lanterns = [-1, 1].map((side) => {
    const pivot = new THREE.Group();
    pivot.name = "hazard-lantern";
    pivot.position.set(side * LANTERNS.x, centre + LANTERNS.y + LANTERNS.cord, LANTERNS.z);
    const string = kit.mesh(cord, rope);
    string.position.y = -LANTERNS.cord / 2 + 0.05;
    const body = kit.mesh(lanternBody, brass);
    const light = kit.mesh(lanternGlass, flame.material);
    body.position.y = -LANTERNS.cord;
    light.position.y = -LANTERNS.cord;
    const glow = kit.mesh(spot, halo.material);
    glow.name = "hazard-lantern-glow";
    glow.position.set(side * LANTERNS.x, centre + LANTERNS.y, WALL_Z + 0.034);
    pivot.add(string, body, light);
    room.add(pivot);
    return { pivot, glow, x: side * LANTERNS.x };
  });

  kit.light(new THREE.HemisphereLight(0x4a7488, 0x081014, 0.42));
  const lamp = boardLamp(kit, {
    colour: 0xffe0b4,
    intensity: 11.5,
    at: [0, centre + 0.75, 0.9],
    target: [0, centre - 0.03, 0],
    angleDeg: 31,
    penumbra: 1,
  });
  const moon = new THREE.PointLight(0x5fa0d0, 0.5, 0, 2);
  moon.position.set(-1.5, 1.5, 1.3);
  kit.light(moon);

  return {
    id: "harbour-bar",
    object: room,
    skin: HARBOUR_SKIN,
    background: 0x04090c,
    environmentIntensity: 0.22,
    crowd: CROWD,
    swingRadius: tubeAt + BUOY_TUBE,
    surfaceZAt(x, y, shift = AT_REST) {
      const r = Math.hypot(x - shift.x, y - shift.y);
      const off = r - tubeAt;
      if (Math.abs(off) < BUOY_TUBE) {
        return WALL_Z + BUOY_TUBE + Math.sqrt(BUOY_TUBE ** 2 - off ** 2);
      }
      return r < tubeAt ? WALL_Z + BACKING_DEPTH : WALL_Z;
    },
    show({ timeMs, level, reducedMotion, boardShift = AT_REST }) {
      float.position.set(boardShift.x, boardShift.y, 0);
      const lean = swell(timeMs, reducedMotion);
      lamp.light.position.x = lean * LAMP_SWING;
      for (const { pivot, glow, x } of lanterns) {
        pivot.rotation.z = lean * LANTERN_SWING;
        glow.position.x = x + Math.sin(lean * LANTERN_SWING) * LANTERNS.cord;
      }
      // The room leans one way, so the horizon seems to tip the other.
      sea.rotation = lean * HORIZON_ROLL;
      sea.offset.y = 0.1 + lean * 0.045;
      kit.dim(level);
    },
    dispose: () => kit.dispose(),
  };
}

/** The line looped round a lifebuoy: tight at four bands, slack between them. */
class GrabLine extends THREE.Curve<THREE.Vector3> {
  constructor(private readonly radius: number) {
    super();
  }
  override getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const turn = t * Math.PI * 2;
    const slack = Math.abs(Math.sin(turn * 2));
    const r = this.radius + 0.002 + 0.016 * slack;
    return target.set(r * Math.cos(turn + Math.PI / 4), r * Math.sin(turn + Math.PI / 4), 0);
  }
}

function grabLine(radius: number): THREE.Curve<THREE.Vector3> {
  return new GrabLine(radius);
}

/** A ship's lantern as one turned shape: the base, a cap with a chimney, and the ring on top. */
function lanternGeometry(): THREE.BufferGeometry {
  const profile: [number, number][] = [
    [0, -0.05],
    [0.034, -0.05],
    [0.036, -0.036],
    [0.028, -0.032],
    // Inside the glass, so the base and the cap are one piece.
    [0.004, -0.031],
    [0.004, 0.031],
    [0.03, 0.032],
    [0.04, 0.038],
    [0.022, 0.058],
    [0.014, 0.062],
    [0.014, 0.074],
    [0, 0.08],
  ];
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    20,
  );
}

/** A lifebuoy's paint along its ring: cream canvas with four orange bands, scuffed. */
function drawBuoy(ctx: CanvasRenderingContext2D, width: number, height: number, rng: Rng): void {
  ctx.fillStyle = "#a89c80";
  ctx.fillRect(0, 0, width, height);
  // The ring starts at the right and runs round, so the bands sit on the diagonals.
  for (let i = 0; i < 4; i++) {
    const middle = ((i + 0.5) * width) / 4;
    ctx.fillStyle = "#8e3522";
    ctx.fillRect(middle - width / 22, 0, width / 11, height);
    ctx.fillStyle = "#bfb394";
    ctx.fillRect(middle - width / 22 - 6, 0, 6, height);
    ctx.fillRect(middle + width / 22, 0, 6, height);
  }
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = rng.next() < 0.6 ? "rgba(60, 44, 30, 0.16)" : "rgba(255, 250, 235, 0.16)";
    ctx.fillRect(rng.next() * width, rng.next() * height, 2 + rng.next() * 9, 1);
  }
}

/** The sea at night: a moon low over the horizon and its light on the water. */
function drawSea(ctx: CanvasRenderingContext2D, width: number, height: number, rng: Rng): void {
  const horizon = height * 0.52;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#081a30");
  sky.addColorStop(1, "#35607e");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, horizon);
  const moonX = width * 0.6;
  const moonY = height * 0.3;
  const shine = ctx.createRadialGradient(moonX, moonY, 0, moonX, moonY, width * 0.3);
  shine.addColorStop(0, "rgba(255, 244, 210, 0.7)");
  shine.addColorStop(1, "rgba(255, 244, 210, 0)");
  ctx.fillStyle = shine;
  ctx.fillRect(0, 0, width, horizon);
  ctx.fillStyle = "#fff3cf";
  ctx.beginPath();
  ctx.arc(moonX, moonY, width * 0.06, 0, Math.PI * 2);
  ctx.fill();
  const water = ctx.createLinearGradient(0, horizon, 0, height);
  water.addColorStop(0, "#1c4257");
  water.addColorStop(1, "#04131d");
  ctx.fillStyle = water;
  ctx.fillRect(0, horizon, width, height - horizon);
  for (let i = 0; i < 110; i++) {
    const down = rng.next();
    const y = horizon + 2 + down * down * (height - horizon);
    const spread = width * (0.04 + 0.2 * down);
    ctx.fillStyle = `rgba(255, 240, 200, ${0.12 + rng.next() * 0.5})`;
    ctx.fillRect(moonX + rng.gaussian(0, spread / 2), y, 4 + rng.next() * 18 * (0.3 + down), 1.5);
  }
}

/** A fishing net in deep swags: a knotted diamond mesh over a scalloped edge with cork floats. */
function drawNet(ctx: CanvasRenderingContext2D, width: number, height: number, rng: Rng): void {
  ctx.clearRect(0, 0, width, height);
  const swags = 4;
  const w = width / swags;
  const edge = (x: number): number => {
    const u = (x / w) % 1;
    return height * (0.32 + 0.5 * Math.sin(Math.PI * u) ** 0.8);
  };
  ctx.strokeStyle = "#a48f66";
  ctx.lineWidth = 3;
  const mesh = 38;
  for (const lean of [-1, 1]) {
    for (let x0 = -height; x0 < width + height; x0 += mesh) {
      ctx.beginPath();
      let drawing = false;
      for (let y = 0; y <= height; y += 6) {
        const x = x0 + lean * y * 0.7;
        const inside = x >= 0 && x <= width && y <= edge(x);
        if (inside && drawing) ctx.lineTo(x, y);
        else if (inside) ctx.moveTo(x, y);
        drawing = inside;
      }
      ctx.stroke();
    }
  }
  ctx.strokeStyle = "#c2a873";
  ctx.lineWidth = 8;
  ctx.beginPath();
  for (let x = 0; x <= width; x += 8) {
    if (x === 0) ctx.moveTo(x, edge(x));
    else ctx.lineTo(x, edge(x));
  }
  ctx.stroke();
  for (let i = 0; i < swags * 5; i++) {
    const x = ((i + 0.5) * w) / 5;
    ctx.fillStyle = rng.next() < 0.25 ? "#c25a2e" : "#b88a54";
    ctx.beginPath();
    ctx.ellipse(x, edge(x), 17, 13, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}
