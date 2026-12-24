import { describe, expect, it } from "vitest";
import { BINDINGS, CONTROLS, type Control, PAD } from "./bindings";
import {
  type BindingChanges,
  type Device,
  NO_CHANGES,
  readChanges,
  rebind,
  tableOf,
} from "./remap";

/** Rebinds in turn, each of which has to work. */
function following(...steps: [Control, Device, string | number][]): BindingChanges {
  return steps.reduce((changes, [control, device, input]) => {
    const step = rebind(changes, control, device, input);
    if (!step.ok) throw new Error(`${control} can't be on ${input}: ${step.why}`);
    return step.changes;
  }, NO_CHANGES);
}
const keys = (changes: BindingChanges, control: Control) => tableOf(changes)[control].keys;
const pad = (changes: BindingChanges, control: Control) => tableOf(changes)[control].pad;

describe("rebinding", () => {
  it("changes nothing until the player does", () => {
    expect(tableOf(NO_CHANGES)).toEqual(BINDINGS);
  });

  it("puts a control on a key, a mouse button or a gamepad's button, and back", () => {
    const changed = following(
      ["throw", "hand", "KeyF"],
      ["breathe", "hand", "Mouse2"],
      ["reroll", "pad", PAD.leftStick],
    );
    expect(keys(changed, "throw")).toEqual(["KeyF"]);
    expect(keys(changed, "breathe")).toEqual(["Mouse2"]);
    expect(pad(changed, "reroll")).toEqual([PAD.leftStick]);
    // What it had from the start is no change, so nothing of it is kept.
    const back = rebind(changed, "throw", "hand", "Mouse0");
    expect(back).toMatchObject({ ok: true, moved: [] });
    expect(back.ok && back.changes).not.toHaveProperty("throw");
  });

  it("swaps two controls that clash, so neither is left without", () => {
    const swapped = rebind(NO_CHANGES, "throw", "hand", "Space");
    expect(swapped).toMatchObject({ ok: true, moved: ["breathe"] });
    expect(swapped.ok && keys(swapped.changes, "breathe")).toEqual(["Mouse0"]);
    const onPad = rebind(NO_CHANGES, "confirm", "pad", PAD.east);
    expect(onPad).toMatchObject({ ok: true, moved: ["back"] });
    expect(onPad.ok && pad(onPad.changes, "back")).toEqual([PAD.south]);
  });

  it("lets a button do one thing at the oche and another on a screen", () => {
    const step = rebind(NO_CHANGES, "throw", "pad", PAD.south);
    expect(step).toMatchObject({ ok: true, moved: [] });
    expect(step.ok && pad(step.changes, "confirm")).toEqual([PAD.south]);
  });

  it("sends a control back to its own key when it can't have the other's", () => {
    // Pausing gave up nothing but Escape, which only pauses and goes back.
    const step = rebind(following(["up", "hand", "KeyP"]), "pause", "hand", "KeyP");
    expect(step).toMatchObject({ ok: true, moved: ["up"] });
    expect(step.ok && keys(step.changes, "up")).toEqual(["ArrowUp"]);
  });

  it("refuses a key that would leave another control without one, and says whose it is", () => {
    // Space steadies the breath and Escape is all pausing could give for it.
    expect(rebind(NO_CHANGES, "pause", "hand", "Space")).toEqual({
      ok: false,
      why: "always",
      by: "confirm",
    });
    const moved = following(["breathe", "hand", "KeyB"]);
    expect(rebind(moved, "pause", "hand", "KeyB")).toMatchObject({ ok: true, moved: ["breathe"] });
    const both = following(["throw", "hand", "Space"]);
    expect(rebind(both, "breathe", "hand", "Escape")).toMatchObject({ ok: false, by: "pause" });
    // Every way the breath could go is taken: its own Space by the throw.
    const stuck = following(["throw", "hand", "Space"], ["breathe", "hand", "KeyB"]);
    expect(rebind(stuck, "pause", "hand", "KeyB")).toEqual({
      ok: false,
      why: "taken",
      by: "breathe",
    });
  });

  it("keeps the browser's keys, the picks and the mouse out of where they don't belong", () => {
    const why = (control: Control, input: string | number, device: Device = "hand") => {
      const step = rebind(NO_CHANGES, control, device, input);
      return step.ok ? "fine" : step.why;
    };
    // A held Ctrl would make shortcuts of the other keys, such as Ctrl+W.
    const theirs = ["F5", "Tab", "MetaLeft", "AltLeft", "ControlLeft", "ControlRight", "none", ""];
    expect(theirs.map((k) => why("breathe", k))).toEqual(theirs.map(() => "system"));
    expect([why("throw", 16, "pad"), why("throw", 1.5, "pad")]).toEqual(["system", "system"]);
    expect([why("reroll", "Digit1"), why("reroll", "Enter"), why("reroll", "ArrowUp")]).toEqual([
      "always",
      "always",
      "always",
    ]);
    expect([why("reroll", "Mouse2"), why("pause", "ShiftLeft")]).toEqual(["oche", "oche"]);
    // At the oche they are free.
    expect(["Digit1", "Enter", "ArrowUp", "ShiftLeft"].map((k) => why("throw", k))).toEqual(
      Array.from({ length: 4 }, () => "fine"),
    );
  });
});

/** The controls of each place, as a player meets them. */
const AT = {
  oche: ["throw", "breathe", "pause"],
  screen: CONTROLS.filter((c) => c !== "throw" && c !== "breathe"),
} as const;
const TWINS = new Set(["pause back", "confirm onward", "pageLeft left", "pageRight right"]);

/** What is wrong with a table: a control without a button, or two on one. */
function faults(changes: BindingChanges): string[] {
  const table = tableOf(changes);
  const wrong: string[] = [];
  for (const control of CONTROLS) {
    if (table[control].keys.length === 0 || table[control].pad.length === 0) wrong.push(control);
  }
  if (!table.pause.keys.includes("Escape") || !table.back.keys.includes("Escape")) {
    wrong.push("no Escape");
  }
  if (!table.confirm.keys.includes("Enter")) wrong.push("no Enter");
  for (const controls of Object.values(AT)) {
    controls.forEach((a, i) => {
      for (const b of controls.slice(i + 1)) {
        if (table[a].pad.some((p) => table[b].pad.includes(p))) wrong.push(`pad: ${a} and ${b}`);
        const shared = table[a].keys.some((k) => table[b].keys.includes(k));
        if (shared && !TWINS.has(`${a} ${b}`) && !TWINS.has(`${b} ${a}`)) {
          wrong.push(`keys: ${a} and ${b}`);
        }
      }
    });
  }
  return wrong;
}

const HANDS = [
  ...["Mouse0", "Mouse2", "Space", "Enter", "Escape", "KeyR", "KeyF", "KeyG", "KeyW", "ArrowUp"],
  ...["Digit1", "ShiftLeft", "F5", "Backspace"],
];

it("never loses a way to pause, select or do anything else, whatever is pressed", () => {
  // A small stream of its own, so the walk is the same every time.
  let x = 7;
  const draw = <T>(from: readonly T[]): T => {
    x = (x * 48271) % 2147483647;
    return from[x % from.length] as T;
  };
  let changes = NO_CHANGES;
  let refused = 0;
  for (let i = 0; i < 1500; i++) {
    const control = draw(CONTROLS);
    const step =
      i % 2 === 0
        ? rebind(changes, control, "hand", draw(HANDS))
        : rebind(changes, control, "pad", draw(Object.values(PAD)));
    if (!step.ok) {
      refused++;
      continue;
    }
    changes = step.changes;
    expect(faults(changes), JSON.stringify(changes)).toEqual([]);
    // What is stored comes back as it was.
    expect(readChanges(JSON.parse(JSON.stringify(changes)))).toEqual(changes);
  }
  expect(refused).toBeGreaterThan(100);
  expect(refused).toBeLessThan(900);
});

describe("stored changes", () => {
  it("drop one by one what isn't a control's to have, and keep the rest", () => {
    expect(
      readChanges({
        throw: { hand: "KeyF", pad: 99 },
        breathe: { hand: 7, pad: PAD.leftBumper },
        reroll: { hand: "Enter" },
        up: "KeyW",
        nothing: { hand: "KeyN" },
        __proto__: null,
      }),
    ).toEqual({ throw: { hand: "KeyF" }, breathe: { pad: PAD.leftBumper } });
    for (const broken of [null, undefined, 3, "x", [], [1]]) {
      expect(readChanges(broken)).toEqual(NO_CHANGES);
    }
  });

  it("never leave two controls on one key, whatever a file says", () => {
    const changes = readChanges({
      throw: { hand: "Space", pad: PAD.leftTrigger },
      pause: { hand: "KeyR", pad: PAD.south },
      reroll: { pad: PAD.east },
      back: { pad: PAD.west },
    });
    expect(faults(changes)).toEqual([]);
  });
});
