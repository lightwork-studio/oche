import { describe, expect, it } from "vitest";
import type { ControlsView } from "../platform/controls";
import { hintOf, promptsOf } from "./controls-model";

const view = (changed: Partial<ControlsView> = {}): ControlsView => ({
  device: "mouse",
  pad: "xbox",
  scheme: "click",
  gripped: false,
  said: null,
  ...changed,
});

describe("the line under the board", () => {
  it("names what the player holds: the mouse and the keyboard, or their own gamepad's buttons", () => {
    expect(hintOf(view()).text).toBe(
      "Move to aim  ·  Click to throw  ·  Hold Space to steady your breath",
    );
    expect(hintOf(view({ device: "gamepad" })).text).toBe(
      "Left stick to aim  ·  RT to throw  ·  Hold LT to steady your breath",
    );
    expect(hintOf(view({ device: "gamepad", pad: "playstation" })).text).toContain("R2 to throw");
  });

  it("says how to flick with each", () => {
    const flick = { scheme: "flick" } as const;
    expect(hintOf(view(flick)).text).toContain("Hold the button, push up and let go to throw");
    expect(hintOf(view({ ...flick, device: "gamepad" })).text).toContain(
      "Flick the right stick up to throw",
    );
  });

  it("says how the last flick went, for as long as the controls do", () => {
    const said = (value: ControlsView["said"]) => hintOf(view({ scheme: "flick", said: value }));
    expect(said("short")).toEqual({ text: "Too short: push up, then let go", about: "off" });
    expect(said("edge").text).toBe("No room to push: bring the mouse down first");
    expect(said({ speed: "clean", side: "clean" })).toEqual({ text: "Clean throw", about: "good" });
    expect(said({ speed: "soft", side: "clean" })).toMatchObject({ about: "off" });
    expect(said({ speed: "hard", side: "left" }).text).toBe(
      "Hard: the dart climbs  ·  Pushed to the left",
    );
  });
});

describe("the gamepad's prompts", () => {
  it("offer a way back and the pages only where there are any", () => {
    const names = (at: Parameters<typeof promptsOf>[1], pad: ControlsView["pad"] = "xbox") =>
      promptsOf(pad, at).map((p) => `${p.button}: ${p.text}`);
    expect(names({ back: false, pages: false })).toEqual(["A: Select"]);
    expect(names({ back: true, pages: false }, "nintendo")).toEqual(["B: Select", "A: Back"]);
    expect(names({ back: true, pages: true })).toEqual(["LB RB: Page", "A: Select", "B: Back"]);
  });
});
