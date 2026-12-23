import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/** A faint studio reflection, so metal has something to mirror. */
export interface Reflections {
  readonly texture: THREE.Texture;
  /** Has `material` mirror them, for as long as they last. */
  show(material: THREE.MeshStandardMaterial): void;
  /**
   * Draws them anew. They exist only on the graphics card, so a card that was reset has lost them,
   * while Three.js sends it everything the page still has. `texture` is another one from then on.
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
    redraw() {
      target.dispose();
      target = draw();
      for (const material of materials) material.envMap = target.texture;
    },
    dispose() {
      materials.clear();
      target.dispose();
    },
  };
}
