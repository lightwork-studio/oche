import * as THREE from "three";
import type { BoardPose } from "../../core/play/board-motion";
import type { OcheConditions } from "../../core/play/conditions";
import { BOOM_MIC, boomMic, PUB_SIGN, pubSign } from "../../core/play/obstacles";
import { cuckooDoor, cuckooOut } from "../../core/play/startle";
import { waterLine } from "../../core/play/tide";
import { MM } from "../board/board-mesh";
import { verticalFovDeg } from "../camera";
import { WALL_Z } from "../venue";

/**
 * The hazards that are things in the room: the pub sign, the microphone, the sea, the cuckoo clock and the
 * nail the board hangs on. The sign, the microphone and the water are in front of the board, along the
 * player's line of sight, so on screen they are over exactly the points play has them over
 * (`obstacles.ts`, `tide.ts`). With reduced motion the water has no waves, the clock's pendulum hangs still
 * and the sign doesn't lean; where they are, and when, stays the same.
 */
export interface RoomPieces {
  readonly object: THREE.Object3D;
  show(view: PiecesView): void;
  /** Every part, for the warm-up. */
  readonly parts: readonly THREE.Object3D[];
  dispose(): void;
}

export interface PiecesView {
  readonly conditions: Pick<OcheConditions, "sign" | "mic" | "tide" | "cuckoo">;
  readonly timeMs: number;
  /** The room's light, from 0 to 1. */
  readonly light: number;
  readonly reducedMotion: boolean;
  /** Where the board hangs, while it hangs on one nail, or null. */
  readonly nail: BoardPose | null;
  /** The shape of the window, width / height. */
  readonly aspect: number;
}

/** How far in front of the board's face the sign and the microphone hang, in metres. Darts drop from there. */
export const OBSTACLE_Z = 0.2;
const WATER_Z = 0.27;
/** Half the size of the water, in millimetres on the board's plane: past the view's edges. */
const WATER_HALF = { x: 2400, y: 700 };
/** How high the waves on it are, in millimetres. */
const WAVE_MM = 5;

/** Where the cuckoo clock hangs: from the board's centre in millimetres, its size, and its back in the room. */
export interface ClockPlace {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly z: number;
}

/** Half the clock's width over its roof, in millimetres at its full size. */
const CLOCK_HALF = 87;

/**
 * Where the clock is in view in a window of `aspect`, with a view `half` millimetres wide to either side
 * of the board's centre. In a wide window that is right of the board. In any other the HUD's columns come up
 * to the board there, or the view ends, so a smaller clock hangs on the left, in front of what is round the
 * board, which it can reach over. In a tall window that is beside the board, close enough in for the
 * narrowest: its little door is between the player's gold and what a new hazard does. In a squarer one the
 * finish to go for pushes the gold down there, so it hangs under the board, just right of both.
 */
export function clockPlace(half: number): ClockPlace {
  if (half >= 850) return { x: 372, y: 96, size: 1, z: WALL_Z };
  const size = 0.68;
  if (half < 472) return { x: -Math.min(372, half - 12 - size * CLOCK_HALF), y: -146, size, z: 0 };
  // The column on the left is as wide as the window allows up to 532, and then stays so.
  return { x: -0.265 * Math.min(half, 532), y: -310, size, z: 0 };
}

/** Half the width of the view on the board's plane, in millimetres, `distance` metres from the eye. */
export function viewHalf(aspect: number, distance: number): number {
  return (Math.tan((verticalFovDeg(aspect, distance) * Math.PI) / 360) * distance * aspect) / MM;
}

/** The microphone's arm: its length in millimetres, and how far it leans to the right. */
const ARM_MM = 1400;
const ARM_LEAN = Math.PI / 6.2;
/** How far over the board's edge the nail is, in millimetres, and how far it stands out of the wall. */
const NAIL_UP = 62;
const NAIL_OUT = 84;
/** How far in front of the board's face the cords are tied to it. */
const TIED_AT = 6;

/** The point on the sight line from `eye` to (x, y) of the board's plane, `z` metres in front of it. */
export function inSight(
  centre: THREE.Vector3,
  eye: THREE.Vector3,
  at: { readonly x: number; readonly y: number },
  z: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  return out
    .set(centre.x + at.x * MM, centre.y + at.y * MM, centre.z)
    .lerp(eye, z / (eye.z - centre.z));
}

/** How long a dart that met something is seen to fall, in milliseconds. */
export const DROP_MS = 520;

/** Lets a posed dart fall that met something `sinceMs` ago: it tips over and is gone below the view. */
export function dropDart(dart: THREE.Object3D, sinceMs: number): void {
  const t = Math.max(0, sinceMs) / 1000;
  dart.visible = sinceMs <= DROP_MS;
  dart.position.y -= 0.3 * t + 4.9 * t * t;
  dart.position.z += 0.35 * t;
  dart.rotateX(-5 * t);
}

const WATER_VERTEX = `
varying vec2 vAt;
void main() {
  vAt = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

// The surface is `top` millimetres over the middle of the quad: over it nothing, on it a line of foam.
const WATER_FRAGMENT = `
uniform float top;
uniform float phase;
uniform float wave;
uniform float light;
varying vec2 vAt;
void main() {
  float line = top + wave * ( 0.6 * sin( vAt.x / 46.0 + phase ) + 0.4 * sin( vAt.x / 19.0 - 1.7 * phase ) );
  float deep = line - vAt.y;
  if ( deep < 0.0 ) discard;
  float foam = 1.0 - smoothstep( 1.5, 7.0, deep );
  float glint = smoothstep( 0.93, 1.0, sin( vAt.x / 31.0 + deep / 9.0 + phase ) * sin( vAt.x / 53.0 - deep / 14.0 ) );
  vec3 shallow = vec3( 0.16, 0.47, 0.50 );
  vec3 dark = vec3( 0.02, 0.13, 0.20 );
  vec3 colour = mix( shallow, dark, smoothstep( 0.0, 320.0, deep ) ) + 0.10 * glint;
  colour = mix( colour, vec3( 0.86, 0.95, 0.94 ), foam );
  gl_FragColor = vec4( colour * light, mix( mix( 0.46, 0.66, smoothstep( 0.0, 320.0, deep ) ), 0.9, foam ) );
}`;

export function createRoomPieces(centre: THREE.Vector3, eye: THREE.Vector3): RoomPieces {
  const object = new THREE.Group();
  object.name = "room-pieces";
  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const paint = (color: number, more: THREE.MeshStandardMaterialParameters = {}) => {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...more });
    materials.push(material);
    return material;
  };
  const add = (
    to: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
  ): THREE.Mesh => {
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    to.add(mesh);
    return mesh;
  };
  const group = (name: string): THREE.Group => {
    const made = new THREE.Group();
    made.name = name;
    made.visible = false;
    object.add(made);
    return made;
  };
  /** How large a millimetre of the board's plane is at OBSTACLE_Z on the same sight line, in metres. */
  const near = MM * (1 - OBSTACLE_Z / (eye.z - centre.z));

  // The sign, one unit each way from its middle: `show` scales it to its size.
  const sign = group("pub-sign");
  const gold = paint(0xc99a3f, { metalness: 0.35, roughness: 0.45 });
  const panel = new THREE.Group();
  sign.add(panel);
  add(panel, new THREE.BoxGeometry(2, 2, 14), gold, 0, 0, -8);
  add(panel, new THREE.BoxGeometry(1.84, 1.84, 2), paint(0x17392f), 0, 0, 0);
  // Its picture: a pint of stout, in the middle of the panel and never stretched with it.
  const pint = new THREE.Group();
  sign.add(pint);
  add(pint, new THREE.CylinderGeometry(19, 14, 44, 20), paint(0x2a130b), 0, -6, 2).scale.z = 0.3;
  add(pint, new THREE.CylinderGeometry(20, 19.2, 13, 20), paint(0xf3e4c2), 0, 22, 2).scale.z = 0.3;
  const handle = new THREE.TorusGeometry(9, 2.6, 8, 18);
  add(pint, handle, gold, 21, -4, 2);
  const chain = paint(0x3b3836, { metalness: 0.6, roughness: 0.4 });
  const chains = [-1, 1].map((side) => {
    const link = add(sign, new THREE.CylinderGeometry(2.2, 2.2, 1, 6), chain, 0, 0, -8);
    link.userData.side = side;
    return link;
  });

  const mic = group("boom-mic");
  const fur = new THREE.CapsuleGeometry(
    BOOM_MIC.half.x,
    2 * (BOOM_MIC.half.y - BOOM_MIC.half.x),
    18,
    40,
  );
  ruffle(fur, 0.9);
  add(mic, fur, paint(0x4a4d55, { roughness: 1 }));
  const band = add(mic, new THREE.TorusGeometry(BOOM_MIC.half.x - 1, 2.6, 8, 40), gold, 0, 17);
  band.rotation.x = Math.PI / 2;
  const black = paint(0x17181a, { roughness: 0.5 });
  add(mic, new THREE.CylinderGeometry(9, 9, 46, 14), black, 0, BOOM_MIC.half.y + 14);
  // The arm runs up and off to the side, out of the picture.
  const arm = add(mic, new THREE.CylinderGeometry(6, 6, ARM_MM, 10), black);
  arm.rotation.z = -ARM_LEAN;
  const reach = ARM_MM / 2 - 8;
  const joint = BOOM_MIC.half.y + 34;
  arm.position.set(reach * Math.sin(ARM_LEAN), joint + reach * Math.cos(ARM_LEAN), 0);
  const lamp = paint(0xff2a1f, { emissive: 0xff2a1f, emissiveIntensity: 1.4 });
  add(mic, new THREE.SphereGeometry(5, 12, 8), lamp, 0, BOOM_MIC.half.y + 18, 10);

  const water = group("high-tide");
  const waterUniforms = {
    top: { value: 0 },
    phase: { value: 0 },
    wave: { value: 0 },
    light: { value: 1 },
  };
  const sea = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: waterUniforms,
    vertexShader: WATER_VERTEX,
    fragmentShader: WATER_FRAGMENT,
  });
  materials.push(sea);
  const sheet = add(water, new THREE.PlaneGeometry(2 * WATER_HALF.x, 2 * WATER_HALF.y), sea);
  sheet.frustumCulled = false;
  water.scale.setScalar(MM * (1 - WATER_Z / (eye.z - centre.z)));
  // The quad's middle is half its height under the bull, so its top edge is past the highest tide.
  const sheetAt = { x: 0, y: -WATER_HALF.y + 120 };
  inSight(centre, eye, sheetAt, WATER_Z, water.position);

  const clock = group("cuckoo-clock");
  const oak = paint(0x6b4022);
  const dark = paint(0x33200f);
  const cream = paint(0xf0e3c4);
  add(clock, new THREE.BoxGeometry(128, 140, 60), oak, 0, 0, 30);
  for (const side of [-1, 1]) {
    const slope = add(clock, new THREE.BoxGeometry(112, 12, 84), dark, side * 41, 94, 34);
    slope.rotation.z = side * -0.72;
    add(
      clock,
      new THREE.ConeGeometry(9, 30, 10),
      dark,
      side * 30,
      -168 + side * 16,
      30,
    ).rotation.x = Math.PI;
    add(clock, new THREE.CylinderGeometry(1, 1, 96 - side * 16, 5), gold, side * 30, -112, 30);
  }
  const gable = new THREE.CylinderGeometry(74, 74, 58, 3);
  add(clock, gable, oak, 0, 76, 30).rotation.set(Math.PI / 2, 0, Math.PI);
  add(clock, new THREE.CylinderGeometry(42, 42, 5, 32), cream, 0, -22, 61).rotation.x = Math.PI / 2;
  add(clock, new THREE.BoxGeometry(5, 28, 3), dark, 0, -10, 65);
  add(clock, new THREE.BoxGeometry(5, 20, 3), dark, 8, -26, 65).rotation.z = 1.1;
  // The dark behind the door, the door on its left edge, and the bird on its rod.
  add(clock, new THREE.BoxGeometry(46, 50, 2), black, 0, 52, 61);
  const hinge = new THREE.Group();
  hinge.position.set(-23, 52, 63);
  clock.add(hinge);
  add(hinge, new THREE.BoxGeometry(46, 50, 4), cream, 23);
  const bird = new THREE.Group();
  bird.position.set(0, 48, 0);
  clock.add(bird);
  const blue = paint(0x2f7fb8);
  add(bird, new THREE.SphereGeometry(17, 20, 14), blue).scale.set(1, 1.05, 1.3);
  add(bird, new THREE.SphereGeometry(12, 18, 12), blue, 0, 17, 13);
  add(bird, new THREE.SphereGeometry(11, 16, 10), cream, 0, -3, 13);
  add(bird, new THREE.ConeGeometry(5, 18, 10), paint(0xf2a41f), 0, 15, 32).rotation.x = Math.PI / 2;
  for (const side of [-1, 1])
    add(bird, new THREE.SphereGeometry(2.4, 8, 6), black, side * 6, 21, 23);
  add(bird, new THREE.CylinderGeometry(4, 4, 130, 8), gold, 0, -4, -70).rotation.x = Math.PI / 2;
  const pendulum = new THREE.Group();
  pendulum.position.set(0, -62, 24);
  clock.add(pendulum);
  add(pendulum, new THREE.CylinderGeometry(1.6, 1.6, 74, 6), gold, 0, -37);
  add(pendulum, new THREE.CylinderGeometry(14, 14, 4, 20), gold, 0, -78).rotation.x = Math.PI / 2;

  const nail = group("one-nail");
  nail.position.copy(centre);
  nail.scale.setScalar(MM);
  const steel = paint(0x9aa0a6, { metalness: 0.8, roughness: 0.35 });
  const cord = paint(0xb99b6b, { roughness: 1 });
  const [tied, knot, along] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const shaft = add(nail, new THREE.CylinderGeometry(5, 5, 2 * NAIL_OUT, 10), steel);
  const head = add(nail, new THREE.CylinderGeometry(12, 12, 6, 16), steel);
  shaft.rotation.x = Math.PI / 2;
  head.rotation.x = Math.PI / 2;
  const cords = [-1, 1].map((side) => {
    const line = add(nail, new THREE.CylinderGeometry(3, 3, 1, 6), cord);
    line.userData.side = side;
    return line;
  });

  /** Lays a rod of unit length from `a` to `b`, in its parent's units. */
  const lay = (rod: THREE.Mesh, a: { x: number; y: number }, b: { x: number; y: number }): void => {
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    rod.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, rod.position.z);
    rod.scale.y = Math.hypot(dx, dy);
    rod.rotation.z = Math.atan2(-dx, dy);
  };

  const parts = [sign, mic, water, clock, nail];
  return {
    object,
    parts,
    show({ conditions, timeMs, light, reducedMotion, nail: hung, aspect }) {
      const sweep = pubSign(conditions.sign, timeMs);
      sign.visible = sweep !== null;
      if (sweep !== null) {
        inSight(centre, eye, sweep.centre, OBSTACLE_Z, sign.position);
        sign.scale.setScalar(near);
        const { half } = sweep;
        panel.scale.set(half.x, half.y, 1);
        pint.scale.setScalar(half.y / 62);
        // The chains meet far over the board, so they lean as it swings.
        const lean = reducedMotion ? 0 : -sweep.centre.x / PUB_SIGN.reachMm;
        for (const link of chains) {
          const x = (link.userData.side as number) * half.x * 0.8;
          lay(link, { x, y: half.y }, { x: x + lean * 210, y: half.y + 900 });
        }
      }

      const dip = boomMic(conditions.mic, timeMs);
      mic.visible = dip !== null;
      if (dip !== null) {
        inSight(centre, eye, dip.centre, OBSTACLE_Z, mic.position);
        mic.scale.setScalar(near);
      }

      water.visible = conditions.tide > 0;
      if (water.visible) {
        waterUniforms.top.value = waterLine(conditions.tide, timeMs) - sheetAt.y;
        waterUniforms.phase.value = reducedMotion ? 0 : (timeMs / 900) % (20 * Math.PI);
        waterUniforms.wave.value = reducedMotion ? 0 : WAVE_MM;
        waterUniforms.light.value = light;
      }

      clock.visible = conditions.cuckoo > 0;
      if (clock.visible) {
        const { x, y, size, z } = clockPlace(viewHalf(aspect, eye.distanceTo(centre)));
        clock.position.set(centre.x + x * MM, centre.y + y * MM, z);
        clock.scale.setScalar(size * MM);
        const out = cuckooOut(conditions.cuckoo, timeMs);
        hinge.rotation.y = -2 * cuckooDoor(conditions.cuckoo, timeMs);
        bird.visible = cuckooDoor(conditions.cuckoo, timeMs) > 0.2;
        bird.position.z = 26 + 150 * out;
        const nod = reducedMotion ? 0 : out * Math.abs(Math.sin(timeMs / 110));
        bird.rotation.x = 0.35 * nod;
        pendulum.rotation.z = reducedMotion ? 0 : 0.28 * Math.sin((2 * Math.PI * timeMs) / 1600);
      }

      nail.visible = hung !== null;
      if (hung !== null) {
        shaft.position.set(0, BODY_MM + NAIL_UP, 0);
        head.position.set(0, BODY_MM + NAIL_UP, NAIL_OUT);
        const turn = (hung.turnDeg * Math.PI) / 180;
        for (const line of cords) {
          const angle = turn + (line.userData.side as number) * 0.62;
          tied.set(
            hung.shift.x + (BODY_MM - 6) * Math.sin(angle),
            hung.shift.y + (BODY_MM - 6) * Math.cos(angle),
            TIED_AT,
          );
          // From the board's edge up over whatever hangs round it, to the nail's head.
          along.copy(tied).sub(knot.set(0, BODY_MM + NAIL_UP, NAIL_OUT - 6));
          line.position.copy(tied).add(knot).multiplyScalar(0.5);
          line.scale.y = along.length();
          line.quaternion.setFromUnitVectors(UP, along.normalize());
        }
      }
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      object.clear();
    },
  };
}

const UP = new THREE.Vector3(0, 1, 0);

/** The radius of the board's body, in millimetres: `boardBody` of a regulation board. */
const BODY_MM = 226;

/** Gives a smooth shape the uneven surface of long fur, the same on every load. */
function ruffle(geometry: THREE.BufferGeometry, depth: number): void {
  const at = geometry.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) {
    v.fromBufferAttribute(at, i);
    const rough = Math.sin(v.x * 1.9 + v.y * 0.7) * Math.sin(v.y * 1.3 - v.z * 1.1);
    v.multiplyScalar(1 + (depth * rough) / 60);
    at.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
}
