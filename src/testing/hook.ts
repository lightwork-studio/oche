import type { App } from "../app";
import type { AudioSummary, SoundRecord } from "../audio/audio";
import type { PlaySummary } from "../core/play/play";
import type { Vec2 } from "../core/vec2";
import type { ControlsView, Scheme } from "../platform/controls";
import { BUTTON_BITS, type InputSnapshot } from "../platform/input";
import type { BindingChanges } from "../platform/remap";
import type { Colours, Seen, SwayAssist, TextSize } from "../platform/settings";
import type { BanterView } from "../render/banter";
import type { ClockMode } from "../render/loop";
import type { MomentsSummary } from "../render/moments";
import type { ShowSummary } from "../render/throw-show";
import type { VenueId } from "../render/venue";
import type { JuiceSummary, RunView } from "../render/view";
import type { HudModel } from "../ui/hud-model";
import type { AudioMeasure, AudioRequest } from "./audio-lab";
import type { LaunchParams } from "./launch";

/**
 * The test hook, `window.__oche`. Dev and test builds install it; the production build leaves it
 * out entirely. Tests drive the game through it instead of guessing at pixels.
 *
 * Keep it small and typed. Later tasks add to `TestState` as game state appears (the match, the
 * run), and add input kinds as controls appear.
 */
export interface OcheTestHook {
  /** Bumped when the hook changes in a way that breaks existing tests. */
  readonly version: 1;
  /** What the URL asked for. */
  readonly launch: LaunchParams;
  /**
   * True once the scene's assets and the page's fonts have loaded and a frame drawn with them has
   * reached the screen.
   */
  isReady(): boolean;
  /** Why the page failed to start (an unknown scenario, a load error), or null. */
  error(): string | null;
  /** A JSON-safe copy of the current state. Throws until the page is ready. */
  state(): TestState;
  /**
   * Sends input through the same DOM events a real mouse or keyboard sends. The hook remembers
   * which buttons it has pressed, so `buttons` on later events matches a real mouse.
   */
  input(event: TestInput): void;
  /**
   * Moves frozen time forward by `ms` in fixed 60 Hz steps and draws: at once, or at the next
   * display frame when this frame has drawn already. `state()` has the new state at once; the
   * HUD and the canvas show it by the next frame. Only test builds freeze time; in a dev build
   * this throws.
   */
  advance(ms: number): void;
  /**
   * Where a board point (millimetres from the centre, +y up) appears on screen, in the same 0 to 1
   * units as pointer input. Throws when the scene shows no board.
   */
  boardToViewport(point: Vec2): { x: number; y: number };
  /**
   * The board point (millimetres from the centre, +y up) under a position on screen, in the same
   * 0 to 1 units as pointer input: where the mouse would aim. Null when that line of sight never
   * meets the board's plane. Throws when the scene shows no board.
   */
  viewportToBoard(point: { x: number; y: number }): Vec2 | null;
  /**
   * Where the player's hand, sleeve and held dart are on screen, as points close together in the
   * same 0 to 1 units, or none while the hand is out of view. Throws when the scene has no hand.
   */
  handFootprint(): { readonly x: number; readonly y: number }[];
  /**
   * Renders the game's sound offline, through its own mixer, and measures it (`audio-lab.ts`).
   * It plays nothing and doesn't touch what the page plays.
   */
  renderAudio(request: AudioRequest): Promise<AudioMeasure>;
  /** Renders the sound the same way and returns it as a WAV file in base64, for the trailer. */
  recordAudio(request: AudioRequest): Promise<string>;
}

export interface TestState {
  readonly scenario: string | null;
  readonly seed: string;
  readonly clock: { readonly mode: ClockMode; readonly frame: number; readonly timeMs: number };
  readonly input: InputSnapshot;
  /** The device the player used last, how they throw and how it went. Null in scenes without a game. */
  readonly controls: ControlsView | null;
  /** The venue on stage, as last drawn. Null in scenes without one. */
  readonly venue: VenueId | null;
  /**
   * The leg at the oche: the phase, whose visit it is, scores, the visit, the checkout route, the
   * visit timer, the aim and reticle, the breath, the darts in the board with where they landed
   * and what they scored, and the result once the leg is over. Null in scenes without a game.
   */
  readonly game: PlaySummary | null;
  /** What the HUD shows, the same model it draws from. Null in scenes without a game. */
  readonly hud: HudModel | null;
  /**
   * The run: its seed, the leg at the oche, its status, the screen waiting for the player, its
   * stats, how the save loaded and how the last save went. Null outside a run (scenarios of a
   * single leg, scenes without a game).
   */
  readonly run: RunView | null;
  /** The hit-stop, camera shake and callout under way. Null in scenes without a game. */
  readonly juice: JuiceSummary | null;
  /** What the opponent is saying, or null while they say nothing and in scenes without a game. */
  readonly banter: BanterView | null;
  /**
   * The player's hand (what it does, and whether it holds a dart in view) and the marks of the darts
   * that just landed. Null in scenes without a game.
   */
  readonly show: Omit<ShowSummary, "footprint"> | null;
  /**
   * The camera's move, the crowd's reaction, how far it leans in and how lively it is, and what
   * flies. Null in scenes without a game.
   */
  readonly moments: MomentsSummary | null;
  /**
   * The sounds the game asked for, oldest first, with the game clock (`clock.timeMs`) at the
   * step that asked. They are logged whether or not the browser lets them play.
   */
  readonly sounds: readonly SoundRecord[];
  /** What the audio is doing: the scene it was told, the music's parts and the crowd's venue. */
  readonly audio: AudioSummary;
  /** The player's settings, with reduced motion resolved against the system's setting. */
  readonly settings: {
    readonly volume: number;
    readonly effects: number;
    readonly music: number;
    readonly crowd: number;
    readonly muted: boolean;
    readonly reducedMotion: boolean;
    readonly throwing: Scheme;
    readonly bindings: BindingChanges;
    readonly colours: Colours;
    readonly textSize: TextSize;
    readonly swayAssist: SwayAssist;
    readonly seen: readonly Seen[];
    readonly runSummary: string | null;
    readonly dailySummary: string | null;
  };
}

/** Pointer positions run from 0,0 at the top left of the game to 1,1 at the bottom right. */
export type TestInput =
  | {
      readonly type: "pointer-move";
      readonly x: number;
      readonly y: number;
      /** When it happened, in the page's time, for a push at a known speed. Now by default. */
      readonly atMs?: number;
    }
  | {
      readonly type: "pointer-down" | "pointer-up";
      readonly x: number;
      readonly y: number;
      /** `PointerEvent.button`: 0 primary, 1 middle, 2 secondary, 3 back, 4 forward. Default 0. */
      readonly button?: number;
      readonly atMs?: number;
    }
  | { readonly type: "key-down" | "key-up"; readonly code: string; readonly key?: string };

declare global {
  interface Window {
    __oche?: OcheTestHook;
  }
}

/** The side of the hook the boot code holds: it attaches the app and reports progress. */
export interface TestHookController {
  readonly hook: OcheTestHook;
  attach(app: App): void;
  markReady(): void;
  fail(message: string): void;
}

export function createTestHook(launch: LaunchParams): TestHookController {
  let app: App | null = null;
  let ready = false;
  let failure: string | null = null;
  /** What injected input has done with the pointer so far. */
  const pointer: InjectedPointer = { buttons: 0, at: { x: 0, y: 0 } };

  const running = (): App => {
    if (failure !== null) {
      throw new Error(`the page failed to start: ${failure}`);
    }
    if (!ready || app === null) {
      throw new Error("the page isn't ready yet; wait for isReady()");
    }
    return app;
  };

  const hook: OcheTestHook = {
    version: 1,
    launch,
    isReady: () => ready,
    error: () => failure,
    state() {
      const { loop, input, seed, view, audio, settings } = running();
      const game = view.play ? view.play() : null;
      return {
        scenario: launch.scenario,
        seed,
        clock: { mode: loop.mode, frame: loop.frame, timeMs: loop.timeMs },
        input: input.snapshot(),
        controls: view.controls ? view.controls() : null,
        venue: view.venue ? view.venue() : null,
        game,
        hud: view.hud ? view.hud() : null,
        run: view.run ? view.run() : null,
        juice: view.juice ? view.juice() : null,
        banter: view.banter ? view.banter() : null,
        show: showState(view.show?.()),
        moments: view.moments ? view.moments() : null,
        sounds: audio.sounds(),
        audio: audio.summary(),
        settings: { ...settings.get(), reducedMotion: settings.reducedMotion() },
      };
    },
    input(event) {
      dispatchInput(running().root, event, pointer);
    },
    advance(ms) {
      const { loop } = running();
      if (loop.mode !== "manual") {
        throw new Error("time runs in real time in this build; only test builds freeze it");
      }
      loop.advance(ms);
    },
    boardToViewport(point) {
      const { view } = running();
      if (!view.boardToViewport) {
        throw new Error("this scene shows no board");
      }
      return view.boardToViewport(point);
    },
    viewportToBoard(point) {
      const { view } = running();
      if (!view.viewportToBoard) {
        throw new Error("this scene shows no board");
      }
      return view.viewportToBoard(point);
    },
    handFootprint() {
      const { view } = running();
      if (!view.show) {
        throw new Error("this scene has no hand");
      }
      return view.show().footprint();
    },
    async renderAudio(request) {
      const { renderAudio } = await import("./audio-lab");
      return renderAudio(request);
    },
    async recordAudio(request) {
      const { recordAudio } = await import("./audio-lab");
      return recordAudio(request);
    },
  };

  return {
    hook,
    attach(a) {
      app = a;
    },
    markReady() {
      ready = true;
    },
    fail(message) {
      failure = message;
    },
  };
}

/** The JSON-safe part of what the scene says of the hand and the marks. */
function showState(show: ShowSummary | undefined): TestState["show"] {
  if (show === undefined) return null;
  const { hand, dartInHand, landings } = show;
  return { hand, dartInHand, landings };
}

interface InjectedPointer {
  /** The `PointerEvent.buttons` mask of the buttons held down. */
  buttons: number;
  /** Where it was last, in client pixels. It comes in from the page's corner. */
  at: { readonly x: number; readonly y: number };
}

function dispatchInput(root: HTMLElement, event: TestInput, pointer: InjectedPointer): void {
  switch (event.type) {
    case "pointer-move":
    case "pointer-down":
    case "pointer-up": {
      if (!Number.isFinite(event.x) || !Number.isFinite(event.y)) {
        throw new RangeError(`pointer input needs finite x and y, got ${event.x}, ${event.y}`);
      }
      const rect = root.getBoundingClientRect();
      const clientX = rect.left + event.x * rect.width;
      const clientY = rect.top + event.y * rect.height;
      const target = document.elementFromPoint(clientX, clientY) ?? root;
      // A move reports no button change (-1); down and up name the button that changed.
      const button = event.type === "pointer-move" ? -1 : (event.button ?? 0);
      const before = pointer.buttons;
      if (event.type !== "pointer-move") {
        const bit = BUTTON_BITS[button];
        if (bit === undefined) {
          throw new RangeError(`unknown pointer button ${button}`);
        }
        pointer.buttons =
          event.type === "pointer-down" ? pointer.buttons | bit : pointer.buttons & ~bit;
      }
      // A mouse says "down" for the first of its buttons and "up" for the last. Between them it moves.
      const others = event.type === "pointer-down" ? before : pointer.buttons;
      const name = others === 0 ? event.type.replace("-", "") : "pointermove";
      const pointerEvent = new PointerEvent(name, {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX,
        clientY,
        movementX: clientX - pointer.at.x,
        movementY: clientY - pointer.at.y,
        button,
        buttons: pointer.buttons,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
      });
      if (event.atMs !== undefined) {
        Object.defineProperty(pointerEvent, "timeStamp", { value: event.atMs });
      }
      pointer.at = { x: clientX, y: clientY };
      target.dispatchEvent(pointerEvent);
      return;
    }
    case "key-down":
    case "key-up": {
      const target = document.activeElement ?? document.body;
      target.dispatchEvent(
        new KeyboardEvent(event.type === "key-down" ? "keydown" : "keyup", {
          bubbles: true,
          cancelable: true,
          composed: true,
          code: event.code,
          key: event.key ?? event.code,
        }),
      );
      return;
    }
  }
}
