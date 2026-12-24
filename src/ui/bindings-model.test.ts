import { afterEach, describe, expect, it } from "vitest";
import { CONTROLS, type Control, keyLabel, padLabel, useBindings } from "../platform/bindings";
import { type Device, NO_CHANGES, rebind, tableOf } from "../platform/remap";
import { askFor, CONTROL_NAMES, saidOf } from "./bindings-model";

afterEach(() => useBindings(tableOf(NO_CHANGES)));

/** Puts `control` on `input` as the settings do, and gives what they say to it. */
function said(control: Control, device: Device, input: string | number): string {
  const rebound = rebind(NO_CHANGES, control, device, input);
  if (rebound.ok) useBindings(tableOf(rebound.changes));
  return saidOf(rebound, control, device, input, "xbox", (c) =>
    device === "hand" ? keyLabel(c) : padLabel(c, "xbox"),
  );
}

describe("what the settings say about a key or a button", () => {
  it("has a name of its own for every control", () => {
    expect(Object.keys(CONTROL_NAMES).sort()).toEqual([...CONTROLS].sort());
    expect(new Set(Object.values(CONTROL_NAMES)).size).toBe(CONTROLS.length);
  });

  it("asks for what the control can have, and says how to leave it", () => {
    expect(askFor("throw", "hand")).toBe(
      "Press a key or a mouse button for Throw. Esc leaves it as it is.",
    );
    expect(askFor("reroll", "hand")).toBe("Press a key for Reroll. Esc leaves it as it is.");
    expect(askFor("reroll", "pad")).toContain("gamepad button");
    // Escape is an answer there, so it can't be the way out.
    expect(askFor("pause", "hand")).toBe("Press a key for Pause.");
  });

  it("says what a control is on now, and where that put another", () => {
    expect(said("reroll", "hand", "KeyT")).toBe("Reroll is on T now.");
    expect(said("breathe", "hand", "Mouse0")).toBe(
      "Steady breath is on Left click now. Throw is on Space.",
    );
  });

  it("says why a key can't be had, and by what", () => {
    expect(said("reroll", "hand", "F5")).toContain("belongs to the browser or the system");
    expect(said("breathe", "hand", "ControlLeft")).toBe(
      "Left Ctrl belongs to the browser or the system. Pick another key.",
    );
    expect(said("throw", "hand", "Escape")).toBe("Esc is always Pause. Pick another key.");
    expect(said("reroll", "hand", "Digit1")).toBe(
      "1 always picks what has that number. Pick another key.",
    );
    expect(said("reroll", "hand", "Mouse0")).toContain("only works at the oche");
    expect(said("throw", "pad", 16)).toContain("belongs to the system");
  });
});
