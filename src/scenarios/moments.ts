import { NO_MODIFIERS } from "../core/board/geometry";
import type { Ladder } from "../core/content/ladder";
import type { EffectStates } from "../core/effects/pipeline";
import {
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  snapshotPlay,
  startPlay,
  stepPlay,
} from "../core/play/play";
import { createRng } from "../core/rng";
import { encodeRunSave } from "../core/run/save";
import { type RunSave, startRunSession } from "../core/run/session";
import { RUN_SLOT } from "../platform/run-save";
import { memorySaveStorage } from "../platform/save-slot";
import { createRunScene } from "../render/run-scene";
import { createThrowScene, ocheScene } from "../render/throw-scene";
import type { VenueId } from "../render/venue";
import type { SceneFactory } from "../render/view";
import { bed, STEADY, visits } from "./legs";
import { scripted } from "./scripted-input";
import { opponentAt } from "./venues";

/** The player left 40 and the opponent 134, the player to throw. */
const ON_40 = visits(`
  T20 T20 T20 | T20 S20 S5
  T20 T20 S20 | S20 T19 S1
  T20 S20 S1  | T20 T20 S3
  S20 S20 S20 | S20 T20 S1
`);

/** The player opens with a 180 at `venue`, and the crowd there cheers. */
export function cheer(venue: VenueId): SceneFactory {
  return scripted(
    createThrowScene({
      venue,
      throw: STEADY,
      seats: [HUMAN_SEAT, { kind: "ai", ...opponentAt(venue) }],
    }),
    { aims: [{ fromMs: 0, at: bed("T20").aim }], throwsAtMs: [500, 1000, 1500] },
  );
}

/** The player stands on the double 20 for a while, then checks out on it. */
export function finish(venue: VenueId): SceneFactory {
  return scripted(
    createThrowScene({
      venue,
      throw: STEADY,
      seats: [HUMAN_SEAT, { kind: "ai", ...opponentAt(venue) }],
      history: ON_40,
    }),
    {
      aims: [
        { fromMs: 0, at: bed("S20").aim },
        { fromMs: 1000, at: bed("D10").aim },
      ],
      throwsAtMs: [500, 6000],
    },
  );
}

/** The player on 40 with a hand that never misses, in the Back Room. Tests throw the darts. */
export function free(): SceneFactory {
  return createThrowScene({ throw: STEADY, history: ON_40 });
}

/** When `moving` moves, in milliseconds of play. */
const MOVES_AT_MS = 300;

/** A leg that moves from the Back Room to `venue` right after it starts, without getting it ready. */
export function moving(
  venue: VenueId,
  options: Pick<PlayConfig, "effects" | "hazards"> & { readonly effectStates?: EffectStates } = {},
): SceneFactory {
  const { effectStates, ...rest } = options;
  const config: PlayConfig = {
    board: NO_MODIFIERS,
    throw: STEADY,
    seats: [HUMAN_SEAT, { kind: "ai", ...opponentAt(venue) }],
    match: {},
    ...DEFAULT_PLAY_TIMING,
    ...rest,
  };
  return (ctx) => {
    let state = startPlay(config, ctx.rng, [], effectStates);
    return ocheScene(ctx, {
      config,
      get state() {
        return state;
      },
      get venue() {
        return state.timeMs < MOVES_AT_MS ? "back-room" : venue;
      },
      waiting: false,
      step(input, dtMs) {
        const step = stepPlay(state, config, { ...input, rematch: false }, dtMs, ctx.rng);
        state = step.state;
        return step.events;
      },
      resultAction() {},
      hudRun: () => null,
      run: () => null,
    });
  };
}

/** A leg that moves from the Back Room to the League Final right after it starts, then a 180. */
export function movedIn(): SceneFactory {
  return scripted(moving("league-final"), {
    aims: [{ fromMs: 0, at: bed("T20").aim }],
    throwsAtMs: [500, 1000, 1500],
  });
}

/** The player, on 40, busts with a treble 20. */
export function bust(venue: VenueId): SceneFactory {
  return scripted(
    createThrowScene({
      venue,
      throw: STEADY,
      seats: [HUMAN_SEAT, { kind: "ai", ...opponentAt(venue) }],
      history: ON_40,
    }),
    { aims: [{ fromMs: 0, at: bed("T20").aim }], throwsAtMs: [600] },
  );
}

/**
 * A ladder of one leg, at the League Final. Whoever waits there is easily rattled: that leaves the player's darts
 * alone, and goes by the last visit only, which was a small one here (`ON_40`).
 */
export const FINAL: Ladder = {
  id: "final-only",
  venues: [{ id: "league-final", name: "The League Final" }],
  legs: [
    {
      venue: "league-final",
      strength: { average: 86, checkoutRate: 0.41 },
      waiting: ["ski-instructor"],
    },
  ],
};

/** The run's seed, with which the first dart at the double 20 goes in. */
const FINAL_SEED = "final-1";

/** The save of a run at its last leg, with 40 left and the player to throw. */
export function onLastForty(): RunSave {
  const session = startRunSession(FINAL_SEED, { ladder: FINAL });
  const { run, leg } = session.save();
  if (leg === null) throw new Error("the run has no leg in play");
  const play = snapshotPlay(startPlay(session.config, createRng(FINAL_SEED), ON_40));
  return { run, leg: { ...leg, draws: 8, play } };
}

/** The player checks out 40 in the last leg of a run at the League Final, which wins it. */
export function runWon(): SceneFactory {
  return (ctx) => {
    // Starting a leg fits the opponent's scatter, which takes a moment, so not before it is shown.
    const storage = memorySaveStorage({ [RUN_SLOT]: encodeRunSave(onLastForty()) });
    const scene = scripted(
      createRunScene({ ladder: FINAL, storage, start: "play", profile: false }),
      {
        aims: [{ fromMs: 0, at: bed("D20").aim }],
        breathe: { fromMs: 200, toMs: 1400 },
        throwsAtMs: [1200],
      },
    );
    return scene(ctx);
  };
}
