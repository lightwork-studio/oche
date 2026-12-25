import * as THREE from "three";
import { createBoardGeometry } from "../../core/board/geometry";
import type { JukeboxTune } from "../../core/content/venue-hazards";
import type { OcheConditions } from "../../core/play/conditions";
import {
  LIGHT_POOL,
  lightCentre,
  MOST_DARK,
  MOST_SMOKE,
  SMOKE_BANK,
  smokeCentre,
  smoothstep,
} from "../../core/play/cover";
import { createRng } from "../../core/rng";
import { MM } from "../board/board-mesh";
import { WALL_Z } from "../venue";
import { bandsOnShow, createIceMesh, type IcedBoard, type IceOnShow, iceBands } from "./ice";
import { createRoomPieces, type PiecesView } from "./room-pieces";

/**
 * What the leg's hazards look like where the board and the room don't show them already: the ice on
 * the rings, the bank of smoke, the dark round the spotlight and the jukebox's glow on the wall.
 * The board's own turn and swing are the board mesh's, the power cut is the room's lights. What stands or
 * hangs in the room, the sign, the microphone, the sea, the clock and the nail, is in `room-pieces.ts`.
 *
 * It follows the leg's clock and conditions alone, so the same moment always draws the same picture,
 * and it draws the smoke and the dark where `cover.ts` says they are. Both hang a little in front
 * of the darts, and are laid out along the player's line of sight, so on screen they cover exactly
 * the points of the board they do in there.
 *
 * With reduced motion the smoke doesn't churn, the light doesn't sweep the room round the board and
 * the jukebox glows without a beat. What is covered, and when, stays the same.
 */
export interface HazardShow {
  /** What the show adds to the scene. */
  readonly object: THREE.Object3D;
  /** Sets up the frame that is about to be drawn. */
  show(view: HazardView): void;
  /**
   * Draws every part once, just as a hazard will, so the GPU has the shaders, the textures and the
   * buffers before one first acts in the middle of a leg. In another room the shaders are others:
   * the stage compiles them for all that is in the scene, on show or not, as it moves there
   * (`Stage.setVenue`), which is why no part may change its material or its attributes later.
   */
  warmUp(draw: () => void): void;
  dispose(): void;
}

export interface HazardView extends PiecesView {
  readonly conditions: Pick<OcheConditions, "smoke" | "dark"> & PiecesView["conditions"];
  /** The ice on the board on show. It slides with the rings as the turn changes. */
  readonly ice: IceOnShow;
  /** The record that is playing, or null while no jukebox does. */
  readonly tune: JukeboxTune | null;
}

export interface HazardShowOptions {
  /** Where the board's centre hangs at rest, and the player's eye, in the world. */
  readonly centre: THREE.Vector3;
  readonly eye: THREE.Vector3;
  /** What turns and swings with the board, in its millimetres (`BoardMesh.face`). The ice goes in. */
  readonly face: THREE.Object3D;
}

/** How far in front of the board's face the smoke and the dark hang, in metres. */
const SMOKE_Z = 0.3;
const DARK_Z = 0.32;
/** Half the size of the dark, in millimetres on the board's plane: past the view's edges. */
const DARK_HALF = { x: 2400, y: 1400 };
/** Where the light stops sweeping with reduced motion: off the board, in millimetres. */
const STILL_FROM_MM = 235;
const STILL_AT_MM = 300;

/**
 * The jukebox's two records: the colour of its lights and how long a beat lasts. The beat is a
 * gentle swell of the glow, about one a second at most, far below the limits in `flicker.ts`.
 */
export const JUKEBOX_LIGHTS: Readonly<
  Record<JukeboxTune["tempo"], { readonly colour: number; readonly beatMs: number }>
> = Object.freeze({
  quick: { colour: 0xff3d8b, beatMs: 950 },
  slow: { colour: 0x3f74ff, beatMs: 2300 },
});
/** How much of its light the glow loses between beats. */
const BEAT_DEPTH = 0.35;
/** Half the size of the glow on the wall, in metres. */
const GLOW_HALF = { x: 0.95, y: 0.6 };

/** How bright the jukebox glows at `timeMs`, from 0 to 1. */
export function jukeboxGlow(tune: JukeboxTune, timeMs: number, reducedMotion: boolean): number {
  const full = Math.min(1, 0.55 + 0.15 * tune.level);
  if (reducedMotion) return full * (1 - BEAT_DEPTH / 2);
  const { beatMs } = JUKEBOX_LIGHTS[tune.tempo];
  const beat = (1 + Math.cos((2 * Math.PI * timeMs) / beatMs)) / 2;
  return full * (1 - BEAT_DEPTH * (1 - beat));
}

const VERTEX = `
varying vec2 vAt;
void main() {
  vAt = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const SMOKE_FRAGMENT = `
uniform vec2 half_;
uniform float core;
uniform float opacity;
uniform float light;
uniform float churn;
uniform sampler2D noise;
varying vec2 vAt;
void main() {
  float away = length( vAt / half_ );
  float thick = 1.0 - smoothstep( core, 1.0, away );
  vec2 at = vAt / 340.0;
  float puff = texture2D( noise, at + vec2( churn * 0.31, -churn * 0.52 ) ).r;
  float wisp = texture2D( noise, at * 2.3 + vec2( -churn * 0.43, -churn * 0.9 ) ).r;
  float body = 0.62 * puff + 0.38 * wisp;
  // The puffs thin the smoke and thicken it by the same, so it covers what cover.ts says on average.
  float alpha = opacity * thick * clamp( 0.82 + 0.36 * body, 0.0, 1.06 );
  vec3 grey = mix( vec3( 0.44, 0.42, 0.40 ), vec3( 0.70, 0.67, 0.63 ), body );
  gl_FragColor = vec4( grey * light, min( alpha, 1.0 ) );
}`;

const DARK_FRAGMENT = `
uniform vec2 pool;
uniform float core;
uniform float edge;
uniform float opacity;
uniform float still;
varying vec2 vAt;
void main() {
  float dark = smoothstep( core, edge, length( vAt - pool ) );
  float room = still * smoothstep( ${STILL_FROM_MM.toFixed(1)}, ${STILL_AT_MM.toFixed(1)}, length( vAt ) );
  gl_FragColor = vec4( 0.0, 0.0, 0.0, opacity * max( dark, room ) );
}`;

const GLOW_FRAGMENT = `
uniform vec2 half_;
uniform vec3 colour;
uniform float strength;
varying vec2 vAt;
void main() {
  float away = length( vAt / half_ );
  float fall = 1.0 - smoothstep( 0.2, 1.0, away );
  gl_FragColor = vec4( colour * fall * strength, 1.0 );
}`;

export function createHazardShow({ centre, eye, face }: HazardShowOptions): HazardShow {
  const object = new THREE.Group();
  object.name = "hazards";

  /** A quad of `half` millimetres each way on the board's plane, drawn at `z` in the line of sight. */
  const veil = (
    name: string,
    half: { x: number; y: number },
    z: number,
    material: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2 * half.x, 2 * half.y), material);
    mesh.name = name;
    mesh.visible = false;
    mesh.frustumCulled = false;
    const share = z / (eye.z - centre.z);
    mesh.scale.setScalar(MM * (1 - share));
    object.add(mesh);
    return {
      mesh,
      /** Puts its middle where the point (x, y) of the board's plane is on screen. */
      at(x: number, y: number): void {
        mesh.position.set(centre.x + x * MM, centre.y + y * MM, centre.z).lerp(eye, share);
      },
    };
  };
  const seeThrough = { transparent: true, depthWrite: false, vertexShader: VERTEX } as const;

  const noise = noiseTexture();
  const smokeUniforms = {
    half_: { value: new THREE.Vector2(SMOKE_BANK.halfWidthMm, SMOKE_BANK.halfHeightMm) },
    core: { value: SMOKE_BANK.core },
    opacity: { value: 0 },
    light: { value: 1 },
    churn: { value: 0 },
    noise: { value: noise },
  };
  const smoke = veil(
    "smoke-bank",
    { x: SMOKE_BANK.halfWidthMm, y: SMOKE_BANK.halfHeightMm },
    SMOKE_Z,
    new THREE.ShaderMaterial({
      ...seeThrough,
      uniforms: smokeUniforms,
      fragmentShader: SMOKE_FRAGMENT,
    }),
  );

  const darkUniforms = {
    pool: { value: new THREE.Vector2() },
    core: { value: LIGHT_POOL.coreMm },
    edge: { value: LIGHT_POOL.edgeMm },
    opacity: { value: 0 },
    still: { value: 0 },
  };
  const dark = veil(
    "spotlight-dark",
    DARK_HALF,
    DARK_Z,
    new THREE.ShaderMaterial({
      ...seeThrough,
      uniforms: darkUniforms,
      fragmentShader: DARK_FRAGMENT,
    }),
  );
  smoke.at(0, 0);
  dark.at(0, 0);

  const glowUniforms = {
    half_: { value: new THREE.Vector2(GLOW_HALF.x, GLOW_HALF.y) },
    colour: { value: new THREE.Color() },
    strength: { value: 0 },
  };
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(2 * GLOW_HALF.x, 2 * GLOW_HALF.y),
    new THREE.ShaderMaterial({
      ...seeThrough,
      uniforms: glowUniforms,
      fragmentShader: GLOW_FRAGMENT,
      blending: THREE.AdditiveBlending,
    }),
  );
  glow.name = "jukebox-glow";
  glow.visible = false;
  glow.frustumCulled = false;
  glow.position.set(centre.x, centre.y, WALL_Z + 0.006);
  object.add(glow);

  // Lit like the board under it, so it dims in a power cut without being told.
  const iced = createIceMesh(iceBands({ geometry: createBoardGeometry(), ice: 0.3 }));
  const ice = new THREE.Mesh(
    iced.geometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      transparent: true,
      roughness: 0.3,
      metalness: 0,
      depthWrite: false,
    }),
  );
  ice.name = "ring-ice";
  ice.visible = false;
  ice.frustumCulled = false;
  ice.receiveShadow = true;
  face.add(ice);
  let laid: IceOnShow | null = null;

  const pieces = createRoomPieces(centre, eye);
  object.add(pieces.object);

  const show = (view: HazardView): void => {
    const { conditions, timeMs, light, reducedMotion, tune } = view;
    pieces.show(view);

    smoke.mesh.visible = conditions.smoke > 0;
    if (smoke.mesh.visible) {
      const at = smokeCentre(timeMs);
      smoke.at(at.x, at.y);
      smokeUniforms.opacity.value = conditions.smoke * MOST_SMOKE;
      smokeUniforms.light.value = light;
      smokeUniforms.churn.value = reducedMotion ? 0 : (timeMs / 9000) % 100;
    }

    dark.mesh.visible = conditions.dark > 0;
    if (dark.mesh.visible) {
      const at = lightCentre(timeMs);
      darkUniforms.pool.value.set(at.x, at.y);
      darkUniforms.opacity.value = conditions.dark * MOST_DARK;
      darkUniforms.still.value = reducedMotion ? 1 : 0;
    }

    glow.visible = tune !== null;
    if (tune !== null) {
      glowUniforms.colour.value.setHex(JUKEBOX_LIGHTS[tune.tempo].colour);
      glowUniforms.strength.value = light * jukeboxGlow(tune, timeMs, reducedMotion);
    }

    ice.visible = view.ice.from.ice > 0 || view.ice.to.ice > 0;
    if (ice.visible && !sameIce(laid, view.ice)) {
      laid = view.ice;
      iced.lay(bandsOnShow(view.ice));
    }
  };

  return {
    object,
    show,
    warmUp(draw) {
      const parts = [smoke.mesh, dark.mesh, glow, ice, ...pieces.parts];
      const before = parts.map((p) => p.visible);
      for (const part of parts) part.visible = true;
      // Also what isn't in view where it is now: a piece gets its place when it is first shown.
      const culled: THREE.Object3D[] = [];
      for (const part of parts) {
        part.traverse((o) => {
          if (o.frustumCulled) culled.push(o);
        });
      }
      for (const o of culled) o.frustumCulled = false;
      draw();
      for (const o of culled) o.frustumCulled = true;
      parts.forEach((part, i) => {
        part.visible = before[i] ?? false;
      });
    },
    dispose() {
      for (const mesh of [smoke.mesh, dark.mesh, glow, ice]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      noise.dispose();
      pieces.dispose();
      face.remove(ice);
      object.clear();
    },
  };
}

function sameIce(a: IceOnShow | null, b: IceOnShow): boolean {
  if (a === null || a.share !== b.share) return false;
  const same = (x: IcedBoard, y: IcedBoard): boolean =>
    x.geometry === y.geometry && x.ice === y.ice;
  return same(a.to, b.to) && same(a.from, b.from);
}

/** Soft noise that tiles: a few layers of smooth random values, the same on every load. */
function noiseTexture(): THREE.DataTexture {
  const size = 64;
  const rng = createRng("hazards:smoke");
  const values = new Float32Array(size * size);
  let share = 0.5;
  for (const cells of [4, 8, 16]) {
    const grid = Array.from({ length: cells * cells }, () => rng.next());
    const at = (x: number, y: number): number => grid[(y % cells) * cells + (x % cells)] ?? 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const [u, v] = [(x * cells) / size, (y * cells) / size];
        const [i, j] = [Math.floor(u), Math.floor(v)];
        const [s, t] = [smoothstep(0, 1, u - i), smoothstep(0, 1, v - j)];
        const top = at(i, j) * (1 - s) + at(i + 1, j) * s;
        const low = at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s;
        values[y * size + x] = (values[y * size + x] ?? 0) + share * (top * (1 - t) + low * t);
      }
    }
    share /= 2;
  }
  const data = new Uint8Array(size * size * 4);
  values.forEach((v, i) => {
    data.fill(Math.round(255 * Math.min(1, v / 0.875)), i * 4, i * 4 + 4);
  });
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
