import * as THREE from "three";
import type { TextureCanvas } from "../venue";

/** What a venue builds with. It keeps track of everything, so the venue can dim and free it. */
export interface VenueKit {
  /** The room's group. Everything the kit makes goes in it, or into something in it. */
  readonly room: THREE.Group;
  /** Remembers `thing`, to free it with the venue. */
  own<T extends { dispose(): void }>(thing: T): T;
  /** A texture from a drawing. `colour` is false for bump and mask maps. */
  texture(
    width: number,
    height: number,
    draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
    options?: { readonly colour?: boolean; readonly repeat?: readonly [number, number] },
  ): THREE.CanvasTexture;
  mesh(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[]): THREE.Mesh;
  /** A mesh of a box that casts and takes shadows. */
  box(
    width: number,
    height: number,
    depth: number,
    material: THREE.Material | THREE.Material[],
  ): THREE.Mesh;
  /** Adds a light to the room. `full` is its intensity at full light, and may change per frame. */
  light<L extends THREE.Light>(light: L): RoomLight<L>;
  /**
   * An unlit material that shines by itself: a bulb, a flame, a beam. It dims with the lights,
   * where an ordinary unlit material would stay bright in a power cut.
   */
  glow(parameters: THREE.MeshBasicMaterialParameters): Glow;
  /** Puts every light and glow at `level` (0 to 1) of its full brightness. */
  dim(level: number): void;
  dispose(): void;
}

export interface RoomLight<L extends THREE.Light = THREE.Light> {
  readonly light: L;
  full: number;
}

export interface Glow {
  readonly material: THREE.MeshBasicMaterial;
  /** How bright it is at full light, as a factor on its own colour. */
  gain: number;
}

export function createVenueKit(name: string, createCanvas: TextureCanvas = domCanvas): VenueKit {
  const room = new THREE.Group();
  room.name = name;
  const owned: { dispose(): void }[] = [];
  const lights: RoomLight[] = [];
  const glows: { glow: Glow; colour: THREE.Color }[] = [];

  const own = <T extends { dispose(): void }>(thing: T): T => {
    owned.push(thing);
    return thing;
  };
  const mesh: VenueKit["mesh"] = (geometry, material) => {
    const made = new THREE.Mesh(own(geometry), material);
    room.add(made);
    return made;
  };

  return {
    room,
    own,
    texture(width, height, draw, { colour = true, repeat } = {}) {
      const canvas = createCanvas(width, height);
      // Drawn by the CPU. The Ski Lodge's frost is thousands of strokes blended one by one, which
      // held a real GPU up for 0.9 s the first time it was shown, and takes the CPU 0.03 s.
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("no 2D canvas context for the venue textures");
      draw(ctx, width, height);
      const texture = own(new THREE.CanvasTexture(canvas));
      if (colour) texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      if (repeat !== undefined) {
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(repeat[0], repeat[1]);
      }
      return texture;
    },
    mesh,
    box(width, height, depth, material) {
      const made = mesh(new THREE.BoxGeometry(width, height, depth), material);
      made.castShadow = true;
      made.receiveShadow = true;
      return made;
    },
    light(light) {
      const entry = { light, full: light.intensity };
      lights.push(entry);
      own(light);
      room.add(light);
      if (light instanceof THREE.SpotLight) room.add(light.target);
      return entry;
    },
    glow(parameters) {
      const material = own(new THREE.MeshBasicMaterial(parameters));
      const glow = { material, gain: 1 };
      glows.push({ glow, colour: material.color.clone() });
      return glow;
    },
    dim(level) {
      for (const { light, full } of lights) light.intensity = full * level;
      for (const { glow, colour } of glows) {
        glow.material.color.copy(colour).multiplyScalar(glow.gain * level);
      }
    },
    dispose() {
      for (const thing of owned) thing.dispose();
      owned.length = 0;
      lights.length = 0;
      glows.length = 0;
      room.clear();
    },
  };
}

function domCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * The lamp over the board that every venue has: a shadow-casting spot, high and close enough that
 * the face is evenly lit from edge to edge.
 */
export function boardLamp(
  kit: VenueKit,
  options: {
    readonly colour: number;
    readonly intensity: number;
    readonly at: readonly [number, number, number];
    readonly target: readonly [number, number, number];
    /** Half the cone's angle, in degrees, and how soft its edge is, from 0 to 1. */
    readonly angleDeg: number;
    readonly penumbra: number;
  },
): RoomLight<THREE.SpotLight> {
  const lamp = new THREE.SpotLight(
    options.colour,
    options.intensity,
    0,
    THREE.MathUtils.degToRad(options.angleDeg),
    options.penumbra,
    2,
  );
  lamp.position.set(...options.at);
  lamp.target.position.set(...options.target);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.bias = -0.0002;
  lamp.shadow.normalBias = 0.01;
  lamp.shadow.camera.near = 0.3;
  lamp.shadow.camera.far = 4;
  return kit.light(lamp);
}
