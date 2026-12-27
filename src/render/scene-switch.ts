import type { SceneFactory, SceneView } from "./view";

/** Goes to another scene, as soon as the frame on show is done. */
export type GoTo = (scene: SceneFactory) => void;

/**
 * Several scenes as one: whichever is on has the page to itself, and the others are gone. `first` makes the
 * one it starts with, and every scene gets the way to the next from whoever made it.
 *
 * What a scene can do beyond being drawn (its leg, its HUD, where its board is) is that of the scene on
 * show, and missing while it has none.
 */
export function switchScenes(first: (go: GoTo) => SceneFactory): SceneFactory {
  return (ctx) => {
    let wanted: SceneFactory | null = null;
    let scene: SceneView = first((next) => {
      wanted = next;
    })(ctx);
    /** Changes over between two frames, never in the middle of a press on the page that goes. */
    const settle = (): boolean => {
      if (wanted === null) return false;
      const next = wanted;
      wanted = null;
      scene.dispose();
      scene = next(ctx);
      const { clientWidth, clientHeight } = ctx.root;
      scene.resize(clientWidth, clientHeight);
      return true;
    };
    const own: Partial<SceneView> = {
      paused: () => wanted === null && (scene.paused?.() ?? false),
      render(again) {
        // First the change, then the scene to draw: it is another one afterwards.
        const changed = settle();
        return scene.render(changed || again === true);
      },
    };
    return new Proxy({} as SceneView, {
      get: (_, key: keyof SceneView) => own[key] ?? scene[key],
      has: (_, key) => key in own || key in scene,
    });
  };
}
