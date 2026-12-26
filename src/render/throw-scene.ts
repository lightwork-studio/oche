import * as THREE from "three";
import { type BoardModifiers, NO_MODIFIERS } from "../core/board/geometry";
import type { Hit } from "../core/board/hit-test";
import { jukebox, jukeboxTune } from "../core/content/venue-hazards";
import type { EffectPipeline, EffectStates } from "../core/effects/pipeline";
import { dartsLeft, visitDartsOf } from "../core/match/match";
import { createAimedPoints } from "../core/play/aimed-points";
import {
  boardPose,
  DEFAULT_OPPONENT,
  DEFAULT_PLAY_TIMING,
  type HazardInfo,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayEvent,
  type PlayInput,
  type PlayState,
  type PlaySummary,
  poseOf,
  type Seat,
  startPlay,
  stepPlay,
  summarizePlay,
  throwParamsOf,
} from "../core/play/play";
import { reticleShown } from "../core/play/reticle-shown";
import { createRng } from "../core/rng";
import type { Risk } from "../core/run/choice";
import type { ShopAction, ShopResult } from "../core/run/shop";
import { DEFAULT_THROW_PARAMS, type ThrowParams } from "../core/throw/thrower";
import { createControls } from "../platform/controls";
import { SWAY_LEFT } from "../platform/settings";
import { createHud, type Hud, type HudOptions } from "../ui/hud";
import { type HudModel, type HudRunInput, hudModel } from "../ui/hud-model";
import { type HudGuideInput, withGuideOn } from "../ui/lesson-model";
import type { ResetRuns } from "../ui/progress-model";
import { createUiSounds } from "../ui/ui-sounds";
import { aimPointsShown, createAimPointsOverlay } from "./aim-points";
import {
  BANTER_START,
  type BanterState,
  banterMoment,
  banterView,
  quiet,
  say,
  stepBanter,
} from "./banter";
import { MM } from "./board/board-mesh";
import { boardOnShow, widestRadius } from "./board/changeover";
import { createShutShade } from "./board/shut-shade";
import { createStage } from "./board-scene";
import { opponentReleasePoint, releasePoint } from "./camera";
import { compileAhead } from "./compile-ahead";
import type { DailyView } from "./daily-game";
import {
  createDartKit,
  dartPoses,
  type FlightPath,
  flightPath,
  moveWithBoard,
  placeDarts,
  swingWithBoard,
} from "./dart";
import { lightLevel } from "./flicker";
import { flightScale } from "./hand/hand-view";
import { createHazardShow } from "./hazards/hazard-show";
import { iceOnShow } from "./hazards/ice";
import {
  applyCues,
  type CalloutTone,
  type Cues,
  calledInVisit,
  calloutView,
  cuesFor,
  frozen,
  goldView,
  JUICE_START,
  type JuiceState,
  shakeOffset,
  stepJuice,
  withBossBeaten,
  withRunWon,
} from "./juice";
import { FIXED_STEP_MS } from "./loop";
import { createMoments } from "./moments";
import { createReticleOverlay } from "./reticle";
import { SCREEN_GUARD_MS } from "./run-scene";
import { crowdLevel, missSurface, type SoundWatch, shopCue, watchSounds } from "./sound-cues";
import { createThrowShow } from "./throw-show";
import type { Entrance, RoomId } from "./venue";
import { DEFAULT_VENUE, soundsLike } from "./venues";
import type { RunView, SceneContext, SceneFactory, SceneView } from "./view";

export interface ThrowSceneOptions {
  /** The board before effects. */
  readonly modifiers?: BoardModifiers;
  readonly throw?: ThrowParams;
  /** The active effects. */
  readonly effects?: EffectPipeline;
  /** The hazards among the effects, for the HUD. */
  readonly hazards?: readonly HazardInfo[];
  /** The effects' state slots to start from, such as hazards already built up. */
  readonly effectStates?: EffectStates;
  /** Who throws for each player. By default the player starts against `DEFAULT_OPPONENT`. */
  readonly seats?: readonly Seat[];
  /** The match rules, such as who starts. */
  readonly match?: PlayConfig["match"];
  /** Darts already played in the leg, ending on a finished visit (see `startPlay`). */
  readonly history?: readonly Hit[];
  /** Where the leg is played. The Back Room by default. */
  readonly venue?: RoomId;
}

/** What the player does at the oche in one step. */
export interface OcheInput extends Omit<PlayInput, "rematch"> {
  /** Whether a throwing button went down at all, also where that throws nothing. */
  readonly pressed?: boolean;
}

/** The player against the default opponent, the player starting. */
export const DEFAULT_SEATS: readonly Seat[] = Object.freeze([HUMAN_SEAT, DEFAULT_OPPONENT]);

/**
 * What a scene at the oche plays: one leg with rematches (`createThrowScene`), or a run
 * (`createRunScene`). The scene draws `state` and feeds the player's input to `step`.
 */
export interface OcheGame {
  readonly config: PlayConfig;
  readonly state: PlayState;
  /** The venue of the leg at the oche. The scene moves there when it changes. */
  readonly venue: RoomId;
  /**
   * While a screen waits, the venue of the leg that comes after it. The scene gets the room ready
   * behind the screen. Null or left out when there is nothing to get ready.
   */
  readonly nextVenue?: RoomId | null;
  /**
   * How far the widest board of that leg reaches (`widestRadius`), where the game knows it: a room is built
   * to fit its board. Null or left out, the room fits the board on show.
   */
  readonly nextWidest?: number | null;
  /**
   * Whether the game waits on a screen (the title, the shop, the opponent cards, a run's
   * summary, a boss's announcement) or is paused: nothing steps, and clicks throw nothing.
   */
  readonly waiting: boolean;
  /** Whether the leg at the oche is a boss's. Beating one is celebrated bigger. */
  readonly boss?: boolean;
  /** The numbers that score nothing in the visit on show. The board has them shaded. */
  readonly shut?: readonly number[];
  /** How full and lively the house is, from 0 to 1. The league's crowd meter when left out. */
  readonly crowd?: number;
  /** The player walking on before a match, or null. The room's lights go with it. */
  readonly entrance?: Entrance | null;
  /** Turns what a step is called out and sounds like into the game's own way of it. */
  cues?(cues: Cues, events: readonly PlayEvent[], reducedMotion: boolean): Cues;
  /** Whether the game is paused: the frame loop then takes no steps at all. */
  readonly paused?: boolean;
  /** Whether the player's press in the last step did something else than throw, such as ending a break. */
  readonly pressSpent?: boolean;
  /** Moves play on by one step, and returns what happened. */
  step(input: OcheInput, dtMs: number): readonly PlayEvent[];
  /** Moves time on by `dtMs` while a screen waits, in place of `step`: nothing plays. */
  idle?(dtMs: number): void;
  /** The result card's button: a rematch, the next leg or the run's summary. */
  resultAction(): void;
  /** What the HUD shows of the run, or null outside a run. */
  hudRun(): HudRunInput | null;
  /** The run, for the test hook, or null outside a run. */
  run(): RunView | null;
  /** The title's Continue button. */
  continueRun?(): void;
  /**
   * Starts the daily run of `day`, from the title or the summary of one, or asks first when an unfinished
   * one would be lost.
   */
  startDaily?(day?: string): void;
  /** Goes on with the saved daily run, from the title or that question. */
  continueDaily?(): void;
  /** What the title says of the daily run (`daily-game.ts`), or null where there is none. */
  daily?(): DailyView | null;
  /** The button on a boss's announcement: the leg starts. */
  stepUp?(): void;
  /** Picks one of the next leg's opponent cards on the choice screen, and starts the leg. */
  chooseOpponent?(risk: Risk): void;
  /**
   * The New run button, on the title or the summary, with the seed the player typed in (empty
   * for one of the game's). The player picks their starting style next.
   */
  newRun?(seed?: string): void;
  /** Yes to the question whether the new run may replace the saved one. */
  confirmNewRun?(): void;
  /** Picks the starting style with the ID `style` on its screen, and starts the new run with it. */
  chooseStyle?(style: string): void;
  /** Picks the difficulty tier of the new run, on the same screen. */
  chooseTier?(tier: string): void;
  /** Whether the new run has the hints, on the same screen. */
  chooseHints?(on: boolean): void;
  /**
   * Backs out of the question whether the new run may replace the saved one, of the starting styles, or
   * of the record book.
   */
  back?(): void;
  /** The title's Record book button. */
  openBook?(): void;
  /** What explains the game to a new player: the lesson, and the hints of a first run (`guide.ts`). */
  guide?(): HudGuideInput;
  /** The title's button for the lesson. */
  startLesson?(): void;
  /** Clears the player's stats, unlocks and achievements, and says whether it did. */
  resetProgress?(): boolean;
  /** The player's unfinished runs, which don't count any more after that. */
  resetRuns?(): ResetRuns;
  /**
   * How many unlocks and achievements have come on show so far. The scene plays their sound when it
   * goes up.
   */
  readonly earnedShown?: number;
  /** Pauses the game, when it is in a leg, a shop or at the opponent cards. */
  pause?(): void;
  /** The pause menu's Resume. */
  resume?(): void;
  /**
   * The settings opened over the game, or closed again. At the oche the game is paused for as long, with no
   * menu: it goes on as they close, unless something else has paused it meanwhile.
   */
  settingsOver?(open: boolean): void;
  /**
   * Back to the title, from the pause menu or the summary. The run was saved as the game was paused or the run
   * ended, and is saved again only if that failed. From the last leg's result it goes to the summary, and to
   * the title from there.
   */
  quitToMenu?(): void;
  /** The button that dismisses the notice about the save. */
  dismissNotice?(): void;
  /** Buys, sells or rerolls in the shop, and says whether it did. */
  shopAction?(action: ShopAction): ShopResult;
  /** The shop's Continue button: on to the next leg. */
  leaveShop?(): void;
  /** Lets go of what the game holds outside the scene. The scene calls it when it is disposed. */
  dispose?(): void;
}

/**
 * The game at the oche: a leg against the AI. The board in its venue, the swaying reticle, darts
 * that fly, stick and are pulled out after each visit, and the HUD, all driven by the leg in
 * `core/play`. The result card's rematch starts a new leg.
 *
 * Input goes through the player's controls (`platform/controls.ts`): the mouse and the keyboard or the
 * gamepad, with a click or a flick. The mouse aims where its line of sight meets the board face. The
 * scene only turns that into a `PlayInput` per step; the core decides where each dart lands and what it
 * scores, the AI's darts included. The reticle
 * shows only on the player's own visits. The HUD's rematch button asks for the next leg.
 *
 * The juice (`juice.ts`) reacts to each step's events: sounds, the crowd, callouts, a camera shake
 * and a hit-stop. The leg's smaller sounds come from `sound-cues.ts`, the buttons' from
 * `ui/ui-sounds.ts`, and every frame tells the audio where the player is, for the music. A hit-stop
 * skips game steps for a moment, so the leg, the reticle and the visit timer stand still, and
 * clicks in it throw nothing, as in a dart's flight. The shake turns the camera only while the
 * frame is drawn, so aiming, flight paths and hit-testing never see it. Both come from the scene's
 * seed and the fixed steps, so a seed replays the same frames.
 *
 * The opponent has something to say about the big moments (`banter.ts`), beside their portrait. What
 * they say is drawn from the scene's seed too, apart from the game's stream.
 *
 * The camera and the crowd have their big moments (`moments.ts`). The picture is zoomed only while a
 * frame is drawn, like the shake, so a throw goes the same way with a move as without one.
 *
 * The show (`throw-show.ts`) is the player's hand, the trail of the dart in the air and the marks
 * of the darts that land. It only watches: a dart leaves on the step of the click, wherever the hand
 * is. The scene draws everything a throw needs once before the first frame, so the first throw
 * doesn't wait for the GPU to compile it.
 */
export function createThrowScene(options: ThrowSceneOptions = {}): SceneFactory {
  return (ctx) => ocheScene(ctx, singleLeg(ctx, options));
}

/** One leg against the AI, and a new leg on every rematch. */
function singleLeg(ctx: SceneContext, options: ThrowSceneOptions): OcheGame {
  const { rng } = ctx;
  const config: PlayConfig = {
    board: options.modifiers ?? NO_MODIFIERS,
    throw: options.throw ?? DEFAULT_THROW_PARAMS,
    ...(options.effects === undefined ? {} : { effects: options.effects }),
    ...(options.hazards === undefined ? {} : { hazards: options.hazards }),
    seats: options.seats ?? DEFAULT_SEATS,
    match: options.match ?? {},
    ...DEFAULT_PLAY_TIMING,
  };
  // This fits the AI's scatter for the board, which takes a moment, so it happens here at setup
  // and not on the AI's first dart. It also resolves the board with its effects, which the stage
  // then draws.
  let state: PlayState = startPlay(config, rng, options.history, options.effectStates);
  let rematchAsked = false;
  return {
    config,
    get state() {
      return state;
    },
    venue: options.venue ?? DEFAULT_VENUE,
    waiting: false,
    step(input, dtMs) {
      const rematch = rematchAsked;
      rematchAsked = false;
      const step = stepPlay(state, config, { ...input, rematch }, dtMs, rng);
      state = step.state;
      return step.events;
    },
    resultAction() {
      rematchAsked = true;
    },
    hudRun: () => null,
    run: () => null,
  };
}

/**
 * Draws `game` at the oche and plays it with the scene's input. The stage is built for the board
 * the game starts on, and follows the game's board from then on: a new board (a hazard that builds
 * up, a new leg, the other player's turn) rebuilds the board's meshes, and a turning board turns
 * them, every frame, so the drawn board is the board play scores on. When the turn changes between
 * two different boards the rings slide across (`changeover.ts`), on a body that fits both. A leg at
 * another venue moves the stage there. A power cut dims the lights.
 */
export function ocheScene(
  ctx: SceneContext,
  game: OcheGame,
  {
    onCareer,
    careerLine,
    hud: makeHud = createHud,
  }: {
    readonly onCareer?: (() => void) | undefined;
    readonly careerLine?: HudOptions["careerLine"];
    /** Draws the leg in place of the league's HUD. */
    readonly hud?: ((root: HTMLElement, options: HudOptions) => Hud) | undefined;
  } = {},
): SceneView {
  const { root, input, pads, settings, audio } = ctx;
  const stage = createStage(root, game.state.board, game.venue, widestRadius(game.state));
  const cleanups: (() => void)[] = [() => game.dispose?.(), () => stage.dispose()];
  try {
    return build();
  } catch (error) {
    for (const cleanup of cleanups.reverse()) cleanup();
    throw error;
  }

  function build(): SceneView {
    const controls = createControls({ input, pads, scheme: () => settings.get().throwing });
    cleanups.push(() => controls.dispose());
    /**
     * Puts the thrower's board on the stage: rebuilt when it changed, sliding there when the turn
     * changed, turned and swung as far as it has.
     */
    const showBoard = (): void => {
      const { from, to, share } = boardOnShow(game.state, settings.reducedMotion());
      stage.board.slide(from, to, share, widestRadius(game.state));
      const pose = boardPose(game.state, game.config);
      stage.board.turn(pose.turnDeg);
      stage.board.swing(pose.shift);
    };
    let juice: JuiceState = JUICE_START;
    /** The biggest callout of the visit whose darts are in the board, or null. */
    let called: CalloutTone | null = null;
    // Its own stream, so the shake never takes numbers from the game's.
    const shakeRng = createRng(`${ctx.seed}/shake`);
    let banter: BanterState = BANTER_START;
    const moments = createMoments();
    /** The leg on show, whose words and marks these are: every leg has its own config, but for a rematch's. */
    let shownLeg = game.config;
    /** Steps taken, which with the fixed step gives the same clock as the loop's. */
    let steps = 0;
    /** How long the leg's result has been on show, with nothing over it. */
    let resultMs = 0;
    /** What the leg's sounds last saw of it. */
    let watch: SoundWatch | null = null;
    /** What the player earned whose sound has played. */
    let earnedHeard = game.earnedShown ?? 0;

    const canvas = stage.renderer.domElement;
    canvas.style.touchAction = "none";
    // A setting may change the picture while the game stands still, in the pause menu.
    cleanups.push(settings.subscribe(stage.picture.lose));

    const overlay = createReticleOverlay(root);
    cleanups.push(() => overlay.dispose());
    const aimPoints = createAimPointsOverlay(root);
    cleanups.push(() => aimPoints.dispose());
    const pointsNow = createAimedPoints();
    const hud = makeHud(root, {
      onResultAction: () => {
        // Too soon, the press was meant for the leg, or for what lay over the card.
        if (resultMs >= SCREEN_GUARD_MS) game.resultAction();
      },
      onContinueRun: () => game.continueRun?.(),
      onChooseOpponent: (risk) => game.chooseOpponent?.(risk),
      onStepUp: () => game.stepUp?.(),
      onNewRun: (seed) => game.newRun?.(seed),
      onConfirmNewRun: () => game.confirmNewRun?.(),
      onChooseStyle: (style) => game.chooseStyle?.(style),
      onChooseTier: (tier) => game.chooseTier?.(tier),
      onChooseHints: (on) => game.chooseHints?.(on),
      onBack: () => game.back?.(),
      onOpenBook: () => game.openBook?.(),
      ...(onCareer === undefined ? {} : { onCareer }),
      ...(careerLine === undefined ? {} : { careerLine }),
      onStartLesson: () => game.startLesson?.(),
      onStartDaily: (day) => game.startDaily?.(day),
      onContinueDaily: () => game.continueDaily?.(),
      ...(game.resetProgress === undefined
        ? {}
        : { onResetProgress: () => game.resetProgress?.() ?? false }),
      ...(game.resetRuns === undefined
        ? {}
        : { resetRuns: () => game.resetRuns?.() ?? { inRun: false, saved: 0 } }),
      onPause: () => game.pause?.(),
      onResume: () => game.resume?.(),
      onSettings: (open) => game.settingsOver?.(open),
      onQuitToMenu: () => game.quitToMenu?.(),
      onDismissNotice: () => game.dismissNotice?.(),
      onShop: (action) => {
        const result = game.shopAction?.(action);
        const cue = result === undefined ? null : shopCue(action, result);
        if (cue !== null) audio.play(cue, steps * FIXED_STEP_MS);
        return result !== undefined && (result.ok || result.reason !== "closed");
      },
      onLeaveShop: () => game.leaveShop?.(),
      listenPad: (heard) => controls.listen(heard),
      onFocusMove: () => audio.play({ name: "hover" }, steps * FIXED_STEP_MS),
      settings,
    });
    cleanups.push(() => hud.dispose());
    cleanups.push(createUiSounds(root, (name) => audio.play({ name }, steps * FIXED_STEP_MS)));
    const kit = createDartKit({ reflections: stage.reflections });
    cleanups.push(() => kit.dispose());

    const darts: THREE.Object3D[] = [];
    /** Adds dart models until there are `count`: a visit can gain darts from its effects. */
    const ensureDarts = (count: number): void => {
      while (darts.length < count) {
        const dart = kit.create();
        dart.visible = false;
        stage.scene.add(dart);
        darts.push(dart);
      }
    };
    ensureDarts(Math.max(1, visitDartsOf(game.state.match.config, 0)));

    const boardOrigin = stage.board.object.position;
    /** The board's outer edge now, in metres. A new leg's board can be larger. */
    const bodyRadius = (): number => stage.board.bodyRadius * MM;
    const show = createThrowShow({
      reflections: stage.reflections,
      centre: boardOrigin,
      surfaceZ: (x, y) => stage.surfaceZAt(x, y),
      bodyRadius,
      swingRadius: () => stage.swingRadius,
    });
    cleanups.push(() => show.dispose());
    stage.scene.add(show.object);
    const hazards = createHazardShow({
      centre: boardOrigin,
      eye: stage.camera.position,
      face: stage.board.face,
    });
    cleanups.push(() => hazards.dispose());
    stage.scene.add(hazards.object);
    const shade = createShutShade(stage.board.face);
    cleanups.push(() => shade.dispose());
    const from = new THREE.Vector3();
    /** The camera's resting turn, kept while a shake draws a frame. */
    const rest = new THREE.Quaternion();
    const surface = new THREE.Vector3();
    /** Flight paths by dart, kept while the dart's landing stays the same. */
    const paths = new Map<number, { landing: { x: number; y: number }; path: FlightPath }>();

    /** The share of the sway the player's assist leaves, for the throw and the reticle alike. */
    const swayLeft = (): number => SWAY_LEFT[settings.get().swayAssist];
    const summarize = () => summarizePlay(game.state, game.config, swayLeft());
    const hudOf = (play: PlaySummary, run: HudRunInput | null): HudModel =>
      withGuideOn(hudModel(play, run, called), game.guide?.() ?? null);

    /** Whether the visit on show is the player's, whose darts leave from the hand on screen. */
    const yourVisit = (): boolean => game.config.seats[game.state.turn]?.kind === "human";

    const pathFor = (index: number, landing: { x: number; y: number }): FlightPath => {
      const known = paths.get(index);
      if (known && known.landing === landing) return known.path;
      stage.camera.updateMatrixWorld();
      const { aspect, fov } = stage.camera;
      const release = yourVisit() ? releasePoint(aspect, fov) : opponentReleasePoint(aspect, fov);
      from.set(release.x, release.y, release.z);
      stage.camera.localToWorld(from);
      const x = landing.x * MM;
      const y = landing.y * MM;
      // As the board will hang when the dart sticks, not as it does now.
      const depth = stage.surfaceZAt(x, y, game.state.darts[index]?.shift);
      surface.set(boardOrigin.x + x, boardOrigin.y + y, boardOrigin.z + depth);
      const path = flightPath(from, surface);
      paths.set(index, { landing, path });
      return path;
    };

    /** Has the crowd break off, seen and heard, when time stops for it or its leg is over. */
    const hushCrowd = (): void => {
      if (moments.hush()) audio.hush(steps * FIXED_STEP_MS);
    };

    warmUp();

    /**
     * Draws a dart, the hand and the effects once, before the first frame. They are hidden until
     * the first throw, so their shaders would otherwise compile, and their buffers load, in the
     * middle of it. The next frame covers what this draws, in the same task, so it never shows.
     * One pixel is enough.
     */
    function warmUp(): void {
      const { renderer } = stage;
      compileAhead(renderer, () => {
        stage.compile();
        show.compile(renderer);
      });
      const viewport = renderer.getViewport(new THREE.Vector4());
      renderer.setViewport(0, 0, 1, 1);
      const path = pathFor(0, { x: 0, y: 0 });
      placeDarts(
        darts,
        darts.map(() => ({ landing: { x: 0, y: 0 }, progress: 0.5, roll: 0 })),
        () => path,
      );
      show.warmUp(renderer, path, () => hazards.warmUp(() => shade.warmUp(() => stage.render())));
      for (const dart of darts) dart.visible = false;
      paths.clear();
      renderer.setViewport(viewport);
    }

    return {
      paused: () => game.paused === true,
      update(dtMs) {
        steps++;
        const clockMs = steps * dtMs;
        const stopped = frozen(juice);
        juice = stepJuice(juice, dtMs);
        banter = stepBanter(banter, dtMs);
        show.stepMarks(dtMs);
        controls.poll();
        const hands = controls.step(dtMs, {
          open: !game.waiting && !hud.settingsOpen(),
          aim: game.state.aim,
          toBoard: (pointer) => stage.viewportToBoard(pointer),
        });
        moments.step(dtMs, hands.pressed);
        // In a hit-stop the game stands still. A click in it throws nothing, as in a flight. The
        // same holds while a screen waits for the player, though the screen's own time moves on.
        if (stopped) return;
        if (game.waiting) {
          banter = quiet(banter);
          moments.wait();
          game.idle?.(dtMs);
          show.step({ yours: false, phase: game.state.phase, dartsLeft: 0 }, [], dtMs);
          return;
        }
        // A new leg starts without the last one's words, marks and callout, as when the player quits
        // right after a dart lands and starts another run.
        if (game.config !== shownLeg) {
          shownLeg = game.config;
          banter = quiet(banter);
          show.clearMarks();
          moments.reset();
          hushCrowd();
          juice = JUICE_START;
          called = null;
        }
        const { breathe } = hands;
        const yours = yourVisit();
        const aiming = yours && game.state.phase === "aiming" && game.state.guardMs <= dtMs;
        const events = game.step(
          {
            aim: hands.aim,
            breathe,
            throw: hands.throw,
            push: hands.push,
            swayLeft: swayLeft(),
            pressed: hands.pressed,
          },
          dtMs,
        );
        const thrown = yours && events.some((e) => e.type === "released");
        if (game.pressSpent === true) controls.spend();
        if (hands.throw ? thrown : aiming) controls.answered();
        const { state, config } = game;
        const reducedMotion = settings.reducedMotion();
        const landed = cuesFor(events, config.seats, (landing) => {
          const { shift } = boardPose(state, config);
          return missSurface(landing, state.geometry, game.venue, widestRadius(state), shift);
        });
        resultMs = state.phase === "leg-over" ? resultMs + dtMs : 0;
        const runWon = events.some((e) => e.type === "legOver") && game.run()?.status === "won";
        // The run's last boss has the run's own celebration, which is bigger still.
        const bossBeaten =
          !runWon &&
          game.boss === true &&
          events.some((e) => e.type === "legOver") &&
          config.seats[state.match.winner ?? -1]?.kind === "human";
        const league = runWon ? withRunWon(landed) : bossBeaten ? withBossBeaten(landed) : landed;
        const cues = game.cues?.(league, events, reducedMotion) ?? league;
        const { aspect } = stage.camera;
        moments.watch({
          state,
          config,
          events,
          cues,
          yours: yourVisit(),
          runWon,
          bossBeaten,
          aspect,
          ...(game.crowd === undefined ? {} : { energy: game.crowd }),
        });
        show.step(
          { yours: yourVisit(), phase: state.phase, dartsLeft: dartsLeft(state.match) },
          events,
          dtMs,
        );
        const watched = watchSounds(watch, { state, config, events, breathe, reducedMotion });
        watch = watched.watch;
        for (const sound of [...cues.sounds, ...watched.cues]) audio.play(sound, clockMs);
        const earned = game.earnedShown ?? 0;
        if (earned > earnedHeard) audio.play({ name: "unlock" }, clockMs);
        earnedHeard = earned;
        if (cues.crowd !== null) audio.react(cues.crowd, clockMs);
        juice = applyCues(juice, cues, { reducedMotion, shakeRng });
        called = calledInVisit(called, events, cues);
        if (events.some((e) => e.type === "rematch")) banter = quiet(banter);
        banter = say(banter, banterMoment(events, config.seats), ctx.seed);
      },
      render(again = false) {
        // Every frame, not every step: a paused game takes no steps, and its menu has a gamepad too. It
        // comes first, so what a press changes is in this frame, also when it would have been left out.
        controls.poll();
        const waits = game.waiting || game.paused === true || hud.settingsOpen();
        for (const press of controls.menu(waits)) hud.press(press);
        // The player can't throw any more until they have picked something else up.
        if (controls.lost()) game.pause?.();
        if (game.paused === true) controls.rest();
        if (game.waiting) resultMs = 0;
        showBoard();
        stage.setSafeColours(settings.get().colours === "safe");
        // A dart sticks at another depth in another room.
        if (stage.setVenue(game.venue)) paths.clear();
        if (game.nextVenue) stage.prepareVenue(game.nextVenue, game.nextWidest ?? undefined);
        // No step is taken in a pause, so the crowd can't finish a cheer that would sound on.
        if (game.paused === true) hushCrowd();
        const { state, config } = game;
        audio.setScene({
          venue: soundsLike(game.venue),
          mood: game.paused === true ? "paused" : game.waiting ? "calm" : "play",
          crowd: game.crowd ?? crowdLevel(state, config),
        });
        const play = summarize();
        const reducedMotion = settings.reducedMotion();
        const { waiting, paused = false } = game;
        const { gripped } = controls.view;
        // The HUD answers at once, as when the player dismisses a notice in the pause menu, or picks up
        // the gamepad there and the prompts go by its buttons.
        const run = game.hudRun();
        hud.update(hudOf(play, run));
        hud.controls(controls.view);
        // Everything drawn from here on moves in steps, or follows from one of these.
        const changed = stage.picture.needs(
          steps,
          state,
          config,
          waiting,
          paused,
          reducedMotion,
          gripped,
        );
        if (!changed && !again) return false;
        const level = lightLevel(state.timeMs, play.conditions.flicker, reducedMotion);
        // The room lives on the scene's clock, not the leg's, so it goes on behind the shop. The
        // power cut is part of the leg.
        stage.showRoom({
          timeMs: steps * FIXED_STEP_MS,
          level,
          reducedMotion,
          crowd: moments.crowd,
          entrance: game.entrance ?? null,
        });
        show.setLight(level);
        hazards.show({
          conditions: play.conditions,
          timeMs: state.timeMs,
          light: level,
          reducedMotion,
          ice: iceOnShow(state, config, reducedMotion),
          tune: jukeboxTune(state.inForce[jukebox.type]),
        });
        shade.show(state.geometry, game.shut ?? []);
        const playing = play.phase !== "leg-over" && !game.waiting;
        const yours = yourVisit() && playing;
        // Over the board the cursor would hide what is under it, and the reticle shows the aim
        // instead. Once the leg is over, or a screen waits, the cursor is back for its buttons.
        canvas.style.cursor = playing ? "none" : "default";
        ensureDarts(state.darts.length);
        const poses = dartPoses(state, config.flightMs, darts.length);
        poses.forEach((pose, i) => {
          if (pose === null) paths.delete(i);
        });
        // Each dart is posed where it landed, on a path kept while it stays in, and a dart in a
        // moving board then moves with it, as far as the board has turned and swung since it stuck
        // (`dartPoint`). A dart in a surround that swings with the board swings too, and one that
        // missed both, in the cabinet, stays where it is.
        placeDarts(darts, poses, pathFor);
        // The player's dart leaves at the size of the hand on screen (`hand-view.ts`).
        const { aspect } = stage.camera;
        const sizeAt = yourVisit() ? (t: number) => flightScale(aspect, t) : () => 1;
        darts.forEach((model, i) => {
          model.scale.setScalar(sizeAt(poses[i]?.progress ?? 1));
        });
        const radius = bodyRadius();
        const board = boardPose(state, config);
        state.darts.forEach((dart, i) => {
          const model = darts[i];
          if (model === undefined || !dart.stuck) return;
          const then = poseOf(dart);
          const { x, y } = dart.landing;
          const away = Math.hypot(x - then.shift.x, y - then.shift.y) * MM;
          if (away <= radius) moveWithBoard(model, boardOrigin, then, board);
          else if (away <= stage.swingRadius) swingWithBoard(model, then.shift, board.shift);
        });
        const last = state.darts.length - 1;
        const lastPath = paths.get(last)?.path;
        show.pose({
          reticle: play.reticle,
          thrown: state.darts.length,
          board,
          flight:
            lastPath === undefined
              ? null
              : { path: lastPath, progress: poses[last]?.progress ?? 1, sizeAt },
          flightMs: config.flightMs,
          reducedMotion,
          eye: stage.camera.position,
        });
        // A big moment's zoom and the shake are the camera's for this frame only.
        stage.zoom(moments.zoom(reducedMotion));
        const shake = shakeOffset(juice);
        const shaking = shake.x !== 0 || shake.y !== 0;
        if (shaking) {
          rest.copy(stage.camera.quaternion);
          stage.camera.rotateY(shake.x);
          stage.camera.rotateX(shake.y);
        }
        stage.render();
        show.renderHand(stage.renderer, stage.camera);
        const aimAt = stage.boardToViewport(play.aim);
        const shown = reticleShown(state, config);
        overlay.draw({
          reticle: stage.boardToViewport(play.reticle),
          aim: aimAt,
          steadiness: play.breath.steadiness,
          breathLeft: breathShare(
            play.breath.leftMs,
            throwParamsOf(state, config).breathe.budgetMs,
          ),
          active: play.phase === "aiming",
          shown,
          gripped,
          visible: yours,
        });
        aimPoints.draw(
          // It is a hint, like the checkout route: a run without hints goes without it.
          yours && run?.stats.terms.hints !== false ? pointsNow(state, config, board) : null,
          aimAt,
          aimPointsShown(state, play.conditions, shown),
          settings.get().textSize,
        );
        if (shaking) {
          stage.camera.quaternion.copy(rest);
          stage.camera.updateMatrixWorld();
        }
        hud.callout(calloutView(juice));
        hud.banter(banterView(banter));
        const gold = goldView(juice);
        hud.gold(gold === null ? null : { ...gold, ...stage.boardToViewport(gold.at) });
        stage.zoom(null);
        return true;
      },
      resize(width, height) {
        stage.resize(width, height);
        // The release point follows the view's shape, so the paths start again from it.
        paths.clear();
        show.resize(stage.camera.aspect, stage.camera.fov);
        overlay.resize(width, height);
        aimPoints.resize(width, height);
      },
      boardToViewport: (point) => stage.boardToViewport(point),
      viewportToBoard: (point) => stage.viewportToBoard(point),
      venue: () => stage.venue,
      play: summarize,
      hud: () => hudOf(summarize(), game.hudRun()),
      controls: () => controls.view,
      run: () => game.run(),
      juice: () => {
        const c = juice.callout;
        return {
          hitStopMs: juice.hitStopMs,
          shake: shakeOffset(juice),
          callout: c === null ? null : { text: c.text, tone: c.tone, you: c.you },
          gold: juice.gold === null ? null : { amount: juice.gold.amount },
        };
      },
      banter: () => banterView(banter),
      show: () => show.summary(),
      moments: () => moments.summary(settings.reducedMotion()),
      dispose() {
        for (const cleanup of cleanups.reverse()) cleanup();
        cleanups.length = 0;
      },
    };
  }
}

/** The share of the visit's breath that is left, 0 when the budget is empty. */
function breathShare(leftMs: number, budgetMs: number): number {
  return budgetMs > 0 ? leftMs / budgetMs : 0;
}
