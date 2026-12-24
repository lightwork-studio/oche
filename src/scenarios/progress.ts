import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { countRun, NEW_PROFILE, type Profile } from "../core/meta/profile";
import { encodeProfile } from "../core/meta/profile-save";
import { track } from "../core/meta/track";
import { dealLeg } from "../core/run/deal";
import { type RunState, startRun } from "../core/run/run";
import { encodeRunSave } from "../core/run/save";
import { termsOf } from "../core/run/terms";
import { PROFILE_SLOT } from "../platform/profile-save";
import { RUN_SLOT } from "../platform/run-save";
import { memorySaveStorage } from "../platform/save-slot";
import { createRunScene } from "../render/run-scene";
import type { SceneFactory } from "../render/view";
import { withDays } from "./daily";
import { choiceRun, SCENARIO_NOW, summaryRun } from "./runs";
import { scripted } from "./scripted-input";
import { twistSession } from "./twists";

/** The player's profile on screen: the record book, what was just earned, and a run's harvest. */

const runFile = (run: RunState): string => encodeRunSave({ run, leg: null });

/** The profile of a player who has lost six runs on their fifth leg and is three legs into another. */
export function regular(): Profile {
  const lost = summaryRun();
  const runs = [...Array(6).fill(lost), choiceRun()];
  return runs.reduce<Profile>(
    (profile, run, i) => track(profile, { ...run, number: i + 1 }, null, GAME_CONTENT).profile,
    NEW_PROFILE,
  );
}

/**
 * The starting styles as a regular picks one for a new run: the Handful was their last, and the Old
 * Pair is one double short. Their run before is over, so nothing asks first.
 */
export function styleChoice(): SceneFactory {
  const profile: Profile = {
    ...regular(),
    styles: { "house-darts": { won: 0, lost: 4 }, handful: { won: 1, lost: 1 } },
    style: "handful",
  };
  const storage = memorySaveStorage({
    [RUN_SLOT]: runFile({ ...summaryRun(), number: 6 }),
    [PROFILE_SLOT]: encodeProfile(profile),
  });
  return createRunScene({ storage, start: "style" });
}

/** The first leg of a run with the Handful: the player's opening visit, with one of its four darts left. */
export function fourDarts(): SceneFactory {
  const run = startRun("four-darts", PLACEHOLDER_LADDER, undefined, GAME_CONTENT, {
    style: "handful",
  });
  const storage = memorySaveStorage({ [RUN_SLOT]: runFile(run) });
  return scripted(createRunScene({ storage, start: "play", profile: false }), {
    aims: [{ fromMs: 0, at: { x: 0, y: 103 } }],
    throwsAtMs: [700, 1400, 2100],
  });
}

/** The record book of a regular, with some daily runs, and their seventh run saved to go back to. */
export function recordBook(): SceneFactory {
  const storage = memorySaveStorage({
    [RUN_SLOT]: runFile({ ...choiceRun(), number: 7 }),
    [PROFILE_SLOT]: encodeProfile(withDays(regular())),
  });
  return createRunScene({ storage, start: "book", now: SCENARIO_NOW });
}

/** The summary of a new player's first run, on the hardest night without hints, which earned them a lot. */
export function summaryEarned(): SceneFactory {
  const run = { ...summaryRun(), terms: termsOf("saturday", false) };
  const storage = memorySaveStorage({ [RUN_SLOT]: runFile(run) });
  return createRunScene({ storage, start: "play" });
}

/**
 * A new player's run at the start of its second leg, whose first (the choice run's) the profile
 * hasn't counted yet, and that run as it started.
 */
export function earnedRun(): { readonly run: RunState; readonly start: RunState } {
  const [first] = choiceRun().results;
  if (first === undefined) throw new Error("the choice run has no first leg");
  const start = startRun("earned", PLACEHOLDER_LADDER);
  const run: RunState = {
    ...start,
    leg: 1,
    results: [first],
    // After the first leg's opponent, who doesn't come again so soon: without them the leg could be
    // against the same person, which no run's is, and the save would be refused.
    ...dealLeg(PLACEHOLDER_LADDER, GAME_CONTENT, start.seed, 1, [first]),
  };
  return { run, start };
}

/** `earnedRun` at the oche: what its first leg earned them comes up at once. */
export function legEarned(): SceneFactory {
  const { run, start } = earnedRun();
  return newlyEarned(runFile(run), start);
}

/** The same under the fullest right column there is: a leg with a twist and two hazards. */
export function twistEarned(): SceneFactory {
  const session = twistSession("head-start");
  return newlyEarned(encodeRunSave(session.save()), { ...session.run, results: [] });
}

/** The run in `file`, with a profile that has only counted that it started, as `start`. */
function newlyEarned(file: string, start: RunState): SceneFactory {
  const storage = memorySaveStorage({
    [RUN_SLOT]: file,
    [PROFILE_SLOT]: encodeProfile(countRun(NEW_PROFILE, start, GAME_CONTENT)),
  });
  return createRunScene({ storage, start: "play" });
}
