import type { Vec2 } from "../core/vec2";
import {
  bindingOf,
  bindingsInUse,
  type Control,
  mouseCode,
  type PadKind,
  STICKS,
} from "./bindings";
import {
  type FlickResult,
  flickResult,
  MAX_LEAN,
  neverHard,
  readFlick,
  type Sample,
} from "./flick";
import type { PadTracker } from "./gamepad";
import type { InputTracker } from "./input";

/**
 * The player's hands: what the mouse, the keyboard and the gamepad come to at the oche and in the menus.
 *
 * At the oche (`step`) it is one throw input, whatever it came from: where the player points, whether they
 * hold their breath, and a throw. There are two ways to throw, and the player picks one in the settings:
 *
 * - **Click:** the mouse button, a key of the player's choice or the right trigger throws at once.
 * - **Flick:** a push throws (`flick.ts`). While the mouse button is held the aim stands still and the
 *   pointer is held in its place, so after the throw both are where they were and the player aims on from
 *   there. Where the browser doesn't hold the pointer, the push moves it away from the aim. The way back
 *   to where the push began then moves the pointer only, and going on away from there brings the aim along
 *   and closer (`CATCH_UP`).
 *
 * With the gamepad the left stick moves the aim across the board from where it is, faster the further it
 * is pushed, and the aim stays where it is let go.
 *
 * In the menus (`menu`) it is the gamepad's presses. The keyboard's go to the page as events.
 *
 * `device` is what the player used last, for the prompts. A nudge of the mouse isn't use, and while a stick
 * is out of its middle the mouse has to be clicked to take over.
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
   * Says that the game could take a throw in the step just made, and took it if there was one. Only then
   * does the player hear how their flick went.
   */
  answered(): void;
  /**
   * Says that the press of the step just made was for something else than a throw, such as skipping what is
   * on show. It is no grip then: nothing is thrown by it, however long it is held and wherever it goes.
   */
  spend(): void;
  /** The game is paused and makes no steps: a push is over, and no press is for the oche. */
  rest(): void;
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
  /** Whether the oche is the player's: no screen waits, the settings are shut and nothing is paused. */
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
  /**
   * How the last flick went, for `SAID_MS` after it: `short` for one that threw nothing, and `edge` if the
   * top of the screen left no room for it.
   */
  readonly said: Pick<FlickResult, "speed" | "side"> | "short" | "edge" | null;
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
/** How much faster the aim follows a pointer that moves on away from it, after a push that moved it there. */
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

  // Every scene has controls of its own, and the player still has the same thing in their hands.
  let device: Device = pads.leads ? "gamepad" : "mouse";
  let pad: PadKind = "xbox";
  let gone = false;
  let padTouches = pads.touches;
  let handTouches = input.touches ?? 0;
  let handMoves = input.moves ?? 0;

  /** The mouse's push while its button is held. */
  let grip: {
    readonly samples: Sample[];
    /** Where the aim stands. */
    readonly at: { x: number; y: number } | null;
    /** From when on no edge could stop the push, or null for never. */
    freeFromMs: number | null;
  } | null = null;
  /** The push let go since the last step: what it was, or null for none worth a throw. */
  let released: { readonly result: FlickResult | "short" | "edge" } | null = null;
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
  let clicks = 0;
  let triggers = 0;
  let bound = bindingsInUse();

  let stick: Sample[] = [];
  let armed = true;

  /** How the flick of the last step went, until the game says whether it could take one. */
  let pending: ControlsView["said"] = null;
  let said: ControlsView["said"] = null;
  let saidMs = 0;

  const stopListening = input.onPointer?.((event) => {
    if (event.type === "down" && throws(event.code)) {
      if (!open || scheme() !== "flick" || event.control) return;
      grip = { samples: [{ x: 0, y: 0, atMs: event.atMs }], at: aimPointer(), freeFromMs: null };
      released = null;
      input.hold?.();
      return;
    }
    if (grip === null) {
      if (event.type === "move") catchUp();
      return;
    }
    if (event.type === "cancel") {
      drop();
      return;
    }
    if (event.type === "down" || (event.type === "up" && !throws(event.code))) return;
    // Over the top edge nothing says how far the hand still goes up, so how far it goes aside says nothing
    // of its lean either.
    const over = !event.free && (input.snapshot().pointer?.y ?? 1) <= 0;
    const { samples } = grip;
    const last = samples.at(-1) ?? { x: 0, y: 0, atMs: event.atMs };
    if (!event.free) grip.freeFromMs = null;
    else if (grip.freeFromMs === null) grip.freeFromMs = last.atMs;
    samples.push({ x: last.x + (over ? 0 : event.dx), y: last.y + event.dy, atMs: event.atMs });
    if (event.type === "move") {
      while ((samples[0]?.atMs ?? 0) < event.atMs - KEPT_MS) samples.shift();
      return;
    }
    const flick = readFlick(samples, MOUSE_PUSH, event.atMs);
    const free = flick !== null && grip.freeFromMs !== null && grip.freeFromMs <= flick.fromMs;
    drop();
    if (flick === null) released = { result: over ? "edge" : "short" };
    else released = { result: free ? flickResult(flick) : neverHard(flickResult(flick)) };
  });

  /** Ends the grip, with the aim where it is however far the pointer went. */
  const drop = (): void => {
    if (grip === null) return;
    const { pointer } = input.snapshot();
    offset =
      pointer === null || grip.at === null
        ? NO_PUSH
        : { x: pointer.x - grip.at.x, y: pointer.y - grip.at.y };
    lastPointer = pointer;
    grip = null;
    input.letGo?.();
  };

  /** Where the mouse points, as far as the aim is concerned. */
  const aimPointer = (): { x: number; y: number } | null => {
    const { pointer } = input.snapshot();
    return pointer === null ? null : { x: pointer.x - offset.x, y: pointer.y - offset.y };
  };
  /**
   * After a move of the mouse, brings the pointer and the aim closer if a push took it away. On the way back
   * the pointer comes to the aim, so a hand that returns to where it was finds the aim there too.
   */
  const catchUp = (): void => {
    const { pointer } = input.snapshot();
    const away = Math.hypot(offset.x, offset.y);
    if (pointer !== null && lastPointer !== null && away > 0) {
      const { x, y } = lastPointer;
      const on = ((pointer.x - x) * offset.x + (pointer.y - y) * offset.y) / away;
      const left = Math.max(0, away - (on < 0 ? -on : on * CATCH_UP));
      offset = left === 0 ? NO_PUSH : { x: (offset.x * left) / away, y: (offset.y * left) / away };
    }
    lastPointer = pointer;
  };

  /** The stick's push that got to the top in this step: how it went, `short` for no throw, or null for none. */
  const stickFlick = (): FlickResult | "short" | null => {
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
    // The top is all of the rim that a push may lean to.
    const lean = (Math.atan2(Math.abs(x), y) * 180) / Math.PI;
    if (Math.hypot(x, y) < STICK_TOP || lean > MAX_LEAN) return null;
    armed = false;
    const flick = readFlick(stick, STICK_PUSH, atMs);
    return flick === null ? "short" : neverHard(flickResult(flick));
  };

  /** A push begun before a screen came up is over, and the mouse points where it is again. */
  const leave = (): void => {
    drop();
    released = null;
    offset = NO_PUSH;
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
   * A press before these controls began, or before they moved to other buttons, was never one of what they do
   * now, and neither is the one the settings were given: a direction that is held waits until it is let go.
   */
  const startOver = (): void => {
    clicks = throwPresses();
    triggers = pads.presses("throw");
    drop();
    for (const press of PRESSES) seen.set(press, pads.presses(press));
    for (const move of MOVES) {
      seen.set(move, pads.presses(move));
      if (pads.held(move) || leaning(move, false)) holding.set(move, Number.POSITIVE_INFINITY);
    }
  };
  startOver();

  return {
    poll() {
      pads.poll();
      if (bound !== bindingsInUse()) {
        bound = bindingsInUse();
        startOver();
      }
      const touched = pads.touches;
      const handled = input.touches ?? 0;
      const moved = input.moves ?? 0;
      const out = (["left", "right"] as const).map((side) => {
        const { x, y } = pads.stick(side);
        return Math.hypot(x, y);
      });
      const resting = out.every((r) => r === 0);
      if (handled !== handTouches || (moved !== handMoves && resting)) device = "mouse";
      // A stick counts as it moves out of its middle. One that is stuck out there leaves the mouse alone.
      if (touched !== padTouches) device = "gamepad";
      padTouches = touched;
      handTouches = handled;
      handMoves = moved;
      // The gamepad took over in the middle of a push.
      if (device === "gamepad") drop();
      if (pads.kind !== null) pad = pads.kind;
      else if (device === "gamepad") {
        device = "mouse";
        gone = true;
      }
      pads.leads = device === "gamepad";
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
      if (!open || !flicking) leave();
      const pushed = released;
      released = null;
      const flicked = flicking && open ? (pushed?.result ?? stickFlick()) : null;
      const thrown = typeof flicked === "string" ? null : flicked;
      pending =
        flicked === null || typeof flicked === "string"
          ? flicked
          : { speed: flicked.speed, side: flicked.side };
      if (saidMs > 0) {
        saidMs -= dtMs;
        if (saidMs <= 0) said = null;
      }
      if (!open) said = null;

      let aim: Vec2 | null;
      if (device === "gamepad") {
        const { x, y } = pads.stick(STICKS.aim);
        // Behind a screen the stick moves the focus.
        const speed = open ? (Math.hypot(x, y) * STICK_SPEED * dtMs) / 1000 : 0;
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
    answered() {
      if (pending === null) return;
      said = pending;
      saidMs = SAID_MS;
      pending = null;
    },
    spend() {
      drop();
      released = null;
      pending = null;
    },
    rest() {
      open = false;
      leave();
      clicks = throwPresses();
      triggers = pads.presses("throw");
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
      drop();
      stopListening?.();
    },
  };
}
