import { desktopBridge } from "../platform/desktop";
import type { SettingsStore } from "../platform/settings";
import { createDisplaySettings } from "./display-settings";
import type { FocusLayer } from "./focus";
import { createResetProgress } from "./reset-progress";
import { settingRow, toggle } from "./setting-rows";

/**
 * The settings panel: a gear button in the bottom right corner of the HUD that opens a small panel
 * with the mixer (the master volume, then the effects, the music and the crowd under it), a mute
 * switch, how the player throws and reduced motion, and in the desktop build the display options (`display-settings.ts`).
 * In the game it also clears the player's progress, after a question (`reset-progress.ts`).
 * Changes apply at once and are kept, a volume once its slider rests. When they can't be kept, a
 * note says so.
 *
 * The panel must never throw a dart. A press on the gear or the panel stops there, like the
 * rematch button's, and keys pressed in it stay out of the game. Escape or a click anywhere
 * outside closes it, and that click is spent on closing: it doesn't reach the board either. An
 * Escape that closes it is spent too (`preventDefault`), so it doesn't also pause the game or
 * back out of a menu.
 *
 * From the keyboard, the gear comes first in tab order and the panel's controls after it. Opening
 * the panel moves focus to the volume slider, and while it is open Tab cycles through the gear
 * and the panel's controls only. Closing it leaves nothing focused, so Space steadies the breath
 * again rather than pressing the gear or a switch.
 */
export interface SettingsPanel {
  readonly element: HTMLElement;
  isOpen(): boolean;
  /** Opens the panel, as the gear does: from the title or the pause menu. */
  open(): void;
  close(): void;
  /** One step back, as Escape does: out of the question before a reset, or out of the panel. */
  back(): void;
  /** The panel, for the focus. */
  readonly layer: FocusLayer;
  dispose(): void;
}

export function createSettingsPanel(
  parent: HTMLElement,
  settings: SettingsStore,
  win: Window = window,
  /** Clears the player's progress, and says whether it did. Left out, the panel doesn't offer it. */
  onResetProgress?: () => boolean,
): SettingsPanel {
  const box = el("div", "hud-settings", "settings");

  const gear = el("button", "hud-gear", "settings-button");
  gear.type = "button";
  gear.title = "Settings";
  gear.setAttribute("aria-label", "Settings");
  gear.setAttribute("aria-expanded", "false");
  gear.setAttribute("aria-controls", "hud-settings-panel");
  gear.innerHTML = GEAR_SVG;

  const panel = el("div", "hud-panel hud-settings-panel", "settings-panel");
  panel.id = "hud-settings-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Settings");
  panel.hidden = true;

  const title = el("div", "hud-settings-title");
  title.textContent = "Settings";

  const sliders = MIXER.map(([key, label, testId]) => ({ key, ...slider(label, testId) }));

  const flick = toggle("Flick to throw", "flick");
  const flickNote = el("div", "hud-setting-note", "flick-note");
  flickNote.textContent =
    "Hold the button, push up and let go, or flick the right stick up. A straight, quick push flies true.";
  const mute = toggle("Mute", "mute");
  const motion = toggle("Reduce motion", "reduced-motion");
  const note = el("div", "hud-setting-note");
  note.textContent = "No camera shake or hit pause, and calmer callouts.";

  const desktop = desktopBridge(win);
  const display = desktop === null ? null : createDisplaySettings(desktop.display, win);

  const notKept = el("div", "hud-setting-note hud-settings-not-kept", "settings-not-kept");
  notKept.setAttribute("role", "status");
  notKept.textContent = "Oche can't save your settings here, so they only last until you close it.";
  const reset = onResetProgress === undefined ? null : createResetProgress(onResetProgress);

  panel.append(
    title,
    ...sliders.map((s) => s.row),
    mute.row,
    flick.row,
    flickNote,
    motion.row,
    note,
    ...(display?.rows ?? []),
    notKept,
    ...(reset === null ? [] : [reset.element]),
  );
  // The gear comes first, for the tab order. The stylesheet draws the panel above it.
  box.append(gear, panel);
  parent.append(box);

  const sync = (): void => {
    const s = settings.get();
    for (const { key, input, value } of sliders) {
      input.value = String(s[key]);
      value.textContent = String(s[key]);
    }
    mute.input.checked = s.muted;
    flick.input.checked = s.throwing === "flick";
    motion.input.checked = settings.reducedMotion();
    box.dataset.muted = String(s.muted || s.volume === 0);
    notKept.hidden = settings.kept() && desktop?.display.get().kept !== false;
  };
  sync();
  const unsubscribe = settings.subscribe(sync);
  const stopDisplay = desktop?.display.onChange(sync);

  for (const { key, input } of sliders) {
    input.addEventListener("input", () => settings.drag({ [key]: Number(input.value) }));
  }
  mute.input.addEventListener("change", () => settings.update({ muted: mute.input.checked }));
  flick.input.addEventListener("change", () =>
    settings.update({ throwing: flick.input.checked ? "flick" : "click" }),
  );
  motion.input.addEventListener("change", () =>
    settings.update({ reducedMotion: motion.input.checked }),
  );

  let open = false;
  const setOpen = (next: boolean): void => {
    if (next === open) return;
    open = next;
    panel.hidden = !open;
    box.dataset.open = String(open);
    gear.setAttribute("aria-expanded", String(open));
    reset?.close();
    if (open) sliders[0]?.input.focus();
    else blurInside();
  };
  const blurInside = (): void => {
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && box.contains(focused)) focused.blur();
  };
  const goBack = (): void => {
    // At the question it is a no to it.
    if (reset?.back() === true) return;
    setOpen(false);
    blurInside();
  };
  /** The stops Tab cycles through while the panel is open. */
  const stops = (): readonly HTMLElement[] => [
    gear,
    ...sliders.map((s) => s.input),
    mute.input,
    flick.input,
    motion.input,
    ...(display?.stops ?? []),
    ...(reset?.stops() ?? []),
  ];
  gear.addEventListener("click", () => setOpen(!open));

  // A press on the gear or the panel is not a throw, and keys typed into it don't play.
  const stop = (e: Event): void => e.stopPropagation();
  box.addEventListener("pointerdown", stop);
  box.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      goBack();
    } else if (e.key === "Tab" && open) {
      const all = stops();
      const at = all.indexOf(document.activeElement as HTMLElement);
      const next = all[(at + (e.shiftKey ? -1 : 1) + all.length) % all.length];
      if (next !== undefined) {
        e.preventDefault();
        next.focus();
      }
    }
  });

  // While it is open, a press anywhere else only closes it. This listens on the window before
  // anything else hears the press, so the press never reaches the game.
  const onOutside = (e: PointerEvent): void => {
    if (!open || !(e.target instanceof Node) || box.contains(e.target)) return;
    e.stopPropagation();
    setOpen(false);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (open && e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };
  win.addEventListener("pointerdown", onOutside, { capture: true });
  win.addEventListener("keydown", onKey);

  return {
    element: box,
    isOpen: () => open,
    open: () => setOpen(true),
    close: () => setOpen(false),
    back: goBack,
    layer: { element: panel, shown: () => open, first: () => sliders[0]?.input },
    dispose() {
      unsubscribe();
      stopDisplay?.();
      display?.dispose();
      win.removeEventListener("pointerdown", onOutside, { capture: true });
      win.removeEventListener("keydown", onKey);
      box.remove();
    },
  };
}

/** The mixer's sliders, in order: the setting, its label and its test ID. */
const MIXER = [
  ["volume", "Master", "volume"],
  ["effects", "Effects", "volume-effects"],
  ["music", "Music", "volume-music"],
  ["crowd", "Crowd", "volume-crowd"],
] as const;

function slider(
  label: string,
  testId: string,
): { row: HTMLElement; input: HTMLInputElement; value: HTMLElement } {
  const { row } = settingRow(label);
  row.classList.add("hud-setting-volume");
  const input = el("input", "hud-volume", testId);
  input.type = "range";
  input.min = "0";
  input.max = "100";
  input.step = "1";
  const value = el("output", "hud-volume-value", `${testId}-value`);
  row.append(input, value);
  return { row, input, value };
}

/** A gear: a ring with eight teeth around a hole. */
const GEAR_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" fill-rule="evenodd" d="${gearPath()}"/></svg>`;

function gearPath(): string {
  const teeth = 8;
  const outer = 10.5;
  const inner = 7.8;
  const hole = 3.4;
  const points: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * 2 * Math.PI;
    const step = (2 * Math.PI) / teeth;
    for (const [r, da] of [
      [inner, -step * 0.5],
      [outer, -step * 0.2],
      [outer, step * 0.2],
      [inner, step * 0.5],
    ] as const) {
      points.push(
        `${(12 + r * Math.sin(a + da)).toFixed(2)} ${(12 - r * Math.cos(a + da)).toFixed(2)}`,
      );
    }
  }
  const ring = `M${points.join(" L")} Z`;
  const circle = `M${12 - hole} 12 a${hole} ${hole} 0 1 0 ${2 * hole} 0 a${hole} ${hole} 0 1 0 ${-2 * hole} 0 Z`;
  return `${ring} ${circle}`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  testId?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className !== "") element.className = className;
  if (testId !== undefined) element.dataset.testid = testId;
  return element;
}
