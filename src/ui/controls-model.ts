import { bindingOf, type Control, keyLabel, type PadKind, padLabel } from "../platform/bindings";
import type { ControlsView } from "../platform/controls";
import type { Doing } from "./lesson-model";

/**
 * What the player reads of their controls, as plain data, for the device they used last: the line under the
 * board, how their last flick went, and the gamepad's buttons on a screen. `hud.ts` only draws it.
 */

/** The line under the board. */
export interface HudHint {
  readonly text: string;
  /** Whether it is about the last flick: `good` for a clean one, `off` for any other. Null otherwise. */
  readonly about: "good" | "off" | null;
}

export function hintOf({ device, pad, scheme, said }: ControlsView): HudHint {
  if (said === "short") {
    return { text: "Too short: push up, then let go", about: "off" };
  }
  if (said === "edge") {
    return { text: "No room to push: bring the mouse down first", about: "off" };
  }
  if (said !== null) {
    const { speed, side } = said;
    const parts = [
      ...(speed === "soft" ? ["Soft: the dart drops"] : []),
      ...(speed === "hard" ? ["Hard: the dart climbs"] : []),
      ...(side === "clean" ? [] : [`Pushed to the ${side}`]),
    ];
    return parts.length === 0
      ? { text: "Clean throw", about: "good" }
      : { text: parts.join("  ·  "), about: "off" };
  }
  const parts =
    device === "gamepad"
      ? [
          "Left stick to aim",
          scheme === "flick"
            ? "Flick the right stick up to throw"
            : `${padLabel("throw", pad)} to throw`,
          `Hold ${padLabel("breathe", pad)} to steady your breath`,
        ]
      : [
          "Move to aim",
          scheme === "flick"
            ? `Hold ${heldName("throw")}, push up and let go to throw`
            : `${pressName("throw")} to throw`,
          `Hold ${heldName("breathe")} to steady your breath`,
        ];
  return { text: parts.join("  ·  "), about: null };
}

/** The line under the board while the player only looks on: what throws a dart skips it. */
export function skipHintOf({ device, pad }: Pick<ControlsView, "device" | "pad">): string {
  return `${device === "gamepad" ? padLabel("throw", pad) : pressName("throw")} to skip`;
}

/** What the player does to aim, to throw and to steady their breath, each as the start of a sentence. */
export function doingOf({ device, pad, scheme }: ControlsView): Doing {
  if (device === "gamepad") {
    return {
      aim: "Push the left stick",
      throw: scheme === "flick" ? "Flick the right stick up" : `Press ${padLabel("throw", pad)}`,
      breathe: `Hold ${padLabel("breathe", pad)}`,
    };
  }
  const click = pressName("throw");
  return {
    aim: "Move the mouse",
    throw:
      scheme === "flick"
        ? `Hold ${heldName("throw")}, push up and let go`
        : / ?click$/i.test(click)
          ? click
          : `Press ${click}`,
    breathe: `Hold ${heldName("breathe")}`,
  };
}

const LEFT_BUTTON = "Mouse0";
const MOUSE_BUTTONS: Readonly<Record<string, string>> = {
  Mouse1: "the middle button",
  Mouse2: "the right button",
};

/** A press on `control`'s key or mouse button, as the start of a line. The left button is just a click. */
function pressName(control: Control): string {
  return bindingOf(control).keys[0] === LEFT_BUTTON ? "Click" : keyLabel(control);
}

/** `control`'s key or mouse button, as what is held down. */
function heldName(control: Control): string {
  const [code = ""] = bindingOf(control).keys;
  // Nobody has to say which button of the mouse the usual one is, unless it isn't the usual thing on it.
  if (code === LEFT_BUTTON) return control === "throw" ? "the button" : "the left button";
  return MOUSE_BUTTONS[code] ?? keyLabel(control);
}

/**
 * The buttons that work on a screen, for a player with a gamepad: `A Select`, `B Back`, and where there are
 * pages to turn, `LB RB Page`.
 */
export function promptsOf(
  pad: PadKind,
  { back, pages }: { readonly back: boolean; readonly pages: boolean },
): readonly { readonly button: string; readonly text: string }[] {
  return [
    ...(pages
      ? [{ button: `${padLabel("pageLeft", pad)} ${padLabel("pageRight", pad)}`, text: "Page" }]
      : []),
    { button: padLabel("confirm", pad), text: "Select" },
    ...(back ? [{ button: padLabel("back", pad), text: "Back" }] : []),
  ];
}
