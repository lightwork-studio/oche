import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { findCheckout } from "../core/ai/checkout";
import { characterOf } from "../core/content/cast";
import { drawHazards, drawPeople, PLACEHOLDER_LADDER } from "../core/content/ladder";
import { STYLES, styleOf } from "../core/content/styles";
import { LEVEL_TIER } from "../core/content/tiers";
import { currentLeg, currentPlayer, dartsLeft } from "../core/match/match";
import {
  checksumOf,
  decodeRunSave,
  encodeRunSave,
  SAVE_FORMAT,
  SAVE_VERSION,
} from "../core/run/save";
import { termsOf } from "../core/run/terms";
import { PATIENCE_MS } from "../platform/patience";
import { RUN_SLOT } from "../platform/run-save";
import { memorySaveStorage, slotFiles } from "../platform/save-slot";
import type { Haste } from "../platform/storage";
import { choiceRun, shopRun } from "../scenarios/runs";
import { pickStyle } from "../testing/pick-style";
import { RELOAD_ADVICE_MS } from "./lost-picture";
import {
  AIMING_SAVE_MS,
  CHOICE_GUARD_MS,
  createRunGame,
  LOCKED_RETRY_MS,
  type RunGame,
  type RunPage,
  type RunSceneOptions,
  SAVE_RETRIES,
  SAVE_RETRY_MS,
  SCREEN_GUARD_MS,
} from "./run-scene";
import type { OcheGame } from "./throw-scene";

const STEP = 1000 / 60;
const FILES = slotFiles(RUN_SLOT);
const IDLE = { aim: null, breathe: false, throw: false } as const;
const T20 = { x: 0, y: 103 };

/** The name of the slot's `n`th copy of an unreadable save. */
function copy(n: number): string {
  const name = FILES.corrupt[n - 1];
  if (name === undefined) throw new Error(`the slot keeps no copy ${n}`);
  return name;
}

/** The run's files in `storage`, without the profile's. */
function runFiles(storage: {
  readonly files: ReadonlyMap<string, string>;
}): Record<string, string> {
  const names = [FILES.save, FILES.backup, ...FILES.corrupt];
  return Object.fromEntries([...storage.files].filter(([name]) => names.includes(name)));
}

/** A save as a newer version of the game might write it. */
function newerSave(): string {
  const version = SAVE_VERSION + 1;
  const data = { shape: "new" };
  const checksum = checksumOf(SAVE_FORMAT, version, JSON.stringify(data));
  return JSON.stringify({ format: SAVE_FORMAT, version, checksum, data });
}

/** A page for the game to listen to, hidden or shown by the test. */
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

/**
 * Steps `game` like the scene does, the player aiming down the checkout route or at the treble 20
 * and throwing once settled.
 */
function play(game: OcheGame, steps: number, throwing = true): void {
  for (let i = 0; i < steps; i++) {
    const { state } = game;
    const mine = state.phase === "aiming" && currentPlayer(state.match) === 0;
    const left = currentLeg(state.match).scores[0] ?? 0;
    const route = findCheckout(left, dartsLeft(state.match), state.geometry);
    const aim = route?.darts[0]?.aim ?? T20;
    const go = throwing && mine && state.phaseMs >= 400;
    game.step({ aim, breathe: mine && state.phaseMs >= 100, throw: go }, STEP);
  }
}

/** Moves `game` on by `ms` while a screen waits, frame by frame, as the scene does. */
function idle(game: OcheGame, ms: number): void {
  for (let t = 0; t < ms - 1e-9; t += STEP) game.idle?.(STEP);
}

/** Steps until the leg at the oche is over. */
function finish(game: OcheGame, throwing = true): void {
  for (let i = 0; i < 60 * 60 * 20 && game.state.phase !== "leg-over"; i++) play(game, 1, throwing);
  expect(game.state.phase).toBe("leg-over");
}

/** Steps up to the boss who waits at the leg, once their screen takes presses. */
function stepUp(game: OcheGame): void {
  idle(game, SCREEN_GUARD_MS);
  game.stepUp?.();
}

/** A run game past the title: in the saved run, or in a new one on `seed` when there is none. */
function inRun(seed: string, options: RunSceneOptions = {}): RunGame {
  return createRunGame(seed, { start: "play", ...options });
}

/** The save of a run lost on its first leg. */
function lostRunSave(): string {
  const storage = memorySaveStorage();
  finish(inRun("lost", { storage }), false);
  const text = storage.files.get(FILES.save);
  if (text === undefined) throw new Error("nothing was saved");
  expect(decodeRunSave(text, PLACEHOLDER_LADDER).run.status).toBe("lost");
  return text;
}

describe("the run in the game", () => {
  it("opens on the title, plays nothing and saves nothing until the player starts a run", () => {
    const storage = memorySaveStorage();
    const game = createRunGame("page-seed", { storage });
    expect(game.waiting).toBe(true);
    expect(game.paused).toBe(false);
    expect(game.run()).toMatchObject({
      screen: "title",
      canContinue: false,
      paused: false,
      loaded: { status: "empty" },
      saved: null,
      saves: 0,
    });
    expect(game.hudRun()).toMatchObject({ screen: "title", canContinue: false, unsaved: null });
    // The board behind the title doesn't play, and clicks throw nothing.
    const behind = game.state;
    expect(game.step({ aim: T20, breathe: false, throw: true }, STEP)).toEqual([]);
    expect(game.state).toBe(behind);
    game.resultAction();
    // Nothing to pause or to quit.
    game.pause?.();
    game.quitToMenu?.();
    expect(game.run()).toMatchObject({ screen: "title", paused: false, saves: 0 });
    game.flush();
    expect(storage.files.size).toBe(0);
  });

  it("doesn't deal the page's run again once the title is made anew, as after the career", () => {
    const storage = memorySaveStorage();
    const seeds = { used: 0 };
    const begun = (): string | undefined => {
      const game = createRunGame("page-seed", { storage, seeds });
      game.newRun?.("");
      idle(game, SCREEN_GUARD_MS + STEP);
      game.confirmNewRun?.();
      pickStyle(game);
      idle(game, SCREEN_GUARD_MS + STEP);
      game.pause?.();
      game.quitToMenu?.();
      game.dispose?.();
      return game.run()?.seed;
    };
    expect([begun(), begun(), begun()]).toEqual(["page-seed", "page-seed-1", "page-seed-2"]);
  });

  it("starts a new run on the page's seed from the title, and saves it at once", () => {
    const storage = memorySaveStorage();
    const game = createRunGame("page-seed", { storage });
    game.newRun?.("");
    pickStyle(game);
    expect(game.waiting).toBe(false);
    expect(game.run()).toMatchObject({
      seed: "page-seed",
      leg: 0,
      status: "playing",
      screen: null,
      venue: "back-room",
      opponent: "Walt",
      loaded: { status: "empty", from: null },
      saved: { ok: true },
      saves: 1,
    });
    // The click on New run throws nothing.
    expect(game.state.guardMs).toBe(500);
    const saved = storage.files.get(FILES.save);
    if (saved === undefined) throw new Error("nothing was saved");
    expect(decodeRunSave(saved, PLACEHOLDER_LADDER).leg?.play.actions).toEqual([]);
  });

  it("starts a new run on the seed the player typed in, trimmed, and on nothing that isn't valid", () => {
    const storage = memorySaveStorage();
    const game = createRunGame("page-seed", { storage });
    game.newRun?.("x".repeat(33));
    game.newRun?.("pub\tnight");
    expect(game.run()).toMatchObject({ screen: "title", saves: 0 });
    game.newRun?.("  pub night  ");
    pickStyle(game);
    expect(game.run()).toMatchObject({ seed: "pub night", screen: null, saves: 1 });
    expect(decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER).run.seed).toBe(
      "pub night",
    );
    // The same seed plays the same run: the first leg's hazards and opponent match.
    const again = createRunGame("other", { storage: memorySaveStorage() });
    again.newRun?.("pub night");
    pickStyle(again);
    expect(again.run()?.effects).toEqual(game.run()?.effects);
  });

  it("asks for a style before a new run, the last one first, and starts with the pick", () => {
    const storage = memorySaveStorage();
    const game = createRunGame("page-seed", { storage, profile: false });
    game.newRun?.("pub night");
    expect(game.run()).toMatchObject({ screen: "style", saves: 0 });
    expect(game.waiting).toBe(true);
    expect(game.hudRun()?.styles).toEqual({
      last: "house-darts",
      open: STYLES.map((s) => s.id),
      profile: null,
      tier: LEVEL_TIER,
      hints: true,
    });
    // The second click of a double click on New run lands on a card, and is ignored.
    game.chooseStyle?.("handful");
    idle(game, SCREEN_GUARD_MS - STEP);
    game.chooseStyle?.("handful");
    expect(game.run()).toMatchObject({ screen: "style", saves: 0 });
    // Going back keeps everything as it was, and asking again starts the guard again.
    game.back?.();
    expect(game.run()).toMatchObject({ screen: "title", saves: 0 });
    game.chooseStyle?.("handful");
    game.newRun?.("pub night");
    game.chooseStyle?.("handful");
    expect(game.run()?.screen).toBe("style");
    idle(game, SCREEN_GUARD_MS);
    game.chooseStyle?.("borrowed");
    expect(game.run()?.screen).toBe("style");
    game.chooseStyle?.("handful");
    expect(game.run()).toMatchObject({ seed: "pub night", style: "handful", screen: null });
    expect(game.state.match.config.visitDarts).toEqual([4]);
    expect(
      decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER).run,
    ).toMatchObject({ style: "handful", gear: styleOf("handful").gear });
  });

  it("asks for the style after the question, and keeps the saved run until the pick", () => {
    const storage = memorySaveStorage();
    play(inRun("kept", { storage }), 900);
    const before = storage.files.get(FILES.save);
    const game = createRunGame("kept", { storage });
    game.newRun?.("fresh start");
    idle(game, SCREEN_GUARD_MS);
    game.confirmNewRun?.();
    expect(game.run()).toMatchObject({ screen: "style", seed: "kept", canContinue: true });
    expect(storage.files.get(FILES.save)).toBe(before);
    // Back is the title, with the run still there.
    game.back?.();
    expect(game.run()).toMatchObject({ screen: "title", seed: "kept", canContinue: true });
    expect(storage.files.get(FILES.save)).toBe(before);
  });

  it("goes back from the styles to the summary they were opened on", () => {
    const storage = memorySaveStorage({ [FILES.save]: lostRunSave() });
    const game = inRun("lost", { storage });
    idle(game, SCREEN_GUARD_MS);
    game.newRun?.();
    expect(game.run()?.screen).toBe("style");
    game.back?.();
    expect(game.run()).toMatchObject({ screen: "summary", seed: "lost" });
    idle(game, SCREEN_GUARD_MS);
    game.quitToMenu?.();
    game.newRun?.();
    game.back?.();
    expect(game.run()?.screen).toBe("title");
  });

  it("starts past the title with a new run when nothing is saved, and saves it at once", () => {
    const storage = memorySaveStorage();
    const game = inRun("page-seed", { storage });
    expect(game.waiting).toBe(false);
    expect(game.run()).toMatchObject({
      seed: "page-seed",
      screen: null,
      saved: { ok: true },
      saves: 1,
    });
  });

  it("saves after every dart that lands and every visit, keeping the one before as the backup", () => {
    const storage = memorySaveStorage();
    const game = inRun("autosave", { storage });
    let darts = 0;
    for (let i = 0; i < 1200; i++) {
      const before = game.run()?.saves ?? 0;
      const events = (() => {
        const { state } = game;
        const mine = state.phase === "aiming" && currentPlayer(state.match) === 0;
        return game.step({ aim: T20, breathe: false, throw: mine && state.phaseMs >= 300 }, STEP);
      })();
      const landed = events.filter((e) => e.type === "landed").length;
      darts += landed;
      const checkpoint = events.some((e) => ["landed", "timedOut", "cleared"].includes(e.type));
      expect(game.run()?.saves).toBe(before + (checkpoint ? 1 : 0));
      if (landed > 0) {
        // The save holds every dart counted so far, the one that just landed included.
        const text = storage.files.get(FILES.save) ?? "";
        const actions = decodeRunSave(text, PLACEHOLDER_LADDER).leg?.play.actions ?? [];
        expect(actions).toHaveLength(darts);
        const backup = storage.files.get(FILES.backup) ?? "";
        const previous = decodeRunSave(backup, PLACEHOLDER_LADDER).leg?.play.actions ?? [];
        expect(previous.length).toBeLessThan(darts);
      }
    }
    expect(darts).toBeGreaterThan(6);
  });

  it("offers to continue a saved run on the title after a reload, then plays on from the same state", () => {
    const storage = memorySaveStorage();
    const first = inRun("reload", { storage });
    play(first, 900);
    const thrown = currentLeg(first.state.match).visits.length;
    expect(thrown).toBeGreaterThan(0);

    const second = createRunGame("reload", { storage });
    expect(second.waiting).toBe(true);
    expect(second.run()).toMatchObject({
      screen: "title",
      canContinue: true,
      loaded: { status: "loaded", from: "save" },
    });
    expect(second.hudRun()).toMatchObject({ screen: "title", canContinue: true });
    expect(second.state.match).toEqual(first.state.match);
    // Nothing moves while it waits, and the result button does nothing.
    const waiting = second.state;
    expect(second.step({ ...IDLE, throw: true }, STEP)).toEqual([]);
    second.resultAction();
    expect(second.state).toBe(waiting);

    second.continueRun?.();
    expect(second.waiting).toBe(false);
    expect(second.state.guardMs).toBe(500);
    play(second, 600);
    expect(currentLeg(second.state.match).visits.length).toBeGreaterThan(thrown);
  });

  it("goes from the result card through the shop to the next leg after a win, saving each step", () => {
    const storage = memorySaveStorage();
    const game = inRun("next", { storage });
    const [, second] = drawPeople(PLACEHOLDER_LADDER, "next");
    const { name, quirk } = characterOf(second?.own ?? "");
    finish(game);
    expect(game.run()).toMatchObject({ leg: 0, status: "playing", stats: { legsWon: 1 } });
    expect(game.hudRun()?.stats.status).toBe("playing");
    // The won leg's save already has the shop open, so a reload from here opens it.
    const saved = decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER);
    expect(saved).toMatchObject({ run: { leg: 1, shop: { rerolls: 0 } }, leg: null });
    let saves = game.run()?.saves ?? 0;
    game.resultAction();
    expect(game.run()).toMatchObject({ leg: 0, screen: "shop", saves });
    expect(game.waiting).toBe(true);
    expect(game.hudRun()?.shop).toMatchObject({ leg: 1, opponent: name });
    // Nothing plays while the shop is open.
    const state = game.state;
    expect(game.step({ aim: T20, breathe: false, throw: true }, STEP)).toEqual([]);
    expect(game.state).toBe(state);

    // As the shop comes up, its buttons wait out the guard, so a press meant for "Next leg"
    // buys nothing.
    const gold = game.run()?.shop?.gold ?? 0;
    expect(game.shopAction?.({ type: "buy", item: { staple: "bar-towel" } })).toEqual({
      ok: false,
      reason: "closed",
    });
    idle(game, SCREEN_GUARD_MS - STEP);
    game.leaveShop?.();
    expect(game.run()).toMatchObject({ screen: "shop", upgrades: [], saves });
    idle(game, STEP);

    // Buying is saved at once.
    expect(gold).toBeGreaterThanOrEqual(12);
    expect(game.shopAction?.({ type: "buy", item: { staple: "bar-towel" } })).toMatchObject({
      ok: true,
    });
    expect(game.run()).toMatchObject({ saves: ++saves, upgrades: ["bar-towel"] });
    expect(game.run()?.shop?.gold).toBe(gold - 12);
    expect(
      decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER).run,
    ).toMatchObject({ upgrades: ["bar-towel"], gold: gold - 12 });
    // A refusal saves nothing.
    expect(game.shopAction?.({ type: "sell", slot: 5 })).toEqual({ ok: false, reason: "unknown" });
    expect(game.run()?.saves).toBe(saves);

    game.leaveShop?.();
    expect(game.run()).toMatchObject({
      leg: 1,
      opponent: name,
      screen: null,
      saves: saves + 1,
      shop: null,
      // The upgrade bought, then the leg's hazard, then a habit.
      effects: [
        "bar-towel",
        ...drawHazards(PLACEHOLDER_LADDER, "next", 1),
        ...(quirk === undefined ? [] : [quirk]),
      ],
    });
    expect(game.state).toMatchObject({ phase: "aiming", guardMs: 500 });
    expect(dartsLeft(game.state.match)).toBe(3);
    // Out of the shop, its buttons do nothing.
    expect(game.shopAction?.({ type: "reroll" })).toEqual({ ok: false, reason: "closed" });
  });

  it("continues a run saved in the shop from the title, in its shop", () => {
    const storage = memorySaveStorage();
    const first = inRun("shop-reload", { storage });
    finish(first);
    first.resultAction();
    idle(first, SCREEN_GUARD_MS);
    first.shopAction?.({ type: "reroll" });
    const shop = first.run()?.shop;
    first.dispose?.();

    const game = createRunGame("shop-reload", { storage });
    expect(game.run()).toMatchObject({ screen: "title", canContinue: true, shop });
    expect(game.hudRun()?.shop?.view).toEqual(shop);
    // The shop's buttons do nothing behind the title.
    expect(game.shopAction?.({ type: "reroll" })).toEqual({ ok: false, reason: "closed" });
    game.continueRun?.();
    expect(game.run()?.screen).toBe("shop");
    expect(game.waiting).toBe(true);
    // A double click on Continue doesn't reach the shop's buttons under it.
    expect(game.shopAction?.({ type: "reroll" })).toEqual({ ok: false, reason: "closed" });
    idle(game, SCREEN_GUARD_MS);
    game.leaveShop?.();
    expect(game.run()).toMatchObject({ leg: 1, screen: null });
    expect(game.state).toMatchObject({ phase: "aiming", guardMs: 500 });

    // A scenario can open straight on the shop.
    const shown = inRun("x", {
      storage: memorySaveStorage({ [FILES.save]: storage.files.get(FILES.backup) ?? "" }),
    });
    expect(shown.run()?.screen).toBe("shop");
  });

  it("shows the summary after a lost leg, and offers no Continue for it on the title", () => {
    const storage = memorySaveStorage();
    const game = inRun("lose", { storage });
    finish(game, false);
    expect(game.run()).toMatchObject({ status: "lost", screen: null });
    game.resultAction();
    expect(game.run()).toMatchObject({ screen: "summary", canContinue: false });
    expect(game.waiting).toBe(true);
    expect(game.hudRun()?.seed).toBe("lose");

    const reloaded = inRun("lose", { storage });
    expect(reloaded.run()).toMatchObject({ status: "lost", screen: "summary" });
    expect(reloaded.step({ ...IDLE, throw: true }, STEP)).toEqual([]);

    // A finished run can't be continued, so the title doesn't offer it.
    const title = createRunGame("lose", { storage });
    expect(title.run()).toMatchObject({ screen: "title", canContinue: false });
    title.continueRun?.();
    expect(title.run()?.screen).toBe("title");

    // From the summary, back to the title, which has nothing to continue either.
    idle(game, SCREEN_GUARD_MS);
    game.quitToMenu?.();
    expect(game.run()).toMatchObject({ screen: "title", canContinue: false });
  });

  it("starts a new run on a new seed from the summary or the title", () => {
    const storage = memorySaveStorage({ [FILES.save]: lostRunSave() });
    // The page's seed is the lost run's, so the new run takes the next one.
    const game = inRun("lost", { storage });
    expect(game.run()).toMatchObject({ seed: "lost", screen: "summary" });
    idle(game, SCREEN_GUARD_MS);
    game.newRun?.();
    pickStyle(game);
    expect(game.run()).toMatchObject({ seed: "lost-1", leg: 0, status: "playing", screen: null });
    expect(game.state.guardMs).toBe(500);
    // The finished run is the backup now.
    expect(decodeRunSave(storage.files.get(FILES.backup) ?? "", PLACEHOLDER_LADDER).run.seed).toBe(
      "lost",
    );

    // A finished run on the title is replaced without a question.
    const title = createRunGame("lost", {
      storage: memorySaveStorage({ [FILES.save]: lostRunSave() }),
    });
    title.newRun?.();
    pickStyle(title);
    expect(title.run()).toMatchObject({ seed: "lost-1", screen: null, leg: 0 });
  });

  it("asks before a new run replaces a run that could be continued, and keeps it unless told", () => {
    const storage = memorySaveStorage();
    play(inRun("kept", { storage }), 900);
    const before = storage.files.get(FILES.save);

    const game = createRunGame("kept", { storage });
    expect(game.run()?.canContinue).toBe(true);
    game.newRun?.("  fresh start ");
    expect(game.run()).toMatchObject({ screen: "confirm", seed: "kept", saves: 0 });
    expect(game.waiting).toBe(true);
    expect(game.hudRun()?.screen).toBe("confirm");
    expect(game.step({ ...IDLE, throw: true }, STEP)).toEqual([]);
    // Backing out keeps the saved run, untouched.
    game.back?.();
    expect(game.run()).toMatchObject({ screen: "title", canContinue: true, seed: "kept" });
    expect(storage.files.get(FILES.save)).toBe(before);
    // Neither Continue nor New run work on the question.
    game.newRun?.("fresh start");
    game.continueRun?.();
    game.newRun?.();
    expect(game.run()?.screen).toBe("confirm");
    expect(storage.files.get(FILES.save)).toBe(before);

    // Yes replaces it with the new run: the seed typed in first, then (from a new title) none.
    game.back?.();
    game.newRun?.("fresh start");
    // As the question comes up, "Start new run" sits where New run was: the second click of a
    // double click on New run lands on it, and is ignored until the guard is over.
    game.confirmNewRun?.();
    idle(game, SCREEN_GUARD_MS - STEP);
    game.confirmNewRun?.();
    expect(game.run()).toMatchObject({ screen: "confirm", seed: "kept" });
    expect(storage.files.get(FILES.save)).toBe(before);
    // Going back and asking again starts the guard again.
    game.back?.();
    idle(game, SCREEN_GUARD_MS);
    game.newRun?.("fresh start");
    game.confirmNewRun?.();
    expect(game.run()?.screen).toBe("confirm");
    idle(game, SCREEN_GUARD_MS);
    game.confirmNewRun?.();
    pickStyle(game);
    expect(game.run()).toMatchObject({ seed: "fresh start", screen: null, leg: 0, saves: 1 });
    expect(game.state.guardMs).toBe(500);
    const saved = decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER);
    expect(saved.run.seed).toBe("fresh start");
    expect(storage.files.get(FILES.backup)).toBe(before);
  });

  describe("in two tabs", () => {
    const savedSeed = (storage: ReturnType<typeof memorySaveStorage>): string =>
      decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER).run.seed;

    it("asks before a new run replaces one that another tab started since", () => {
      const storage = memorySaveStorage();
      const second = createRunGame("second", { storage });
      expect(second.run()?.canContinue).toBe(false);
      const first = inRun("first", { storage });
      play(first, 900);
      const before = storage.files.get(FILES.save);
      second.newRun?.();
      // The question offers to go on with that run, as with any other.
      expect(second.run()).toMatchObject({ screen: "confirm", seed: "first", canContinue: true });
      second.back?.();
      expect(second.run()).toMatchObject({ screen: "title", canContinue: true });
      expect(storage.files.get(FILES.save)).toBe(before);
      second.continueRun?.();
      expect(second.state.match).toEqual(first.state.match);
    });

    it("asks as the style is picked, when the other tab's run began behind the styles", () => {
      const storage = memorySaveStorage();
      const second = createRunGame("second", { storage });
      second.newRun?.();
      idle(second, SCREEN_GUARD_MS);
      expect(second.run()?.screen).toBe("style");
      const first = inRun("first", { storage });
      pickStyle(second);
      expect(second.run()).toMatchObject({ screen: "confirm", seed: "first" });
      expect(savedSeed(storage)).toBe("first");
      idle(second, SCREEN_GUARD_MS);
      second.confirmNewRun?.();
      // Yes is yes, however far that run has come in the meantime.
      play(first, 900);
      pickStyle(second);
      expect(second.run()).toMatchObject({ screen: null, seed: "second" });
      expect(savedSeed(storage)).toBe("second");
    });

    it("goes on with what the file holds, not with what this tab knew of it", () => {
      const storage = memorySaveStorage();
      const first = inRun("first", { storage });
      first.pause?.();
      first.quitToMenu?.();
      const second = createRunGame("second", { storage });
      second.newRun?.();
      idle(second, SCREEN_GUARD_MS);
      second.confirmNewRun?.();
      pickStyle(second);
      first.continueRun?.();
      expect(first.run()).toMatchObject({ screen: null, seed: "second" });
      // A run that ended there can't be gone on with here. Its summary comes up instead, once.
      first.pause?.();
      first.quitToMenu?.();
      storage.files.set(FILES.save, lostRunSave());
      first.continueRun?.();
      expect(first.run()).toMatchObject({ screen: "summary", canContinue: false, seed: "lost" });
      idle(first, SCREEN_GUARD_MS);
      first.quitToMenu?.();
      expect(first.run()?.screen).toBe("title");
    });

    /** A tab at the title. The last save is that of a dart, so the backup is one behind. */
    const aheadOfBackup = (storage: ReturnType<typeof memorySaveStorage>): RunGame => {
      const game = inRun("mine", { storage });
      const thrown = (): number => currentLeg(game.state.match).visits.length;
      play(game, 900);
      const before = thrown();
      for (let i = 0; i < 9000 && thrown() === before; i++) play(game, 1);
      expect(thrown()).toBe(before + 1);
      game.pause?.();
      game.quitToMenu?.();
      return game;
    };

    it("keeps its own run when the file was damaged since", () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const storage = memorySaveStorage();
      const game = aheadOfBackup(storage);
      const { darts } = game.run()?.stats ?? {};
      const older = createRunGame("older", {
        storage: memorySaveStorage({ [FILES.save]: storage.files.get(FILES.backup) ?? "" }),
      });
      expect(older.run()).toMatchObject({ seed: "mine", canContinue: true });
      expect(older.state.match).not.toEqual(game.state.match);
      const { match } = game.state;
      storage.files.set(FILES.save, "{ cut off");
      game.newRun?.();
      expect(game.run()).toMatchObject({ screen: "confirm", seed: "mine", stats: { darts } });
      expect(game.state.match).toEqual(match);
      // Nor is there anything to tell when the backup is damaged too: the run is still here.
      storage.files.set(FILES.backup, "{ cut off");
      game.back?.();
      game.newRun?.();
      expect(game.run()).toMatchObject({ screen: "confirm", seed: "mine", notice: null });
      game.back?.();
      game.continueRun?.();
      expect(game.state.match).toEqual(match);
      vi.restoreAllMocks();
    });

    it("keeps its own run when only the damaged file's backup is held for a moment", () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const storage = memorySaveStorage();
      const game = aheadOfBackup(storage);
      const { match } = game.state;
      storage.files.set(FILES.save, "{ cut off");
      const { read } = storage;
      let held = true;
      storage.read = (name) => {
        if (held && name === FILES.backup) {
          held = false;
          throw new Error("EBUSY");
        }
        return read(name);
      };
      game.newRun?.();
      expect(held).toBe(false);
      expect(game.run()).toMatchObject({ screen: "confirm", seed: "mine", canContinue: true });
      expect(game.state.match).toEqual(match);
      vi.restoreAllMocks();
    });

    it("goes back to the title from the styles when a run in play took the summary's place", () => {
      const storage = memorySaveStorage();
      const game = inRun("mine", { storage });
      finish(game, false);
      game.resultAction();
      idle(game, SCREEN_GUARD_MS);
      expect(game.run()).toMatchObject({ screen: "summary", status: "lost" });
      const other = createRunGame("theirs", { storage });
      idle(other, SCREEN_GUARD_MS);
      other.newRun?.();
      pickStyle(other);
      game.newRun?.();
      expect(game.run()).toMatchObject({ screen: "confirm", seed: "theirs" });
      idle(game, SCREEN_GUARD_MS);
      game.confirmNewRun?.();
      expect(game.run()?.screen).toBe("style");
      game.back?.();
      expect(game.run()).toMatchObject({ screen: "title", seed: "theirs", canContinue: true });
    });

    it("leaves a newer version's save alone that took the run's place", () => {
      const storage = memorySaveStorage();
      const game = inRun("mine", { storage });
      game.pause?.();
      game.quitToMenu?.();
      const newer = newerSave();
      storage.files.set(FILES.save, newer);
      game.newRun?.();
      pickStyle(game);
      expect(game.run()).toMatchObject({ screen: null, notice: "newer" });
      expect(storage.files.get(FILES.save)).toBe(newer);
    });
  });

  it("falls back to the backup when the save is corrupt, and starts fresh when both are", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const storage = memorySaveStorage();
      const first = inRun("fallback", { storage });
      play(first, 900);
      const backup = storage.files.get(FILES.backup);
      storage.files.set(FILES.save, "{ cut off");

      const second = createRunGame("fallback", { storage });
      expect(second.run()).toMatchObject({
        screen: "title",
        canContinue: true,
        loaded: { status: "loaded", from: "backup" },
      });
      expect(storage.files.get(copy(1))).toBe("{ cut off");
      expect(storage.files.get(FILES.backup)).toBe(backup);
      // A word to the player that the run went back a step, until they dismiss it.
      expect(second.run()?.notice).toBe("backup");
      expect(second.hudRun()?.notice).toBe("backup");
      second.dismissNotice?.();
      expect(second.run()?.notice).toBeNull();

      storage.files.set(FILES.backup, "also broken");
      const third = inRun("fresh", { storage });
      expect(third.run()).toMatchObject({
        seed: "fresh",
        leg: 0,
        screen: null,
        loaded: { status: "unreadable" },
        saved: { ok: true },
        notice: "unreadable",
      });
      expect(third.hudRun()?.notice).toBe("unreadable");
      expect(storage.files.get(copy(1))).toBe("{ cut off");
      expect(storage.files.get(copy(2))).toBe("also broken");
      // A fourth start finds the same broken text, and keeps no second copy of it.
      storage.files.set(FILES.save, "{ cut off");
      storage.files.set(FILES.backup, "also broken");
      inRun("fresh", { storage });
      expect(storage.files.has(copy(3))).toBe(false);
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("leaves a newer version's save alone, plays on unsaved, and says so", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const storage = memorySaveStorage();
      play(inRun("newer", { storage }), 900);
      storage.files.set(FILES.save, newerSave());
      const before = runFiles(storage);

      const game = createRunGame("older", { storage });
      // The title says runs aren't saved, and offers nothing to continue.
      expect(game.run()).toMatchObject({
        screen: "title",
        canContinue: false,
        loaded: { status: "newer" },
        saved: null,
        notice: "newer",
      });
      expect(game.hudRun()).toMatchObject({
        notice: "newer",
        unsaved: "newer",
        canContinue: false,
      });
      // A new run over it asks nothing, as it replaces nothing.
      game.newRun?.();
      pickStyle(game);
      expect(game.run()).toMatchObject({
        seed: "older",
        leg: 0,
        screen: null,
        saved: { ok: false, reason: "read-only" },
      });
      play(game, 900);
      expect(currentLeg(game.state.match).visits.length).toBeGreaterThan(0);
      expect(game.run()?.saved).toMatchObject({ ok: false, reason: "read-only" });
      // Paused, the menu says so too, and quitting saves nothing: there is still nothing to
      // continue.
      game.pause?.();
      expect(game.hudRun()).toMatchObject({ paused: true, unsaved: "newer" });
      game.quitToMenu?.();
      expect(game.run()).toMatchObject({ screen: "title", canContinue: false });
      // The newer save and its backup are as they were, and nothing was copied aside.
      expect(runFiles(storage)).toEqual(before);
      // Refused saves aren't warned about one by one: the load's warning is the only one.
      expect(warn).toHaveBeenCalledTimes(1);

      // Skipping the title plays on unsaved just the same.
      const skipped = inRun("older", { storage });
      expect(skipped.run()).toMatchObject({
        screen: null,
        saved: { ok: false, reason: "read-only" },
      });
      play(skipped, 300);
      expect(runFiles(storage)).toEqual(before);
    } finally {
      warn.mockRestore();
    }
  });

  it("tells the player when a newer version writes the save while the run plays", () => {
    const storage = memorySaveStorage();
    const game = inRun("overtaken", { storage });
    play(game, 300);
    expect(game.run()?.notice).toBeNull();
    const newer = newerSave();
    storage.files.set(FILES.save, newer);
    play(game, 900);
    expect(game.run()).toMatchObject({
      saved: { ok: false, reason: "read-only" },
      notice: "newer",
    });
    expect(storage.files.get(FILES.save)).toBe(newer);
    // Dismissed, it stays away: later refused saves don't bring it back.
    game.dismissNotice?.();
    play(game, 900);
    expect(game.run()?.notice).toBeNull();
  });

  it("saves every second while the player aims, so a reload keeps the time used", () => {
    const storage = memorySaveStorage();
    const game = inRun("aiming", { storage });
    expect(game.state).toMatchObject({ phase: "aiming", turn: 0 });
    const saves = game.run()?.saves ?? 0;
    // Steps of a sixtieth of a second add up to a hair under a second in 60, so a save takes 61.
    const perSave = Math.ceil(AIMING_SAVE_MS / STEP) + 1;
    play(game, 3 * perSave - 1, false);
    expect(game.run()?.saves).toBe(saves + 2);
    play(game, 1, false);
    expect(game.run()?.saves).toBe(saves + 3);
    const saved = decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER);
    expect(saved.leg?.play.phaseMs).toBeGreaterThanOrEqual(3 * AIMING_SAVE_MS);
    const reloaded = inRun("aiming", { storage });
    expect(reloaded.state.phaseMs).toBeGreaterThanOrEqual(3 * AIMING_SAVE_MS);
  });

  it("saves at once when the page is hidden or left, and not after it is disposed", () => {
    const storage = memorySaveStorage();
    const page = testPage();
    const game = inRun("hidden", { storage, page });
    const saves = (): number => game.run()?.saves ?? 0;
    play(game, 20, false);
    const start = saves();
    // Shown again: nothing to do.
    page.fire("visibilitychange");
    expect(saves()).toBe(start);
    expect(game.paused).toBe(false);
    page.shown = false;
    page.fire("visibilitychange");
    expect(saves()).toBe(start + 1);
    const text = storage.files.get(FILES.save) ?? "";
    expect(decodeRunSave(text, PLACEHOLDER_LADDER).leg?.play.phaseMs).toBe(game.state.phaseMs);
    // Hidden, it paused too.
    expect(game.paused).toBe(true);
    page.shown = true;
    game.resume?.();
    // Nothing moved since: no save.
    page.fire("pagehide");
    expect(saves()).toBe(start + 1);
    play(game, 5, false);
    page.fire("pagehide");
    expect(saves()).toBe(start + 2);
    expect(inRun("hidden", { storage }).state.phaseMs).toBe(game.state.phaseMs);

    play(game, 5, false);
    game.dispose?.();
    page.fire("pagehide");
    page.fire("blur");
    expect(saves()).toBe(start + 2);
    expect(game.paused).toBe(false);
  });

  it("pauses and saves when the picture is lost, and takes no notice once it is disposed", () => {
    const storage = memorySaveStorage();
    const page = testPage();
    const game = inRun("lost-picture", { storage, page });
    play(game, 30, false);
    page.fire("webglcontextlost");
    expect(game.run()).toMatchObject({ paused: true, saved: { ok: true } });
    const { phaseMs } = game.state;
    expect(inRun("lost-picture", { storage }).state.phaseMs).toBe(phaseMs);
    // The turn's timer stands still until the player goes on, also once the picture is back.
    play(game, 60, false);
    page.fire("webglcontextrestored");
    play(game, 60, false);
    expect(game.state.phaseMs).toBe(phaseMs);
    game.resume?.();
    play(game, 1, false);
    expect(game.state.phaseMs).toBeGreaterThan(phaseMs);
    game.dispose?.();
    page.fire("webglcontextlost");
    expect(game.run()).toMatchObject({ paused: false });
  });

  it("is paused as the settings close when the picture was lost behind them", () => {
    const page = testPage();
    const game = inRun("lost-behind", { storage: memorySaveStorage(), page });
    play(game, 30, false);
    game.settingsOver?.(true);
    page.fire("webglcontextlost");
    game.settingsOver?.(false);
    expect(game.hudRun()).toMatchObject({ paused: true, held: false, lostPicture: "gone" });
    game.resume?.();
    expect(game.paused).toBe(true);
    page.fire("webglcontextrestored");
    game.resume?.();
    expect(game.paused).toBe(false);
  });

  it("tells nobody to reload the page in the desktop game, however long the picture is gone", () => {
    let now = 0;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    for (const [reloads, says] of [
      [true, "still-gone"],
      [false, "gone"],
    ] as const) {
      const page = { ...testPage(), reloads };
      const game = inRun("desktop", { storage: memorySaveStorage(), page });
      page.fire("webglcontextlost");
      now += RELOAD_ADVICE_MS;
      expect(game.hudRun()?.lostPicture).toBe(says);
    }
    vi.restoreAllMocks();
  });

  it("can't go on without a picture, whichever way the player tries", () => {
    const storage = memorySaveStorage();
    const page = testPage();
    const game = inRun("no-picture", { storage, page });
    play(game, 30, false);
    const { phaseMs } = game.state;
    page.fire("webglcontextlost");
    game.resume?.();
    expect(game.paused).toBe(true);
    expect(game.hudRun()).toMatchObject({ paused: true, lostPicture: "gone" });
    // From the title it can be gone on with, and stands still at once.
    game.quitToMenu?.();
    game.continueRun?.();
    play(game, 30, false);
    expect(game.paused).toBe(true);
    expect(game.state.phaseMs).toBe(phaseMs);
    page.fire("webglcontextrestored");
    expect(game.hudRun()).toMatchObject({ paused: true, lostPicture: null });
    game.resume?.();
    play(game, 1, false);
    expect(game.paused).toBe(false);
    expect(game.state.phaseMs).toBeGreaterThan(phaseMs);
  });

  it("plays without saving when there is no storage", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const game = inRun("nowhere", { storage: null });
      expect(game.run()).toMatchObject({ screen: null, saved: { ok: false, reason: "storage" } });
      play(game, 300);
      expect(game.state.match.legs[0]?.visits.length).toBeGreaterThan(0);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("the opponent choice in the game", () => {
  /** Storage holding a run of the choice scenario's seed after `legs` won legs. */
  const savedAfter = (legs: number) =>
    memorySaveStorage({ [FILES.save]: encodeRunSave({ run: choiceRun(legs), leg: null }) });

  it("shows the cards after the third leg's win and the shop, then plays the picked card", () => {
    const storage = savedAfter(2);
    const game = inRun("ignored", { storage });
    expect(game.run()).toMatchObject({ leg: 2, screen: "boss", choice: null, twist: null });
    stepUp(game);
    finish(game);
    expect(game.run()).toMatchObject({ status: "playing", stats: { legsWon: 3 } });
    expect(game.run()?.choice?.picked).toBeNull();
    // That leg had no card, and its result names the boss's purse.
    expect(game.hudRun()?.purse).toBe(60);

    // The shop comes first: no card can be picked while it is open.
    game.resultAction();
    expect(game.run()?.screen).toBe("shop");
    game.chooseOpponent?.("riskier");
    expect(game.run()?.choice?.picked).toBeNull();
    expect(game.hudRun()?.shop?.opponent).toBeNull();
    // Leaving it shows the cards, saved with the shop closed and no card picked yet.
    idle(game, SCREEN_GUARD_MS);
    game.leaveShop?.();
    expect(game.run()).toMatchObject({ screen: "choice", shop: null, choice: { picked: null } });
    const closed = decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER);
    expect(closed).toMatchObject({ run: { shop: null, choice: { picked: null } }, leg: null });
    expect(game.waiting).toBe(true);
    expect(game.hudRun()?.choice).toMatchObject({
      leg: 3,
      riskier: { id: "net-mender", opponent: "Nell", gold: 65, twist: { id: "short-leg" } },
      safer: { id: "deckhand", opponent: "Bram", gold: 10 },
    });
    // Nothing is thrown while the cards wait, and the result button does nothing more.
    const waiting = game.state;
    expect(game.step({ ...IDLE, throw: true }, STEP)).toEqual([]);
    game.resultAction();
    expect(game.state).toBe(waiting);

    // A pick as the cards come up is a press meant for the shop, a buy or Continue pressed twice:
    // it is ignored until the cards have been on show for `CHOICE_GUARD_MS`.
    game.chooseOpponent?.("safer");
    idle(game, CHOICE_GUARD_MS - STEP);
    game.chooseOpponent?.("safer");
    expect(game.run()).toMatchObject({ screen: "choice", choice: { picked: null } });
    idle(game, STEP);

    const saves = game.run()?.saves ?? 0;
    game.chooseOpponent?.("riskier");
    expect(game.waiting).toBe(false);
    expect(game.run()).toMatchObject({
      leg: 3,
      screen: null,
      opponent: "Nell",
      twist: "short-leg",
      choice: { picked: "riskier" },
      saves: saves + 1,
    });
    expect(game.hudRun()?.twist).toMatchObject({ name: "Short Leg", detail: "301 to start" });
    // The card's reward is named on the result card if the leg is won.
    expect(game.hudRun()?.purse).toBe(65);
    expect(game.state).toMatchObject({ phase: "aiming", guardMs: 500 });
    expect(currentLeg(game.state.match).scores).toEqual([301, 301]);
    const saved = decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER);
    expect(saved.run.choice?.picked).toBe("riskier");
    // A second pick changes nothing.
    game.chooseOpponent?.("safer");
    expect(game.run()?.choice?.picked).toBe("riskier");
  });

  it("names the next leg's venue behind a screen, so its room can get ready", () => {
    const storage = savedAfter(2);
    const game = inRun("ignored", { storage });
    const venues = () => ({ now: game.venue, next: game.nextVenue });
    expect(venues()).toEqual({ now: "back-room", next: null });
    stepUp(game);
    finish(game);
    expect(game.nextVenue).toBeNull();
    // The third win ends the Back Room's legs. The room stays while the shop and the cards wait.
    game.resultAction();
    expect(game.run()?.screen).toBe("shop");
    expect(venues()).toEqual({ now: "back-room", next: "harbour-bar" });
    idle(game, SCREEN_GUARD_MS);
    game.leaveShop?.();
    expect(game.run()?.screen).toBe("choice");
    expect(venues()).toEqual({ now: "back-room", next: "harbour-bar" });
    idle(game, CHOICE_GUARD_MS);
    game.chooseOpponent?.("safer");
    expect(venues()).toEqual({ now: "harbour-bar", next: null });
    // Lost there, the night's spare leg covers it, and the leg is played again in the same room.
    finish(game, false);
    game.resultAction();
    expect(game.run()).toMatchObject({ screen: null, leg: 3 });
    expect(venues()).toEqual({ now: "harbour-bar", next: null });
    // Lost again, the run's summary is followed by a new run, back in the first room.
    finish(game, false);
    game.resultAction();
    expect(game.run()?.screen).toBe("summary");
    expect(venues()).toEqual({ now: "harbour-bar", next: "back-room" });
    // The same on the title after a reload, but not when there is a run to continue in its room.
    const lost = createRunGame("ignored", { storage });
    expect(lost.run()).toMatchObject({ screen: "title", canContinue: false });
    expect([lost.venue, lost.nextVenue]).toEqual(["harbour-bar", "back-room"]);
    const saved = createRunGame("ignored", { storage: savedAfter(3) });
    expect(saved.run()).toMatchObject({ screen: "title", canContinue: true });
    expect(saved.nextVenue).toBeNull();
  });

  it("brings the cards back after a reload, and the picked leg after another", () => {
    const storage = savedAfter(3);
    const prompt = createRunGame("ignored", { storage });
    expect(prompt.run()).toMatchObject({ screen: "title", canContinue: true });
    idle(prompt, CHOICE_GUARD_MS);
    // The cards wait behind the title: picking does nothing there.
    prompt.chooseOpponent?.("safer");
    expect(prompt.run()?.choice?.picked).toBeNull();
    prompt.continueRun?.();
    expect(prompt.run()?.screen).toBe("choice");
    // The title's time doesn't count towards the cards' guard.
    prompt.chooseOpponent?.("safer");
    expect(prompt.run()?.choice?.picked).toBeNull();
    idle(prompt, CHOICE_GUARD_MS);
    prompt.chooseOpponent?.("safer");
    expect(prompt.run()).toMatchObject({
      screen: null,
      opponent: "Bram",
      twist: "bounty-segment",
    });
    expect(currentLeg(prompt.state.match).scores).toEqual([501, 501]);

    const reloaded = inRun("ignored", { storage });
    expect(reloaded.run()).toMatchObject({
      leg: 3,
      screen: null,
      opponent: "Bram",
      twist: "bounty-segment",
      choice: { picked: "safer" },
    });
  });
});

describe("a boss in the game", () => {
  const savedAfter = (legs: number) =>
    memorySaveStorage({ [FILES.save]: encodeRunSave({ run: choiceRun(legs), leg: null }) });

  it("is announced with their rule before the leg, which waits for the player to step up", () => {
    const storage = savedAfter(2);
    const game = inRun("ignored", { storage });
    expect(game.run()).toMatchObject({ leg: 2, screen: "boss", opponent: "Peg" });
    expect(game.waiting).toBe(true);
    expect(game.boss).toBe(true);
    expect(game.hudRun()).toMatchObject({
      screen: "boss",
      starts: true,
      foe: { id: "landlady", gold: 60, quirk: { id: "last-orders", rule: true } },
    });
    // Nothing plays under the announcement, neither the player nor the clock.
    const { state } = game;
    expect(game.step({ aim: T20, breathe: false, throw: true }, STEP)).toEqual([]);
    game.resultAction();
    expect(game.state).toBe(state);
    // A press as it comes up was meant for the screen before it.
    game.stepUp?.();
    idle(game, SCREEN_GUARD_MS - STEP);
    game.stepUp?.();
    expect(game.run()?.screen).toBe("boss");
    idle(game, STEP);
    game.stepUp?.();
    expect(game.run()?.screen).toBeNull();
    // And the press that starts the leg throws nothing.
    expect(game.state).toMatchObject({ phase: "aiming", guardMs: 500 });
    // Stepping up is for the announcement alone.
    play(game, 60);
    const later = game.state;
    game.stepUp?.();
    expect(game.state).toBe(later);
  });

  it("is announced again after a reload, until the leg has started", () => {
    const storage = savedAfter(2);
    const before = createRunGame("ignored", { storage });
    expect(before.run()).toMatchObject({ screen: "title", canContinue: true });
    // Behind the title, nobody steps up.
    idle(before, SCREEN_GUARD_MS);
    before.stepUp?.();
    expect(before.run()?.screen).toBe("title");
    before.continueRun?.();
    expect(before.run()?.screen).toBe("boss");
    stepUp(before);
    expect(before.run()?.screen).toBeNull();
    play(before, 400);
    before.flush();
    expect(inRun("ignored", { storage }).run()).toMatchObject({ leg: 2, screen: null });
  });

  it("can be paused over, and the announcement is still there after", () => {
    const game = inRun("ignored", { storage: savedAfter(2) });
    idle(game, SCREEN_GUARD_MS);
    game.pause?.();
    expect(game.run()).toMatchObject({ paused: true, screen: "boss" });
    game.stepUp?.();
    expect(game.run()?.screen).toBe("boss");
    game.resume?.();
    expect(game.run()).toMatchObject({ paused: false, screen: "boss" });
    stepUp(game);
    expect(game.run()?.screen).toBeNull();
  });

  it("isn't who waits at other legs: those start at once", () => {
    const game = inRun("ignored", { storage: savedAfter(1) });
    expect(game.run()).toMatchObject({ leg: 1, screen: null });
    expect(game.boss).toBe(false);
  });
});

describe("the night of a new run", () => {
  it("offers a new player the first night with the hints on, and starts on what they set", () => {
    const storage = memorySaveStorage();
    const game = createRunGame("nights", { storage });
    // There is nothing to set before New run asks.
    game.chooseTier?.("saturday");
    game.newRun?.();
    expect(game.hudRun()?.styles).toMatchObject({ tier: "tuesday", hints: true });
    game.chooseTier?.("sunday");
    expect(game.hudRun()?.styles).toMatchObject({ tier: "tuesday" });
    game.chooseTier?.("saturday");
    game.chooseHints?.(false);
    expect(game.hudRun()?.styles).toMatchObject({ tier: "saturday", hints: false });
    expect(game.run()?.saves).toBe(0);
    pickStyle(game, "house-darts", null);
    expect(
      decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER).run.terms,
    ).toEqual(termsOf("saturday", false));
    // Nothing changes a run that plays.
    game.chooseTier?.("tuesday");
    game.chooseHints?.(true);
    expect(game.hudRun()?.stats.terms).toEqual(termsOf("saturday", false));

    // The next one starts from there, after a reload too, and going back forgets what was set.
    const again = createRunGame("nights-2", { storage });
    again.newRun?.("next");
    idle(again, SCREEN_GUARD_MS);
    again.confirmNewRun?.();
    expect(again.hudRun()?.styles).toMatchObject({ tier: "saturday", hints: false });
    again.chooseTier?.("thursday");
    again.back?.();
    again.newRun?.("next");
    idle(again, SCREEN_GUARD_MS);
    again.confirmNewRun?.();
    expect(again.hudRun()?.styles).toMatchObject({ tier: "saturday", hints: false });
  });
});

describe("a spare leg in the game", () => {
  /** A new run on `tier` whose first leg was just lost without a dart. */
  function lostFirst(tier: string, storage = memorySaveStorage()): RunGame {
    const game = createRunGame("spare", { storage });
    game.newRun?.();
    pickStyle(game, "house-darts", tier);
    finish(game, false);
    return game;
  }

  it("goes from the result card straight back to the same leg, with new darts and no shop", () => {
    const game = lostFirst("thursday");
    expect(game.run()).toMatchObject({ screen: null, leg: 0 });
    game.resultAction();
    expect(game.run()).toMatchObject({ screen: null, leg: 0 });
    expect(game.state.phase).toBe("aiming");
    expect(game.state.match.legs[0]?.visits).toEqual([]);
    expect(game.hudRun()?.stats).toMatchObject({ legsLost: 1, spares: 0 });

    // That was the only spare: the next loss ends the run.
    finish(game, false);
    game.resultAction();
    expect(game.run()?.screen).toBe("summary");
  });

  it("ends the run at once on the night without one", () => {
    const game = lostFirst("saturday");
    game.resultAction();
    expect(game.run()?.screen).toBe("summary");
  });

  it("starts the leg again after a reload on the result card, and goes on in it after another", () => {
    const storage = memorySaveStorage();
    const game = lostFirst("thursday", storage);
    game.flush();
    const onCard = createRunGame("other", { storage });
    onCard.continueRun?.();
    expect(onCard.run()).toMatchObject({ screen: null, leg: 0 });
    expect(onCard.state.phase).toBe("aiming");
    play(onCard, 300);
    onCard.flush();
    const inLeg = createRunGame("another", { storage });
    inLeg.continueRun?.();
    expect(inLeg.state).toEqual({ ...onCard.state, guardMs: inLeg.state.guardMs });
    finish(inLeg, false);
    inLeg.resultAction();
    expect(inLeg.run()?.screen).toBe("summary");
  });
});

describe("pausing a run", () => {
  it("stands still while paused, and holds off clicks once resumed", () => {
    const storage = memorySaveStorage();
    const game = inRun("pause", { storage });
    play(game, 200);
    expect(game.run()?.canContinue).toBe(true);
    expect(game.hudRun()?.pausable).toBe(true);
    const saves = game.run()?.saves ?? 0;
    game.pause?.();
    expect(game.paused).toBe(true);
    expect(game.waiting).toBe(true);
    expect(game.run()).toMatchObject({ paused: true, screen: null });
    expect(game.hudRun()).toMatchObject({ paused: true, pausable: false, seed: "pause" });
    // Pausing saved what moved since the last save.
    expect(game.run()?.saves).toBe(saves + 1);
    const still = game.state;
    expect(game.step({ aim: T20, breathe: true, throw: true }, STEP)).toEqual([]);
    game.resultAction();
    expect(game.state).toBe(still);
    // Pausing again changes nothing.
    game.pause?.();
    expect(game.run()?.saves).toBe(saves + 1);

    game.resume?.();
    expect(game.paused).toBe(false);
    expect(game.state.guardMs).toBe(500);
    play(game, 600);
    expect(game.state.timeMs).toBeGreaterThan(still.timeMs);
  });

  it("pauses when the page loses the focus or is hidden, in a leg or a shop, and nowhere else", () => {
    const page = testPage();
    const game = createRunGame("blur", { storage: memorySaveStorage(), page });
    // On the title there is nothing to pause.
    page.fire("blur");
    expect(game.paused).toBe(false);
    game.newRun?.();
    pickStyle(game);
    page.fire("blur");
    expect(game.paused).toBe(true);
    game.resume?.();
    page.shown = false;
    page.fire("visibilitychange");
    expect(game.paused).toBe(true);
    page.shown = true;
    game.resume?.();

    // In the shop, the shop's buttons wait for the resume.
    finish(game);
    game.resultAction();
    expect(game.run()?.screen).toBe("shop");
    idle(game, SCREEN_GUARD_MS);
    expect(game.shopAction?.({ type: "reroll" })).toMatchObject({ ok: true });
    page.fire("blur");
    expect(game.run()).toMatchObject({ screen: "shop", paused: true });
    expect(game.shopAction?.({ type: "reroll" })).toEqual({ ok: false, reason: "closed" });
    game.leaveShop?.();
    expect(game.run()).toMatchObject({ screen: "shop", leg: 0 });
    // Paused, the shop's guard time doesn't run, and the scene doesn't call idle at all; once
    // resumed, the guard starts again, so the click on Resume buys nothing under it.
    idle(game, 1000);
    game.resume?.();
    expect(game.shopAction?.({ type: "reroll" })).toEqual({ ok: false, reason: "closed" });
    idle(game, SCREEN_GUARD_MS);
    expect(game.shopAction?.({ type: "reroll" })).toMatchObject({ ok: true });
    game.leaveShop?.();
    expect(game.run()).toMatchObject({ screen: null, leg: 1 });

    // On the summary there is nothing to pause either.
    finish(game, false);
    game.resultAction();
    expect(game.run()?.screen).toBe("summary");
    page.fire("blur");
    expect(game.paused).toBe(false);
  });

  it("pauses over the opponent cards, whose guard waits, and quits and continues back to them", () => {
    const storage = memorySaveStorage({
      [FILES.save]: encodeRunSave({ run: choiceRun(3), leg: null }),
    });
    const game = inRun("ignored", { storage });
    expect(game.run()?.screen).toBe("choice");
    expect(game.hudRun()?.pausable).toBe(true);
    idle(game, CHOICE_GUARD_MS - 2 * STEP);
    game.pause?.();
    expect(game.hudRun()).toMatchObject({ screen: "choice", paused: true, pausable: false });
    // Paused, the cards' guard time stands still, and no card can be picked.
    idle(game, 1000);
    game.chooseOpponent?.("safer");
    expect(game.run()?.choice?.picked).toBeNull();

    // Quitting saves the run at its cards, and Continue brings them back, guarded again.
    game.quitToMenu?.();
    expect(game.run()).toMatchObject({ screen: "title", canContinue: true });
    const saved = decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER);
    expect(saved).toMatchObject({ run: { shop: null, choice: { picked: null } }, leg: null });
    game.continueRun?.();
    expect(game.run()?.screen).toBe("choice");
    game.chooseOpponent?.("safer");
    expect(game.run()?.choice?.picked).toBeNull();
    // Resuming over the cards starts their guard again, too.
    idle(game, CHOICE_GUARD_MS - STEP);
    game.pause?.();
    game.resume?.();
    idle(game, CHOICE_GUARD_MS - STEP);
    game.chooseOpponent?.("safer");
    expect(game.run()?.choice?.picked).toBeNull();
    idle(game, STEP);
    game.chooseOpponent?.("safer");
    expect(game.run()).toMatchObject({ screen: null, choice: { picked: "safer" } });
  });

  it("stands still while the settings are open at the oche, and goes on without the pause menu", () => {
    const storage = memorySaveStorage();
    const game = inRun("settings", { storage });
    play(game, 30, false);
    const { state } = game;
    game.settingsOver?.(true);
    expect(game).toMatchObject({ waiting: true, paused: true, held: true });
    expect(game.hudRun()).toMatchObject({ paused: false, held: true });
    // The time the player has used is saved, as in a pause.
    const saved = decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER);
    expect(saved.leg?.play.timeMs).toBe(state.timeMs);
    for (let i = 0; i < 1000; i++) game.step({ aim: T20, breathe: false, throw: true }, STEP);
    game.resume?.();
    game.quitToMenu?.();
    expect(game).toMatchObject({ screen: null, held: true });
    expect(game.state).toBe(state);

    game.settingsOver?.(false);
    expect(game).toMatchObject({ waiting: false, paused: false, held: false });
    // The press that closed them, or its double click, throws nothing.
    game.step({ aim: T20, breathe: false, throw: true }, STEP);
    expect(game.state.darts).toHaveLength(0);
    expect(game.state.visitClockMs).toBeCloseTo(state.visitClockMs + STEP);
    play(game, 30, false);
    game.step({ aim: T20, breathe: false, throw: true }, STEP);
    expect(game.state.darts).toHaveLength(1);

    // In the opponent's visit, and with a dart in the air, just the same.
    const flying = game.state;
    expect(flying.phase).toBe("flight");
    game.settingsOver?.(true);
    game.step(IDLE, STEP);
    expect(game.state).toBe(flying);
    game.settingsOver?.(false);
    for (let i = 0; i < 6000 && currentPlayer(game.state.match) === 0; i++) game.step(IDLE, STEP);
    for (let i = 0; i < 600 && game.state.phase !== "flight"; i++) game.step(IDLE, STEP);
    const theirs = game.state;
    expect(theirs.phase).toBe("flight");
    game.settingsOver?.(true);
    game.step(IDLE, STEP);
    expect(game.state).toBe(theirs);
  });

  it("goes from the settings to the pause menu when it came from there, or lost the focus meanwhile", () => {
    const page = testPage();
    const game = inRun("settings", { page, storage: memorySaveStorage() });
    game.pause?.();
    game.settingsOver?.(true);
    game.settingsOver?.(false);
    expect(game.hudRun()).toMatchObject({ paused: true, held: false });
    game.resume?.();

    const { state } = game;
    game.settingsOver?.(true);
    page.fire("blur");
    // The menu waits for the settings to close, and so does the game.
    expect(game.hudRun()).toMatchObject({ paused: false, held: true });
    game.settingsOver?.(false);
    expect(game.hudRun()).toMatchObject({ paused: true, held: false });
    game.step(IDLE, STEP);
    expect(game.state).toBe(state);
    game.resume?.();
    expect(game.paused).toBe(false);
  });

  it("holds nothing for the settings where there is no clock: on the title and in the shop", () => {
    const title = createRunGame("settings", { storage: memorySaveStorage() });
    title.settingsOver?.(true);
    expect(title).toMatchObject({ screen: "title", paused: false, held: false });
    const shop = inRun("settings", {
      storage: memorySaveStorage({ [FILES.save]: encodeRunSave({ run: shopRun(), leg: null }) }),
    });
    expect(shop.screen).toBe("shop");
    shop.settingsOver?.(true);
    expect(shop).toMatchObject({ paused: false, held: false });
    shop.settingsOver?.(false);
    expect(shop.screen).toBe("shop");
  });

  it("says on the title and the pause menu that runs aren't saved when there is no storage", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const game = createRunGame("nowhere", { storage: null });
      expect(game.hudRun()).toMatchObject({ screen: "title", unsaved: "storage" });
      game.newRun?.();
      pickStyle(game);
      play(game, 30);
      game.pause?.();
      expect(game.hudRun()).toMatchObject({ paused: true, unsaved: "storage" });
    } finally {
      warn.mockRestore();
    }
  });

  it("has the run saved when the player quits to the title, and Continue picks it up where it was", () => {
    const storage = memorySaveStorage();
    const game = inRun("quit", { storage });
    // Mid-visit, between the aiming saves.
    play(game, 300);
    play(game, 20, false);
    const state = game.state;
    // Quitting is from the pause menu only.
    game.quitToMenu?.();
    expect(game.run()?.screen).toBeNull();
    game.pause?.();
    play(game, 20, false);
    const saves = game.run()?.saves ?? 0;
    game.quitToMenu?.();
    expect(game.run()).toMatchObject({
      screen: "title",
      paused: false,
      canContinue: true,
      // Pausing has saved it, and nothing is new since.
      saves,
    });
    // The save has the leg as it stood, to the step.
    const saved = decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER);
    expect(saved.leg?.play.phaseMs).toBe(state.phaseMs);
    expect(inRun("quit", { storage }).state.match).toEqual(state.match);

    // Back on the title, nothing steps, and Continue goes on from the same state.
    expect(game.step({ ...IDLE, throw: true }, STEP)).toEqual([]);
    game.continueRun?.();
    expect(game.run()?.screen).toBeNull();
    expect(game.state.match).toEqual(state.match);
    expect(game.state.phaseMs).toBe(state.phaseMs);
    expect(game.state.guardMs).toBe(500);
  });
});

describe("when another program holds the save", () => {
  let warn: MockInstance<typeof console.warn>;
  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  /** Storage whose files a test can hold, so reading or writing them fails. */
  function holdable(files: Readonly<Record<string, string>> = {}) {
    const storage = memorySaveStorage(files);
    const { read, write } = storage;
    const held = { reads: false, writes: false };
    /** How hasty each write of the save was, and each write at all, the backup's too. Undefined waits. */
    const writes: (Haste | undefined)[] = [];
    const calls: (Haste | undefined)[] = [];
    storage.read = (name) => {
      if (held.reads) throw new Error("EBUSY");
      return read(name);
    };
    storage.write = (name, text, wait) => {
      const haste = wait === "quick" ? wait : undefined;
      calls.push(haste);
      if (name === FILES.save) writes.push(haste);
      if (held.writes) throw new Error("EPERM");
      write(name, text);
    };
    return { storage, held, writes, calls };
  }
  /** The files of a run some darts into its first leg. */
  function savedFiles(): Record<string, string> {
    const storage = memorySaveStorage();
    play(inRun("kept", { storage }), 900);
    return runFiles(storage);
  }

  it("tries a failed save again soon in the leg, without waiting for the file", () => {
    const { storage, held, writes } = holdable();
    const game = inRun("held", { storage });
    play(game, 30, false);
    writes.length = 0;
    held.writes = true;
    // Up to the first aiming save, which fails.
    while (game.run()?.saved?.ok) play(game, 1, false);
    const failed = game.run()?.saves ?? 0;
    play(game, Math.ceil(SAVE_RETRY_MS / STEP) + 1, false);
    expect(game.run()).toMatchObject({ saves: failed + 1, saved: { ok: false } });
    expect(game.hudRun()).toMatchObject({ unsaved: "storage" });
    held.writes = false;
    play(game, Math.ceil(SAVE_RETRY_MS / STEP) + 1, false);
    expect(game.run()).toMatchObject({ saves: failed + 2, saved: { ok: true } });
    expect(game.hudRun()).toMatchObject({ unsaved: null });
    expect(new Set(writes)).toEqual(new Set(["quick"]));
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("lets one save wait while the darts stay in the board, and one on the result card", () => {
    const { storage, held, writes } = holdable();
    const game = inRun("held", { storage });
    /** The writes that waited, by the phase they came in, while each quick one fails. */
    const waited: string[] = [];
    const { write } = storage;
    storage.write = (name, text, wait) => {
      held.writes = wait === "quick";
      if (!held.writes && name === FILES.save) waited.push(game.state.phase);
      write(name, text, wait);
    };
    const visits: number[] = [];
    for (let i = 0; i < 60 * 60 * 10 && game.state.phase !== "leg-over"; i++) {
      const before = game.state.phase;
      play(game, 1);
      if (game.state.phase === "visit-over" && before !== "visit-over") {
        // Saved in the same step, so what the visit scored is safe at once.
        expect(game.run()?.saved).toEqual({ ok: true });
        visits.push(waited.length);
      }
    }
    // One for each visit, and none while the player aims or a dart flies.
    expect(visits.length).toBeGreaterThan(4);
    expect(visits).toEqual(visits.map((_, i) => i + 1));
    expect(game.state.phase).toBe("leg-over");
    expect(game.run()?.saved).toEqual({ ok: true });
    expect(new Set(waited)).toEqual(new Set(["visit-over", "leg-over"]));
    const saved = decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER);
    expect(saved.run.status).toBe(game.run()?.status);
    // Once it is saved, the result card holds nothing up.
    writes.length = 0;
    play(game, 120);
    expect(writes.filter((haste) => haste === undefined)).toEqual([]);
  });

  it("doesn't wait again and again in the leg when it waits in vain", () => {
    vi.useFakeTimers();
    try {
      const { storage, held, calls } = holdable();
      const game = inRun("held", { storage });
      held.writes = true;
      const start = performance.now();
      const waits: number[] = [];
      for (let i = 0; i < 60 * 60 * 10 && game.state.phase !== "leg-over"; i++) {
        calls.length = 0;
        play(game, 1);
        if (calls.includes(undefined)) waits.push(performance.now() - start);
        vi.advanceTimersByTime(STEP);
      }
      expect(waits.length).toBeGreaterThan(1);
      const gaps = waits.slice(1).map((at, i) => at - (waits[i] ?? 0));
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(PATIENCE_MS);
    } finally {
      vi.useRealTimers();
    }
  });

  it("doesn't save at every step of a leg whose saves fail or are refused", () => {
    for (const refused of [false, true]) {
      const { storage, held } = holdable(refused ? savedFiles() : {});
      held.reads = refused;
      held.writes = !refused;
      const game = inRun("held", { storage });
      expect(game.run()?.saved).toMatchObject({ reason: refused ? "locked" : "storage" });
      /** The most steps in a row that each tried to save. */
      let longest = 0;
      let inRow = 0;
      for (let i = 0; i < 60 * 60 * 10 && game.state.phase !== "leg-over"; i++) {
        const before = game.run()?.saves;
        play(game, 1);
        inRow = game.run()?.saves === before ? 0 : inRow + 1;
        longest = Math.max(longest, inRow);
      }
      expect(game.state.phase).toBe("leg-over");
      expect(longest).toBeLessThanOrEqual(2);
    }
  });

  it("slows down after a few failures, and stops trying again once the run is saved", () => {
    const { storage, held } = holdable();
    const game = inRun("held", { storage });
    held.writes = true;
    while (game.run()?.saved?.ok) play(game, 1, false);
    const failed = game.run()?.saves ?? 0;
    play(game, 5 * 60, false);
    const tries = (game.run()?.saves ?? 0) - failed;
    expect(tries).toBeGreaterThanOrEqual(SAVE_RETRIES + 3);
    expect(tries).toBeLessThanOrEqual(SAVE_RETRIES + 5);
    held.writes = false;
    for (let i = 0; i < 61 && !game.run()?.saved?.ok; i++) play(game, 1, false);
    expect(game.run()?.saved).toEqual({ ok: true });
    const saves = game.run()?.saves ?? 0;
    play(game, 30, false);
    expect(game.run()?.saves).toBe(saves);
  });

  it("saves at the next chance after a failure: a pause, or the page being left", () => {
    const { storage, held, writes } = holdable();
    const page = testPage();
    const game = inRun("held", { storage, page });
    play(game, 30, false);
    held.writes = true;
    game.pause?.();
    expect(game.run()?.saved).toMatchObject({ ok: false, reason: "storage" });
    held.writes = false;
    writes.length = 0;
    // Nothing moved on since, but the run still isn't saved.
    page.fire("pagehide");
    expect(game.run()?.saved).toEqual({ ok: true });
    // The save on pausing has waited in vain already, but nothing tries again after this one.
    expect(writes).toEqual([undefined]);
    const reloaded = inRun("held", { storage });
    expect(reloaded.state.phaseMs).toBe(game.state.phaseMs);
    const saves = game.run()?.saves;
    page.fire("pagehide");
    expect(game.run()?.saves).toBe(saves);
  });

  it("waits for a held file once, then not until a save has worked, but always on quitting", () => {
    const { storage, held, calls } = holdable();
    const game = inRun("held", { storage });
    play(game, 30, false);
    calls.length = 0;
    held.writes = true;
    for (let i = 0; i < 3; i++) {
      game.pause?.();
      game.resume?.();
      play(game, 1, false);
    }
    game.pause?.();
    game.quitToMenu?.();
    // Only the first pause may hold the game up. Quitting to the title waits in any case.
    expect(calls).toEqual([undefined, "quick", "quick", "quick", undefined]);

    held.writes = false;
    idle(game, AIMING_SAVE_MS + 2 * STEP);
    expect(game.run()?.saved).toEqual({ ok: true });
    calls.length = 0;
    game.continueRun?.();
    play(game, 1, false);
    game.pause?.();
    // A save writes the backup and the save.
    expect(calls).toEqual([undefined, undefined]);
  });

  it("tries a failed save again while the game is paused, and stops once it is saved", () => {
    vi.useFakeTimers();
    try {
      const { storage, held, calls } = holdable();
      const game = inRun("held", { storage });
      play(game, 30, false);
      held.writes = true;
      game.pause?.();
      calls.length = 0;
      vi.advanceTimersByTime(10_000);
      // Soon at first, then once a second.
      expect(calls.length).toBeGreaterThanOrEqual(SAVE_RETRIES + 8);
      expect(calls.length).toBeLessThanOrEqual(SAVE_RETRIES + 10);
      expect(new Set(calls)).toEqual(new Set(["quick"]));
      // `PATIENCE_MS` after the save on pausing waited in vain, one waits again.
      calls.length = 0;
      vi.advanceTimersByTime(AIMING_SAVE_MS);
      expect(calls).toEqual([undefined]);
      held.writes = false;
      vi.advanceTimersByTime(AIMING_SAVE_MS);
      expect(game.run()).toMatchObject({ paused: true, saved: { ok: true } });
      expect(inRun("held", { storage }).state.phaseMs).toBe(game.state.phaseMs);
      const saves = game.run()?.saves;
      vi.advanceTimersByTime(10_000);
      expect(game.run()?.saves).toBe(saves);

      // Neither a resumed game nor one that is gone keeps a timer.
      for (const end of [() => game.resume?.(), () => game.dispose?.()]) {
        play(game, 1, false);
        held.writes = true;
        game.pause?.();
        end();
        const tries = game.run()?.saves;
        vi.advanceTimersByTime(10_000);
        expect(game.run()?.saves).toBe(tries);
        held.writes = false;
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("tries again on the title when the save on quitting failed, and offers the run then", () => {
    const { storage, held } = holdable();
    held.writes = true;
    const game = inRun("held", { storage });
    play(game, 30, false);
    game.pause?.();
    game.quitToMenu?.();
    expect(game.run()).toMatchObject({ screen: "title", canContinue: false });
    held.writes = false;
    idle(game, AIMING_SAVE_MS + 2 * STEP);
    expect(game.run()).toMatchObject({ canContinue: true, saved: { ok: true } });
  });

  it("says that the saved run can't be read, and offers it once it can", () => {
    const files = savedFiles();
    const { storage, held } = holdable(files);
    held.reads = true;
    const game = createRunGame("page-seed", { storage });
    expect(game.run()).toMatchObject({
      screen: "title",
      canContinue: false,
      notice: "locked",
      loaded: { status: "locked" },
    });
    expect(game.hudRun()).toMatchObject({ unsaved: "locked" });
    idle(game, 3 * LOCKED_RETRY_MS);
    expect(game.run()).toMatchObject({ canContinue: false, notice: "locked" });
    held.reads = false;
    idle(game, LOCKED_RETRY_MS + 2 * STEP);
    expect(game.run()).toMatchObject({
      seed: "kept",
      canContinue: true,
      notice: null,
      loaded: { status: "loaded", from: "save" },
    });
    expect(runFiles(storage)).toEqual(files);
    game.continueRun?.();
    play(game, 900);
    expect(game.run()?.saved).toEqual({ ok: true });
  });

  it("asks before a new run then, and never saves it over the run it couldn't read", () => {
    const files = savedFiles();
    const { storage, held } = holdable(files);
    held.reads = true;
    const page = testPage();
    const game = createRunGame("page-seed", { storage, page });
    game.newRun?.();
    expect(game.run()?.screen).toBe("confirm");
    expect(game.hudRun()).toMatchObject({ unsaved: "locked" });
    idle(game, SCREEN_GUARD_MS + STEP);
    game.confirmNewRun?.();
    pickStyle(game);
    expect(game.run()).toMatchObject({ seed: "page-seed", screen: null });
    // The file is let go of while the new run plays. It still holds the player's older run.
    held.reads = false;
    play(game, 900);
    page.fire("pagehide");
    expect(game.run()?.saved).toMatchObject({ ok: false, reason: "locked" });
    expect(runFiles(storage)).toEqual(files);
    // Back on the title, that run is there to continue.
    game.pause?.();
    game.quitToMenu?.();
    idle(game, LOCKED_RETRY_MS + 2 * STEP);
    expect(game.run()).toMatchObject({ seed: "kept", canContinue: true, notice: null });
    // The other one was counted as the first run meanwhile, so this is the second. Nothing else of it
    // is different, and it is still in the backup as it was.
    expect(game.run()?.number).toBe(2);
    const before = decodeRunSave(files[FILES.save] ?? "", PLACEHOLDER_LADDER);
    const after = decodeRunSave(storage.files.get(FILES.save) ?? "", PLACEHOLDER_LADDER);
    expect(after).toEqual({ ...before, run: { ...before.run, number: 2 } });
    expect(storage.files.get(FILES.backup)).toBe(files[FILES.save]);
  });

  it("asks on the summary too, after a run that wasn't saved, and says so in the next one", () => {
    const files = savedFiles();
    const { storage, held } = holdable(files);
    held.reads = true;
    const game = createRunGame("page-seed", { storage });
    const toSummary = (): void => {
      idle(game, SCREEN_GUARD_MS + STEP);
      game.confirmNewRun?.();
      pickStyle(game);
      expect(game.run()).toMatchObject({ screen: null, notice: "locked" });
      game.dismissNotice?.();
      // The profile's file is held too, which is a notice of its own.
      expect(game.run()?.notice).toBe("progress-locked");
      game.dismissNotice?.();
      finish(game, false);
      game.resultAction?.();
      expect(game.run()).toMatchObject({ screen: "summary", notice: null });
    };
    game.newRun?.();
    toSummary();
    // Still held: the same question, and the notice is back in the run it starts.
    idle(game, SCREEN_GUARD_MS);
    game.newRun?.();
    expect(game.run()?.screen).toBe("confirm");
    expect(game.hudRun()).toMatchObject({ unsaved: "locked" });
    toSummary();
    idle(game, SCREEN_GUARD_MS);

    // Let go of: the question is about the saved run, and keeping it leads to it.
    held.reads = false;
    game.newRun?.();
    expect(game.run()).toMatchObject({ seed: "kept", screen: "confirm", canContinue: true });
    expect(game.hudRun()).toMatchObject({ unsaved: null });
    game.back?.();
    expect(game.run()).toMatchObject({ seed: "kept", screen: "title", canContinue: true });
    expect(runFiles(storage)).toEqual(files);
  });

  it("starts a saved run from the summary at once when the held files held no run", () => {
    const { storage, held } = holdable();
    held.reads = true;
    const game = inRun("fresh", { storage });
    finish(game, false);
    game.resultAction?.();
    held.reads = false;
    idle(game, SCREEN_GUARD_MS);
    game.newRun?.();
    pickStyle(game);
    expect(game.run()).toMatchObject({ screen: null, notice: null, saved: { ok: true } });
  });

  it("finds the saved run when New run is pressed just after it was let go of", () => {
    const { storage, held } = holdable(savedFiles());
    held.reads = true;
    const game = createRunGame("page-seed", { storage });
    held.reads = false;
    game.newRun?.();
    // The usual question, about the run it found.
    expect(game.run()).toMatchObject({ seed: "kept", screen: "confirm", canContinue: true });
    expect(game.hudRun()).toMatchObject({ unsaved: null });
  });

  it("saves as usual when the held files turn out to hold no run", () => {
    const { storage, held } = holdable();
    held.reads = true;
    const game = inRun("fresh", { storage });
    play(game, 60, false);
    expect(storage.files.size).toBe(0);
    game.pause?.();
    game.quitToMenu?.();
    held.reads = false;
    idle(game, LOCKED_RETRY_MS + SAVE_RETRY_MS + AIMING_SAVE_MS);
    expect(game.run()).toMatchObject({ seed: "fresh", canContinue: true, notice: null });
    expect(storage.files.has(FILES.save)).toBe(true);
  });
});
