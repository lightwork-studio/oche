/**
 * What does what: the one table of the game's controls, for the keyboard, the mouse and the gamepad.
 * Everything that listens for a key or a button asks this table (`isKey`, `gamepad.ts`), and every
 * prompt is written from it (`keyLabel`, `padLabel`).
 *
 * `BINDINGS` is the table the game comes with. The one in use (`bindingOf`) has the player's changes in it
 * (`remap.ts`): the app puts it in place with `useBindings` whenever the settings change. A page has one
 * player, so it has one table in use.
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
  leftStick: 10,
  rightStick: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
});

/**
 * One control: its keys and its gamepad buttons. The first of each is shown. A key is a
 * `KeyboardEvent.code`, so it is a place on the keyboard whatever is printed there, or a button of the
 * mouse (`mouseCode`).
 */
export interface Binding {
  readonly keys: readonly string[];
  readonly pad: readonly number[];
}

/** The name of a mouse button in the table, from its `PointerEvent.button` value. */
export function mouseCode(button: number): string {
  return `Mouse${button}`;
}

const BINDING_TABLE = {
  /** Throws the dart, or grips it for the push of a flick. */
  throw: { keys: ["Mouse0"], pad: [PAD.rightTrigger] },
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

export type BindingTable = Readonly<Record<Control, Binding>>;

/** The table the game comes with. */
export const BINDINGS: BindingTable = Object.freeze(BINDING_TABLE);

/** Every control, in the table's order. */
export const CONTROLS: readonly Control[] = Object.freeze(Object.keys(BINDINGS) as Control[]);

let inUse: BindingTable = BINDINGS;
let revision = 0;

/** Puts `table` in use, everywhere at once. */
export function useBindings(table: BindingTable): void {
  if (JSON.stringify(table) === JSON.stringify(inUse)) return;
  inUse = table;
  revision++;
}

/** The table in use. It is another one only once something in it has changed. */
export function bindingsInUse(): BindingTable {
  return inUse;
}

/** What `control` is on now. */
export function bindingOf(control: Control): Binding {
  return inUse[control];
}

/** Goes up whenever a control or what is printed on a key changes, for whoever keeps something of them. */
export function bindingsRevision(): number {
  return revision;
}

/** What each stick does at the oche. */
export const STICKS = Object.freeze({ aim: "left", flick: "right" } as const);

/** The keys that pick the numbered things on a screen, from `1`: a card, a style, an offer. */
export function pickOf(code: string): string | null {
  return /^(?:Digit|Numpad)([1-9])$/.exec(code)?.[1] ?? null;
}

/**
 * Whether the key of `event` is one of `control`'s. What is typed into a text field is the field's, so a
 * control on a letter doesn't act there.
 */
export function isKey(
  event: Pick<KeyboardEvent, "code"> & Partial<Pick<KeyboardEvent, "key" | "target">>,
  control: Control,
): boolean {
  return inUse[control].keys.includes(event.code) && !isTyped(event);
}

/** Whether `event` types into a text field, or edits what is in it. */
function isTyped({ key, target }: Partial<Pick<KeyboardEvent, "key" | "target">>): boolean {
  const field = target as Partial<HTMLInputElement> | null | undefined;
  if (field?.tagName !== "INPUT" || field.type !== "text" || key === undefined) return false;
  return key.length === 1 || ["Backspace", "Delete", "Home", "End"].includes(key);
}

/** Whose names a gamepad's buttons go by. The layout is the same on all of them. */
export type PadKind = "xbox" | "playstation" | "nintendo";

/** The kind of the gamepad with the `Gamepad.id` `id`. Any other pad gets the commonest names. */
export function padKind(id: string): PadKind {
  if (/054c|playstation|dualshock|dualsense/i.test(id)) return "playstation";
  if (/057e|nintendo|joy-con|switch pro/i.test(id)) return "nintendo";
  return "xbox";
}

const ARROWS: Readonly<Record<number, string>> = {
  [PAD.up]: "D-pad up",
  [PAD.down]: "D-pad down",
  [PAD.left]: "D-pad left",
  [PAD.right]: "D-pad right",
};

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
    [PAD.select]: "View",
    [PAD.start]: "Menu",
    [PAD.leftStick]: "LS",
    [PAD.rightStick]: "RS",
    ...ARROWS,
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
    [PAD.select]: "Create",
    [PAD.start]: "Options",
    [PAD.leftStick]: "L3",
    [PAD.rightStick]: "R3",
    ...ARROWS,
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
    [PAD.select]: "−",
    [PAD.start]: "+",
    [PAD.leftStick]: "LS",
    [PAD.rightStick]: "RS",
    ...ARROWS,
  },
};

/** What is printed on `control`'s button of a gamepad of `kind`. */
export function padLabel(control: Control, kind: PadKind): string {
  const [button] = inUse[control].pad;
  return button === undefined ? "" : padButtonLabel(button, kind);
}

/** What is printed on a button of a gamepad of `kind`. */
export function padButtonLabel(button: number, kind: PadKind): string {
  return PAD_NAMES[kind][button] ?? `Button ${button + 1}`;
}

/** What is printed on `control`'s key, or which mouse button it is. */
export function keyLabel(control: Control): string {
  const [code] = inUse[control].keys;
  return code === undefined ? "" : codeLabel(code);
}

/** The keys whose print says less than their place, or that a keyboard's layout doesn't tell. */
const KEY_NAMES: Readonly<Record<string, string>> = {
  Mouse0: "Left click",
  Mouse1: "Middle click",
  Mouse2: "Right click",
  Mouse3: "Mouse back",
  Mouse4: "Mouse forward",
  Escape: "Esc",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  ShiftLeft: "Left Shift",
  ShiftRight: "Right Shift",
  ControlLeft: "Left Ctrl",
  ControlRight: "Right Ctrl",
  AltLeft: "Left Alt",
  AltRight: "Right Alt",
  MetaLeft: "The Windows or Command key",
  MetaRight: "The Windows or Command key",
  CapsLock: "Caps Lock",
  NumLock: "Num Lock",
  ScrollLock: "Scroll Lock",
  PrintScreen: "Print Screen",
  ContextMenu: "The menu key",
  PageUp: "Page Up",
  PageDown: "Page Down",
  NumpadEnter: "Num Enter",
  NumpadAdd: "Num +",
  NumpadSubtract: "Num -",
  NumpadMultiply: "Num *",
  NumpadDivide: "Num /",
  NumpadDecimal: "Num .",
};

/** What a US keyboard has on the keys that aren't letters or digits, and what the two it lacks are called. */
const US_KEYS: Readonly<Record<string, string>> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  IntlBackslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  IntlRo: "Ro",
  IntlYen: "Yen",
};

let layout: ReadonlyMap<string, string> | null = null;

/** What a key is called: what is printed on it, as far as the browser tells (`readKeyLayout`). */
export function codeLabel(code: string): string {
  const named = KEY_NAMES[code];
  if (named !== undefined) return named;
  const printed = layout?.get(code)?.trim();
  // Some letters have no capital of their own: ß would become SS.
  if (printed) return printed.toUpperCase().length === 1 ? printed.toUpperCase() : printed;
  return (US_KEYS[code] ?? code)
    .replace(/^(?:Key|Digit)(?=.$)/, "")
    .replace(/^Numpad(?=\d$)/, "Num ");
}

/** Takes what is printed on the player's keys, by `KeyboardEvent.code`, or null for a US keyboard's. */
export function useKeyLayout(printed: ReadonlyMap<string, string> | null): void {
  layout = printed;
  revision++;
}

/**
 * Asks the browser what is printed on the player's keys, so an AZERTY player reads A where the game means
 * the key a US keyboard has Q on. Only some browsers tell. Elsewhere the keys keep a US keyboard's names.
 */
export async function readKeyLayout(nav: Navigator): Promise<void> {
  const { keyboard } = nav as Navigator & {
    readonly keyboard?: { getLayoutMap?(): Promise<ReadonlyMap<string, string>> };
  };
  try {
    const printed = await keyboard?.getLayoutMap?.();
    if (printed !== undefined) useKeyLayout(printed);
  } catch {
    // A page in a frame may not ask.
  }
}
