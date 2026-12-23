import { type Control, codeLabel, type PadKind, padButtonLabel } from "../platform/bindings";
import type { Device, Rebound } from "../platform/remap";

/** What the settings call each control, in the order of their rows. */
export const CONTROL_NAMES = {
  throw: "Throw",
  breathe: "Steady breath",
  pause: "Pause",
  confirm: "Select",
  back: "Go back",
  onward: "Continue",
  reroll: "Reroll",
  pageLeft: "Page left",
  pageRight: "Page right",
  up: "Move up",
  down: "Move down",
  left: "Move left",
  right: "Move right",
} as const satisfies Record<Control, string>;

/** What the page of the controls says until something is changed. */
export const BINDINGS_NOTE = "Pick one to change it. Esc, Enter and the arrows always work too.";
export const BINDINGS_RESET = "Every control is back where it was at the start.";

/** What the player reads while the settings wait for a key or a button for `control`. */
export function askFor(control: Control, device: Device): string {
  const name = CONTROL_NAMES[control];
  if (device === "pad") return `Press a gamepad button for ${name}. Esc leaves it as it is.`;
  // Escape is one of the keys these two can have.
  if (control === "pause" || control === "back") return `Press a key for ${name}.`;
  const what = control === "throw" || control === "breathe" ? "a key or a mouse button" : "a key";
  return `Press ${what} for ${name}. Esc leaves it as it is.`;
}

/**
 * What came of putting `control` on `input`, in plain words. `nameOf` says what a control is on after it.
 */
export function saidOf(
  rebound: Rebound,
  control: Control,
  device: Device,
  input: string | number,
  pad: PadKind,
  nameOf: (control: Control) => string,
): string {
  const name = CONTROL_NAMES[control];
  const key = typeof input === "number" ? padButtonLabel(input, pad) : codeLabel(input);
  if (rebound.ok) {
    const moved = rebound.moved.map((other) => ` ${CONTROL_NAMES[other]} is on ${nameOf(other)}.`);
    return `${name} is on ${nameOf(control)} now.${moved.join("")}`;
  }
  switch (rebound.why) {
    case "system":
      return device === "pad"
        ? "That button belongs to the system. Pick another."
        : `${key} belongs to the browser or the system. Pick another key.`;
    case "oche":
      return `${key} only works at the oche. Pick another key for ${name}.`;
    case "always":
      return rebound.by === "pick"
        ? `${key} always picks what has that number. Pick another key.`
        : `${key} is always ${CONTROL_NAMES[rebound.by]}. Pick another key.`;
    case "taken":
      return `${key} is ${CONTROL_NAMES[rebound.by]}, which has no other key. Move that first.`;
  }
}
