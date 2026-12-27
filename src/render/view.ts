import type { AudioOut } from "../audio/audio";
import type { BoardMarks } from "../core/content/boss-rules";
import type { Profile } from "../core/meta/profile";
import type { PlaySummary } from "../core/play/play";
import type { Rng } from "../core/rng";
import type { OpponentChoice } from "../core/run/choice";
import type { RunDaily } from "../core/run/daily";
import type { RunStats, RunStatus } from "../core/run/run";
import type { ShopView } from "../core/run/shop";
import type { Vec2 } from "../core/vec2";
import type { ControlsView } from "../platform/controls";
import type { PadTracker } from "../platform/gamepad";
import type { InputTracker } from "../platform/input";
import type { LoadResult, SaveResult } from "../platform/save-slot";
import type { SettingsStore } from "../platform/settings";
import type { HudModel, HudNoticeKind } from "../ui/hud-model";
import type { BanterView } from "./banter";
import type { MomentsSummary } from "./moments";
import type { ShowSummary } from "./throw-show";
import type { VenueId } from "./venue";

/**
 * What the frame loop drives. A view owns its renderer and scene graph. It keeps all motion in
 * `update`, so a fixed sequence of time steps always gives the same picture.
 */
export interface SceneView {
  /**
   * Settles once everything the first picture needs (textures, models, fonts it loads itself)
   * has loaded. Leave it out when the scene draws completely from the start.
   */
  readonly ready?: Promise<void>;
  /** Moves animation forward by `dtMs` milliseconds. */
  update(dtMs: number): void;
  /**
   * True while the game is paused. The frame loop then takes no steps at all, so nothing moves
   * (no dart, timer, hazard or hit-stop), and the time that passes is dropped. It still calls
   * `render`.
   * Scenes that never pause leave it out.
   */
  paused?(): boolean;
  /**
   * Draws the current state, and says whether it did: it leaves what is on screen when that shows the
   * state already, unless it is asked to draw it `again`. Rendering never changes state.
   */
  render(again?: boolean): boolean;
  /** Matches the drawing buffer to the root element's new size in CSS pixels. */
  resize(width: number, height: number): void;
  /** Frees GPU resources and removes the canvas. */
  dispose(): void;
  /**
   * Where a point on the board (board space: millimetres from the centre, +y up) appears, from
   * 0,0 at the top left of the root element to 1,1 at the bottom right, the same units as pointer
   * input. Scenes without a board leave it out.
   */
  boardToViewport?(point: Vec2): { x: number; y: number };
  /**
   * The inverse of `boardToViewport`: the board point under a viewport position, on the plane of
   * the board face, or null when that line of sight never meets it.
   */
  viewportToBoard?(point: { x: number; y: number }): Vec2 | null;
  /** The venue on stage, as last drawn, for the test hook. Scenes without one leave it out. */
  venue?(): VenueId;
  /** The leg being played, for the test hook. Scenes without a game leave it out. */
  play?(): PlaySummary;
  /** What the player plays with, and how their last flick went. Scenes without a game leave it out. */
  controls?(): ControlsView;
  /** What the HUD shows, the model it draws from. Scenes without a HUD leave it out. */
  hud?(): HudModel;
  /** The run being played, for the test hook, or null outside a run. */
  run?(): RunView | null;
  /** The hit-stop, shake and callout under way, for the test hook. Scenes without them leave it out. */
  juice?(): JuiceSummary;
  /** What the opponent is saying, or null, for the test hook. Scenes without banter leave it out. */
  banter?(): BanterView | null;
  /** The player's hand and the darts' marks, for the test hook. Scenes without a hand leave it out. */
  show?(): ShowSummary;
  /** What the camera, the crowd and the air do about a big moment, for the test hook. */
  moments?(): MomentsSummary;
}

/** A run as the test hook sees it. */
export interface RunView {
  /** What tells it from every other run (`RunState.id`). */
  readonly id: string;
  readonly seed: string;
  /** The ladder index of the leg at the oche: the leg in play, or the leg just finished. */
  readonly leg: number;
  readonly status: RunStatus;
  /** The ID of the style it was started with. */
  readonly style: string;
  /**
   * The screen waiting for the player, or null while the leg is on: the title, the question before
   * a new run replaces the saved one, the starting styles, the shop, the next leg's opponent cards, the boss who waits at
   * it, or the run's summary.
   */
  readonly screen: RunScreen | null;
  /** Whether the game is paused, over the leg, the shop or the opponent cards. */
  readonly paused: boolean;
  /** Whether the title offers to continue: the save slot holds a run still being played. */
  readonly canContinue: boolean;
  /** The venue of the leg at the oche, by ID. */
  readonly venue: string;
  /** The opponent at the oche. */
  readonly opponent: string;
  /** The content ID of their habit or house rule, or null. */
  readonly quirk: string | null;
  /** The numbers it has shut for the visit on show. */
  readonly shut: readonly number[];
  /** What it marks on the board for the visit on show. */
  readonly marks: BoardMarks;
  /** The numbers whose double doesn't finish the leg for the visit on show. */
  readonly shutDoubles: readonly number[];
  readonly stats: RunStats;
  /** The content IDs of the player's upgrades, in their slots. */
  readonly upgrades: readonly string[];
  /** The levels of the upgrades above their first, by ID. */
  readonly levels: Readonly<Record<string, number>>;
  /** The IDs of the effects active in the leg at the oche, in the order they run. */
  readonly effects: readonly string[];
  /** The shop while it is open, between a won leg and the next, as the player sees it. */
  readonly shop: ShopView | null;
  /** The opponent cards of the run's leg in play, with the pick, or null without a choice. */
  readonly choice: OpponentChoice | null;
  /** The content ID of the twist of the leg at the oche, or null. */
  readonly twist: string | null;
  /** How the page found the save when it started. */
  readonly loaded: {
    readonly status: LoadResult<unknown>["status"];
    readonly from: "save" | "backup" | null;
    readonly problems: readonly string[];
  };
  /** How the last save went, or null before the first. */
  readonly saved: SaveResult | null;
  /** Saves tried since the page started. */
  readonly saves: number;
  /** The notice about the save on show, or null. */
  readonly notice: HudNoticeKind | null;
  /** Which of the player's runs this is, from 1. */
  readonly number: number;
  /** Which day's daily run it is, or null for any other run. */
  readonly daily: RunDaily | null;
  /** The content IDs of the upgrades the run can draw from. */
  readonly unlocked: readonly string[];
  /** The player's profile, with how it was found and saved, or null without one. */
  readonly profile:
    | (Profile & {
        readonly loaded: RunView["loaded"];
        readonly saved: SaveResult | null;
      })
    | null;
}

/**
 * A screen that waits for the player: the title, the question whether a new run may replace the
 * saved one, the starting styles for a new run, the record book, the shop between legs, the next leg's opponent cards, the boss who waits
 * at it, or the run's summary.
 */
export type RunScreen =
  "title" | "confirm" | "style" | "book" | "shop" | "choice" | "boss" | "summary";

/** What the juice is doing now (see `juice.ts`). */
export interface JuiceSummary {
  /** Time the game still stands still, in milliseconds. */
  readonly hitStopMs: number;
  /** How far the view is turned from rest by the shake, in radians. */
  readonly shake: { readonly x: number; readonly y: number };
  /** The callout on show, or null. */
  readonly callout: { readonly text: string; readonly tone: string; readonly you: boolean } | null;
  /** The "+N gold" floating up from a dart that paid, or null. */
  readonly gold: { readonly amount: number } | null;
}

/** What a scene gets when it starts. */
export interface SceneContext {
  /** The element the scene draws into. */
  readonly root: HTMLElement;
  /** The seed this page was started with. `rng` is seeded from it. */
  readonly seed: string;
  /** All randomness a scene uses comes from here, so a seed replays exactly. */
  readonly rng: Rng;
  readonly input: InputTracker;
  /** The gamepad, if there is one. */
  readonly pads: PadTracker;
  /** The player's settings, kept between sessions. */
  readonly settings: SettingsStore;
  /** Where sounds go. */
  readonly audio: AudioOut;
}

export type SceneFactory = (ctx: SceneContext) => SceneView;
