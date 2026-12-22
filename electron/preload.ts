import { contextBridge, ipcRenderer } from "electron";
import type { DesktopBridge, DisplayState } from "../src/platform/desktop";
import { CHANNELS, type Reply } from "./ipc";
import { watchPicture } from "./picture";

/**
 * Puts `window.ocheDesktop` on the page (`src/platform/desktop.ts`). It runs sandboxed in its own
 * context, and hands the page these few functions, never `ipcRenderer` itself.
 *
 * Storage and display calls wait for the answer, as `localStorage` does: a save is a few
 * kilobytes, and the game has to know whether it was kept, also while the page is being left.
 */
function ask<T>(channel: string, ...args: readonly unknown[]): T {
  const reply: Reply<T> = ipcRenderer.sendSync(channel, ...args);
  if (!reply.ok) throw new Error(reply.message);
  return reply.value;
}

let display = ask<DisplayState>(CHANNELS.displayGet);
const listeners = new Set<() => void>();
ipcRenderer.on(CHANNELS.displayChanged, (_event, state: DisplayState) => {
  display = state;
  for (const listener of [...listeners]) listener();
});

const bridge: DesktopBridge = {
  storage: {
    read: (area, name, haste) => ask(CHANNELS.storageRead, area, name, haste),
    write: (area, name, text, haste) => ask(CHANNELS.storageWrite, area, name, text, haste),
  },
  display: {
    get: () => display,
    set(patch) {
      display = ask(CHANNELS.displaySet, patch);
      return display;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  },
  quit: () => ipcRenderer.send(CHANNELS.quit),
};

contextBridge.exposeInMainWorld("ocheDesktop", bridge);

watchPicture(window, () => ipcRenderer.send(CHANNELS.pictureGone));
