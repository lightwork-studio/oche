import type { Vec2 } from "../core/vec2";
import { bindingOf, type Control, type PadKind, padKind } from "./bindings";

/**
 * The gamepad, read from the browser's Gamepad API. A gamepad sends no events, so somebody has to look:
 * the game calls `poll` before every step and every frame. Presses are counted, as the mouse's are
 * (`InputTracker.presses`), so a caller that remembers the last count sees each press once, however
 * often it looks.
 *
 * With several pads the one touched last is the player's. While the page isn't in front the pad is let
 * go, so playing something else with it throws no darts here.
 *
 * Browsers list throttles, pedals and joysticks as gamepads too. Only a pad in the browser's standard layout
 * is used, since on anything else nobody knows which axis is a stick, and a lever rests at its end. For the
 * same reason a stick counts only once it has been seen in its middle, so one that is stuck does nothing.
 */
export interface PadTracker {
  /** Reads the pad as it is now. */
  poll(): void;
  /** The pad in use, or null without one. */
  readonly kind: PadKind | null;
  /** A stick from the middle, each axis from -1 to 1 with +y up, and 0 within the dead zone. */
  stick(side: "left" | "right"): Vec2;
  /** Whether one of `control`'s buttons is down. */
  held(control: Control): boolean;
  /** How often one of `control`'s buttons has gone down since the page started. */
  presses(control: Control): number;
  /** The button that went down last, by its number, or null before the first. */
  readonly lastButton: number | null;
  /** How often any button has gone down. */
  readonly downs: number;
  /** How often the pad has been touched: a button pressed or a stick moved out of its middle. */
  readonly touches: number;
  /**
   * Whether the player used the pad last, rather than the mouse or the keyboard. The controls say so, and the
   * next scene's begin with it.
   */
  leads: boolean;
}

/** The part of a `Gamepad` the game reads. */
export interface PadState {
  readonly id: string;
  readonly index: number;
  readonly connected: boolean;
  /** `standard` when the browser knows the pad, so that its buttons and sticks are where the game looks. */
  readonly mapping: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
}

export interface PadSource {
  pads(): readonly (PadState | null)[];
  /** Whether the page is in front. */
  active(): boolean;
}

/** How far from the middle a stick counts as back in it. Worn sticks rest up to a tenth away from it. */
export const DEAD_ZONE = 0.18;
/** How far it has to go to count as moved, so one that rests at the edge of the dead zone stays quiet. */
export const LEAVES_AT = 0.24;
/** How far a trigger goes down to count as pressed, and how far up again to be let go. */
const PRESS_AT = 0.5;
const LET_GO_AT = 0.35;

const CENTRE: Vec2 = Object.freeze({ x: 0, y: 0 });

/** Which sticks of a pad have been seen in their middle. */
interface Rested {
  readonly id: string;
  left: boolean;
  right: boolean;
}

export function createPadTracker(source: PadSource): PadTracker {
  const down = new Set<number>();
  const counts = new Map<number, number>();
  let sticks = { left: CENTRE, right: CENTRE };
  /**
   * For every pad that was ever here, by its index. Pads of one model have the same name, so another one of
   * the same model in the same place is taken for the one that was there.
   */
  const rested = new Map<number, Rested>();
  let current: { readonly index: number; readonly id: string } | null = null;
  let touches = 0;
  let lastButton: number | null = null;
  let downs = 0;

  const letGo = (): void => {
    down.clear();
    sticks = { left: CENTRE, right: CENTRE };
  };

  const seeRest = (pad: PadState): void => {
    const known = rested.get(pad.index);
    const seen: Rested = known?.id === pad.id ? known : { id: pad.id, left: false, right: false };
    seen.left ||= isAtRest(pad.axes[0], pad.axes[1]);
    seen.right ||= isAtRest(pad.axes[2], pad.axes[3]);
    rested.set(pad.index, seen);
  };

  return {
    leads: false,
    poll() {
      const pads = source
        .pads()
        .filter((p): p is PadState => p?.connected === true && p.mapping === "standard");
      // All of them, so that a stick which is out as its pad takes over counts at once.
      for (const pad of pads) seeRest(pad);
      const mine = pads.find((p) => p.index === current?.index);
      // Another pad takes over once a button on it goes down.
      const other = pads.find((p) => p !== mine && p.buttons.some((b) => isDown(b, false)));
      const pad = (mine !== undefined && down.size > 0 ? mine : (other ?? mine)) ?? pads[0];
      if (pad === undefined) {
        current = null;
        letGo();
        return;
      }
      if (pad.index !== current?.index) letGo();
      current = { index: pad.index, id: pad.id };
      if (!source.active()) {
        letGo();
        return;
      }
      pad.buttons.forEach((button, i) => {
        const was = down.has(i);
        const is = isDown(button, was);
        if (is === was) return;
        if (is) {
          down.add(i);
          counts.set(i, (counts.get(i) ?? 0) + 1);
          touches++;
          downs++;
          lastButton = i;
        } else down.delete(i);
      });
      const before = sticks;
      const real = rested.get(pad.index);
      sticks = {
        left: real?.left ? stickAt(before.left !== CENTRE, pad.axes[0], pad.axes[1]) : CENTRE,
        right: real?.right ? stickAt(before.right !== CENTRE, pad.axes[2], pad.axes[3]) : CENTRE,
      };
      if (
        (before.left === CENTRE && sticks.left !== CENTRE) ||
        (before.right === CENTRE && sticks.right !== CENTRE)
      ) {
        touches++;
      }
    },
    get kind() {
      return current === null ? null : padKind(current.id);
    },
    stick: (side) => sticks[side],
    held: (control) => bindingOf(control).pad.some((b) => down.has(b)),
    presses: (control) => bindingOf(control).pad.reduce((n, b) => n + (counts.get(b) ?? 0), 0),
    get lastButton() {
      return lastButton;
    },
    get downs() {
      return downs;
    },
    get touches() {
      return touches;
    },
  };
}

function isDown({ pressed, value }: PadState["buttons"][number], was: boolean): boolean {
  // A digital button says 0 or 1. A trigger says how far it is, and `pressed` for any of it.
  const at = Number.isFinite(value) ? value : pressed ? 1 : 0;
  return at >= (was ? LET_GO_AT : PRESS_AT);
}

/** Whether a stick's two axes say it is in its middle. An axis that isn't there says nothing. */
function isAtRest(right: number | undefined, down: number | undefined): boolean {
  return right !== undefined && down !== undefined && Math.hypot(right, down) <= LEAVES_AT;
}

/**
 * A stick's place from its two axes, with the dead zone taken out and what is left stretched over it. `was`
 * says whether it was out of its middle before.
 */
function stickAt(was: boolean, right = 0, down = 0): Vec2 {
  if (!Number.isFinite(right) || !Number.isFinite(down)) return CENTRE;
  const r = Math.hypot(right, down);
  if (r <= (was ? DEAD_ZONE : LEAVES_AT)) return CENTRE;
  const length = Math.min(1, (r - DEAD_ZONE) / (1 - DEAD_ZONE));
  return { x: (right / r) * length, y: (-down / r) * length };
}

/** The gamepads of a page. Where the browser has none, or keeps them from the page, there is no pad. */
export function browserPads(win: Window): PadTracker {
  return createPadTracker({
    pads() {
      try {
        return win.navigator.getGamepads?.() ?? [];
      } catch {
        return [];
      }
    },
    active: () => win.document.hasFocus() && win.document.visibilityState !== "hidden",
  });
}
