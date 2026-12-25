import { type Ladder, type LadderLeg, PLACEHOLDER_LADDER } from "../core/content/ladder";
import { STYLES } from "../core/content/styles";
import { TIERS } from "../core/content/tiers";
import { ACHIEVEMENTS } from "../core/meta/achievements";
import { NEW_PROFILE } from "../core/meta/profile";
import { encodeProfile } from "../core/meta/profile-save";
import { UNLOCKS } from "../core/meta/unlocks";
import { autoplayInput } from "../core/run/autoplay";
import type { Risk } from "../core/run/choice";
import type { InputTracker } from "../platform/input";
import { PROFILE_SLOT } from "../platform/profile-save";
import { memorySaveStorage } from "../platform/save-slot";
import { createRunGame, SCREEN_GUARD_MS } from "../render/run-scene";
import { type OcheGame, ocheScene } from "../render/throw-scene";
import type { RunScreen, SceneFactory, SceneView } from "../render/view";
import { BREATHE, THROW } from "./scripted-input";

/**
 * The benchmark: the game played by itself, one run after another, through everything a run draws.
 * The leg, its hazards, the crowd, the shop, the opponent cards, a boss, the summary, the title, the
 * starting styles and the record book, in all four venues. `e2e/performance.spec.ts` counts what its frames cost and
 * watches the memory over ten runs. In a dev build it plays in real time.
 */

/** Opponents the test player beats, so its runs get to the end of the ladder. */
const WEAK = Object.freeze({ average: 12, checkoutRate: 0.01 });
const LESS_WEAK = Object.freeze({ average: 13, checkoutRate: 0.01 });
/** One who finishes a leg the test player throws away, and is still beaten when it plays on. */
const ABLE = Object.freeze({ average: 45, checkoutRate: 0.5 });
/** The leg of the tour that opponent plays, and the player throws away once while a spare covers it. */
const LOST_LEG = 0;
/** Where the darts of that leg go: beside the board. */
const WIDE = Object.freeze({ x: 0, y: 260 });

/** The first leg at each venue of the ladder, with the last venue's boss instead of its first leg. */
const tourLegs = (ladder: Ladder): LadderLeg[] =>
  ladder.venues.map((venue, i) => {
    const legs = ladder.legs.filter((leg) => leg.venue === venue.id);
    const leg = i === ladder.venues.length - 1 ? legs.at(-1) : legs[0];
    if (leg === undefined) throw new Error(`${venue.id} has no leg`);
    const strength = i === LOST_LEG ? ABLE : WEAK;
    return { ...leg, strength, ...(leg.rival === undefined ? {} : { rival: LESS_WEAK }) };
  });

/** The game's ladder with one leg at each venue. */
export const TOUR: Ladder = {
  ...PLACEHOLDER_LADDER,
  id: "tour",
  legs: tourLegs(PLACEHOLDER_LADDER),
};

/** How long the test player looks at a screen, and at a leg's result, before it goes on. */
const LOOK_MS = 1200;

/**
 * The first runs are played on `RUN_SEEDS` seeds in turns. Two different runs show whatever one run
 * leaves behind for the next. As the same two come round again, everything the game keeps to save time
 * is made after the first two, and nothing more may stay in memory from then on.
 *
 * After `REPEATED_RUNS` every run is on a seed of its own, which shows what a new run adds. Run 11 is still
 * one of the repeated ones, so the page holds the same as it starts as when run 3 did: the same opponent,
 * hazard and style. Somebody else's portrait has more lines, and would look like something left behind.
 */
const RUN_SEEDS = 2;
const REPEATED_RUNS = 11;

/**
 * Plays `game` like somebody at the mouse: through its screens, buying what they can afford. Its runs
 * are on seeds made from `seed`, and a seed always comes with the same style and night: the first two
 * seeds with the first two of each, and the runs on seeds of their own with all of them in turns.
 */
function player(game: OcheGame, seed: string) {
  let screen: RunScreen | "result" | null = null;
  let screenMs = 0;
  let shopped = false;
  let bookRead = false;
  let picks = 0;
  let runs = 0;
  /** Which of `STYLES` and of `TIERS` the run being started is played with. */
  let turn = 0;
  const nextSeed = (): string => {
    const run = runs++;
    const repeated = run < REPEATED_RUNS;
    turn = repeated ? run % RUN_SEEDS : run - REPEATED_RUNS;
    return `${seed}-${repeated ? run % RUN_SEEDS : run}`;
  };

  const goOn = (at: RunScreen | "result"): void => {
    switch (at) {
      case "title":
        if (bookRead) game.newRun?.(nextSeed());
        else game.openBook?.();
        bookRead = !bookRead;
        return;
      case "book":
        game.back?.();
        return;
      case "confirm":
        game.confirmNewRun?.();
        return;
      case "style":
        game.chooseTier?.(TIERS[turn % TIERS.length]?.id ?? "");
        game.chooseStyle?.(STYLES[turn % STYLES.length]?.id ?? "");
        return;
      case "shop":
        game.leaveShop?.();
        return;
      case "choice": {
        const risk: Risk = picks++ % 2 === 0 ? "riskier" : "safer";
        game.chooseOpponent?.(risk);
        return;
      }
      case "boss":
        game.stepUp?.();
        return;
      case "summary":
        game.quitToMenu?.();
        return;
      case "result":
        game.resultAction();
        return;
    }
  };

  return (dtMs: number): void => {
    const now = game.run()?.screen ?? (game.state.phase === "leg-over" ? "result" : null);
    if (now !== screen) {
      screen = now;
      screenMs = 0;
      shopped = false;
    }
    if (screen === null) return;
    screenMs += dtMs;
    if (screen === "shop" && !shopped && screenMs > 2 * SCREEN_GUARD_MS) {
      shopped = true;
      // It looks at what it bought as long as at any screen. A hidden shop keeps what it last showed, and
      // without a frame in between that was now the offers and now the empty places.
      screenMs = 0;
      const offers = game.run()?.shop?.offers.length ?? 0;
      for (let offer = 0; offer < offers; offer++) {
        game.shopAction?.({ type: "buy", item: { offer } });
      }
    }
    if (screenMs < LOOK_MS) return;
    screenMs = 0;
    goOn(screen);
  };
}

/**
 * A player who has unlocked and achieved everything, so the same seed always deals the same run and
 * its summary has the same lines.
 */
const REGULAR = encodeProfile({
  ...NEW_PROFILE,
  unlocks: UNLOCKS.map(({ id }) => ({ id, run: 1 })),
  achievements: ACHIEVEMENTS.map(({ id }) => ({ id, run: 1 })),
});

/** Whether the test player throws this leg away, to play it again on one of the night's spare legs. */
const givesAway = (game: OcheGame): boolean => {
  const run = game.run();
  return run?.leg === LOST_LEG && run.stats.legsLost === 0 && run.stats.spares > 0;
};

export function benchmark(): SceneFactory {
  return (ctx) => {
    const storage = memorySaveStorage({ [PROFILE_SLOT]: REGULAR });
    const game = createRunGame(ctx.seed, { ladder: TOUR, storage });
    const goOn = player(game, `${ctx.seed}-run`);
    let view: SceneView | null = null;
    let pointer: { x: number; y: number } | null = null;
    let breathing = false;
    let presses = 0;
    const input: InputTracker = {
      snapshot: () => ({ pointer, buttons: [], keys: breathing ? [BREATHE] : [] }),
      presses: (code) => (code === THROW ? presses : 0),
      dispose() {},
    };
    const inner = ocheScene({ ...ctx, input }, game);
    view = inner;
    return {
      ...inner,
      update(dtMs) {
        goOn(dtMs);
        const { aim, breathe, throw: throws } = autoplayInput(game);
        const at = aim !== null && givesAway(game) ? WIDE : aim;
        if (at !== null) pointer = view?.boardToViewport?.(at) ?? null;
        breathing = breathe;
        if (throws && !game.waiting) presses++;
        inner.update(dtMs);
      },
    };
  };
}
