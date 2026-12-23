import { checkoutSolver } from "../core/ai/checkout";
import { createBoardGeometry } from "../core/board/geometry";
import type { Hit } from "../core/board/hit-test";
import { GAME_CONTENT } from "../core/content/game";
import { createPipeline } from "../core/effects/pipeline";
import { upgradeEffects } from "../core/run/shop";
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
 * A board of the player's own: the Fat Wire and the Wide Lane at level 3 and the Old Faithful, which
 * with their sets' first bonuses make the rings about as wide as they get. The player opens with
 * three trebles, and Walt's visit follows at the house's board, with its rings as they come. The
 * player is back at their own board after about 8 s, with the shot's seed.
 */
export function ownBoard(): SceneFactory {
  const owned = ["fat-wire", "wide-lane", "old-faithful"];
  const levels = { "fat-wire": 3, "wide-lane": 3 };
  const effects = createPipeline(upgradeEffects(owned, GAME_CONTENT, levels));
  return scripted(createThrowScene({ throw: STEADY, effects }), {
    aims: [{ fromMs: 0, at: bed("T20").aim }],
    throwsAtMs: [500, 1000, 1500],
  });
}

/**
 * A leg with upgrades that change what fields score: the 5 is worth 15, trebles score 80% more, the
 * bulls 40% more and singles nothing. The number beside the aim shows it, and fades as the smoke, as
 * thick as it gets in the Back Room, drifts over the aim. The mouse aims, and before it moves the aim
 * is on the bull.
 */
export function changedScores(): SceneFactory {
  const owned = ["friendly-neighbour", "top-shelf-only", "cannonballs"];
  const id = "smoke-bank";
  const smoke = GAME_CONTENT.createEffect(id, id, { cap: 2 });
  return createThrowScene({
    effects: createPipeline([...upgradeEffects(owned, GAME_CONTENT), smoke]),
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
