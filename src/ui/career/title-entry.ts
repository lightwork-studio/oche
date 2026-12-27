import { desktopBridge } from "../../platform/desktop";
import { titleTile } from "../daily-panel";
import type { FocusLayer } from "../focus";
import { button, el, overlay, text } from "../menu-parts";
import type { OnDemand } from "./on-demand";
import { createWayIn } from "./way-in";

/** What the title's tile says of the career, and what is behind it. */
export interface CareerTile {
  /** What it says until the save has been read. */
  readonly plain: string;
  /** Reads where the career stands. That may take a moment. */
  read(): string;
  /** The career's code. Left out, it is there already. */
  readonly code?: Pick<OnDemand<unknown>, "now" | "load">;
}

/** The title's way to the career: its tile, and what is said over the title when the career can't be loaded. */
export interface CareerEntry {
  readonly tile: HTMLElement;
  readonly layer: FocusLayer;
  /** The title is on show. Once it has been drawn the save is read and the career's code loaded, once. */
  shown(): void;
  /** The player does something else. Says whether they were waiting for the career, or reading that it failed. */
  leave(): boolean;
  dispose(): void;
}

const WAITING = "One moment…";

/** `title` is what the message lies over: nothing on it takes the focus or a press until that is gone. */
export function createCareerEntry(
  parent: HTMLElement,
  title: HTMLElement,
  onCareer: () => void,
  about: CareerTile | undefined,
  win: Window = window,
): CareerEntry {
  const { tile, name, line } = titleTile("open-career", () => way.press());
  name.textContent = "Career";
  /** What the tile says while nobody waits. */
  let stands = about?.plain ?? "";
  line.textContent = stands;

  const { box, card } = overlay("career-failed", "The career couldn't be loaded");
  box.classList.add("career-failed");
  const says = el("div", "hud-result-line", "career-failed-line");
  says.setAttribute("role", "alert");
  const again = button("hud-action hud-menu-button", "career-again", "Try again", () =>
    way.press(),
  );
  const back = button(
    "hud-action hud-action-quiet hud-menu-button",
    "career-failed-back",
    "Back",
    () => {
      way.leave();
    },
  );
  card.append(
    text(el("div", "hud-result-title"), "The career couldn't be loaded"),
    says,
    again,
    back,
  );
  parent.append(box);
  // It may be the connection, a newer version of the game, or a script that can't be read. A new start also
  // helps where trying again can't.
  const helps =
    desktopBridge(win) === null
      ? "Try again, or load this page again."
      : "Try again, or start the game again.";

  const way = createWayIn({
    code: about?.code,
    go: onCareer,
    onChange(state) {
      const waiting = state === "waiting";
      line.textContent = waiting ? WAITING : stands;
      tile.setAttribute("aria-busy", String(waiting));
      // Whoever tries again waits where they are.
      again.textContent = waiting ? WAITING : "Try again";
      again.setAttribute("aria-disabled", String(waiting));
      const open = state === "failed" || (waiting && !box.hidden);
      const opened = open && box.hidden;
      const back = !open && box.contains(win.document.activeElement);
      box.hidden = !open;
      title.inert = open;
      // The words stay while it waits: without them the buttons move, and a second press meets Back.
      if (!open) says.textContent = "";
      else if (!waiting) says.textContent = `${helps} Nothing you have saved has changed.`;
      if (opened) again.focus();
      if (back) tile.focus();
    },
  });

  /** Whoever presses anything else while they wait, or types something, has gone on to that. */
  const onOther = (e: Event): void => {
    if (way.state !== "waiting" || !(e.target instanceof Element)) return;
    const pressed = e.target.closest("button, input, select");
    if (pressed !== null && pressed !== tile && !box.contains(pressed)) way.leave();
  };
  for (const type of ["click", "input"]) {
    win.document.addEventListener(type, onOther, { capture: true });
  }

  let looked = false;
  return {
    tile,
    layer: { element: box, shown: () => !box.hidden, first: () => again },
    shown() {
      if (looked || about === undefined) return;
      looked = true;
      // The save is a big file and nobody should wait for it, nor for the code.
      win.requestAnimationFrame(() =>
        win.setTimeout(() => {
          if (!tile.isConnected) return;
          stands = about.read();
          if (way.state !== "waiting") line.textContent = stands;
          way.ahead();
        }),
      );
    },
    leave: () => way.leave(),
    dispose() {
      way.leave();
      for (const type of ["click", "input"]) {
        win.document.removeEventListener(type, onOther, { capture: true });
      }
      box.remove();
    },
  };
}
