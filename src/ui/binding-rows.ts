import { type Control, keyLabel, mouseCode, type PadKind, padLabel } from "../platform/bindings";
import { type Device, NO_CHANGES, rebind } from "../platform/remap";
import type { SettingsStore } from "../platform/settings";
import { askFor, BINDINGS_NOTE, BINDINGS_RESET, CONTROL_NAMES, saidOf } from "./bindings-model";

/**
 * The settings' page of keys and buttons: a row for each control, with what it is on for the hand (the
 * keyboard and the mouse) and for the gamepad. A press on either waits for the next key or button and puts
 * the control on it. What that does to the others is `platform/remap.ts`'s, and a line under the rows
 * says it in words. One button puts everything back.
 *
 * While it waits, whatever is pressed goes to it and nowhere else: no key plays, moves the focus or closes the
 * settings. Escape leaves the control as it is, and so does a click, where the mouse can't be the
 * answer.
 */
export interface BindingRows {
  readonly element: HTMLElement;
  /** Writes what every control is on, for a gamepad of `pad`'s kind. */
  show(pad: PadKind): void;
  /** Stops waiting for a key, and says whether it was. */
  back(): boolean;
  /** Goes back to how it starts, as the settings open or close. */
  close(): void;
  dispose(): void;
}

/** Hands the gamepad's next button to `heard`, or stops waiting for it with null. */
export type ListenPad = (heard: ((button: number) => void) | null) => void;

export function createBindingRows(
  settings: SettingsStore,
  win: Window,
  listenPad: ListenPad = () => {},
): BindingRows {
  const element = document.createElement("div");
  element.className = "hud-bindings";
  let pad: PadKind = "xbox";
  let waiting: { readonly control: Control; readonly device: Device } | null = null;
  /** What is swallowed once more, so the press that was the answer does nothing else as it is let go. */
  let spent: string | null = null;

  const table = document.createElement("div");
  table.className = "hud-binding-rows";
  for (const text of ["", "Key or mouse", "Gamepad"]) {
    const head = document.createElement("span");
    head.className = "hud-binding-head";
    head.textContent = text;
    table.append(head);
  }
  const cells: {
    readonly control: Control;
    readonly device: Device;
    readonly cell: HTMLButtonElement;
  }[] = [];
  const order = Object.keys(CONTROL_NAMES) as Control[];
  for (const control of order) {
    const name = document.createElement("span");
    name.className = "hud-binding-name";
    name.textContent = CONTROL_NAMES[control];
    table.append(name);
    for (const device of ["hand", "pad"] as const) {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "hud-binding";
      cell.dataset.testid = `bind-${control}-${device}`;
      cell.addEventListener("click", () => {
        if (waiting === null) wait(control, device);
        else leave();
      });
      cells.push({ control, device, cell });
      table.append(cell);
    }
  }
  const said = document.createElement("div");
  said.className = "hud-setting-note hud-binding-said";
  said.dataset.testid = "bindings-said";
  said.setAttribute("role", "status");
  said.textContent = BINDINGS_NOTE;
  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "hud-action hud-action-quiet";
  reset.dataset.testid = "bindings-reset";
  reset.textContent = "Put them all back";
  reset.addEventListener("click", () => {
    leave();
    settings.update({ bindings: NO_CHANGES });
    said.textContent = BINDINGS_RESET;
  });
  element.append(table, said, reset);

  const labelOf = (control: Control, device: Device): string =>
    device === "hand" ? keyLabel(control) : padLabel(control, pad);
  const draw = (): void => {
    for (const { control, device, cell } of cells) {
      const waits = waiting?.control === control && waiting.device === device;
      const label = labelOf(control, device);
      cell.dataset.waiting = String(waits);
      cell.textContent = waits ? "Press…" : label;
      const what = device === "hand" ? "key or mouse" : "gamepad";
      cell.setAttribute("aria-label", `${CONTROL_NAMES[control]}, ${what}: ${label}`);
    }
  };
  const stop = (): void => {
    if (waiting === null) return;
    waiting = null;
    listenPad(null);
    draw();
  };
  const leave = (): void => {
    if (waiting === null) return;
    stop();
    said.textContent = BINDINGS_NOTE;
  };
  function wait(control: Control, device: Device): void {
    waiting = { control, device };
    said.textContent = askFor(control, device);
    if (device === "pad") listenPad(take);
    draw();
  }
  function take(input: string | number): void {
    if (waiting === null) return;
    const { control, device } = waiting;
    const rebound = rebind(settings.get().bindings, control, device, input);
    stop();
    // The app puts them in use at once, so the labels below are the new ones.
    if (rebound.ok) settings.update({ bindings: rebound.changes });
    said.textContent = saidOf(rebound, control, device, input, pad, (c) => labelOf(c, device));
    draw();
  }

  const swallow = (e: Event): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  // Heard before anything else.
  const onKeyDown = (e: KeyboardEvent): void => {
    if (waiting === null) return;
    swallow(e);
    // Still held from the press that asked.
    if (e.repeat) return;
    spent = e.code;
    const { control, device } = waiting;
    const leaves = e.code === "Escape" && control !== "pause" && control !== "back";
    if (leaves || (device === "pad" && e.code === "Escape")) leave();
    else if (device === "hand") take(e.code);
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    if (spent !== e.code) return;
    spent = null;
    // Or Space would press the button that has the focus.
    swallow(e);
  };
  const onPointerDown = (e: PointerEvent): void => {
    spent = null;
    if (waiting === null) return;
    const { control, device } = waiting;
    if (device === "pad" || (control !== "throw" && control !== "breathe")) {
      // On another row it is that row's, which then asks for a key of its own.
      const own = cells.find((c) => c.control === control && c.device === device);
      if (e.target instanceof Node && own?.cell.contains(e.target)) spent = mouseCode(0);
      leave();
      return;
    }
    swallow(e);
    spent = mouseCode(e.button);
    take(mouseCode(e.button));
  };
  /** What the browser makes of the button that was the answer: a click, a menu, a page back. */
  const onMouse = (e: MouseEvent): void => {
    if (spent !== mouseCode(e.button)) return;
    swallow(e);
    if (e.type === "click") spent = null;
  };
  const mouse = ["mousedown", "mouseup", "click", "auxclick", "contextmenu"] as const;
  win.addEventListener("keydown", onKeyDown, { capture: true });
  win.addEventListener("keyup", onKeyUp, { capture: true });
  win.addEventListener("pointerdown", onPointerDown, { capture: true });
  for (const type of mouse) win.addEventListener(type, onMouse, { capture: true });
  const unsubscribe = settings.subscribe(draw);
  draw();

  return {
    element,
    show(kind) {
      pad = kind;
      draw();
    },
    back() {
      if (waiting === null) return false;
      leave();
      return true;
    },
    close() {
      stop();
      said.textContent = BINDINGS_NOTE;
    },
    dispose() {
      stop();
      unsubscribe();
      win.removeEventListener("keydown", onKeyDown, { capture: true });
      win.removeEventListener("keyup", onKeyUp, { capture: true });
      win.removeEventListener("pointerdown", onPointerDown, { capture: true });
      for (const type of mouse) win.removeEventListener(type, onMouse, { capture: true });
    },
  };
}
