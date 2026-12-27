import "./settings.css";
import { isKey, type PadKind } from "../platform/bindings";
import { desktopBridge } from "../platform/desktop";
import type { SettingsStore } from "../platform/settings";
import { createBindingRows, type ListenPad } from "./binding-rows";
import { createDisplaySettings } from "./display-settings";
import type { FocusLayer } from "./focus";
import { GAME_NAME } from "./game-name";
import type { ResetRuns } from "./progress-model";
import { createResetProgress } from "./reset-progress";
import { choice, settingNote, settingRow, toggle } from "./setting-rows";

/**
 * The settings panel: a gear button in the bottom right corner of the HUD that opens a panel with four
 * pages, each a tab. The panel has one size, so the tabs stay where they are under the pointer.
 *
 * - **Sound:** the mixer, which is the master volume and then the effects, the music and the crowd under it,
 *   and a mute switch.
 * - **Picture:** the size of the writing, the colour-blind safe colours and reduced motion, and in the desktop
 *   build the display options (`display-settings.ts`).
 * - **Game:** how the player throws, the sway assist, and in the game a way to clear the player's progress,
 *   after a question (`reset-progress.ts`).
 * - **Controls:** the keys and buttons (`binding-rows.ts`).
 *
 * Changes apply at once and are kept, a volume once its slider rests. When they can't be kept, a
 * note says so, under every page.
 *
 * The panel must never throw a dart. A press on the gear or the panel stops there, like the
 * rematch button's, and keys pressed in it stay out of the game. Escape or a click anywhere
 * outside closes it, and that click is spent on closing: it doesn't reach the board either. An
 * Escape that closes it is spent too (`preventDefault`), so it doesn't also pause the game or
 * back out of a menu.
 *
 * From the keyboard, the gear comes first in tab order, then the open page's tab and the page's controls.
 * The arrows go from tab to tab and open them, and so do the gamepad's page buttons from anywhere. Opening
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
  /** One step back, as Escape does: out of a question or a wait for a key, or out of the panel. */
  back(): void;
  /** Takes whose names the gamepad's buttons go by, and writes the keys and buttons anew. */
  showControls(pad: PadKind): void;
  /** The panel, for the focus. */
  readonly layer: FocusLayer;
  dispose(): void;
}

export interface SettingsPanelOptions {
  /** Clears the player's progress, and says whether it did. Left out, the panel doesn't offer it. */
  readonly onResetProgress?: (() => boolean) | undefined;
  /** The player's unfinished runs, for the question before that. None by default. */
  readonly resetRuns?: (() => ResetRuns) | undefined;
  /** Called as the panel opens and closes. */
  readonly onToggle?: ((open: boolean) => void) | undefined;
  /** Hands over the gamepad's next button, for the page of the controls. */
  readonly listenPad?: ListenPad | undefined;
}

/** What the panel says while the settings aren't saved, by why. */
const NOT_KEPT = {
  newer: `Your settings are from a newer version of ${GAME_NAME}, so they are kept as they are and what you change here isn't saved.`,
  storage: `${GAME_NAME} can't save your settings here, so they only last until you close it.`,
} as const;

/** Why a setting changed here won't be there next time, or null where it is kept. */
export function whyNotKept(settings: Pick<SettingsStore, "kept" | "newer">): string | null {
  if (settings.kept()) return null;
  return settings.newer() ? NOT_KEPT.newer : NOT_KEPT.storage;
}

const PAGES = [
  ["sound", "Sound"],
  ["picture", "Picture"],
  ["game", "Game"],
  ["controls", "Controls"],
] as const;
type Page = (typeof PAGES)[number][0];

export function createSettingsPanel(
  parent: HTMLElement,
  settings: SettingsStore,
  win: Window = window,
  options: SettingsPanelOptions = {},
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
  const mute = toggle("Mute", "mute");

  const textSize = choice("Text size", "text-size", [
    ["normal", "Normal"],
    ["large", "Large"],
    ["largest", "Largest"],
  ]);
  const colours = toggle("Colour-blind safe colours", "safe-colours");
  const coloursNote = settingNote("For the board's rings, the rarities and good and bad news.");
  const motion = toggle("Reduce motion", "reduced-motion");
  const motionNote = settingNote("A still camera, no hit pause, and a calmer room and callouts.");
  const desktop = desktopBridge(win);
  const display = desktop === null ? null : createDisplaySettings(desktop.display, win);

  const flick = toggle("Flick to throw", "flick");
  const flickNote = settingNote(
    "Hold, push up and let go. Straight and quick flies true.",
    "flick-note",
  );
  const sway = choice("Sway assist", "sway-assist", [
    ["off", "Off"],
    ["some", "Some"],
    ["strong", "Strong"],
  ]);
  const swayNote = settingNote(
    "Steadies your hand. Scores, unlocks and achievements all still count.",
    "sway-note",
  );
  const { onResetProgress, resetRuns = () => ({ inRun: false, saved: 0 }) } = options;
  const reset =
    onResetProgress === undefined ? null : createResetProgress(onResetProgress, resetRuns);
  const bindings = createBindingRows(settings, win, options.listenPad);

  const notKept = settingNote(NOT_KEPT.storage, "settings-not-kept");
  notKept.classList.add("hud-settings-not-kept");
  notKept.setAttribute("role", "status");

  const contents: Readonly<Record<Page, readonly HTMLElement[]>> = {
    sound: [...sliders.map((s) => s.row), mute.row],
    picture: [
      textSize.row,
      colours.row,
      coloursNote,
      motion.row,
      motionNote,
      ...(display?.rows ?? []),
    ],
    game: [flick.row, flickNote, sway.row, swayNote, ...(reset === null ? [] : [reset.element])],
    controls: [bindings.element],
  };
  const tabs = el("div", "hud-settings-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Settings");
  const pages = PAGES.map(([id, label]) => {
    const tab = el("button", "hud-settings-tab", `settings-tab-${id}`);
    tab.type = "button";
    tab.id = `hud-settings-tab-${id}`;
    tab.textContent = label;
    tab.setAttribute("role", "tab");
    const page = el("div", "hud-settings-page", `settings-page-${id}`);
    page.id = `hud-settings-page-${id}`;
    page.setAttribute("role", "tabpanel");
    page.setAttribute("aria-labelledby", tab.id);
    tab.setAttribute("aria-controls", page.id);
    page.append(...contents[id]);
    // Reaching a tab with an arrow opens it, as a click does.
    for (const type of ["click", "focus"]) tab.addEventListener(type, () => turnTo(id));
    tabs.append(tab);
    return { id, tab, page };
  });
  panel.append(title, tabs, ...pages.map((p) => p.page), notKept);
  // The gear comes first, for the tab order. The stylesheet draws the panel above it.
  box.append(gear, panel);
  parent.append(box);

  let current: Page = "sound";
  function turnTo(id: Page): void {
    if (current !== id) {
      reset?.close();
      bindings.close();
    }
    current = id;
    for (const p of pages) {
      const on = p.id === id;
      p.page.hidden = !on;
      p.tab.setAttribute("aria-selected", String(on));
      p.tab.tabIndex = on ? 0 : -1;
    }
  }
  turnTo(current);

  const sync = (): void => {
    const s = settings.get();
    for (const { key, input, value } of sliders) {
      input.value = String(s[key]);
      value.textContent = String(s[key]);
    }
    mute.input.checked = s.muted;
    flick.input.checked = s.throwing === "flick";
    motion.input.checked = settings.reducedMotion();
    colours.input.checked = s.colours === "safe";
    textSize.pick(s.textSize);
    sway.pick(s.swayAssist);
    box.dataset.muted = String(s.muted || s.volume === 0);
    const why = whyNotKept(settings);
    notKept.textContent = why ?? NOT_KEPT.storage;
    notKept.hidden = why === null && desktop?.display.get().kept !== false;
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
  colours.input.addEventListener("change", () =>
    settings.update({ colours: colours.input.checked ? "safe" : "usual" }),
  );
  textSize.input.addEventListener("change", () =>
    settings.update({ textSize: textSize.picked() ?? "normal" }),
  );
  sway.input.addEventListener("change", () =>
    settings.update({ swayAssist: sway.picked() ?? "off" }),
  );

  let open = false;
  const setOpen = (next: boolean): void => {
    if (next === open) return;
    open = next;
    panel.hidden = !open;
    box.dataset.open = String(open);
    gear.setAttribute("aria-expanded", String(open));
    reset?.close();
    bindings.close();
    turnTo("sound");
    if (open) sliders[0]?.input.focus();
    else blurInside();
    options.onToggle?.(open);
  };
  const blurInside = (): void => {
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && box.contains(focused)) focused.blur();
  };
  const goBack = (): void => {
    // At the question it is a no to it, and while a key is waited for, it stays as it is.
    if (reset?.back() === true || bindings.back()) return;
    setOpen(false);
    blurInside();
  };
  /** The stops Tab cycles through while the panel is open: what is on show and can take the focus. */
  const stops = (): readonly HTMLElement[] => [
    gear,
    ...[...panel.querySelectorAll<HTMLElement>("button, input, select")].filter(
      (e) => e.tabIndex >= 0 && e.closest("[hidden]") === null,
    ),
  ];
  gear.addEventListener("click", () => setOpen(!open));

  // A press on the gear or the panel is not a throw, and keys typed into it don't play.
  const stop = (e: Event): void => e.stopPropagation();
  box.addEventListener("pointerdown", stop);
  box.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (isKey(e, "back")) {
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
    if (open && isKey(e, "back")) {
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
    showControls: (pad) => bindings.show(pad),
    layer: {
      element: panel,
      shown: () => open,
      first: () => sliders[0]?.input,
      press(press) {
        if (press !== "pageLeft" && press !== "pageRight") return false;
        const at = PAGES.findIndex(([id]) => id === current) + (press === "pageRight" ? 1 : -1);
        pages[(at + pages.length) % pages.length]?.tab.focus();
        return true;
      },
    },
    dispose() {
      unsubscribe();
      stopDisplay?.();
      display?.dispose();
      bindings.dispose();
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
