import { describe, expect, it } from "vitest";
import type { SoundCue } from "../audio/cues";
import { createBoardGeometry, NO_MODIFIERS } from "../core/board/geometry";
import { ECONOMY } from "../core/content/economy";
import { GAME_CONTENT } from "../core/content/game";
import { createPipeline } from "../core/effects/pipeline";
import {
  conditionsOf,
  DEFAULT_OPPONENT,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayInput,
  type PlayState,
  startPlay,
  stepPlay,
} from "../core/play/play";
import { CUCKOO, cuckooDoor, cuckooOut } from "../core/play/startle";
import { createRng } from "../core/rng";
import type { ShopAction, ShopResult } from "../core/run/shop";
import { DEFAULT_THROW_PARAMS } from "../core/throw/thrower";
import { boardBody } from "./board/layout";
import {
  crowdLevel,
  DIP_REST_MS,
  missSurface,
  type SoundWatch,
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
    config: c,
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

  it("hears only a few of the lamp's many dips, the first of them loudest", () => {
    for (const reducedMotion of [false, true]) {
      const c = config(["power-cut"], { visitTimeMs: 3_600_000 });
      const state = startPlay(c, createRng("dips"));
      const minutes = 10;
      let watch: SoundWatch | null = null;
      const heard: { again: boolean; atMs: number }[] = [];
      let dips = 0;
      for (let timeMs = 0; timeMs < minutes * 60_000; timeMs += STEP) {
        const inForce = { "power-cut": { visits: 9, level: 3 } } as unknown as PlayState["inForce"];
        const now = { ...state, timeMs, inForce };
        const step = { state: now, config: c, events: [], breathe: false, reducedMotion };
        const was: boolean = watch?.dim ?? false;
        const watched = watchSounds(watch, step);
        watch = watched.watch;
        if (watch.dim && !was) dips++;
        for (const cue of watched.cues) {
          if (cue.name === "power-dip") heard.push({ again: cue.again, atMs: timeMs });
        }
      }
      // The lamp goes on sagging for the eye.
      expect(dips / minutes).toBeGreaterThan(20);
      expect(heard.map((h) => h.again)).toEqual(heard.map((_, i) => i > 0));
      expect(heard[0]?.atMs).toBeLessThan(10_000);
      expect(heard.length / minutes).toBeGreaterThan(1);
      expect(heard.length / minutes).toBeLessThan(3.5);
      const rests = heard.slice(1).map((h, i) => h.atMs - (heard[i]?.atMs ?? 0));
      expect(Math.min(...rests)).toBeGreaterThanOrEqual(DIP_REST_MS[0]);
      expect(Math.max(...rests) - Math.min(...rests)).toBeGreaterThan(5000);
    }
  });

  it("hears the clock's door open, and then the cuckoo as it comes out, each time and only then", () => {
    const leg = listen(config(["cuckoo-clock"], { visitTimeMs: 3_600_000 }));
    // Two visits build the clock up. Then nobody throws.
    leg.playUntil(() => leg.names().includes("hazard"));
    const timesOf = (name: string) =>
      leg.heard.filter((h) => h.cue.name === name).map((h) => h.atMs);
    const calls = () => timesOf("cuckoo");
    expect(calls()).toEqual([]);
    const { cuckoo } = conditionsOf(leg.state, leg.config);
    const from = leg.state.timeMs;
    leg.steps(60 * 30);
    // Once a round, at the moment the bird starts out.
    const rounds = Math.floor((leg.state.timeMs - from) / CUCKOO.roundMs);
    expect(calls().length).toBeGreaterThanOrEqual(rounds);
    expect(calls().length).toBeLessThanOrEqual(rounds + 1);
    for (const atMs of calls()) {
      expect(cuckooOut(cuckoo, atMs)).toBeGreaterThan(0);
      expect(cuckooOut(cuckoo, atMs - STEP)).toBe(0);
    }
    const doors = timesOf("cuckoo-door");
    expect(Math.abs(doors.length - calls().length)).toBeLessThanOrEqual(1);
    for (const atMs of doors) {
      expect(cuckooDoor(cuckoo, atMs)).toBeGreaterThan(0);
      expect(cuckooDoor(cuckoo, atMs - STEP)).toBe(0);
      // It is a warning: nothing has happened to the hand yet.
      expect(cuckooOut(cuckoo, atMs + CUCKOO.doorMs - 2 * STEP)).toBe(0);
    }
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
      dipsFromMs: null,
      door: false,
      calling: false,
    };
    const built = { ...state, inForce: { "last-call": { visits: 4, level: 2 } } } as PlayState;
    const step = { state: built, events: [], breathe: false, reducedMotion: false };
    expect(watchSounds(watch, { ...step, config: next }).cues).toEqual([]);
    expect(watchSounds(watch, { ...step, config: old }).cues).toHaveLength(1);
  });
});

describe("what a dart hits, and the crowd meter", () => {
  const geometry = createBoardGeometry();
  const { radius } = boardBody(geometry);

  it("sounds of wire on the board's number ring, at every venue", () => {
    for (const venue of VENUE_IDS) {
      expect(missSurface({ x: radius - 5, y: 0 }, geometry, venue), venue).toBe("metal");
      expect(missSurface({ x: 0, y: radius + 5 }, geometry, venue), venue).toBe("wood");
    }
  });

  it("sounds of what stands round the board where the dart hit", () => {
    const hits = {
      // The cabinet, an open door, the brick over it and the panelling below the rail.
      "back-room": { "290,0": "wood", "-400,0": "wood", "0,450": "stone", "0,-450": "wood" },
      // The lifebuoy and the boards.
      "harbour-bar": { "290,0": "wood", "600,100": "wood" },
      // The slice of pine and the logs.
      "ski-lodge": { "280,0": "wood", "600,100": "wood" },
      // The enamel with the bulbs, and past its flat sides and its corners the curtain.
      "league-final": {
        "300,0": "metal",
        "-330,130": "metal",
        "360,0": "cloth",
        "0,-500": "cloth",
      },
    } as const;
    for (const venue of VENUE_IDS) {
      for (const [at, surface] of Object.entries(hits[venue])) {
        const [x = 0, y = 0] = at.split(",").map(Number);
        expect(missSurface({ x, y }, geometry, venue), `${venue} at ${at}`).toBe(surface);
      }
    }
  });

  it("follows a larger board: its surround moves out with it", () => {
    const wide = { ...geometry, radius: geometry.radius + 60 };
    expect(missSurface({ x: 360, y: 0 }, geometry, "league-final")).toBe("cloth");
    expect(missSurface({ x: 360, y: 0 }, wide, "league-final")).toBe("metal");
    // So it does when the other player's board is the larger one: both take turns on one body.
    expect(missSurface({ x: 360, y: 0 }, geometry, "league-final", wide.radius)).toBe("metal");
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
    // A level sounds like anything else that is paid for.
    expect(shopCue({ type: "raise", id: "pint-money" }, done)).toEqual({ name: "buy" });
    expect(shopCue({ type: "sell" } as unknown as ShopAction, done)).toEqual({ name: "sell" });
    expect(shopCue({ type: "reroll" }, done)).toEqual({ name: "reroll" });
    for (const reason of ["gold", "slots", "rerolls"]) {
      expect(shopCue(buy, refused(reason)), reason).toEqual({ name: "no-money" });
    }
    expect(shopCue(buy, refused("closed"))).toBeNull();
  });
});
