import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/** A faint studio reflection, so metal has something to mirror. */
export interface Reflections {
  readonly texture: THREE.Texture;
  /** Has `material` mirror them, for as long as they last. */
  show(material: THREE.MeshStandardMaterial): void;
  /**
   * Lets go of them when the graphics card is reset. Once the card is back it no longer knows them, and
   * would warn about freeing what isn't its own.
   */
  lose(): void;
  /**
   * Draws them anew, after `lose`. They exist only on the graphics card, so nothing else brings them
   * back, while Three.js sends the card everything the page still has. `texture` is another one from
   * then on.
   */
  redraw(): void;
  dispose(): void;
}

export function createReflections(renderer: THREE.WebGLRenderer): Reflections {
  const draw = (): THREE.WebGLRenderTarget => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const drawn = pmrem.fromScene(room, 0.04);
    room.dispose();
    pmrem.dispose();
    return drawn;
  };
  let target = draw();
  const materials = new Set<THREE.MeshStandardMaterial>();
  return {
    get texture() {
      return target.texture;
    },
    show(material) {
      materials.add(material);
      material.envMap = target.texture;
    },
    lose() {
      target.dispose();
    },
    redraw() {
      target = draw();
      for (const material of materials) material.envMap = target.texture;
    },
    dispose() {
      materials.clear();
      target.dispose();
    },
  };
}
