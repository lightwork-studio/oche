import { expect, test } from "vitest";
import { type GoTo, switchScenes } from "./scene-switch";
import type { SceneContext, SceneFactory, SceneView } from "./view";

/** A scene that only tells what is done with it. */
function told(name: string, log: string[]): SceneFactory {
  let gone = false;
  const say = (what: string): void => {
    log.push(gone ? `${name} ${what}, though it is gone` : `${name} ${what}`);
  };
  const view: Pick<SceneView, "render" | "resize" | "dispose"> = {
    render(again) {
      say(again === true ? "is drawn anew" : "is drawn");
      return true;
    },
    resize: () => say("takes its size"),
    dispose() {
      say("goes");
      gone = true;
    },
  };
  return () => view as SceneView;
}

test("the next scene comes with the next frame, which draws it and no longer the one before", () => {
  const log: string[] = [];
  let go: GoTo = () => {};
  const ctx = { root: { clientWidth: 1280, clientHeight: 720 } } as SceneContext;
  const scene = switchScenes((to) => {
    go = to;
    return told("the office", log);
  })(ctx);
  scene.render();
  go(told("the board", log));
  expect(log).toEqual(["the office is drawn"]);
  scene.render();
  scene.render();
  expect(log).toEqual([
    "the office is drawn",
    "the office goes",
    "the board takes its size",
    "the board is drawn anew",
    "the board is drawn",
  ]);
});
