import type { SceneFactory, SceneView } from "../../render/view";

/**
 * The title and the career as one scene: whichever the player is in has the page to itself, and the other
 * is gone. `title` gets the way to the career, and `career` the way back.
 */
export function createCareerShell(
  title: (onCareer: () => void) => SceneFactory,
  career: (onQuit: () => void) => SceneFactory,
): SceneFactory {
  return (ctx) => {
    let wanted: SceneFactory | null = null;
    const toTitle = (): SceneFactory => title(() => (wanted = toCareer()));
    const toCareer = (): SceneFactory => career(() => (wanted = toTitle()));
    let scene: SceneView = toTitle()(ctx);
    /** Changes over between two frames, never in the middle of a press on the page that goes. */
    const settle = (): void => {
      if (wanted === null) return;
      const next = wanted;
      wanted = null;
      scene.dispose();
      scene = next(ctx);
      const { clientWidth, clientHeight } = ctx.root;
      scene.resize(clientWidth, clientHeight);
    };
    return {
      ...(scene.ready === undefined ? {} : { ready: scene.ready }),
      update: (dtMs) => scene.update(dtMs),
      paused: () => wanted === null && (scene.paused?.() ?? false),
      render(again) {
        const changed = wanted !== null;
        settle();
        return scene.render(again === true || changed);
      },
      resize: (width, height) => scene.resize(width, height),
      controls: () => {
        const view = scene.controls?.();
        if (view === undefined) throw new Error("the scene has no controls");
        return view;
      },
      dispose: () => scene.dispose(),
    };
  };
}
