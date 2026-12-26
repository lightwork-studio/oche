import { describe, expect, it } from "vitest";
import { checkoutSolver } from "../ai/checkout";
import { boardTargets } from "../ai/targets";
import { createBoardGeometry, NO_MODIFIERS, turnPoint } from "../board/geometry";
import { hitTest } from "../board/hit-test";
import { GAME_CONTENT } from "../content/game";
import type { HazardState, ShuffleState } from "../content/hazards";
import { styleOf } from "../content/styles";
import { createPipeline, type EffectStates } from "../effects/pipeline";
import { currentLeg, type ReplayDart } from "../match/match";
import { createRng, type Rng } from "../rng";
import { gearEffects } from "../run/style";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import { onBoard } from "./board-motion";
import { leastVisitMs } from "./conditions";
import {
  boardPose,
  conditionsOf,
  DEFAULT_OPPONENT,
  DEFAULT_PLAY_TIMING,
  dartPoint,
  HUMAN_SEAT,
  leadAim,
  type PlayConfig,
  type PlayEvent,
  type PlayInput,
  type PlayState,
  poseOf,
  restorePlay,
  snapshotPlay,
  startPlay,
  stepPlay,
  summarizePlay,
} from "./play";

const STEP = 1000 / 60;
/** A hand without sway or scatter, so a dart lands where it is aimed. */
const STILL = {
  ...DEFAULT_THROW_PARAMS,
  sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 },
  scatterMm: 0,
};

/** Play under the game's hazards `ids` (capped at `cap`), with their numbers changed. */
function hazardConfig(
  ids: readonly string[],
  options: {
    readonly numbers?: Record<string, number>;
    readonly seats?: PlayConfig["seats"];
    readonly match?: PlayConfig["match"];
    readonly cap?: number;
  } = {},
): PlayConfig {
  const cap = options.cap ?? 3;
  return {
    board: NO_MODIFIERS,
    throw: STILL,
    effects: createPipeline(
      ids.map((id) => GAME_CONTENT.createEffect(id, id, { cap, ...options.numbers })),
    ),
    hazards: ids.map((id) => ({ id, name: GAME_CONTENT.get(id).name, cap })),
    seats: options.seats ?? [HUMAN_SEAT],
    match: options.match ?? {},
    ...DEFAULT_PLAY_TIMING,
  };
}
const built = (level: number): HazardState => ({ visits: level * 2, level });

/** A leg driven step by step, recording its events. */
function harness(
  c: PlayConfig,
  states?: EffectStates,
  history: readonly ReplayDart[] = [],
  seed = "hazards",
) {
  const rng: Rng = createRng(seed);
  let state: PlayState = startPlay(c, rng, history, states);
  const events: PlayEvent[] = [];
  const step = (input: Partial<PlayInput> = {}): void => {
    const next = stepPlay(
      state,
      c,
      { aim: null, breathe: false, throw: false, ...input },
      STEP,
      rng,
    );
    state = next.state;
    events.push(...next.events);
  };
  return {
    config: c,
    get state() {
      return state;
    },
    get summary() {
      return summarizePlay(state, c);
    },
    events,
    rng,
    step,
    wait(ms: number, input: Partial<PlayInput> = {}): void {
      for (let t = 0; t < ms - 1e-9; t += STEP) step(input);
    },
    /** Aims at `aim`, throws, and waits until the dart has stuck. */
    throwAt(aim: Vec2): void {
      step({ aim, throw: true });
      this.wait(c.flightMs + STEP);
    },
    until(done: () => boolean, ms: number, input: Partial<PlayInput> = {}): void {
      for (let t = 0; t < ms; t += STEP) {
        if (done()) return;
        step(input);
      }
      throw new Error(`still waiting after ${ms} ms`);
    },
  };
}

describe("a pull onto a ring", () => {
  it("reaches out from the ring on the player's own board, however wide that is", () => {
    // The Old Pair's treble ends 110.6 mm out, a regulation one 107 mm out, and the tips reach 2 mm.
    const outside: Vec2 = { x: 111.6, y: 0 };
    const rings = gearEffects(styleOf("old-pair").gear);
    const thrown = (effects: typeof rings) => {
      const h = harness({ ...hazardConfig([]), effects: createPipeline(effects) });
      h.throwAt(outside);
      return h.state.darts[0]?.hit;
    };
    const tips = GAME_CONTENT.createEffect("lodestone-tips");
    expect(thrown(rings)).toEqual(hitOf("S6"));
    expect(thrown([tips])).toEqual(hitOf("S6"));
    expect(thrown([...rings, tips])).toEqual(hitOf("T6"));
  });

  it("goes by the board where it hangs, so a swinging one takes the ring along", () => {
    const swell = hazardConfig(["heavy-swell"]);
    const chalk = GAME_CONTENT.createEffect("chalk-line");
    const effects = createPipeline([GAME_CONTENT.createEffect("heavy-swell"), chalk]);
    // 1 mm outside the double 6, which Chalk Line pulls in, with the board well off its middle.
    const outside: Vec2 = { x: 171, y: 0 };
    const thrown = (c: PlayConfig, side: 1 | -1) => {
      const h = harness(c, { "heavy-swell": built(3) });
      h.until(() => side * boardPose(h.state, h.config).shift.x > 6, 10_000);
      h.throwAt(leadAim(h.state, h.config, outside));
      const [dart] = h.state.darts;
      if (dart === undefined) throw new Error("no dart was thrown");
      return dart;
    };
    for (const side of [1, -1] as const) {
      expect(thrown(swell, side).hit.ring).toBe("miss");
      const pulled = thrown({ ...swell, effects }, side);
      expect(pulled.hit).toEqual(hitOf("D6"));
      expect(onBoard(pulled.landing, poseOf(pulled)).x).toBeCloseTo(166 + 5 * 0.5, 0);
    }
  });
});

const bed = (state: PlayState, label: string) => {
  const target = checkoutSolver(state.geometry).targets.find((t) => t.label === label);
  if (target === undefined) throw new Error(`no ${label}`);
  return target;
};

const BEDS = checkoutSolver(createBoardGeometry()).targets;
const hitOf = (label: string) => {
  const target = BEDS.find((t) => t.label === label);
  if (target === undefined) throw new Error(`no ${label}`);
  return target.hit;
};
const S20 = hitOf("S20");
const T20 = hitOf("T20");

/** Visits that leave the player on 40, the opponent on 321, with the player to throw. */
const PLAYER_ON_40: ReplayDart[] = [
  ...[T20, T20, T20, S20, S20, S20],
  ...[T20, T20, T20, S20, S20, S20],
  ...[T20, hitOf("T7"), S20, S20, S20, S20],
];

describe("a spinning board", () => {
  const fast = { degPerSecond: 30 };

  it("turns at its rate, and the turn wraps round", () => {
    const h = harness(hazardConfig(["spinning-board"], { numbers: fast }), {
      "spinning-board": built(3),
    });
    expect(h.state.spinDeg).toBe(0);
    h.wait(1000);
    expect(h.state.spinDeg).toBeCloseTo(90, 6);
    h.wait(4000);
    expect(h.state.spinDeg).toBeCloseTo(90, 6); // 450 degrees: once round and a quarter
    expect(h.summary.spinDeg).toBe(h.state.spinDeg);
  });

  it("is the same board turned: no new geometry, and no new solver, from frame to frame", () => {
    const h = harness(hazardConfig(["spinning-board"], { numbers: fast }), {
      "spinning-board": built(3),
    });
    const geometry = h.state.geometry;
    const solver = checkoutSolver(geometry);
    const t20 = bed(h.state, "T20").aim;
    const leads = new Set<string>();
    for (let frame = 0; frame < 200; frame++) {
      h.step({ aim: { x: 0, y: 103 } });
      expect(h.summary.spinDeg).toBe(h.state.spinDeg);
      leads.add(JSON.stringify(leadAim(h.state, h.config, t20)));
      expect(h.state.geometry).toBe(geometry);
      expect(checkoutSolver(h.state.geometry)).toBe(solver);
    }
    expect(h.state.spinDeg).toBeGreaterThan(290);
    // Where to aim at the T20 moves every frame, while the board stays the same object.
    expect(leads.size).toBe(200);
  });

  it("scores a dart where it sticks, on the board as it has turned by then", () => {
    const h = harness(hazardConfig(["spinning-board"], { numbers: fast }), {
      "spinning-board": built(3),
    });
    h.wait(500);
    // At the turn the board has at the moment of release, the point is T20.
    const at = turnPoint({ x: 0, y: 103 }, h.state.spinDeg);
    h.step({ aim: at, throw: true });
    const released = h.state.darts[0];
    expect(released?.stuck).toBe(false);
    h.until(() => h.state.darts[0]?.stuck === true, 1000);
    const dart = h.state.darts[0];
    if (dart === undefined) throw new Error("no dart");
    // The board turned on by about 8 degrees while it flew, so it didn't stick in the 20. By the end of the
    // step it has turned a little further.
    const late = h.state.spinDeg - dart.turnDeg;
    expect(late).toBeGreaterThanOrEqual(0);
    expect(late).toBeLessThan((fast.degPerSecond * 3 * STEP) / 1000 + 1e-9);
    const inBoard = turnPoint(dart.landing, -dart.turnDeg);
    expect(dart.hit).toEqual(hitTest(inBoard, h.state.geometry));
    expect(dart.hit).toMatchObject({ ring: "treble", segment: 5 });
    expect(h.state.match.legs[0]?.scores[0]).toBe(501 - 15);
  });

  it("aims ahead of the board with `leadAim`, so a dart thrown at the hint lands in its bed", () => {
    const h = harness(hazardConfig(["spinning-board"], { numbers: fast }), {
      "spinning-board": built(3),
    });
    for (const label of ["T20", "D16", "S3", "Bull"]) {
      h.wait(200);
      const target = bed(h.state, label);
      h.throwAt(leadAim(h.state, h.config, target.aim));
      expect(h.state.darts.at(-1)?.hit, label).toEqual(target.hit);
      h.until(() => h.state.darts.length === 0 || h.state.phase === "aiming", 3000);
      if (h.state.phase !== "aiming") h.until(() => h.state.phase === "aiming", 3000);
    }
  });

  it("turns the darts in the board with it", () => {
    const h = harness(hazardConfig(["spinning-board"], { numbers: fast }), {
      "spinning-board": built(3),
    });
    h.step({ aim: { x: 0, y: 103 }, throw: true });
    h.until(() => h.state.darts[0]?.stuck === true, 1000);
    const dart = h.state.darts[0];
    if (dart === undefined) throw new Error("no dart");
    h.wait(500);
    const now = dartPoint(h.state, h.config, dart);
    const turned = turnPoint(dart.landing, h.state.spinDeg - dart.turnDeg);
    expect(now).toEqual(turned);
    // Turned back by the board's turn, it is still in the bed it scored.
    expect(hitTest(turnPoint(now, -h.state.spinDeg), h.state.geometry)).toEqual(dart.hit);
  });

  it("is led by the AI, whose darts go where it aims on the board", () => {
    const h = harness(
      hazardConfig(["spinning-board"], {
        numbers: fast,
        seats: [HUMAN_SEAT, DEFAULT_OPPONENT],
        match: { firstStarter: 1 },
      }),
      { "spinning-board": built(3) },
    );
    const aims = new Set(boardTargets(h.state.geometry).map((t) => `${t.aim.x},${t.aim.y}`));
    for (let i = 0; i < 3; i++) {
      h.until(() => h.state.phase === "flight", 3000);
      h.until(() => h.state.darts.at(-1)?.stuck === true, 1000);
      const dart = h.state.darts.at(-1);
      if (dart === undefined) throw new Error("no dart");
      // Where it aimed, turned back by the board's turn when the dart stuck, is one of its beds,
      // to within the turn of one step: the flight ends on the first step after its time is up.
      const aimed = turnPoint(dart.reticle, -dart.turnDeg);
      const nearest = [...aims]
        .map((a) => a.split(",").map(Number) as [number, number])
        .map(([x, y]) => Math.hypot(x - aimed.x, y - aimed.y))
        .sort((a, b) => a - b)[0];
      const stepTurn = (((90 * STEP) / 1000) * Math.PI) / 180;
      expect(nearest).toBeLessThan(Math.hypot(aimed.x, aimed.y) * stepTurn);
      expect(dart.hit).toEqual(hitTest(turnPoint(dart.landing, -dart.turnDeg), h.state.geometry));
    }
  });

  it("starts a rematch's leg on a board at rest", () => {
    const c = hazardConfig(["spinning-board"], { numbers: fast, match: { startScore: 40 } });
    const h = harness(c, { "spinning-board": built(3) });
    h.wait(500);
    h.throwAt(leadAim(h.state, c, bed(h.state, "D20").aim));
    expect(h.state.darts[0]?.outcome).toBe("checkout");
    h.until(() => h.state.phase === "leg-over", 3000);
    expect(h.state.spinDeg).toBeGreaterThan(0);
    h.step({ rematch: true });
    expect(h.events.at(-1)).toMatchObject({ type: "rematch" });
    // The new leg's hazard starts again from nothing, so the board stays where it is: at rest.
    expect(h.state.spinDeg).toBe(0);
    expect(h.state.darts).toEqual([]);
    h.wait(1000);
    expect(h.state.spinDeg).toBe(0);
  });

  it("saves and picks up where it was, turn and darts included", () => {
    const c = hazardConfig(["spinning-board"], { numbers: fast });
    const h = harness(c, { "spinning-board": built(3) });
    h.wait(700);
    h.throwAt({ x: 0, y: 103 });
    h.wait(300);
    const snapshot = snapshotPlay(h.state);
    expect(snapshot.spinDeg).toBe(h.state.spinDeg);
    expect(snapshot.darts[0]?.turnDeg).toBe(h.state.darts[0]?.turnDeg);
    const restored = restorePlay(c, JSON.parse(JSON.stringify(snapshot)));
    expect(restored).toEqual(h.state);
  });
});

describe("shuffled numbers", () => {
  /** D20 and D5 swapped: the 20 sits where the 5 was, and the other way round. */
  const swapped: ShuffleState = {
    ...built(1),
    places: [19, ...Array.from({ length: 18 }, (_, i) => i + 1), 0],
  };

  it("moves the numbers, and the checkout hint aims at where the double is now", () => {
    const c = hazardConfig(["shuffled-numbers"], { seats: [HUMAN_SEAT, DEFAULT_OPPONENT] });
    const h = harness(c, { "shuffled-numbers": swapped }, PLAYER_ON_40);
    expect(h.state.board.order.slice(0, 2)).toEqual([5, 1]);
    expect(h.state.board.order[19]).toBe(20);
    expect(currentLeg(h.state.match).scores[0]).toBe(40);
    const hint = h.summary.checkout;
    expect(hint?.map((d) => d.label)).toEqual(["D20"]);
    // D20 is now at the top left, where the 5 was.
    const aim = hint?.[0]?.aim ?? { x: 0, y: 0 };
    expect(aim.x).toBeLessThan(-40);
    expect(hitTest(aim, h.state.geometry)).toEqual({ ring: "double", segment: 20, score: 40 });
    h.throwAt(aim);
    expect(h.state.darts[0]?.outcome).toBe("checkout");
  });

  it("is played by the AI on the numbers where they are", () => {
    const c = hazardConfig(["shuffled-numbers"]);
    // The opponent to throw on 40: the player has thrown one visit fewer.
    const h = harness(
      { ...c, seats: [HUMAN_SEAT, DEFAULT_OPPONENT], match: { firstStarter: 1 } },
      { "shuffled-numbers": swapped },
      PLAYER_ON_40,
    );
    expect(currentLeg(h.state.match).scores[1]).toBe(40);
    h.until(() => h.state.phase === "flight", 3000);
    const aimed = h.state.darts[0]?.reticle ?? { x: 0, y: 0 };
    expect(hitTest(aimed, h.state.geometry)).toEqual({ ring: "double", segment: 20, score: 40 });
  });
});

describe("the board under the darts on show", () => {
  /** Every dart in the board scores the bed it is drawn in, on the board as it is shown now. */
  const expectDrawnAsScored = (state: PlayState, c: PlayConfig): number => {
    let seen = 0;
    for (const dart of state.darts) {
      if (!dart.stuck || dart.timedOut) continue;
      const drawn = turnPoint(dartPoint(state, c, dart), -state.spinDeg);
      expect(hitTest(drawn, state.geometry)).toEqual(dart.hit);
      seen++;
    }
    return seen;
  };

  it("doesn't change when a hazard levels up at the end of the visit, only once the darts are out", () => {
    const c = hazardConfig(["shuffled-numbers", "spinning-board"]);
    // One more of the player's visits, and both go up a level.
    const h = harness(c, {
      "shuffled-numbers": { visits: 1, level: 0, places: Array.from({ length: 20 }, (_, i) => i) },
      "spinning-board": { visits: 1, level: 0 },
    });
    const before = h.state.geometry;
    for (let d = 0; d < 3; d++) h.throwAt(leadAim(h.state, c, { x: 0, y: 103 }));
    expect(h.state.phase).toBe("visit-over");
    // The states have levelled up, the numbers swapped, but what is on show hasn't changed.
    expect(h.state.effects["shuffled-numbers"]).toMatchObject({ level: 1 });
    expect(h.summary.hazards.map((x) => x.level)).toEqual([0, 0]);
    expect(h.state.geometry).toBe(before);
    expect(h.state.darts.map((d) => d.hit)).toEqual([T20, T20, T20]);
    let checks = 0;
    while (h.state.phase === "visit-over") {
      checks += expectDrawnAsScored(h.state, c);
      h.step();
    }
    expect(checks).toBeGreaterThan(200);
    // Pulled out: the new board, turning now.
    expect(h.state.darts).toEqual([]);
    expect(h.state.geometry).not.toBe(before);
    expect(h.state.board.order).not.toEqual(before.segments.map((x) => x.segment));
    expect(h.summary.hazards.map((x) => x.level)).toEqual([1, 1]);
    expect(h.summary.conditions.spinDegPerS).toBeGreaterThan(0);
  });

  it("stays the leg's board, levels and all, after a checkout on a shuffled, shrunk board", () => {
    const ids = ["shuffled-numbers", "shrinking-bull", "spinning-board"];
    const c = hazardConfig(ids, { match: { startScore: 40 } });
    const shuffled: ShuffleState = {
      ...built(2),
      places: [7, 13, 2, 3, 4, 5, 6, 0, 8, 9, 10, 11, 12, 1, 14, 15, 16, 17, 18, 19],
    };
    const h = harness(c, {
      "shuffled-numbers": shuffled,
      "shrinking-bull": built(2),
      "spinning-board": built(2),
    });
    const { geometry, board } = h.state;
    const route = h.summary.checkout;
    expect(route?.map((d) => d.label)).toEqual(["D20"]);
    h.throwAt(route?.[0]?.aim ?? { x: 0, y: 0 });
    expect(h.state.darts[0]).toMatchObject({
      outcome: "checkout",
      hit: { ring: "double", segment: 20 },
    });
    // The leg ended: the states started again, but the board and the levels on show are the leg's.
    expect(h.state.effects["shuffled-numbers"]).toMatchObject({ level: 0 });
    let checks = 0;
    for (let i = 0; i < 300; i++) {
      checks += expectDrawnAsScored(h.state, c);
      expect(h.state.geometry).toBe(geometry);
      expect(h.state.board).toBe(board);
      expect(h.summary.hazards.map((x) => x.level)).toEqual([2, 2, 2]);
      h.step();
    }
    expect(h.state.phase).toBe("leg-over");
    expect(h.summary.result?.winner).toBe(0);
    expect(checks).toBe(300);
  });

  it("is restored as it was shown, mid-pause after a level-up", () => {
    const c = hazardConfig(["shuffled-numbers"], { numbers: { swapsPerLevel: 6 } });
    const h = harness(c, {
      "shuffled-numbers": { visits: 1, level: 0, places: Array.from({ length: 20 }, (_, i) => i) },
    });
    for (let d = 0; d < 3; d++) h.throwAt({ x: 0, y: 103 });
    h.wait(300);
    expect(h.state.phase).toBe("visit-over");
    const restored = restorePlay(c, JSON.parse(JSON.stringify(snapshotPlay(h.state))));
    expect(restored.geometry).toEqual(h.state.geometry);
    expect(restored.inForce).toEqual(h.state.inForce);
    expect(restored.effects).toEqual(h.state.effects);
    expectDrawnAsScored(restored, c);
  });
});

describe("a shrinking bull", () => {
  it("narrows the bull as the player's visits build it up, a new board only at each level", () => {
    const c = hazardConfig(["shrinking-bull"], { cap: 2 });
    const h = harness(c);
    const geometries = new Set([h.state.geometry]);
    const bulls: number[] = [h.state.geometry.rings.bull.outer];
    for (let visit = 0; visit < 6; visit++) {
      for (let d = 0; d < 3; d++) h.throwAt({ x: 0, y: 150 });
      h.until(() => h.state.phase === "aiming" && h.state.darts.length === 0, 3000);
      geometries.add(h.state.geometry);
      bulls.push(h.state.geometry.rings.bull.outer);
    }
    expect(h.summary.hazards).toEqual([
      { id: "shrinking-bull", name: "Worn-Down Bull", level: 2, cap: 2 },
    ]);
    expect(bulls[0]).toBeCloseTo(6.35, 9);
    expect(bulls[2]).toBeCloseTo(6.35 * 0.65, 9);
    expect(bulls[4]).toBeCloseTo(6.35 * 0.65 ** 2, 9);
    expect(bulls[6]).toBeCloseTo(6.35 * 0.65 ** 2, 9);
    // The board was resolved again only when the level went up.
    expect(geometries.size).toBe(3);
  });
});

describe("a sticky floor", () => {
  it("drags the aim behind where the player points, by its lag", () => {
    const c = hazardConfig(["sticky-floor"], { numbers: { lagMsPerLevel: 70 } });
    const h = harness(c, { "sticky-floor": built(2) });
    expect(conditionsOf(h.state, c).aimLagMs).toBe(140);
    const share = (steps: number) => 100 * (1 - Math.exp((-steps * STEP) / 140));
    h.step({ aim: { x: 100, y: 0 } });
    expect(h.state.aim.x).toBeCloseTo(share(1), 9);
    for (let i = 1; i < 9; i++) h.step({ aim: { x: 100, y: 0 } });
    // After 150 ms, about two thirds of the way.
    expect(h.state.aim.x).toBeCloseTo(share(9), 6);
    expect(h.state.aim.x).toBeGreaterThan(60);
    expect(h.state.aim.x).toBeLessThan(70);
    h.wait(1500, { aim: { x: 100, y: 0 } });
    expect(h.state.aim.x).toBeCloseTo(100, 2);
    // The reticle follows the aim, not the mouse.
    h.step({ aim: { x: -100, y: 0 } });
    expect(h.summary.reticle.x).toBeGreaterThan(70);
  });

  it("lets the aim follow at once at level 0", () => {
    const h = harness(hazardConfig(["sticky-floor"]));
    h.step({ aim: { x: 100, y: 0 } });
    expect(h.state.aim).toEqual({ x: 100, y: 0 });
  });
});

describe("last call", () => {
  it("leaves the player as long for each dart of a visit, however many they have", () => {
    for (const [darts, least] of [
      [2, 10_000 / 3],
      [3, 5000],
      [4, 20_000 / 3],
    ] as const) {
      const c = hazardConfig(["last-call"], {
        numbers: { factor: 0.7 },
        cap: 6,
        match: { visitDarts: [darts] },
      });
      const h = harness(c, { "last-call": built(6) });
      expect(h.summary.timer?.totalMs, `${darts} darts`).toBeCloseTo(least, 6);
    }
  });

  it("cuts the visit timer, and the visit runs out at the shorter time", () => {
    const c = hazardConfig(["last-call"]);
    const h = harness(c, { "last-call": built(2) });
    expect(h.summary.timer?.totalMs).toBeCloseTo(15_000 * 0.64, 6);
    h.until(() => h.events.some((e) => e.type === "timedOut"), 20_000);
    expect(h.state.timeMs).toBeGreaterThanOrEqual(9600 - 1e-6);
    expect(h.state.timeMs).toBeLessThan(9600 + STEP + 1e-6);
  });

  it("leaves the player time to throw, however short its numbers would make a visit", () => {
    // The most the numbers' ranges allow: 0.3 of the time, six times over, is 11 ms.
    const harshest = { cap: 6, numbers: { factor: 0.3 } };
    const c = hazardConfig(["last-call"], harshest);
    expect(15_000 * 0.3 ** 6).toBeLessThan(11);
    const h = harness(c, { "last-call": built(6) });
    expect(h.summary.timer?.totalMs).toBe(leastVisitMs(3));
    expect(leastVisitMs(3)).toBe(5000);
    // A game set to less than the floor keeps its own time, and no effect shortens that.
    const quick = { ...c, visitTimeMs: 2000 };
    expect(harness(quick, { "last-call": built(6) }).summary.timer?.totalMs).toBe(2000);
    // Today's hazard at its cap is above the floor.
    const today = harness(hazardConfig(["last-call"]), { "last-call": built(3) });
    expect(today.summary.timer?.totalMs).toBeCloseTo(7680, 6);
  });
});

describe("a power cut", () => {
  it("flickers the lights and nothing else: the leg plays as without it", () => {
    const run = (ids: string[]) => {
      const h = harness(hazardConfig(ids, { seats: [HUMAN_SEAT, DEFAULT_OPPONENT] }), {
        "power-cut": built(2),
      });
      for (let i = 0; i < 3; i++) h.throwAt({ x: 0, y: 103 });
      h.wait(8000);
      return h;
    };
    const lit = run([]);
    const cut = run(["power-cut"]);
    expect(cut.summary.conditions.flicker).toBeCloseTo(0.68, 9);
    expect(lit.summary.conditions.flicker).toBe(0);
    expect(cut.state.match).toEqual(lit.state.match);
    expect(cut.state.darts).toEqual(lit.state.darts);
  });
});
