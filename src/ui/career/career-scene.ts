import { createControls } from "../../platform/controls";
import { FIXED_STEP_MS } from "../../render/loop";
import type { SceneFactory } from "../../render/view";
import { createUiSounds } from "../ui-sounds";
import { createDesk, type DeskOptions } from "./desk";
import "../kit.css";
import "../hud.css";
import "../cast.css";
import "../focus.css";
import "../display-settings.css";
import "../palette.css";
import "../text-size.css";

/**
 * The career away from the board: a scene of its own with nothing on the graphics card, so hours in the
 * office cost no more than a page of text. The room's sound goes on quietly.
 */
export function createCareerScene(
  options: Omit<DeskOptions, "settings" | "listenPad" | "onFocusMove" | "seed">,
): SceneFactory {
  return ({ root, seed, input, pads, settings, audio }) => {
    const controls = createControls({ input, pads, scheme: () => settings.get().throwing });
    let steps = 0;
    const play = (name: Parameters<Parameters<typeof createUiSounds>[1]>[0]): void =>
      audio.play({ name }, steps * FIXED_STEP_MS);
    const desk = createDesk(root, {
      ...options,
      settings,
      seed,
      listenPad: (heard) => controls.listen(heard),
      onFocusMove: () => play("hover"),
    });
    const quiet = createUiSounds(root, play);
    let drawn = false;
    return {
      update() {
        steps++;
        desk.pass(FIXED_STEP_MS);
      },
      render() {
        // Before the gamepad's presses: what they bring up is only seen in the next frame, and so is the desk
        // itself, which is made in its first.
        if (drawn) desk.seen();
        drawn = true;
        controls.poll();
        for (const press of controls.menu(true)) desk.press(press);
        controls.lost();
        controls.rest();
        audio.setScene({ venue: "back-room", mood: "calm", crowd: 0.15 });
        desk.controls(controls.view);
        // The page draws itself.
        return true;
      },
      resize() {},
      controls: () => controls.view,
      dispose() {
        quiet();
        desk.dispose();
        controls.dispose();
      },
    };
  };
}
