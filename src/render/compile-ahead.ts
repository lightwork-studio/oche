import type * as THREE from "three";

/**
 * Has `compile` start on shaders before they are drawn, but only where the driver says it can work on
 * several side by side. A draw waits for its own shaders, one after the other, so there this saves
 * time. A driver that can't, like a software GPU's, now and then stood still for seconds later on.
 */
export function compileAhead(
  renderer: { readonly extensions: Pick<THREE.WebGLRenderer["extensions"], "has"> },
  compile: () => void,
): void {
  if (renderer.extensions.has("KHR_parallel_shader_compile")) compile();
}
