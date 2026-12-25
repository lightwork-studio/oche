import { GAME_CONTENT } from "../core/content/game";
import { legOf, PLACEHOLDER_LADDER } from "../core/content/ladder";
import { tierLadder } from "../core/content/tiers";
import { snapshotPlay, startPlay } from "../core/play/play";
import { createRng } from "../core/rng";
import { encodeRunSave } from "../core/run/save";
import { type RunSession, resumeRunSession, startRunSession } from "../core/run/session";
import { RUN_SLOT } from "../platform/run-save";
import { memorySaveStorage } from "../platform/save-slot";
import { createRunScene } from "../render/run-scene";
import type { SceneFactory } from "../render/view";
import { visits } from "./legs";

/** What a night does to a run: a leg covered by a spare, and a leg without the hints. */

const OPTIONS = { ladder: PLACEHOLDER_LADDER, content: GAME_CONTENT };

/**
 * The first leg of a run on `seed` and the night `tier`, with the darts `thrown` so far. It is against
 * Frankie without a habit, whoever the seed draws: a habit would have to know of those darts.
 */
function legOn(seed: string, tier: string, hints: boolean, thrown: string): RunSession {
  const { average, checkoutRate } = legOf(tierLadder(PLACEHOLDER_LADDER, tier), 0).strength;
  const foe = { opponent: "pool-shark", average, checkoutRate, quirk: null, gold: 0 };
  const dealt = startRunSession(seed, OPTIONS, { tier, hints }).run;
  const session = resumeRunSession({ run: { ...dealt, foe, deal: null }, leg: null }, OPTIONS);
  session.step({ aim: null, breathe: false, throw: false }, 1000 / 60);
  const { run, leg } = session.save();
  if (leg === null) throw new Error("the leg hasn't begun");
  const play = snapshotPlay(startPlay(session.config, createRng(seed), visits(thrown)));
  return resumeRunSession({ run, leg: { ...leg, draws: 8, play } }, OPTIONS);
}

const sceneOf = (session: RunSession): SceneFactory => {
  const storage = memorySaveStorage({ [RUN_SLOT]: encodeRunSave(session.save()) });
  return createRunScene({ storage, start: "play", profile: false });
};

/** The run's seed, with which the rival checks out in their next visit (`nights.test.ts` checks it). */
const LOST_SEED = "spare-3";

/** On Tuesday Night, the rival on 32 and to throw: they win the leg, and a spare covers it. */
export function spareSession(seed = LOST_SEED): RunSession {
  return legOn(
    seed,
    "tuesday",
    true,
    `S20 S20 S1  | T20 T20 T20
     T20 S20 S5  | T20 T20 S20
     T20 S20 S20 | T20 T19 D16
     S20 S20 S20`,
  );
}

export function spareLeg(): SceneFactory {
  return (ctx) => sceneOf(spareSession())(ctx);
}

/** On Saturday Night without the hints: the player to throw on 100, with no route. */
export function noHints(): SceneFactory {
  return (ctx) =>
    sceneOf(
      legOn(
        "no-hints",
        "saturday",
        false,
        `T20 T20 T20 | T20 S20 S5
         T20 T20 S20 | S20 T19 S1
         T20 S20 S1  | T20 T20 S3`,
      ),
    )(ctx);
}
