import * as THREE from "three";
import { createRng } from "../../core/rng";
import { EYE_HEIGHT } from "../camera";
import { BOARD_CENTRE_HEIGHT, OCHE_DISTANCE, type RoomId } from "../venue";
import {
  CROWD_START,
  type CrowdMood,
  type CrowdPose,
  type Habits,
  type HandAt,
  habitsOf,
  poseOf,
} from "./crowd-motion";
import { createFanfare, FANFARES, type FanfareAt } from "./fanfare";
import {
  FIGURE,
  forearmGeometry,
  type Headwear,
  headGeometry,
  headwearGeometry,
  LEGS,
  legsGeometry,
  pintGeometry,
  torsoGeometry,
  upperArmGeometry,
} from "./figure";
import { CROWDS, type Rim, standAt } from "./seats";

/** What the crowd shows in one frame. */
export interface CrowdMoment {
  readonly mood: CrowdMood;
  /** The fanfares under way: one, or two when a won run follows on its checkout. */
  readonly fanfares: readonly FanfareAt[];
}

export const CROWD_AT_REST: CrowdMoment = Object.freeze({ mood: CROWD_START, fanfares: [] });

export interface CrowdView {
  readonly object: THREE.Object3D;
  /** Puts everybody where they are at `timeMs` of the scene's clock. A pure function of it all. */
  show(
    moment: CrowdMoment,
    at: { readonly timeMs: number; readonly level: number; readonly reducedMotion: boolean },
  ): void;
  dispose(): void;
}

/**
 * A raised hand stays this far from the board's edge, in metres, seen against the board's plane:
 * over the lower edge of what is round the board at times, and never over the board or its numbers.
 */
const HANDS_CLEAR = 0.036;

interface Person {
  readonly habits: Habits;
  readonly stand: readonly [number, number, number];
  readonly size: number;
  readonly facing: number;
  /** How high a hand may go over the shoulders, in metres at life size. */
  readonly reach: number;
  readonly wears: Headwear | "nothing";
  /** Their number among those who wear the same. */
  readonly place: number;
  /** Their number among those with legs, or null without. */
  readonly legs: number | null;
}

/**
 * The crowd at a venue: dark figures against the light, each part of a figure one instanced mesh.
 * They take no light from the room and throw no shadow. Their own shader catches the edge of a
 * figure from the two lights its venue names (`seats.ts`), and dims with the room. `boardRadius` is
 * the board's outer edge in metres, which their hands keep clear of.
 */
export function createCrowdView(id: RoomId, boardRadius: number): CrowdView {
  const { places, wears, clothes, rims, fanfare: style } = CROWDS[id];
  // Its own stream: who the crowd are never depends on the game, nor the game on them.
  const rng = createRng(`crowd:${id}`);
  const root = new THREE.Group();
  root.name = "crowd";

  const uniforms = {
    level: { value: 1 },
    glow: { value: 1 },
    rimColour: { value: rims.map(rimColour) },
    rimFrom: { value: rims.map((r) => new THREE.Vector3(...r.from).normalize()) },
  };
  const material = silhouette(uniforms);
  const parts: THREE.InstancedMesh[] = [];
  const part = (geometry: THREE.BufferGeometry, count: number): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.name = "crowd-part";
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(
      "skin",
      new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3),
    );
    parts.push(mesh);
    root.add(mesh);
    return mesh;
  };

  const worn = new Map<Headwear, number>();
  let standing = 0;
  const people = places.map((p, i): Person => {
    const drawn = wears[rng.int(0, wears.length - 1)] ?? "nothing";
    const on = p.wears ?? drawn;
    const place = on === "nothing" ? 0 : (worn.get(on) ?? 0);
    if (on !== "nothing") worn.set(on, place + 1);
    const stand = standAt(p);
    return {
      habits: habitsOf(rng, i),
      stand,
      size: p.size,
      facing: p.facing ?? 0,
      reach: reachOf(p.x, p.size, stand, boardRadius + HANDS_CLEAR),
      wears: on,
      place,
      legs: p.whole === true ? standing++ : null,
    };
  });
  const torsos = part(torsoGeometry(), people.length);
  const heads = part(headGeometry(), people.length);
  const uppers = part(upperArmGeometry(), people.length * 2);
  const forearms = part(forearmGeometry(), people.length * 2);
  const pints = part(pintGeometry(), people.length);
  const legs = standing === 0 ? null : part(legsGeometry(), standing);
  const hats = new Map([...worn].map(([kind, n]) => [kind, part(headwearGeometry(kind), n)]));

  const cloth = new THREE.Color();
  const skin = new THREE.Color();
  // Beer lets the light through, so it is brighter than anybody holding it.
  const beer = new THREE.Color(0xd08a2a).multiplyScalar(3);
  const foam = new THREE.Color(0xfff1d6).multiplyScalar(2.5);
  const bare = (mesh: THREE.InstancedMesh, index: number, colour: THREE.Color): void => {
    mesh.geometry.getAttribute("skin").setXYZ(index, colour.r, colour.g, colour.b);
  };
  people.forEach((person, i) => {
    const dealt = clothes[rng.int(0, clothes.length - 1)] ?? 0x444444;
    cloth.setHex(places[i]?.clothes ?? dealt);
    cloth.multiplyScalar(0.8 + 0.4 * rng.next());
    // Skin and hair of every shade, all of them dark against the light.
    skin.setHSL(0.06, 0.35, 0.1 + 0.2 * rng.next());
    torsos.setColorAt(i, cloth);
    bare(torsos, i, skin);
    for (const arm of [0, 1]) {
      uppers.setColorAt(i * 2 + arm, cloth);
      forearms.setColorAt(i * 2 + arm, cloth);
      bare(forearms, i * 2 + arm, skin);
    }
    if (person.legs !== null) {
      legs?.setColorAt(person.legs, TROUSERS);
      legs?.setMatrixAt(person.legs, standingAt(person));
    }
    pints.setColorAt(i, beer);
    bare(pints, i, foam);
    heads.setColorAt(i, skin);
    if (person.wears !== "nothing") {
      const hair = HAIR.includes(person.wears);
      if (hair) cloth.setHSL(0.07, 0.3, 0.05 + 0.18 * rng.next() ** 2);
      else cloth.setHex(clothes[rng.int(0, clothes.length - 1)] ?? 0x444444);
      hats.get(person.wears)?.setColorAt(person.place, cloth);
    }
  });

  const air = createFanfare(style, `crowd:${id}`);
  root.add(air.object);

  const pose = createPoser({ torsos, heads, uppers, forearms, pints, hats });
  const view: CrowdView = {
    object: root,
    show({ mood, fanfares }, { timeMs, level, reducedMotion }) {
      people.forEach((person, i) => {
        pose(person, i, poseOf(person.habits, mood, timeMs, reducedMotion));
      });
      for (const mesh of parts) mesh.instanceMatrix.needsUpdate = true;
      uniforms.level.value = level;
      uniforms.glow.value = 1 + Math.max(0, ...fanfares.map(glowOf));
      air.show(reducedMotion ? [] : fanfares, level);
    },
    dispose() {
      for (const mesh of parts) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      material.dispose();
      air.dispose();
      root.clear();
    },
  };
  // They are in their places from the start, for whoever looks at the room before it is shown.
  view.show(CROWD_AT_REST, { timeMs: 0, level: 1, reducedMotion: false });
  return view;
}

const TROUSERS = new THREE.Color(0x2b3038);
/** How far over the floor a sole is, so that it doesn't lie in it. */
const SOLE = 0.012;

/** Where the legs go: under the hips, as long as it takes to reach the floor. They stay there. */
function standingAt({ stand: [x, y, z], size, facing }: Person): THREE.Matrix4 {
  const long = (y - LEGS.hips * size - SOLE) / (LEGS.feet - LEGS.hips);
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, SOLE + LEGS.feet * long, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -facing),
    new THREE.Vector3(size, long, size),
  );
}

const HAIR: readonly Headwear[] = ["long-hair", "bun", "curls"];

function rimColour({ colour, strength }: Rim): THREE.Color {
  return new THREE.Color(colour).multiplyScalar(strength);
}

/** How much the light on the crowd swells: up in half a second, and slowly down, never a flash. */
export function glowOf({ kind, ageMs }: FanfareAt): number {
  const { ms, light } = FANFARES[kind];
  const up = Math.min(1, ageMs / 500);
  const down = Math.min(1, Math.max(0, (ms - ageMs) / (ms * 0.6)));
  return light * up * up * (3 - 2 * up) * down * down * (3 - 2 * down);
}

/** How high somebody at `x` may raise a hand before it is seen within `clear` of the board's centre. */
function reachOf(
  x: number,
  size: number,
  [, shoulders, z]: Person["stand"],
  clear: number,
): number {
  const near = (OCHE_DISTANCE - z) / OCHE_DISTANCE;
  // The closest their hands come to the board's middle line.
  const inner = Math.max(0, Math.abs(x) - (0.45 * size) / near);
  if (inner >= clear) return Number.POSITIVE_INFINITY;
  const seen = -Math.sqrt(clear ** 2 - inner ** 2);
  const top = EYE_HEIGHT + (BOARD_CENTRE_HEIGHT + seen - EYE_HEIGHT) * near;
  return (top - shoulders) / size;
}

interface Parts {
  readonly torsos: THREE.InstancedMesh;
  readonly heads: THREE.InstancedMesh;
  readonly uppers: THREE.InstancedMesh;
  readonly forearms: THREE.InstancedMesh;
  readonly pints: THREE.InstancedMesh;
  readonly hats: ReadonlyMap<Headwear, THREE.InstancedMesh>;
}

/** What a hand has over it that also has to stay clear of the board: the fist, or a glass. */
const OVER_HAND = { fist: 0.07, glass: 0.2 };
/** How far over the wrist the glass stands: on the fist, so both can be seen. */
const GLASS_FOOT = 0.03;
/** How far in front of the shoulder a hand passes it, and from how near on it makes way for it. */
const ROUND_SHOULDER = { forward: 0.2, within: 0.33 } as const;
const DOWN = new THREE.Vector3(0, -1, 0);
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * How far forward of the shoulder a hand has to be that is `out` to its side of it and `up` over
 * it, in metres at life size. Between hanging and raised, a hand's straight way leads through the
 * shoulder, where an arm folds up and its elbow has nowhere to point. So it goes round the front.
 */
function clearOfShoulder(out: number, up: number): number {
  const near = Math.max(0, 1 - (out ** 2 + up ** 2) / ROUND_SHOULDER.within ** 2);
  return ROUND_SHOULDER.forward * near ** 2;
}

/** Writes one figure's pose into the instanced parts. */
function createPoser({ torsos, heads, uppers, forearms, pints, hats }: Parts) {
  const body = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  const out = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const angles = new THREE.Euler();
  const scale = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const shoulder = new THREE.Vector3();
  const hand = new THREE.Vector3();
  const elbow = new THREE.Vector3();
  const along = new THREE.Vector3();
  const aside = new THREE.Vector3();

  const limb = (mesh: THREE.InstancedMesh, index: number, a: THREE.Vector3, b: THREE.Vector3) => {
    turn.setFromUnitVectors(DOWN, along.subVectors(b, a).normalize());
    mesh.setMatrixAt(index, out.multiplyMatrices(body, local.compose(a, turn, one)));
  };

  /** Bends an arm from `shoulder` to `hand`, with the elbow out and as high as `lift` says. */
  const arm = (index: number, side: number, lift: number): void => {
    const { upperArm, forearm } = FIGURE;
    along.subVectors(hand, shoulder);
    const most = (upperArm + forearm) * 0.985;
    const distance = Math.min(most, Math.max(0.12, along.length()));
    along.normalize();
    hand.copy(shoulder).addScaledVector(along, distance);
    const to = (upperArm ** 2 - forearm ** 2 + distance ** 2) / (2 * distance);
    const bend = Math.sqrt(Math.max(0, upperArm ** 2 - to ** 2));
    aside.set(side, lift, 0.15);
    aside.addScaledVector(along, -aside.dot(along)).normalize();
    elbow.copy(shoulder).addScaledVector(along, to).addScaledVector(aside, bend);
    limb(uppers, index, shoulder, elbow);
    limb(forearms, index, elbow, hand);
  };

  return (
    { stand, size, facing, reach, habits, wears, place }: Person,
    i: number,
    p: CrowdPose,
  ) => {
    // Whoever jumps in front of the board jumps no higher than there is room for.
    const hop = Math.min(p.hop, Math.max(0, reach - FIGURE.crown - 0.11));
    position.set(stand[0], stand[1] + hop * size, stand[2]);
    turn.setFromEuler(angles.set(-p.lean, -facing, -p.tilt, "YXZ"));
    body.compose(position, turn, scale.setScalar(size));
    torsos.setMatrixAt(i, body);

    position.set(0, FIGURE.neck, 0);
    turn.setFromEuler(angles.set(-p.nod - p.lean * -0.6, -p.turn, 0, "YXZ"));
    out.multiplyMatrices(body, local.compose(position, turn, one));
    heads.setMatrixAt(i, out);
    if (wears !== "nothing") hats.get(wears)?.setMatrixAt(place, out);

    for (const side of [-1, 1] as const) {
      const at: HandAt = side < 0 ? p.left : p.right;
      const glass = habits.drinks && habits.hand === side;
      const top = reach - hop - (glass ? OVER_HAND.glass : OVER_HAND.fist);
      const { x, y } = FIGURE.shoulder;
      shoulder.set(side * x, y, 0);
      const up = Math.min(y + at.up, top);
      hand.set(side * (x + at.out), up, -Math.max(at.forward, clearOfShoulder(at.out, up - y)));
      arm(i * 2 + (side < 0 ? 0 : 1), side, at.elbow);
      if (glass) {
        // Upright in the hand, whatever the arm does.
        position.copy(hand).setY(hand.y + GLASS_FOOT);
        turn.setFromEuler(angles.set(0, 0, 0));
        pints.setMatrixAt(i, out.multiplyMatrices(body, local.compose(position, turn, one)));
      }
    }
    if (!habits.drinks) pints.setMatrixAt(i, NOWHERE);
  };
}

/**
 * The figures' material: near black, with the two lights caught along their edges. Where a light only
 * grazes the outline, what it reaches is narrower than a pixel and would be a dotted line, so there it is
 * dimmed: such a line fades out before it breaks up.
 */
function silhouette(uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "oche-crowd",
    uniforms,
    vertexShader: `
      attribute float bare;
      attribute vec3 skin;
      varying vec3 tint;
      varying vec3 facing;
      varying vec3 sight;
      void main() {
        tint = mix( instanceColor, skin, bare );
        mat4 placed = modelViewMatrix * instanceMatrix;
        facing = mat3( placed ) * normal;
        vec4 at = placed * vec4( position, 1.0 );
        sight = - at.xyz;
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `
      uniform float level;
      uniform float glow;
      uniform vec3 rimColour[ 2 ];
      uniform vec3 rimFrom[ 2 ];
      varying vec3 tint;
      varying vec3 facing;
      varying vec3 sight;
      void main() {
        vec3 n = normalize( facing );
        float edge = 1.0 - max( dot( n, normalize( sight ) ), 0.0 );
        vec3 light = tint * ( 0.05 + 0.06 * max( n.y, 0.0 ) );
        for ( int i = 0; i < 2; i ++ ) {
          float lit = max( dot( n, rimFrom[ i ] ), 0.0 );
          lit *= mix( 1.0, smoothstep( 0.15, 0.65, lit ), pow( edge, 6.0 ) );
          light += rimColour[ i ] * glow * lit * ( 0.55 * pow( edge, 3.0 ) + 0.3 * tint * edge );
        }
        gl_FragColor = vec4( light * level, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
