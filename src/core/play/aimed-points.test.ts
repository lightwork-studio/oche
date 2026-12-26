import { afterEach, describe, expect, it, vi } from "vitest";
import { checkoutSolver } from "../ai/checkout";
import { createBoardGeometry, NO_MODIFIERS } from "../board/geometry";
import { hitTest, plainScore } from "../board/hit-test";
import { GAME_CONTENT } from "../content/game";
import { maxLevel } from "../content/schema";
import type { Effect } from "../effects/effect";
import { createPipeline } from "../effects/pipeline";
import { currentLeg } from "../match/match";
import { createRng } from "../rng";
import { ownedEffects, upgradeEffects } from "../run/shop";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import { aimedPoints, createAimedPoints } from "./aimed-points";
import { onBoard } from "./board-motion";
import {
  boardPose,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  leadAim,
  type PlayConfig,
  type PlayState,
  type Seat,
  startPlay,
  stepPlay,
  type ThrownDart,
} from "./play";

const STEP = 1000 / 60;
const BEDS = checkoutSolver(createBoardGeometry()).targets;

function bed(label: string): Vec2 {
  const target = BEDS.find((t) => t.label === label);
  if (target === undefined) throw new Error(`no bed ${label}`);
  return target.aim;
}

/** Every kind of field: high and low, ones that get shut, both bulls and the 5 worth 15. */
const FIELDS = ["T20", "S20", "D20", "T5", "S5", "T19", "S1", "D1", "S6", "D10", "25", "Bull"];

const EVERY_BED = BEDS.map((t) => t.label);

/** A hand that puts every dart where it is aimed. */
const STILL = {
  ...DEFAULT_THROW_PARAMS,
  sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 },
  scatterMm: 0,
};

/** A rival good enough to score a visit worth answering. */
const RIVAL: Seat = {
  kind: "ai",
  id: "regular",
  name: "Rival",
  profile: { average: 100, checkoutRate: 0.25 },
};

function configOf(effects: readonly Effect[], startScore: number, rival: boolean): PlayConfig {
  return {
    board: NO_MODIFIERS,
    throw: STILL,
    seats: rival ? [HUMAN_SEAT, RIVAL] : [HUMAN_SEAT],
    match: { startScore },
    ...DEFAULT_PLAY_TIMING,
    effects: createPipeline(effects),
  };
}

const still = { breathe: false, throw: false } as const;

/** The state with the aim on `label`, wherever that bed will be when a dart thrown now sticks. */
function aimedAt(state: PlayState, config: PlayConfig, label: string): PlayState {
  return aimedAtPoint(state, config, leadAim(state, config, bed(label)));
}

function aimedAtPoint(state: PlayState, config: PlayConfig, aim: Vec2): PlayState {
  return stepPlay(state, config, { ...still, aim }, 0, createRng("aim")).state;
}

interface Thrown {
  readonly state: PlayState;
  readonly dart: ThrownDart;
  /** What came off the player's score in the match: 0 for a bust. */
  readonly taken: number;
  readonly bust: boolean;
  readonly forgiven: boolean;
}

/** The player's score in the leg in play, or in the leg they have just won. */
function scoreOf({ match }: PlayState): number {
  const score = currentLeg(match).scores[0];
  if (score === undefined) throw new Error("the player has no score");
  return score;
}

/** Throws a dart from `state` where it is aimed, and gives what the match made of it once it stuck. */
function thrown(state: PlayState, config: PlayConfig): Thrown {
  const rng = createRng("throw");
  const flying = stepPlay(state, config, { aim: null, breathe: false, throw: true }, 0, rng).state;
  const step = stepPlay(flying, config, { ...still, aim: null }, config.flightMs, rng);
  const dart = step.state.darts.at(-1);
  if (dart?.stuck !== true) throw new Error("the dart hasn't stuck");
  const forgiven = step.events.some(
    (e) =>
      e.type === "landed" &&
      e.match.some((m) => m.type === "dartThrown" && m.dart.forgiven !== null),
  );
  // A bust puts the score back to where the visit started, so what came off is nothing.
  const bust = step.events.some(
    (e) => e.type === "landed" && e.match.some((m) => m.type === "visitEnded" && m.visit.bust),
  );
  const taken = bust ? 0 : scoreOf(state) - scoreOf(step.state);
  return { state: step.state, dart, taken, bust, forgiven };
}

/** Moves on until the player can throw again, or gives null when the leg is over. */
function ready(state: PlayState, config: PlayConfig): PlayState | null {
  let now = state;
  const rng = createRng("wait");
  for (let i = 0; i < 2000; i++) {
    if (now.phase === "leg-over") return null;
    if (now.phase === "aiming" && now.turn === 0) return now;
    now = stepPlay(now, config, { ...still, aim: null }, 200, rng).state;
  }
  throw new Error("the player's turn never came");
}

/** Darts that crowd a number, hit trebles and bring the score down, a visit a line. */
const LEG = ["T20", "T20", "S5", "T19", "S20", "S20", "T20", "T5", "S1", "Bull", "T20", "S6"];

/** Darts that others wait for, all from far up: after a bull, and with a single and a treble 20 in. */
const HIGH = ["Bull", "S20", "T19", "S20", "T20", "S1", "T20"];

/**
 * Plays `LEG` with `effects`, and `HIGH` too, and before each of its darts calls `check` with each of `fields` aimed at.
 * It starts from a few scores, so there are darts above and below every step in the scoring, and
 * darts that bust and finish.
 */
function everyMoment(
  effects: readonly Effect[],
  check: (state: PlayState, config: PlayConfig) => void,
  rival = false,
  fields: readonly string[] = FIELDS,
): void {
  for (const [startScore, darts] of [
    [501, LEG],
    [170, LEG],
    [41, LEG],
    [701, HIGH],
  ] as const) {
    const config = configOf(effects, startScore, rival);
    let state: PlayState | null = startPlay(config, createRng("leg"));
    for (const label of darts) {
      state = ready(state, config);
      if (state === null) break;
      for (const field of fields) check(aimedAt(state, config, field), config);
      state = thrown(aimedAt(state, config, label), config).state;
    }
  }
}

/** What the scene would show, for the state's own aim. */
const shownFor = (state: PlayState, config: PlayConfig) =>
  createAimedPoints()(state, config, boardPose(state, config));

function expectAsThrown(state: PlayState, config: PlayConfig): void {
  const shown = shownFor(state, config);
  const { dart, taken, bust } = thrown(state, config);
  expect(shown).toEqual({ points: taken, plain: plainScore(dart.hit), bust });
}

/** What is played against a rival, by kind or ID: what follows or changes their visits. */
const WITH_RIVAL: ReadonlySet<string> = new Set([
  ...["habit", "strength", "rule", "twist", "answer-back"],
]);
const CONTENT = GAME_CONTENT.all.map((def) => {
  const effects =
    def.kind === "upgrade"
      ? upgradeEffects([def.id], GAME_CONTENT, { [def.id]: maxLevel(def) })
      : [GAME_CONTENT.createEffect(def.id)];
  return {
    id: def.id,
    kind: def.kind,
    effects,
    rival: WITH_RIVAL.has(def.kind) || WITH_RIVAL.has(def.id),
    changes: effects.some((e) => e.changesPoints),
  };
});
const CHANGING = CONTENT.filter((c) => c.changes);

afterEach(() => vi.restoreAllMocks());

describe("the points of the aimed field", { timeout: 60_000 }, () => {
  it("covers the upgrades, the set bonuses and the quirks that change scoring", () => {
    expect(CHANGING.map((c) => c.kind)).toEqual(
      expect.arrayContaining(["upgrade", "bonus", "habit", "rule"]),
    );
  });

  it.each(CHANGING)("are what the thrown dart then scores, with $id ($kind)", (content) => {
    let changed = false;
    everyMoment(
      content.effects,
      (state, config) => {
        expectAsThrown(state, config);
        const shown = shownFor(state, config);
        changed ||= shown !== null && !shown.bust && shown.points !== shown.plain;
      },
      content.rival,
    );
    expect(changed, "it changes what some field scores").toBe(true);
  });

  it.each(CONTENT.filter((c) => !c.changes))(
    "aren't shown with $id ($kind), which leaves every field's score as it is",
    (content) => {
      everyMoment(
        content.effects,
        (state, config) => {
          expect(shownFor(state, config)).toBeNull();
          const { dart, taken, bust, forgiven } = thrown(state, config);
          // A bust scores nothing, by the rules and not by what the field is worth.
          if (!bust && !forgiven) expect(taken).toBe(plainScore(dart.hit));
        },
        content.rival,
        EVERY_BED,
      );
    },
  );

  it.each([
    { what: "a full treble set", owned: ["needle-point", "brass-barrels", "fat-wire"] },
    { what: "singles worth 0", owned: ["top-shelf-only", "day-shift", "friendly-neighbour"] },
    { what: "charges and finishes", owned: ["fast-start", "lucky-bounce", "spare-flight"] },
    { what: "bulls", owned: ["cannonballs", "wild-double", "friendly-neighbour"] },
  ])("are right for upgrades together: $what", ({ owned }) => {
    const run = { upgrades: owned, levels: {} };
    const rules = ["any-way-home", "shuts-number"];
    everyMoment(
      [...ownedEffects(run, GAME_CONTENT), ...rules.map((id) => GAME_CONTENT.createEffect(id))],
      expectAsThrown,
    );
  });

  it("changes no state and draws no random number", () => {
    const run = { upgrades: ["needle-point", "lucky-bounce", "spare-flight"], levels: {} };
    const random = vi.spyOn(Math, "random");
    everyMoment(ownedEffects(run, GAME_CONTENT), (state, config) => {
      const before = structuredClone(state);
      expect(shownFor(state, config)).not.toBeNull();
      expect(state).toEqual(before);
    });
    expect(random).not.toHaveBeenCalled();
  });

  it("show only while the player can throw, on a field of the board", () => {
    const config = configOf(upgradeEffects(["brass-barrels"], GAME_CONTENT), 501, true);
    const start = aimedAt(startPlay(config, createRng("show")), config, "T20");
    expect(shownFor(start, config)).toEqual({ points: 72, plain: 60, bust: false });
    expect(shownFor({ ...start, aim: { x: 0, y: 200 } }, config)).toBeNull();
    expect(shownFor({ ...start, guardMs: 100 }, config)).toBeNull();
    expect(shownFor({ ...start, phase: "flight" }, config)).toBeNull();
    expect(shownFor({ ...start, phase: "visit-over" }, config)).toBeNull();
    expect(shownFor({ ...start, turn: 1 }, config)).toBeNull();
    expect(aimedPoints(start, config, { ring: "miss", segment: null, score: 0 })).toBeNull();
  });

  it.each(["spinning-board", "heavy-swell"])(
    "are those of the field drawn under the aim on a moving board (%s)",
    (id) => {
      const { cap = 1, visitsPerLevel = 1 } = GAME_CONTENT.get(id).effect.numbers;
      const config = configOf(
        [...upgradeEffects(["brass-barrels"], GAME_CONTENT), GAME_CONTENT.createEffect(id)],
        501,
        false,
      );
      const built = { [id]: { visits: cap * visitsPerLevel, level: cap } };
      let state = startPlay(config, createRng(id), [], built);
      const read = createAimedPoints();
      const poses = new Set<string>();
      let movedOn = 0;
      for (let i = 0; i < 40; i++) {
        state = stepPlay(state, config, { ...still, aim: null }, 330, createRng("t")).state;
        const pose = boardPose(state, config);
        poses.add(JSON.stringify(pose));
        for (const r of [4, 11, 60, 103, 140, 166]) {
          const angle = 0.37 + i * 1.7 + r;
          const at = { x: r * Math.sin(angle), y: r * Math.cos(angle) };
          const here = aimedAtPoint(state, config, at);
          const shown = read(here, config, pose);
          const under = onBoard(at, pose);
          const drawn = hitTest(under, here.geometry);
          if (drawn.ring === "miss") {
            expect(shown).toBeNull();
            continue;
          }
          // A dart that lands in that field: thrown at where it will be when the dart sticks.
          const led = thrown(aimedAtPoint(state, config, leadAim(state, config, under)), config);
          expect(led.dart.hit).toEqual(drawn);
          expect(shown).toEqual({ points: led.taken, plain: plainScore(drawn), bust: false });
          // One thrown at the cross itself lands a flight later, on a board that has moved on.
          const { hit } = thrown(here, config).dart;
          if (hit.ring !== drawn.ring || hit.segment !== drawn.segment) movedOn++;
        }
      }
      expect(poses.size, "the board moves all the time").toBe(40);
      expect(movedOn, "it moves on by a field while a dart flies").toBeGreaterThan(0);
    },
  );

  it("follow the board as it turns under a still aim, and are worked out once per field", () => {
    const config = configOf(upgradeEffects(["brass-barrels"], GAME_CONTENT), 501, false);
    const read = createAimedPoints();
    const start = aimedAt(startPlay(config, createRng("turn")), config, "T20");
    const pose = (turnDeg: number) => ({ turnDeg, shift: { x: 0, y: 0 } });
    const first = read(start, config, pose(0));
    expect(first?.points).toBe(72);
    // The aim and the board move within the field, and time goes by.
    expect(read(start, config, pose(3))).toBe(first);
    const later = stepPlay(
      start,
      config,
      { ...still, aim: { x: 2, y: 103 } },
      STEP,
      createRng("s"),
    );
    expect(read(later.state, config, pose(0))).toBe(first);
    // Turned by one bed, the 5 is where the 20 was.
    expect(read(start, config, pose(18))).toEqual({ points: 18, plain: 15, bust: false });
    // The same field with a dart in is worked out again.
    const next = thrown(start, config).state;
    expect(read(next, config, pose(0))).not.toBe(first);
  });
});
