import { checkoutSolver } from "../core/ai/checkout";
import { createBoardGeometry } from "../core/board/geometry";
import type { Hit } from "../core/board/hit-test";
import { GAME_CONTENT } from "../core/content/game";
import type { EffectFactory } from "../core/content/schema";
import {
  NO_RING_FACTOR,
  NO_RING_SCALE,
  ringScale,
  ringScore,
  segmentValue,
} from "../core/content/upgrade-factories";
import { seating, shanghai } from "../core/content/visit-factories";
import type { Effect } from "../core/effects/effect";
import { createPipeline } from "../core/effects/pipeline";
import { DEFAULT_THROW_PARAMS, type ThrowParams } from "../core/throw/thrower";
import type { Vec2 } from "../core/vec2";
import { createThrowScene } from "../render/throw-scene";
import type { SceneFactory } from "../render/view";
import { scripted } from "./scripted-input";

const BEDS = checkoutSolver(createBoardGeometry()).targets;

export function bed(label: string): { aim: Vec2; hit: Hit } {
  const target = BEDS.find((t) => t.label === label);
  if (target === undefined) throw new Error(`no bed ${label}`);
  return { aim: target.aim, hit: target.hit };
}

/** Visits in the usual notation, `|` between them. */
export function visits(codes: string): Hit[] {
  return codes
    .split(/\s+/)
    .filter((c) => c !== "" && c !== "|")
    .map((c) => bed(c).hit);
}

/**
 * Three visits each: the player on 100 (180, 140, 81), the opponent on 215 (85, 78, 123), and
 * the player to throw.
 */
const PLAYER_ON_100 = visits(`
  T20 T20 T20 | T20 S20 S5
  T20 T20 S20 | S20 T19 S1
  T20 S20 S1  | T20 T20 S3
`);

/** A hand without sway or scatter, so a scripted dart lands where it is aimed. */
export const STEADY: ThrowParams = {
  ...DEFAULT_THROW_PARAMS,
  sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 },
  scatterMm: 0,
};

/**
 * An upgrade of the player's with numbers of its own. A scenario that shows what a kind of upgrade does
 * uses these rather than the shop's, so a change to the shop's numbers changes neither its picture nor
 * what a test reads off it.
 */
function owned(id: string, factory: EffectFactory, numbers: Record<string, number>): Effect {
  const { priority, scope } = factory;
  return { ...factory.create({ id, priority, scope, numbers }), owned: true };
}

/** Mid-leg on 100: one dart thrown at the treble 20, the checkout route and the timer running. */
export function hud(): SceneFactory {
  return scripted(createThrowScene({ history: PLAYER_ON_100 }), {
    aims: [{ fromMs: 0, at: bed("T20").aim }],
    breathe: { fromMs: 1900, toMs: 2700 },
    throwsAtMs: [2500],
  });
}

/** The opponent's visit, after the player's third: its first dart in, its second in the air. */
export function opponent(): SceneFactory {
  return createThrowScene({ history: PLAYER_ON_100.slice(0, -3) });
}

/** The player checks out 40 on the double 20, and the result card shows the win. */
export function won(): SceneFactory {
  return scripted(
    createThrowScene({
      throw: STEADY,
      // The player leaves 40 and the opponent 134.
      history: [...PLAYER_ON_100, ...visits("S20 S20 S20 | S20 T20 S1")],
    }),
    { aims: [{ fromMs: 0, at: bed("D20").aim }], throwsAtMs: [600] },
  );
}

/**
 * The opponent, who started the leg, is on 32 and throws. With the shot's seed (16) it splits the
 * 16, checks out on the double 8, and the result card shows the loss. The rematch is the
 * player's to start.
 */
export function lost(): SceneFactory {
  // The opponent scores 180, 140 and 149 and leaves 32. The player is on 238.
  return createThrowScene({
    match: { firstStarter: 1 },
    history: visits(`
      T20 T20 T20 | S20 T20 S5
      T20 T20 S20 | S20 S1 T19
      T20 T19 D16 | T20 S20 S20
    `),
  });
}

/**
 * The player opens the leg with three darts in the treble 20, and the 180 is called. The shot
 * shows the callout once it has popped in, after the hit-stop.
 */
export function maximum(): SceneFactory {
  return scripted(createThrowScene({ throw: STEADY }), {
    aims: [{ fromMs: 0, at: bed("T20").aim }],
    throwsAtMs: [500, 1000, 1500],
  });
}

/**
 * The economy at work: the player opens with a 180, and after the opponent's visit starts the next
 * on a hot streak with two more trebles. The shot shows the second one's gold floating up, the
 * streak at ×1.25 and a loud crowd.
 */
export function hotStreak(): SceneFactory {
  return scripted(createThrowScene({ throw: STEADY }), {
    aims: [{ fromMs: 0, at: bed("T20").aim }],
    // The opponent's visit takes from about 3.3 s to 7.5 s, with the shot's seed.
    throwsAtMs: [500, 1000, 1500, 8000, 8500],
  });
}

/**
 * The HUD's visit at its fullest. The player is on 170, whose route is the widest there is (T20 T20
 * Bull), and holds the Spare Flight. Played on, they hit the bull, the treble 20 and the 20, which
 * leaves 40, gain the fourth dart and put it in the 10.
 */
export function spareFlight(): SceneFactory {
  const effects = createPipeline([GAME_CONTENT.createEffect("spare-flight")]);
  return scripted(
    // The player scores 180 and 151 and leaves 170. The opponent is on 336.
    createThrowScene({
      throw: STEADY,
      effects,
      history: visits("T20 T20 T20 | T20 S20 S5 | T20 T17 D20 | T20 S19 S1"),
    }),
    {
      aims: [
        { fromMs: 0, at: bed("Bull").aim },
        { fromMs: 800, at: bed("T20").aim },
        { fromMs: 1300, at: bed("S20").aim },
        { fromMs: 1800, at: bed("S10").aim },
      ],
      throwsAtMs: [500, 1000, 1500, 2000],
    },
  );
}

/**
 * A board of the player's own: a treble ring of 16.8 mm and a double ring of 20 mm, about as wide as
 * the shop's upgrades and sets make them, where the house's are 8 mm. The player opens with
 * three trebles, and Walt's visit follows at the house's board, with its rings as they come. The
 * player is back at their own board after about 8 s, with the shot's seed.
 */
export function ownBoard(): SceneFactory {
  const effects = createPipeline([
    owned("wide-rings", ringScale, { ...NO_RING_SCALE, treble: 2.1, double: 2.5 }),
  ]);
  return scripted(createThrowScene({ throw: STEADY, effects }), {
    aims: [{ fromMs: 0, at: bed("T20").aim }],
    throwsAtMs: [500, 1000, 1500],
  });
}

/**
 * The 19 and the 18 sit beside the 20 on the player's own board, and a treble, a single and a double 20 in
 * the first visit win the leg from 501. Before the last dart the number at the aim says so.
 */
export function shanghaiWon(): SceneFactory {
  const effects = createPipeline([
    owned("seats", seating, { middle: 20, left: 19, right: 18 }),
    owned("three-beds", shanghai, {}),
  ]);
  const beds = ["T20", "S20", "D20"].map((label) => bed(label).aim);
  return scripted(createThrowScene({ throw: STEADY, effects }), {
    aims: beds.map((at, i) => ({ fromMs: 700 * i, at })),
    throwsAtMs: [500, 1200, 1900],
  });
}

/**
 * A leg with upgrades that change what fields score: the 5 is worth 15, trebles score 80% more, the
 * bulls 40% more and singles nothing. The number beside the aim shows it, and fades as the smoke, as
 * thick as it gets in the Back Room, drifts over the aim. The mouse aims, and before it moves the aim
 * is on the bull.
 */
export function changedScores(): SceneFactory {
  const factors = { ...NO_RING_FACTOR, treble: 1.8, outerBull: 1.4, bull: 1.4, single: 0 };
  const id = "smoke-bank";
  const smoke = GAME_CONTENT.createEffect(id, id, { cap: 2 });
  return createThrowScene({
    effects: createPipeline([
      owned("five", segmentValue, { segment: 5, value: 15 }),
      owned("rings", ringScore, factors),
      smoke,
    ]),
    hazards: [{ id, name: GAME_CONTENT.get(id).name, cap: 2 }],
    effectStates: { [id]: { visits: 4, level: 2 } },
  });
}

/**
 * The widest labels a visit has. The player opens with a dart in the cabinet and two bulls, gains the
 * Spare Flight's fourth dart and hits the bull again. After the opponent's visit they do the same
 * with three darts, the Spare Flight being spent.
 */
export function wideLabels(): SceneFactory {
  const effects = createPipeline([GAME_CONTENT.createEffect("spare-flight")]);
  const wide: Vec2 = { x: 250, y: -150 };
  const bull = bed("Bull").aim;
  return scripted(createThrowScene({ throw: STEADY, effects }), {
    aims: [
      { fromMs: 0, at: wide },
      { fromMs: 800, at: bull },
      { fromMs: 5000, at: wide },
      { fromMs: 9300, at: bull },
    ],
    // The opponent's visit is over by about 8 s, with the shot's seed.
    throwsAtMs: [500, 1000, 1500, 2000, 9000, 9500, 10_000],
  });
}
