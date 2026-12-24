/**
 * What does what: the one table of the game's controls, for the keyboard, the mouse and the gamepad.
 * Everything that listens for a key or a button asks this table (`isKey`, `gamepad.ts`), and every
 * prompt is written from it (`keyLabel`, `padLabel`), so remapping a control later only has to change
 * the table.
 *
 * Not in it, because they aren't the game's to give away: Tab, Enter and Space on a focused button, and
 * the desktop window's F11 and Alt+Enter.
 */

/** The buttons of a gamepad in the browser's standard layout, by where they sit. */
export const PAD = Object.freeze({
  south: 0,
  east: 1,
  west: 2,
  north: 3,
  leftBumper: 4,
  rightBumper: 5,
  leftTrigger: 6,
  rightTrigger: 7,
  select: 8,
  start: 9,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
});

/** One control: its keys, as `KeyboardEvent.code` values, and its gamepad buttons. The first is shown. */
export interface Binding {
  readonly keys: readonly string[];
  readonly pad: readonly number[];
}

const BINDING_TABLE = {
  /** Throws the dart. With the mouse it is the primary button, or the push of a flick. */
  throw: { keys: [], pad: [PAD.rightTrigger] },
  /** Held to steady the breath. */
  breathe: { keys: ["Space"], pad: [PAD.leftTrigger] },
  /** Pauses the game, and goes on from the pause menu. */
  pause: { keys: ["Escape"], pad: [PAD.start] },
  /** Presses what has the focus. */
  confirm: { keys: ["Enter", "NumpadEnter"], pad: [PAD.south] },
  /** Backs out of the screen on show. */
  back: { keys: ["Escape"], pad: [PAD.east] },
  /** The shop's Reroll. */
  reroll: { keys: ["KeyR"], pad: [PAD.west] },
  /** The way on from a screen, from anywhere on it: the shop's Continue. */
  onward: { keys: ["Enter", "NumpadEnter"], pad: [PAD.north] },
  /** Turns the record book's pages. */
  pageLeft: { keys: ["ArrowLeft"], pad: [PAD.leftBumper] },
  pageRight: { keys: ["ArrowRight"], pad: [PAD.rightBumper] },
  /** Move the focus. The left stick does too. */
  up: { keys: ["ArrowUp"], pad: [PAD.up] },
  down: { keys: ["ArrowDown"], pad: [PAD.down] },
  left: { keys: ["ArrowLeft"], pad: [PAD.left] },
  right: { keys: ["ArrowRight"], pad: [PAD.right] },
} as const satisfies Record<string, Binding>;

export type Control = keyof typeof BINDING_TABLE;

export const BINDINGS: Readonly<Record<Control, Binding>> = Object.freeze(BINDING_TABLE);

/** The mouse button that throws, or grips the dart for a flick, as a `PointerEvent.button` value. */
export const THROW_BUTTON = 0;

/** What each stick does at the oche. */
export const STICKS = Object.freeze({ aim: "left", flick: "right" } as const);

/** The keys that pick the numbered things on a screen, from `1`: a card, a style, an offer. */
export function pickOf(code: string): string | null {
  return /^(?:Digit|Numpad)([1-9])$/.exec(code)?.[1] ?? null;
}

/** Whether the key of `event` is one of `control`'s. */
export function isKey(event: Pick<KeyboardEvent, "code">, control: Control): boolean {
  return BINDINGS[control].keys.includes(event.code);
}

/** Whose names a gamepad's buttons go by. The layout is the same on all of them. */
export type PadKind = "xbox" | "playstation" | "nintendo";

/** The kind of the gamepad with the `Gamepad.id` `id`. Any other pad gets the commonest names. */
export function padKind(id: string): PadKind {
  if (/054c|playstation|dualshock|dualsense/i.test(id)) return "playstation";
  if (/057e|nintendo|joy-con|switch pro/i.test(id)) return "nintendo";
  return "xbox";
}

const PAD_NAMES: Readonly<Record<PadKind, Readonly<Record<number, string>>>> = {
  xbox: {
    [PAD.south]: "A",
    [PAD.east]: "B",
    [PAD.west]: "X",
    [PAD.north]: "Y",
    [PAD.leftBumper]: "LB",
    [PAD.rightBumper]: "RB",
    [PAD.leftTrigger]: "LT",
    [PAD.rightTrigger]: "RT",
    [PAD.start]: "Menu",
  },
  playstation: {
    [PAD.south]: "Cross",
    [PAD.east]: "Circle",
    [PAD.west]: "Square",
    [PAD.north]: "Triangle",
    [PAD.leftBumper]: "L1",
    [PAD.rightBumper]: "R1",
    [PAD.leftTrigger]: "L2",
    [PAD.rightTrigger]: "R2",
    [PAD.start]: "Options",
  },
  nintendo: {
    [PAD.south]: "B",
    [PAD.east]: "A",
    [PAD.west]: "Y",
    [PAD.north]: "X",
    [PAD.leftBumper]: "L",
    [PAD.rightBumper]: "R",
    [PAD.leftTrigger]: "ZL",
    [PAD.rightTrigger]: "ZR",
    [PAD.start]: "+",
  },
};

/** What is printed on `control`'s button of a gamepad of `kind`. */
export function padLabel(control: Control, kind: PadKind): string {
  const [button] = BINDINGS[control].pad;
  return button === undefined ? "" : (PAD_NAMES[kind][button] ?? `Button ${button + 1}`);
}

/** What is printed on `control`'s key. */
export function keyLabel(control: Control): string {
  const [code = ""] = BINDINGS[control].keys;
  return code.replace(/^(?:Key|Digit)/, "").replace(/^Arrow/, "");
}
