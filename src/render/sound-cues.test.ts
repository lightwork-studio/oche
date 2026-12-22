import { describe, expect, it } from "vitest";
import type { SoundCue } from "../audio/cues";
import { createBoardGeometry, NO_MODIFIERS } from "../core/board/geometry";
import { ECONOMY } from "../core/content/economy";
import { GAME_CONTENT } from "../core/content/game";
import { createPipeline } from "../core/effects/pipeline";
import {
  DEFAULT_OPPONENT,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayInput,
  type PlayState,
  startPlay,
  stepPlay,
} from "../core/play/play";
import { createRng } from "../core/rng";
import type { ShopAction, ShopResult } from "../core/run/shop";
import { DEFAULT_THROW_PARAMS } from "../core/throw/thrower";
import { boardBody } from "./board/layout";
import {
  crowdLevel,
  missSurface,
  type SoundWatch,
  SURROUNDS,
  shopCue,
  TICK_SECONDS,
  watchSounds,
} from "./sound-cues";
import { VENUE_IDS } from "./venues";

const STEP = 1000 / 60;
const T20 = { x: 0, y: 103 };

function config(hazards: readonly string[] = [], over: Partial<PlayConfig> = {}): PlayConfig {
  const cap = 3;
  return {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    effects: createPipeline(hazards.map((id) => GAME_CONTENT.createEffect(id, id, { cap }))),
    hazards: hazards.map((id) => ({ id, name: GAME_CONTENT.get(id).name, cap })),
    seats: [HUMAN_SEAT],
    match: {},
    economy: ECONOMY,
    ...DEFAULT_PLAY_TIMING,
    ...over,
  };
}

/** Plays a leg and hears it, as the scene does. */
function listen(c: PlayConfig, options: { reducedMotion?: boolean } = {}) {
  const rng = createRng("sounds");
  let state: PlayState = startPlay(c, rng);
  let watch: SoundWatch | null = null;
  const heard: { cue: SoundCue; atMs: number }[] = [];
  return {
    heard,
    names: () => heard.map((h) => h.cue.name),
    get state() {
      return state;
    },
    step(input: Partial<PlayInput> = {}) {
      const asked = { aim: null, breathe: false, throw: false, ...input };
      const next = stepPlay(state, c, asked, STEP, rng);
      state = next.state;
      const watched = watchSounds(watch, {
        state,
        config: c,
        events: next.events,
        breathe: asked.breathe,
        reducedMotion: options.reducedMotion ?? false,
      });
      watch = watched.watch;
      for (const cue of watched.cues) heard.push({ cue, atMs: state.timeMs });
    },
    steps(n: number, input: Partial<PlayInput> = {}) {
      for (let i = 0; i < n; i++) this.step(input);
    },
    /** Throws darts at the treble 20 until `done`. */
    playUntil(done: () => boolean) {
      for (let i = 0; i < 60 * 600 && !done(); i++) {
        this.step({ aim: T20, throw: state.phase === "aiming" && state.phaseMs > 200 });
      }
      expect(done()).toBe(true);
    },
  };
}

describe("the sounds of a leg", () => {
  it("hears each throw once, and gold only for a dart that pays", () => {
    const leg = listen(config());
    const count = (name: string) => leg.names().filter((n) => n === name).length;
    leg.playUntil(() => count("throw") === 9);
    const [throws, gold] = [count("throw"), count("gold")];
    expect(gold).toBeGreaterThan(0);
    expect(gold).toBeLessThanOrEqual(throws);
  });

  it("breathes in as the breath is held and out when it is let go or runs out", () => {
    const leg = listen(config());
    leg.steps(30, { aim: T20 });
    leg.steps(20, { aim: T20, breathe: true });
    expect(leg.names()).toEqual(["breathe-in"]);
    leg.steps(5, { aim: T20 });
    expect(leg.names()).toEqual(["breathe-in", "breathe-out"]);
    // Held on past the end of the breath: out once, and not in again.
    leg.steps(60 * 8, { aim: T20, breathe: true });
    const breaths = leg.names().filter((n) => n.startsWith("breathe"));
    expect(breaths.slice(0, 4)).toEqual(["breathe-in", "breathe-out", "breathe-in", "breathe-out"]);
  });

  it("ticks once for each of the last seconds, then says the time is up", () => {
    const leg = listen(config([], { visitTimeMs: 7000 }));
    leg.steps(60 * 7 + 5, { aim: T20 });
    const ticks = leg.heard.flatMap((h) => (h.cue.name === "tick" ? [h.cue.seconds] : []));
    expect(ticks).toEqual([5, 4, 3, 2, 1]);
    expect(TICK_SECONDS).toBe(5);
    expect(leg.names().filter((n) => n === "time-up")).toHaveLength(1);
    expect(leg.names().at(-1)).toBe("time-up");
    const first = leg.heard.find((h) => h.cue.name === "tick");
    expect(first?.atMs).toBeGreaterThan(1900);
    expect(first?.atMs).toBeLessThan(2100);
  });

  it("hears nothing of the clock or the breath on the opponent's visit", () => {
    const leg = listen(config([], { seats: [DEFAULT_OPPONENT], visitTimeMs: 4000 }));
    leg.steps(60 * 3, { breathe: true });
    expect(leg.names().filter((n) => n !== "throw" && n !== "gold")).toEqual([]);
  });

  it("hears each hazard start and build up, in order when they move together", () => {
    const ids = GAME_CONTENT.ofKind("hazard").map((h) => h.id);
    for (const id of ids) {
      const leg = listen(config([id]));
      const levels = () =>
        leg.heard.flatMap((h) => (h.cue.name === "hazard" ? [[h.cue.hazard, h.cue.level]] : []));
      leg.playUntil(() => levels().length >= 2);
      expect(levels(), id).toEqual([
        [id, 1],
        [id, 2],
      ]);
    }
    const two = listen(config(["sticky-floor", "last-call"]));
    const orders = () =>
      two.heard.flatMap((h) => (h.cue.name === "hazard" ? [[h.cue.hazard, h.cue.order]] : []));
    two.playUntil(() => orders().length >= 2);
    expect(orders().slice(0, 2)).toEqual([
      ["sticky-floor", 0],
      ["last-call", 1],
    ]);
  });

  it("hears the lamp sag in a power cut", () => {
    const leg = listen(config(["power-cut"]));
    leg.playUntil(() => leg.names().includes("power-dip"));
    expect(leg.names().indexOf("hazard")).toBeLessThan(leg.names().indexOf("power-dip"));
  });

  it("says nothing of a new leg's hazards on its first step", () => {
    const old = config(["last-call"]);
    const next = config(["last-call"]);
    const state = startPlay(next, createRng("next"));
    const watch: SoundWatch = {
      config: old,
      levels: [0],
      breathing: false,
      ticked: null,
      dim: false,
    };
    const built = { ...state, inForce: { "last-call": { visits: 4, level: 2 } } } as PlayState;
    const step = { state: built, events: [], breathe: false, reducedMotion: false };
    expect(watchSounds(watch, { ...step, config: next }).cues).toEqual([]);
    expect(watchSounds(watch, { ...step, config: old }).cues).toHaveLength(1);
  });
});

describe("what a dart hits, and the crowd meter", () => {
  it("sounds of wire on the board's number ring and of what surrounds it past that", () => {
    const geometry = createBoardGeometry();
    const { radius } = boardBody(geometry);
    for (const venue of VENUE_IDS) {
      expect(missSurface({ x: radius - 5, y: 0 }, geometry, venue)).toBe("metal");
      expect(missSurface({ x: 0, y: radius + 5 }, geometry, venue)).toBe(SURROUNDS[venue]);
    }
    expect(new Set(Object.values(SURROUNDS))).toEqual(new Set(["wood", "metal"]));
  });

  it("gives the crowd meter as a share of its full", () => {
    const c = config();
    const state = startPlay(c, createRng("crowd"));
    const at = (crowd: number) => crowdLevel({ ...state, economy: { ...state.economy, crowd } }, c);
    expect(at(0)).toBe(0);
    expect(at(ECONOMY.crowd.max)).toBe(1);
    expect(at(ECONOMY.crowd.max / 2)).toBeCloseTo(0.5, 9);
  });
});

describe("the shop's answers", () => {
  const buy = { type: "buy" } as unknown as ShopAction;
  const refused = (reason: string) => ({ ok: false, reason }) as unknown as ShopResult;
  const done = { ok: true } as unknown as ShopResult;

  it("sounds like what was done, or a dull no", () => {
    expect(shopCue(buy, done)).toEqual({ name: "buy" });
    expect(shopCue({ type: "sell" } as unknown as ShopAction, done)).toEqual({ name: "sell" });
    expect(shopCue({ type: "reroll" }, done)).toEqual({ name: "reroll" });
    for (const reason of ["gold", "slots", "rerolls"]) {
      expect(shopCue(buy, refused(reason)), reason).toEqual({ name: "no-money" });
    }
    expect(shopCue(buy, refused("closed"))).toBeNull();
  });
});
