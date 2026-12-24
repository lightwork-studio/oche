import { BINDINGS, type BindingTable, CONTROLS, type Control, PAD } from "./bindings";

/**
 * The player's own keys and buttons: what they changed of the table in `bindings.ts`, and the rules a change
 * keeps to. Each control has one key (or mouse button) and one gamepad button of the player's choice.
 *
 * - **Two controls clash** only where both work: at the oche, or on a screen. So one gamepad button may
 *   throw at the oche and select on a screen, as on most gamepads it has to.
 * - **A clash is solved at once.** The control that had the key takes the one the other gives up. Where it
 *   can't have that one, it goes back to its own. Only when neither works is the change refused, and
 *   the player hears which control has the key.
 * - **Nothing gets lost.** No control is ever left without a button. On the keyboard Escape always pauses and
 *   goes back, Enter always selects and goes on, and the arrows always move, whatever else the player adds.
 *   No screen's control can take those keys, or the numbers that pick a card.
 */
export type Device = "hand" | "pad";

/** What the player changed: a `KeyboardEvent.code` or a mouse button (`mouseCode`), and a gamepad button. */
export type BindingChanges = Readonly<
  Partial<Record<Control, { readonly hand?: string; readonly pad?: number }>>
>;

export const NO_CHANGES: BindingChanges = Object.freeze({});

type Place = "oche" | "screen";

const PLACES: Readonly<Record<Control, readonly Place[]>> = {
  throw: ["oche"],
  breathe: ["oche"],
  pause: ["oche", "screen"],
  confirm: ["screen"],
  back: ["screen"],
  reroll: ["screen"],
  onward: ["screen"],
  pageLeft: ["screen"],
  pageRight: ["screen"],
  up: ["screen"],
  down: ["screen"],
  left: ["screen"],
  right: ["screen"],
};

/** The controls that share a key from the start: whichever makes sense where the player is acts. */
const TWINS: readonly (readonly [Control, Control])[] = [
  ["pause", "back"],
  ["confirm", "onward"],
  ["pageLeft", "left"],
  ["pageRight", "right"],
];

/** The controls whose first keys only move away when the player picks another. The rest keep theirs. */
const MOVABLE: ReadonlySet<Control> = new Set(["throw", "breathe", "reroll"]);

/** The keys a control has whatever the player picks. */
function always(control: Control): readonly string[] {
  return MOVABLE.has(control) ? [] : BINDINGS[control].keys;
}

/** The control a key always belongs to on a screen, or null. Space presses what has the focus. */
function ownerOf(code: string): Control | "pick" | null {
  if (code === "Space") return "confirm";
  if (/^(?:Digit|Numpad)[1-9]$/.test(code)) return "pick";
  return CONTROLS.find((control) => always(control).includes(code)) ?? null;
}

/** The keys the game may take: the typing keys, the keypad, and those that type nothing but belong to nobody. */
const KEYS =
  /^(?:Key[A-Z]|Digit\d|Numpad(?:\d|Enter|Add|Subtract|Multiply|Divide|Decimal)|Arrow(?:Up|Down|Left|Right)|Space|Enter|Escape|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|IntlBackslash|IntlRo|IntlYen|Semicolon|Quote|Comma|Period|Slash|CapsLock)$/;
/** Not Ctrl: held for the breath it makes Ctrl+R and Ctrl+W of the keys beside it, and Ctrl+Escape of a pause. */
const SHIFT = /^Shift(?:Left|Right)$/;
const MOUSE = /^Mouse[0-4]$/;

/** Why a control can't have a key. */
export type Refusal =
  /** The browser or the system uses the key. */
  | { readonly why: "system" }
  /** The mouse and Shift only work at the oche. */
  | { readonly why: "oche" }
  /** The key always does something else on a screen. */
  | { readonly why: "always"; readonly by: Control | "pick" }
  /** Another control has it, and there is nothing to give it instead. */
  | { readonly why: "taken"; readonly by: Control };

/** Why `control` can't be on `input`, whatever the others are on, or null when it can. */
function barred(control: Control, device: Device, input: string | number): Refusal | null {
  if (device === "pad") {
    return Number.isInteger(input) && (Object.values(PAD) as unknown[]).includes(input)
      ? null
      : { why: "system" };
  }
  const code = String(input);
  if (BINDINGS[control].keys.includes(code)) return null;
  const onScreens = PLACES[control].includes("screen");
  if (MOUSE.test(code) || SHIFT.test(code)) return onScreens ? { why: "oche" } : null;
  if (!KEYS.test(code)) return { why: "system" };
  if (code === "Escape") return { why: "always", by: "pause" };
  const by = onScreens ? ownerOf(code) : null;
  return by === null ? null : { why: "always", by };
}

/** The table with the player's changes in it. */
export function tableOf(changes: BindingChanges): BindingTable {
  return Object.fromEntries(
    CONTROLS.map((control) => {
      const { hand, pad } = changes[control] ?? {};
      const { keys, pad: buttons } = BINDINGS[control];
      return [
        control,
        {
          keys: hand === undefined ? keys : [hand, ...always(control).filter((k) => k !== hand)],
          pad: pad === undefined ? buttons : [pad],
        },
      ];
    }),
  ) as unknown as BindingTable;
}

/** The key or button that shows for `control`. */
function shownOf(changes: BindingChanges, control: Control, device: Device): string | number {
  const own = BINDINGS[control];
  return changes[control]?.[device] ?? (device === "hand" ? own.keys[0] : own.pad[0]) ?? "";
}

/** The controls that clash with `control` over what it is on. */
function clashes(changes: BindingChanges, control: Control, device: Device): Control[] {
  const input = shownOf(changes, control, device);
  return CONTROLS.filter(
    (other) =>
      other !== control &&
      shownOf(changes, other, device) === input &&
      PLACES[other].some((place) => PLACES[control].includes(place)) &&
      !(
        device === "hand" && TWINS.some((twins) => twins.includes(control) && twins.includes(other))
      ),
  );
}

function put(
  changes: BindingChanges,
  control: Control,
  device: Device,
  input: string | number | undefined,
): BindingChanges {
  const own = BINDINGS[control];
  const { [device]: _, ...rest } = changes[control] ?? {};
  const first = device === "hand" ? own.keys[0] : own.pad[0];
  // What the control has anyway is no change.
  const entry = input === undefined || input === first ? rest : { ...rest, [device]: input };
  const { [control]: __, ...others } = changes;
  return Object.keys(entry).length === 0 ? others : { ...others, [control]: entry };
}

export type Rebound =
  | {
      readonly ok: true;
      readonly changes: BindingChanges;
      /** The controls that made way, and are on something else now. */
      readonly moved: readonly Control[];
    }
  | ({ readonly ok: false } & Refusal);

/** Puts `control` on `input`, a key's code or a gamepad's button, and solves the clashes that makes. */
export function rebind(
  changes: BindingChanges,
  control: Control,
  device: Device,
  input: string | number,
): Rebound {
  const refusal = barred(control, device, input);
  if (refusal !== null) return { ok: false, ...refusal };
  const given = shownOf(changes, control, device);
  // One of its own keys, such as the keypad's Enter: it has that already.
  const same = device === "hand" && always(control).includes(String(input));
  let next = put(changes, control, device, same ? undefined : input);
  const moved = clashes(next, control, device);
  for (const other of moved) {
    const own = BINDINGS[other];
    const spare = device === "hand" ? own.keys : [...own.pad, ...Object.values(PAD)];
    const free = [given, ...spare].find((to) => {
      if (barred(other, device, to) !== null) return false;
      return clashes(put(next, other, device, to), other, device).length === 0;
    });
    if (free === undefined) return { ok: false, why: "taken", by: other };
    next = put(next, other, device, free);
  }
  return { ok: true, changes: next, moved };
}

/**
 * Reads stored changes. Never throws. Each is checked on its own: one that isn't a key or button its control
 * may have is dropped, and so is one that clashes with those before it, in the table's order.
 */
export function readChanges(value: unknown): BindingChanges {
  if (typeof value !== "object" || value === null) return NO_CHANGES;
  const stored = value as Record<string, unknown>;
  let changes: BindingChanges = NO_CHANGES;
  const wanted: { control: Control; device: Device; input: string | number }[] = [];
  for (const control of CONTROLS) {
    const entry = Object.hasOwn(stored, control) ? stored[control] : null;
    if (typeof entry !== "object" || entry === null) continue;
    const { hand, pad } = entry as Record<string, unknown>;
    if (typeof hand === "string" && barred(control, "hand", hand) === null) {
      wanted.push({ control, device: "hand", input: hand });
    }
    if (typeof pad === "number" && barred(control, "pad", pad) === null) {
      wanted.push({ control, device: "pad", input: pad });
    }
  }
  for (const { control, device, input } of wanted) changes = put(changes, control, device, input);
  // Two controls that swapped only fit together, so all go in first and then the ones that clash go out.
  for (const { control, device } of wanted) {
    if (clashes(changes, control, device).length > 0) {
      changes = put(changes, control, device, undefined);
    }
  }
  // One that went back to its own may be in the way of another now.
  for (let i = 0; i < wanted.length; i++) {
    const bad = wanted.find(
      ({ control, device }) =>
        changes[control]?.[device] !== undefined && clashes(changes, control, device).length > 0,
    );
    if (bad === undefined) break;
    changes = put(changes, bad.control, bad.device, undefined);
  }
  return changes;
}
