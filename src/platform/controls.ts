import type { Vec2 } from "../core/vec2";
import {
  bindingOf,
  bindingsRevision,
  type Control,
  mouseCode,
  type PadKind,
  STICKS,
} from "./bindings";
import { type FlickResult, flickResult, readFlick, type Sample } from "./flick";
import type { PadTracker } from "./gamepad";
import type { InputTracker } from "./input";

/**
 * The player's hands: what the mouse, the keyboard and the gamepad come to at the oche and in the menus.
 *
 * At the oche (`step`) it is one throw input, whatever it came from: where the player points, whether they
 * hold their breath, and a throw. There are two ways to throw, and the player picks one in the settings:
 *
 * - **Click:** the mouse button, a key of the player's choice or the right trigger throws at once.
 * - **Flick:** a push throws (`flick.ts`). While the mouse button is held the aim stands still, so the
 *   push doesn't move it, and after the throw it stays where it was: what the push moved the mouse is
 *   worked off bit by bit as the player aims again (`CATCH_UP`).
 *
 * With the gamepad the left stick moves the aim across the board from where it is, faster the further it
 * is pushed, and the aim stays where it is let go.
 *
 * In the menus (`menu`) it is the gamepad's presses. The keyboard's go to the page as events.
 *
 * `device` is what the player used last, for the prompts.
 */
export interface Controls {
  /** Looks at the gamepad and at what was used last. Call it before every step and every frame. */
  poll(): void;
  readonly device: Device;
  /** Whose names the gamepad's buttons go by, also while there is none. */
  readonly pad: PadKind;
  /** Whether the gamepad the player was using has gone, since the last call. */
  lost(): boolean;
  /** What the player does at the oche in one step. */
  step(dtMs: number, at: OcheView): ThrowInput;
  /**
   * What the gamepad pressed in the menus since the last call. `waits` says that a screen is up, so a
   * button that also throws at the oche throws nothing by what it does there.
   */
  menu(waits?: boolean): readonly MenuPress[];
  /**
   * Hands the next button of the gamepad to `heard`, once, in place of what it does: the settings ask for
   * one to put a control on. Null stops waiting for it.
   */
  listen(heard: ((button: number) => void) | null): void;
  readonly view: ControlsView;
}

export type Device = "mouse" | "gamepad";
export type Scheme = "click" | "flick";

export interface OcheView {
  /** Whether the oche is the player's: no screen waits and nothing is paused. */
  readonly open: boolean;
  /** Where the aim is now. */
  readonly aim: Vec2;
  /** The board point under a place in the view, or null off the board's plane. */
  toBoard(pointer: { readonly x: number; readonly y: number }): Vec2 | null;
}

export interface ThrowInput {
  readonly aim: Vec2 | null;
  readonly breathe: boolean;
  readonly throw: boolean;
  /** Where a flick sends the dart from the reticle, in millimetres. */
  readonly push: Vec2;
  /** Whether a throwing button went down at all, a throw or not. */
  readonly pressed: boolean;
}

/** A gamepad press in a menu. */
export type MenuPress = Extract<
  Control,
  | "up"
  | "down"
  | "left"
  | "right"
  | "confirm"
  | "back"
  | "pause"
  | "reroll"
  | "onward"
  | "pageLeft"
  | "pageRight"
>;

const MOVES = ["up", "down", "left", "right"] as const;
const PRESSES = [
  "confirm",
  "back",
  "pause",
  "reroll",
  "onward",
  "pageLeft",
  "pageRight",
] as const satisfies readonly MenuPress[];

/** What the player should know of their controls, for the prompts and the reticle. */
export interface ControlsView {
  readonly device: Device;
  readonly pad: PadKind;
  readonly scheme: Scheme;
  /** Whether the dart is gripped for a flick. */
  readonly gripped: boolean;
  /** How the last flick went, for `SAID_MS` after it, or `short` for one that threw nothing. */
  readonly said: Pick<FlickResult, "speed" | "side"> | "short" | null;
}

/** The shortest push with the mouse, as a share of the window's height. */
export const MOUSE_PUSH = 0.05;
/** The shortest push of a stick, whose whole way is 2, and how far up it throws. */
export const STICK_PUSH = 0.7;
const STICK_TOP = 0.8;
/** How far down the stick has to come before it throws again. */
const STICK_BACK = 0.4;
/** How long of a push is kept, in milliseconds. */
const KEPT_MS = 1500;
/** How long how a flick went stays on show, in milliseconds of play. */
export const SAID_MS = 1600;
/** How much of each move after a flick goes to catching the aim up with the mouse. */
const CATCH_UP = 0.35;
/** How fast a full stick moves the aim, in millimetres a second, and how far from the middle it goes. */
export const STICK_SPEED = 430;
export const STICK_REACH = 225;
/** How far a stick goes to count as a direction in a menu, and back to count as let go. */
const MOVE_AT = 0.6;
const MOVE_OFF = 0.4;
/** How long a direction is held before it repeats, and how often then, in milliseconds. */
const REPEAT_AFTER_MS = 420;
const REPEAT_MS = 130;

const NO_PUSH: Vec2 = Object.freeze({ x: 0, y: 0 });

export interface ControlsOptions {
  readonly input: InputTracker;
  readonly pads: PadTracker;
  readonly scheme: () => Scheme;
  /** The time the samples are in, in milliseconds. */
  readonly now?: () => number;
}

export function createControls(options: ControlsOptions): Controls & { dispose(): void } {
  const { input, pads, scheme } = options;
  const now = options.now ?? (() => performance.now());

  let device: Device = "mouse";
  let pad: PadKind = "xbox";
  let gone = false;
  let padTouches = pads.touches;
  let handTouches = input.touches ?? 0;

  /** The mouse's push while its button is held. */
  let grip: { samples: Sample[]; readonly at: { x: number; y: number } | null } | null = null;
  /** The push let go since the last step: what it was, or null for none worth a throw. */
  let released: { readonly result: FlickResult | null } | null = null;
  /** How far the mouse is from where the aim still is, after a flick. */
  let offset = NO_PUSH;
  let lastPointer: { readonly x: number; readonly y: number } | null = null;
  /** Where the stick has moved the aim to. A hazard may have the aim itself lag behind. */
  let stickAim: Vec2 | null = null;
  /** Whether the player may throw, as of the last step. */
  let open = false;
  /** How often what throws has been pressed. */
  const throwPresses = (): number =>
    bindingOf("throw").keys.reduce((n, code) => n + input.presses(code), 0);
  const throws = (code: string | null): boolean =>
    code !== null && bindingOf("throw").keys.includes(code);
  let clicks = throwPresses();
  let triggers = pads.presses("throw");
  let bound = bindingsRevision();

  let stick: Sample[] = [];
  let armed = true;

  let said: ControlsView["said"] = null;
  let saidMs = 0;

  const stopListening = input.onPointer?.((event) => {
    if (event.type === "down" && throws(event.code)) {
      if (!open || scheme() !== "flick") return;
      grip = { samples: [event], at: aimPointer() };
      released = null;
      return;
    }
    if (grip === null) return;
    if (event.type === "move") {
      grip.samples.push(event);
      while ((grip.samples[0]?.atMs ?? 0) < event.atMs - KEPT_MS) grip.samples.shift();
    } else if (event.type === "up" && throws(event.code)) {
      grip.samples.push(event);
      const flick = readFlick(grip.samples, MOUSE_PUSH, event.atMs);
      const pointer = input.snapshot().pointer;
      offset =
        pointer === null || grip.at === null
          ? NO_PUSH
          : { x: pointer.x - grip.at.x, y: pointer.y - grip.at.y };
      lastPointer = pointer;
      grip = null;
      released = { result: flick === null ? null : flickResult(flick) };
    } else if (event.type === "cancel") {
      grip = null;
    }
  });

  /** Where the mouse points, as far as the aim is concerned. */
  const aimPointer = (): { x: number; y: number } | null => {
    const { pointer } = input.snapshot();
    return pointer === null ? null : { x: pointer.x - offset.x, y: pointer.y - offset.y };
  };
  const catchUp = (): void => {
    const { pointer } = input.snapshot();
    if (pointer !== null && lastPointer !== null) {
      const moved = Math.hypot(pointer.x - lastPointer.x, pointer.y - lastPointer.y);
      const away = Math.hypot(offset.x, offset.y);
      const left = Math.max(0, away - moved * CATCH_UP);
      offset = left === 0 ? NO_PUSH : { x: (offset.x * left) / away, y: (offset.y * left) / away };
    }
    lastPointer = pointer;
  };

  /** The stick's push that got to the top in this step, or null. */
  const stickFlick = (): FlickResult | null => {
    const { x, y } = pads.stick(STICKS.flick);
    const atMs = now();
    stick.push({ x, y, atMs });
    while ((stick[0]?.atMs ?? 0) < atMs - KEPT_MS) stick.shift();
    if (!armed) {
      if (Math.hypot(x, y) > STICK_BACK) return null;
      armed = true;
      stick = [{ x, y, atMs }];
      return null;
    }
    if (y < STICK_TOP) return null;
    armed = false;
    const flick = readFlick(stick, STICK_PUSH, atMs);
    // A stick goes all the way however it is pushed, so it can't be pushed too hard.
    if (flick === null) return null;
    const result = flickResult(flick);
    return result.speed === "hard"
      ? { ...result, speed: "clean", push: { x: result.push.x, y: 0 } }
      : result;
  };

  const seen = new Map<MenuPress, number>();
  /** The directions held in the menus, and when each repeats. */
  const holding = new Map<(typeof MOVES)[number], number>();
  const leaning = (move: (typeof MOVES)[number], was: boolean): boolean => {
    const { x, y } = pads.stick(STICKS.aim);
    const by = { up: y, down: -y, left: -x, right: x }[move];
    const across = move === "up" || move === "down" ? Math.abs(x) : Math.abs(y);
    return by > (was ? MOVE_OFF : MOVE_AT) && by > across;
  };

  let heard: ((button: number) => void) | null = null;
  let heardDowns = 0;
  /**
   * A press before the controls moved to other buttons was never one of what they do now, and neither is
   * the one the settings were given: a direction it holds down waits until it is let go.
   */
  const startOver = (): void => {
    clicks = throwPresses();
    triggers = pads.presses("throw");
    grip = null;
    for (const press of PRESSES) seen.set(press, pads.presses(press));
    for (const move of MOVES) {
      seen.set(move, pads.presses(move));
      if (pads.held(move)) holding.set(move, Number.POSITIVE_INFINITY);
    }
  };

  return {
    poll() {
      pads.poll();
      if (bound !== bindingsRevision()) {
        bound = bindingsRevision();
        startOver();
      }
      const touched = pads.touches;
      const handled = input.touches ?? 0;
      const pushed = (["left", "right"] as const).some((side) => {
        const { x, y } = pads.stick(side);
        return Math.hypot(x, y) > 0.5;
      });
      if (handled !== handTouches) device = "mouse";
      if (touched !== padTouches || pushed) device = "gamepad";
      padTouches = touched;
      handTouches = handled;
      if (pads.kind !== null) pad = pads.kind;
      else if (device === "gamepad") {
        device = "mouse";
        gone = true;
      }
    },
    get device() {
      return device;
    },
    get pad() {
      return pad;
    },
    lost() {
      const was = gone;
      gone = false;
      return was;
    },
    step(dtMs, at) {
      open = at.open;
      const flicking = scheme() === "flick";
      const clicked = throwPresses() > clicks;
      clicks = throwPresses();
      const triggered = pads.presses("throw") > triggers;
      triggers = pads.presses("throw");
      if (!open || !flicking) {
        // A push begun before a screen came up is over, and the mouse points where it is again.
        grip = null;
        offset = NO_PUSH;
      }
      const pushed = released;
      released = null;
      const thrown = flicking && open ? (pushed?.result ?? stickFlick()) : null;
      if (thrown !== null || (pushed !== null && open)) {
        said = thrown === null ? "short" : { speed: thrown.speed, side: thrown.side };
        saidMs = SAID_MS;
      } else if (saidMs > 0) {
        saidMs -= dtMs;
        if (saidMs <= 0) said = null;
      }
      if (!open) said = null;

      let aim: Vec2 | null;
      if (device === "gamepad") {
        const { x, y } = pads.stick(STICKS.aim);
        const speed = (Math.hypot(x, y) * STICK_SPEED * dtMs) / 1000;
        const from = stickAim ?? at.aim;
        const next = { x: from.x + x * speed, y: from.y + y * speed };
        const r = Math.hypot(next.x, next.y);
        stickAim =
          r <= STICK_REACH || speed === 0
            ? next
            : { x: (next.x * STICK_REACH) / r, y: (next.y * STICK_REACH) / r };
        aim = stickAim;
      } else {
        stickAim = null;
        catchUp();
        const pointer = grip === null ? aimPointer() : grip.at;
        aim = pointer === null ? null : at.toBoard(pointer);
      }
      const { keys, buttons } = input.snapshot();
      const down = [...keys, ...buttons.map(mouseCode)];
      return {
        aim,
        breathe: bindingOf("breathe").keys.some((k) => down.includes(k)) || pads.held("breathe"),
        throw: open && (flicking ? thrown !== null : clicked || triggered),
        push: thrown?.push ?? NO_PUSH,
        pressed: clicked || triggered || thrown !== null,
      };
    },
    listen(next) {
      heard = next;
      heardDowns = pads.downs;
    },
    menu(waits = false) {
      const presses: MenuPress[] = [];
      if (heard !== null) {
        const button = pads.downs > heardDowns ? pads.lastButton : null;
        startOver();
        if (button !== null) {
          const tell = heard;
          heard = null;
          tell(button);
        }
        return presses;
      }
      if (waits) triggers = pads.presses("throw");
      for (const press of PRESSES) {
        const count = pads.presses(press);
        if (count > (seen.get(press) ?? 0)) presses.push(press);
        seen.set(press, count);
      }
      const at = now();
      for (const move of MOVES) {
        const count = pads.presses(move);
        const fresh = count > (seen.get(move) ?? 0);
        seen.set(move, count);
        const due = holding.get(move);
        const held = pads.held(move) || leaning(move, due !== undefined);
        if (fresh || (held && due === undefined)) {
          presses.push(move);
          holding.set(move, at + REPEAT_AFTER_MS);
        } else if (held && due !== undefined && at >= due) {
          presses.push(move);
          holding.set(move, at + REPEAT_MS);
        }
        if (!held) holding.delete(move);
      }
      return presses;
    },
    get view() {
      return { device, pad, scheme: scheme(), gripped: grip !== null, said };
    },
    dispose() {
      stopListening?.();
    },
  };
}
