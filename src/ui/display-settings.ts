import "./display-settings.css";
import type { DesktopBridge, Resolution } from "../platform/desktop";
import { settingRow, toggle } from "./setting-rows";

/**
 * The desktop build's rows in the settings panel: fullscreen, resolution and VSync. A browser has
 * none of them, so there the panel leaves them out. The shell applies and keeps the choices
 * (`electron/display.ts`), and the rows always show the state it answers with.
 *
 * F11 and Alt+Enter switch between fullscreen and a window from anywhere in the game.
 */
export interface DisplaySettings {
  readonly rows: readonly HTMLElement[];
  /** The rows' controls, in tab order. */
  readonly stops: readonly HTMLElement[];
  dispose(): void;
}

export function createDisplaySettings(
  display: DesktopBridge["display"],
  win: Window,
): DisplaySettings {
  const fullscreen = toggle("Fullscreen", "fullscreen");

  const { row: sizeRow } = settingRow("Resolution");
  const size = document.createElement("select");
  size.className = "hud-select";
  size.dataset.testid = "resolution";
  sizeRow.append(size);

  const vsync = toggle("VSync", "vsync");
  const note = document.createElement("div");
  note.className = "hud-setting-note";
  note.dataset.testid = "vsync-note";

  /** The resolutions the list shows, in its order. */
  let listed: readonly Resolution[] = [];
  const sync = (): void => {
    const state = display.get();
    fullscreen.input.checked = state.mode === "fullscreen";
    listed = state.resolutions;
    size.replaceChildren(
      ...listed.map((r) => {
        const option = document.createElement("option");
        option.textContent = `${r.width} × ${r.height}`;
        return option;
      }),
    );
    size.selectedIndex = listed.findIndex(
      (r) => r.width === state.resolution.width && r.height === state.resolution.height,
    );
    vsync.input.checked = state.vsync;
    note.dataset.pending = String(state.vsync !== state.vsyncNow);
    note.textContent =
      state.vsync === state.vsyncNow
        ? "Changing VSync takes a restart of the game."
        : `Restart the game to turn VSync ${state.vsync ? "on" : "off"}.`;
  };
  sync();
  const stopListening = display.onChange(sync);

  fullscreen.input.addEventListener("change", () => {
    display.set({ mode: fullscreen.input.checked ? "fullscreen" : "windowed" });
  });
  size.addEventListener("change", () => {
    const resolution = listed[size.selectedIndex];
    if (resolution !== undefined) display.set({ resolution });
  });
  vsync.input.addEventListener("change", () => {
    display.set({ vsync: vsync.input.checked });
  });

  // Heard before anything else, so Alt+Enter doesn't also press the focused button.
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== "F11" && !(e.key === "Enter" && e.altKey)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    display.set({ mode: display.get().mode === "fullscreen" ? "windowed" : "fullscreen" });
  };
  win.addEventListener("keydown", onKey, { capture: true });

  return {
    rows: [fullscreen.row, sizeRow, vsync.row, note],
    stops: [fullscreen.input, size, vsync.input],
    dispose() {
      stopListening();
      win.removeEventListener("keydown", onKey, { capture: true });
    },
  };
}
