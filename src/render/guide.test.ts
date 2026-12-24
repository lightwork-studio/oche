import { describe, expect, it } from "vitest";
import { createLesson, HAZARD, LESSON_STEPS, type LessonStep } from "../core/lesson/lesson";
import { currentPlayer } from "../core/match/match";
import { summarizePlay } from "../core/play/play";
import { encodeRunSave } from "../core/run/save";
import { DEFAULT_THROW_PARAMS } from "../core/throw/thrower";
import type { Vec2 } from "../core/vec2";
import { RUN_SLOT } from "../platform/run-save";
import { memorySaveStorage } from "../platform/save-slot";
import { createSettingsStore, type Seen, type SettingsStore } from "../platform/settings";
import { bed } from "../scenarios/legs";
import { lessonAt } from "../scenarios/lesson";
import { choiceRun, shopRun } from "../scenarios/runs";
import { twistSession } from "../scenarios/twists";
import { pickStyle } from "../testing/pick-style";
import { hudModel } from "../ui/hud-model";
import { withGuideOn } from "../ui/lesson-model";
import { createDailyGame } from "./daily-game";
import { withGuide } from "./guide";
import {
  createRunGame,
  type RunGame,
  type RunPage,
  type RunSceneOptions,
  SCREEN_GUARD_MS,
} from "./run-scene";

const STEP = 1000 / 60;
const IDLE = { aim: null, breathe: false, throw: false } as const;

function testPage(): RunPage & { shown: boolean; fire(type: string): void } {
  const events = new EventTarget();
  const page = {
    events,
    shown: true,
    hidden: () => !page.shown,
    fire: (type: string) => events.dispatchEvent(new Event(type)),
  };
  return page;
}

/** The same with the daily run beside the other one, as the page has it. */
const daily = () => setUp({}, [], createDailyGame);

function setUp(
  options: RunSceneOptions = {},
  seen: readonly Seen[] = [],
  create: typeof createRunGame | typeof createDailyGame = createRunGame,
) {
  const storage = options.storage ?? memorySaveStorage();
  const files = memorySaveStorage();
  const settings: SettingsStore = createSettingsStore({ storage: files });
  if (seen.length > 0) settings.update({ seen });
  /** What of it another start of the game would know. */
  const stored = () => createSettingsStore({ storage: files }).get().seen;
  const page = testPage();
  const under = create("guide", { storage, page, ...options });
  const game = withGuide(under, { settings, page });
  const go = (ms: number): void => {
    for (let t = 0; t < ms; t += STEP) {
      if (game.paused === true) return;
      if (game.waiting) game.idle?.(STEP);
      else game.step(IDLE, STEP);
    }
  };
  const model = () =>
    withGuideOn(
      hudModel(summarizePlay(game.state, game.config), game.hudRun()),
      game.guide?.() ?? null,
    );
  return { storage, settings, stored, page, under, game, go, model };
}

const step = (game: RunGame): LessonStep | undefined => game.guide?.().lesson?.step;

/** Throws where the ring will be on `at`, whatever the hand does, and lets the dart land. */
function dart(game: RunGame, at: Vec2, breathe = false): void {
  if (breathe) for (let i = 0; i < 40; i++) game.step({ ...IDLE, breathe }, STEP);
  const { reticle, aim } = summarizePlay(game.state, game.config);
  const to = { x: at.x - reticle.x + aim.x, y: at.y - reticle.y + aim.y };
  game.step({ aim: to, breathe, throw: true }, STEP);
  for (let i = 0; i < 25; i++) game.step({ ...IDLE, breathe }, STEP);
}

describe("the lesson without a picture", () => {
  it("stays paused until it is back, and says why", () => {
    const { game, go, page, model } = setUp();
    page.fire("webglcontextlost");
    game.startLesson?.();
    go(100);
    expect(game.paused).toBe(true);
    game.resume?.();
    expect(game.paused).toBe(true);
    expect(model().pause?.held).toBe(
      "The picture is gone for a moment. You can go on once it is back.",
    );
    page.fire("webglcontextrestored");
    expect(model().pause?.held).toBeNull();
    game.resume?.();
    expect(game.paused).toBe(false);
  });
});

describe("the title", () => {
  it("offers somebody new the lesson first, and once", () => {
    const { game, go, model, settings, stored } = setUp();
    expect(game.guide?.().title).toBe("new");
    expect(model().screen).toMatchObject({ kind: "title", lesson: { first: true } });
    game.startLesson?.();
    expect(game.guide?.().title).toBeNull();
    game.quitToMenu?.();
    expect(game.hudRun()?.screen).toBe("title");
    expect(game.guide?.().title).toBe("known");
    expect(model().screen).toMatchObject({ lesson: { first: false, label: "How to play" } });
    expect(settings.get().seen).toEqual(["lesson"]);
    // The title stores it.
    go(STEP);
    expect(stored()).toEqual(["lesson"]);
  });

  it("offers it quietly once a run was started instead", () => {
    const { game, go, settings, stored } = setUp();
    game.newRun?.();
    go(SCREEN_GUARD_MS + STEP);
    expect(settings.get().seen).toEqual([]);
    pickStyle(game);
    expect(game.hudRun()?.screen).toBeNull();
    expect(settings.get().seen).toEqual(["lesson"]);
    // Before the first dart, since a leg has no other moment for it.
    expect(stored()).toEqual(["lesson"]);
    game.pause?.();
    game.quitToMenu?.();
    expect(game.guide?.().title).toBe("known");
  });

  it("offers it quietly once the daily run was started instead", () => {
    const { game, settings, stored, model } = daily();
    expect(model().screen).toMatchObject({ lesson: { first: true }, daily: { name: "Daily run" } });
    game.startDaily?.();
    expect(game.hudRun()).toMatchObject({ screen: null, daily: { on: true } });
    expect(settings.get().seen).toEqual(["lesson"]);
    expect(stored()).toEqual(["lesson"]);
  });

  it("leaves whoever only looks at the styles somebody new", () => {
    const { game, go } = setUp();
    game.newRun?.();
    go(SCREEN_GUARD_MS + STEP);
    game.back?.();
    expect(game.guide?.().title).toBe("new");
  });

  it("takes nobody with a run from before the lesson for somebody new", () => {
    const storage = memorySaveStorage({
      [RUN_SLOT]: encodeRunSave({ run: choiceRun(), leg: null }),
    });
    expect(setUp({ storage }).game.guide?.().title).toBe("known");
  });
});

describe("the lesson over the run's game", () => {
  it("lets no daily run start or go on under it", () => {
    const { game, under, go } = daily();
    game.startDaily?.();
    game.pause?.();
    game.quitToMenu?.();
    // Long enough on the title, so that only the time since the lesson can hold the click back.
    go(600);
    game.startLesson?.();
    go(600);
    game.startDaily?.();
    game.continueDaily?.();
    game.confirmNewRun?.();
    expect(step(game)).toBe("aim");
    expect(under.hudRun()?.screen).toBe("title");
    game.pause?.();
    game.quitToMenu?.();
    // Too soon after the lesson: the second click of a double click on its last button.
    game.startDaily?.();
    go(SCREEN_GUARD_MS - 2 * STEP);
    game.startDaily?.();
    expect(game.hudRun()?.screen).toBe("title");
    go(3 * STEP);
    game.startDaily?.();
    expect(game.hudRun()).toMatchObject({ screen: "confirm", daily: { on: true } });
  });

  it("touches nothing of the player's: no save, no stats, no run", () => {
    const { game, under, storage, go } = setUp({}, ["lesson"]);
    const files = () => [...(storage as ReturnType<typeof memorySaveStorage>).files];
    const before = { files: files(), run: JSON.stringify(under.run()) };
    game.startLesson?.();
    go(600);
    dart(game, bed("S20").aim);
    expect(game.state.darts.length).toBeGreaterThan(0);
    expect(step(game)).toBe("throw");
    go(3000);
    expect(step(game)).toBe("sway");
    game.flush();
    game.pause?.();
    game.quitToMenu?.();
    expect({ files: files(), run: JSON.stringify(under.run()) }).toEqual(before);
    expect(game.state).toBe(under.state);
  });

  it("starts from its first step every time", () => {
    const { game, go } = setUp();
    for (let i = 0; i < 2; i++) {
      game.startLesson?.();
      expect(step(game)).toBe("aim");
      go(600);
      dart(game, bed("S20").aim);
      expect(step(game)).toBe("throw");
      game.quitToMenu?.();
    }
  });

  it("holds off the second click of the one that started it", () => {
    const { game } = setUp();
    game.startLesson?.();
    game.step({ aim: null, breathe: false, throw: true }, STEP);
    expect(game.state.darts).toHaveLength(0);
  });

  it("pauses by itself as the page loses the focus, and stands still", () => {
    const { game, page, go, under, model } = setUp();
    game.startLesson?.();
    go(200);
    page.fire("blur");
    expect(game.paused).toBe(true);
    expect(under.paused).toBe(false);
    expect(model().pause).toMatchObject({ seed: null, quit: "Leave the lesson" });
    const { timeMs } = game.state;
    game.step(IDLE, STEP);
    expect(game.state.timeMs).toBe(timeMs);
    game.resume?.();
    expect(game.paused).toBe(false);
    expect(step(game)).toBe("aim");
    page.shown = false;
    page.fire("visibilitychange");
    expect(game.paused).toBe(true);
  });

  it("stands still while the settings are open, and goes on without the pause menu", () => {
    const { game, page, go, under, model } = setUp();
    game.startLesson?.();
    go(600);
    const { state } = game;
    game.settingsOver?.(true);
    expect(game).toMatchObject({ waiting: true, paused: true, held: true });
    expect(under.held).toBe(false);
    expect(model()).toMatchObject({ pause: null, held: true });
    for (let i = 0; i < 100; i++) game.step({ ...IDLE, throw: true }, STEP);
    expect(game.state).toBe(state);
    game.settingsOver?.(false);
    expect(game).toMatchObject({ waiting: false, paused: false, held: false });
    // The press that closed them throws nothing.
    game.step({ ...IDLE, throw: true }, STEP);
    expect(game.state.darts).toHaveLength(0);
    expect(game.state.timeMs).toBeGreaterThan(state.timeMs);

    // From the pause menu they go back to it, and to it as well when the page lost the focus meanwhile.
    game.settingsOver?.(true);
    page.fire("blur");
    expect(model().pause).toBeNull();
    game.settingsOver?.(false);
    expect(model()).toMatchObject({ pause: { quit: "Leave the lesson" }, held: false });
    game.settingsOver?.(true);
    game.settingsOver?.(false);
    expect(game.paused).toBe(true);
    game.resume?.();
    expect(game.paused).toBe(false);
  });

  it("passes the settings on to a run", () => {
    const { game, under, go } = setUp({ start: "play" });
    go(100);
    game.settingsOver?.(true);
    expect(game).toMatchObject({ paused: true, held: true });
    expect(under.held).toBe(true);
    game.settingsOver?.(false);
    expect(under).toMatchObject({ paused: false, held: false });
  });

  it("goes through its shop to the last card, and from there to a new run", () => {
    const settings = createSettingsStore({ storage: null });
    // Somebody who hits what they aim at, all the way through.
    const lesson = createLesson({ ...DEFAULT_THROW_PARAMS, scatterMm: 0 });
    const under = createRunGame("guide", { storage: memorySaveStorage() });
    const whole = withGuide(under, { settings, lesson });
    const visit = (...labels: string[]): void => {
      for (const label of labels) dart(whole, bed(label).aim);
    };
    const rest = (): void => {
      const from = step(whole);
      for (let i = 0; i < 600 && step(whole) === from && !whole.waiting; i++)
        whole.step(IDLE, STEP);
    };
    const wait = (): void => {
      for (let i = 0; i < 25; i++) whole.idle?.(STEP);
    };
    dart(whole, bed("S20").aim);
    rest();
    visit("S20");
    rest();
    dart(whole, bed("S20").aim, true);
    rest();
    visit("S20", "S20", "S20");
    rest();
    visit("S20", "S20", "S20");
    rest();
    visit("S20");
    rest();
    visit("D20");
    rest();
    expect(step(whole)).toBe("shop");
    expect(whole.waiting).toBe(true);
    // The click that ended the leg isn't one on the counter.
    expect(whole.shopAction?.({ type: "buy", item: { offer: 0 } })).toMatchObject({ ok: false });
    wait();
    expect(whole.shopAction?.({ type: "buy", item: { offer: 0 } })).toMatchObject({ ok: true });
    whole.leaveShop?.();
    expect(step(whole)).toBe("hazard");
    expect(whole.config.hazards?.map((h) => h.id)).toEqual([HAZARD]);
    for (let i = 0; i < 35; i++) whole.step(IDLE, STEP);
    visit("S20", "S20", "S20");
    rest();
    expect(step(whole)).toBe("turning");
    for (let i = 0; i < 20 && !whole.waiting; i++) {
      dart(whole, bed("S20").aim);
      if (whole.guide?.().lesson?.done) rest();
      else for (let j = 0; j < 90; j++) whole.step(IDLE, STEP);
    }
    expect(whole.guide?.().lesson?.screen).toBe("end");
    // That was the lesson, also for somebody who closes the game at the last card.
    expect(settings.get().seen).toEqual(["lesson"]);
    // Nothing is left to pause, and a click too soon does nothing.
    whole.pause?.();
    expect(whole.paused).toBe(false);
    whole.newRun?.("");
    expect(whole.guide?.().lesson).not.toBeNull();
    wait();
    whole.newRun?.("");
    expect(whole.guide?.().lesson).toBeNull();
    expect(whole.hudRun()?.screen).toBe("style");
  });

  it("can be left from every step, and leaves the title as it was", () => {
    for (const at of LESSON_STEPS) {
      const settings = createSettingsStore({ storage: null });
      const under = createRunGame("guide", { storage: memorySaveStorage() });
      const game = withGuide(under, { settings, lesson: lessonAt(at) });
      expect(step(game)).toBe(at);
      game.quitToMenu?.();
      expect(game.guide?.()).toMatchObject({ title: "known", lesson: null });
      expect(game.hudRun()?.screen).toBe("title");
      expect(settings.get().seen).toEqual(["lesson"]);
    }
  });
});

describe("the hints of a first run", () => {
  it("explain the first shop, once", () => {
    const storage = () =>
      memorySaveStorage({ [RUN_SLOT]: encodeRunSave({ run: shopRun(), leg: null }) });
    const first = setUp({ storage: storage() });
    first.game.continueRun?.();
    first.go(100);
    expect(first.model().screen).toMatchObject({ kind: "shop", tip: expect.any(String) });
    expect(first.settings.get().seen).toContain("shop");
    const again = setUp({ storage: storage() }, ["shop"]);
    again.game.continueRun?.();
    again.go(100);
    expect(again.model().screen).toMatchObject({ kind: "shop", tip: null });
  });

  it.each([
    ["pauses", ({ game }: ReturnType<typeof setUp>) => game.pause?.()],
    ["turns to another window", ({ page }: ReturnType<typeof setUp>) => page.fire("blur")],
  ])("are stored as the player %s, not while they aim", (_, stop) => {
    const storage = memorySaveStorage({
      [RUN_SLOT]: encodeRunSave(twistSession("head-start").save()),
    });
    const at = setUp({ storage, start: "play", profile: false });
    const { game } = at;
    for (let i = 0; i < 20_000 && game.guide?.().hint == null; i++) {
      const mine = game.state.turn === 0 && game.state.phaseMs > 300;
      game.step({ aim: bed("S20").aim, breathe: false, throw: mine }, STEP);
    }
    expect(game.guide?.().hint).toBe("hazard");
    expect(at.settings.get().seen).toEqual(["hazard"]);
    expect(at.stored()).toEqual([]);
    stop(at);
    expect(at.stored()).toEqual(["hazard"]);
  });

  it("keep the bust for a leg that ends on a double and nothing else", () => {
    const storage = memorySaveStorage({
      [RUN_SLOT]: encodeRunSave(twistSession("any-way-home").save()),
    });
    const { game, settings } = setUp({ storage, start: "play", profile: false });
    let busts = 0;
    for (let i = 0; i < 60_000 && !game.waiting; i++) {
      const { state } = game;
      const mine = state.turn === 0 && state.phase === "aiming" && state.phaseMs > 300;
      const events = game.step({ aim: bed("T20").aim, breathe: false, throw: mine }, STEP);
      for (const e of events) {
        if (e.type !== "landed") continue;
        if (e.match.some((m) => m.type === "bust" && m.player === 0)) busts++;
      }
      expect(game.guide?.().hint).not.toBe("bust");
      if (state.phase === "leg-over") game.resultAction();
    }
    expect(busts).toBeGreaterThan(0);
    expect(settings.get().seen).not.toContain("bust");
  });

  it("explain the first bust of the player's, not of the opponent's", () => {
    const { game, go, model, settings } = setUp();
    game.newRun?.();
    go(SCREEN_GUARD_MS + STEP);
    pickStyle(game);
    for (let i = 0; i < 60_000 && !settings.get().seen.includes("bust"); i++) {
      const { state } = game;
      const mine = state.phase === "aiming" && currentPlayer(state.match) === 0;
      // Nothing but the treble 20, so the first leg busts sooner or later.
      game.step({ aim: bed("T20").aim, breathe: false, throw: mine && state.phaseMs > 300 }, STEP);
      if (state.phase === "leg-over") game.resultAction();
      if (game.waiting) break;
    }
    expect(model().tip).toMatchObject({ id: "bust" });
    expect(game.state.phase).toBe("visit-over");
    expect(game.state.turn).toBe(0);
  });
});
