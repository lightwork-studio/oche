import type { Page } from "@playwright/test";
import { advance, drawFrame } from "./support";

/** The buttons of the browser's standard gamepad layout, by the place a player finds them. */
export const PAD = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  leftBumper: 4,
  rightBumper: 5,
  leftTrigger: 6,
  rightTrigger: 7,
  menu: 9,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
} as const;

interface FakePad {
  id: string;
  connected: boolean;
  readonly axes: number[];
  readonly values: number[];
}

declare global {
  interface Window {
    __pad?: FakePad;
  }
}

/**
 * Puts a gamepad on the page, from its next load on, that only does what the test tells it. `other` makes it
 * a device that isn't a gamepad, with its axes where they rest.
 */
export async function plugIn(
  page: Page,
  id = "Xbox 360 Controller",
  other: { readonly axes: readonly number[] } | null = null,
): Promise<void> {
  await page.addInitScript(
    ({ id, other }) => {
      const axes = [...(other?.axes ?? [0, 0, 0, 0])];
      const pad: FakePad = { id, connected: true, axes, values: Array(other ? 0 : 17).fill(0) };
      window.__pad = pad;
      // A new object each time, as a browser gives a page the pad's state at that moment.
      navigator.getGamepads = () => [
        pad.connected
          ? ({
              id: pad.id,
              index: 0,
              connected: true,
              mapping: other === null ? "standard" : "",
              timestamp: performance.now(),
              axes: [...pad.axes],
              buttons: pad.values.map((value) => ({
                value,
                pressed: value > 0,
                touched: value > 0,
              })),
            } as unknown as Gamepad)
          : null,
      ];
    },
    { id, other },
  );
}

/** Holds a button down, or lets it go. The game sees it when it next looks. */
export async function hold(page: Page, button: number, value = 1): Promise<void> {
  await page.evaluate(
    ([button, value]) => {
      const pad = window.__pad;
      if (pad === undefined) throw new Error("no gamepad is plugged in");
      pad.values[button] = value;
    },
    [button, value] as const,
  );
}

/** Pushes the left stick, right and up counting up. */
export async function lean(page: Page, x: number, y: number): Promise<void> {
  await page.evaluate(
    ([x, y]) => {
      const pad = window.__pad;
      if (pad === undefined) throw new Error("no gamepad is plugged in");
      pad.axes[0] = x;
      pad.axes[1] = -y;
    },
    [x, y] as const,
  );
}

/** Unplugs the gamepad, or plugs it back in. */
export async function connect(page: Page, connected: boolean): Promise<void> {
  await page.evaluate((connected) => {
    if (window.__pad !== undefined) window.__pad.connected = connected;
  }, connected);
}

/** Has the game look at the gamepad in a new frame, without moving its time on. */
export async function look(page: Page): Promise<void> {
  await drawFrame(page);
  await advance(page, 0);
  await drawFrame(page);
}

/** Presses a button and lets it go, both long enough for the game to see. */
export async function tap(page: Page, button: number): Promise<void> {
  await hold(page, button);
  await look(page);
  await hold(page, button, 0);
  await look(page);
}

/** The test ID of what has the focus, or null for nothing. */
export function focused(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const { activeElement } = document;
    return activeElement === document.body
      ? null
      : (activeElement?.getAttribute("data-testid") ?? activeElement?.className ?? null);
  });
}

/** Whether what has the focus is on screen and drawn with a ring around it. */
export function focusShows(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const { activeElement } = document;
    if (activeElement === null || activeElement === document.body) return false;
    const box = activeElement.getBoundingClientRect();
    const middle = [box.left + box.width / 2, box.top + box.height / 2] as const;
    const at = document.elementFromPoint(...middle);
    const onTop = at !== null && (activeElement.contains(at) || at.contains(activeElement));
    // A slider has the ring around its whole row.
    const ringed = [activeElement, activeElement.closest(".hud-setting")].some((e) => {
      const style = e === null ? null : getComputedStyle(e);
      return style?.outlineStyle === "solid" && Number.parseFloat(style.outlineWidth) >= 1;
    });
    return onTop && (ringed || getComputedStyle(activeElement).boxShadow !== "none");
  });
}
