import { GAME_CONTENT } from "../../src/core/content/game";
import { PLACEHOLDER_LADDER } from "../../src/core/content/ladder";
import { SHOP } from "../../src/core/content/shop";
import { continuesProfile, isWithin, joinProfiles } from "../../src/core/meta/merge";
import {
  type CountedRun,
  countedOf,
  NEW_PROFILE,
  nextRunNumber,
  ownNumber,
  type Profile,
  stillCounts,
} from "../../src/core/meta/profile";
import { decodeProfile, encodeProfile } from "../../src/core/meta/profile-save";
import { track } from "../../src/core/meta/track";
import { withMetUnlocks } from "../../src/core/meta/unlocks";
import type { RunState } from "../../src/core/run/run";
import { decodeRunSave, encodeRunSave } from "../../src/core/run/save";
import type { RunSave } from "../../src/core/run/session";
import { assertShopContent } from "../../src/core/run/shop";
import type { SaveTexts } from "./cloud-files";

/**
 * A run and the profile that goes with it, from one PC. The two always stay together: a profile knows
 * how much of its own run it has counted, and with another's it would count things twice or never.
 */
export interface Pair {
  readonly texts: SaveTexts;
  /** What is in the run's file, under its own number, or null when there is none. */
  readonly save: RunSave | null;
  /** The profile with everything counted that its run holds, as the page will have it. */
  readonly profile: Profile;
}

/** Throws a `SaveError` for a file that can't be used. */
export function readPair(texts: SaveTexts): Pair {
  // As the page does it (`profile-save.ts`), but for the visits of a leg in play. Unlocks met before the
  // game had them come first, or the saved run would be the one that earned them.
  const profile =
    texts.profile === null ? NEW_PROFILE : withMetUnlocks(decodeProfile(texts.profile));
  if (texts.run === null) return { texts, save: null, profile };
  const save = readRun(texts.run);
  const number = numberIn(profile, save.run);
  const run: RunState =
    number === save.run.number && !save.run.provisional
      ? save.run
      : { ...save.run, number, provisional: false };
  const counted = stillCounts(profile, run)
    ? track(profile, run, null, GAME_CONTENT).profile
    : profile;
  return { texts, save: { ...save, run }, profile: counted };
}

function numberIn(profile: Profile, run: RunState): number {
  if (!run.provisional) return ownNumber(profile, run);
  const counted = profile.counted.runs.filter((r) => r.seed === run.seed).at(-1);
  return counted?.run ?? nextRunNumber(profile);
}

/**
 * Reads a run, and checks it as far as that is quick: the file, every field, and that this version of
 * the game has everything in it. Playing its leg back takes up to seconds, and the page does that.
 */
export function readRun(text: string): RunSave {
  const save = decodeRunSave(text, PLACEHOLDER_LADDER);
  assertShopContent(save.run, GAME_CONTENT, SHOP);
  return save;
}

/** The runs that are known to be over, by `keyOf`, and those of `leftBehind`. */
export type Finished = readonly string[];

/** The most finished runs that are remembered. Older ones are long gone from every PC. */
export const MAX_FINISHED = 200;

const keyOf = ({ number, seed }: Pick<RunState, "number" | "seed">): string => `${number} ${seed}`;

/** Every run that is over by any of `lists` or `pairs`. */
export function finishedIn(lists: readonly Finished[], pairs: readonly Pair[]): Finished {
  const found = pairs.flatMap(({ save, profile }) => [
    ...profile.counted.runs
      .filter((r) => r.over !== null)
      .map((r) => keyOf({ number: r.run, seed: r.seed })),
    ...(save !== null && save.run.status !== "playing" ? [keyOf(save.run)] : []),
  ]);
  return [...new Set([...lists.flat(), ...found])].slice(-MAX_FINISHED);
}

const leftKeyOf = (run: RunState): string => `${keyOf(run)} left`;

/**
 * The run of `older` when `newer` came out of it and has counted so many others since that it doesn't
 * remember that one any more. Nobody can say then how it ended, but it is no run to go on with.
 */
export function leftBehind(older: Pair, newer: Pair): Finished {
  if (older.save === null || (newer.save !== null && isSameRun(older.save.run, newer.save.run))) {
    return [];
  }
  const { run } = older.save;
  return countedOf(newer.profile, run) === null ? [leftKeyOf(run)] : [];
}

/** How two pairs that were both played on become one. */
export interface JoinedPairs {
  readonly pair: Pair;
  /** The pair that made way, if it holds anything that the other one didn't. */
  readonly replaced: Pair | null;
}

/**
 * Joins `a` and `b`, neither of which goes on from the other. One stays, with its run, and gets from
 * the other only what can never count twice (`joinProfiles`). Either way round gives the same, so two
 * PCs that join the same pairs agree.
 */
export function joinPairs(a: Pair, b: Pair, finished: Finished): JoinedPairs {
  const [stays, other] = staysOver(b, a, finished) ? [b, a] : [a, b];
  const profile = joinProfiles(stays.profile, other.profile);
  const changed = JSON.stringify(profile) !== JSON.stringify(stays.profile);
  return {
    pair: changed || stays.texts.profile === null ? written(stays, profile) : stays,
    replaced: holdsMore(other, stays) ? other : null,
  };
}

/** `pair` with `profile`, which has counted its run already. */
function written({ save, texts }: Pair, profile: Profile): Pair {
  const run =
    save === null || texts.run === null
      ? null
      : JSON.stringify(readRun(texts.run).run) === JSON.stringify(save.run)
        ? texts.run
        : encodeRunSave(save);
  return { texts: { run, profile: encodeProfile(profile) }, save, profile };
}

/**
 * Which of two pairs stays, by the first of these that tells them apart:
 * 1. the one whose run isn't known to be over elsewhere, or left behind long ago, so no finished run
 *    comes back, not even in the place of none;
 * 2. the one that has a run at all;
 * 3. of the same run, the one that came further;
 * 4. the one that has seen the other's run, and gone on to another;
 * 5. the one that has counted more darts, or else whichever text comes last.
 */
function staysOver(a: Pair, b: Pair, finished: Finished): boolean {
  const isDead = (save: RunSave | null): boolean =>
    save?.run.status === "playing" &&
    (finished.includes(keyOf(save.run)) || finished.includes(leftKeyOf(save.run)));
  if (isDead(a.save) !== isDead(b.save)) return isDead(b.save);
  if (a.save === null || b.save === null) {
    if (a.save !== b.save) return a.save !== null;
  } else {
    if (isSameRun(a.save.run, b.save.run)) {
      if (isBehind(b.save, a.save)) return true;
      if (isBehind(a.save, b.save)) return false;
    } else {
      const aKnows = hasPassed(a, b.save);
      if (aKnows !== hasPassed(b, a.save)) return aKnows;
    }
  }
  const [more, less] = [a.profile.totals.darts, b.profile.totals.darts];
  if (more !== less) return more > less;
  return JSON.stringify(a.texts) > JSON.stringify(b.texts);
}

/** Whether `newer` can come from playing on after `older`, with nothing lost on the way. */
export function goesOnFrom(newer: Pair, older: Pair): boolean {
  if (!continuesProfile(older.profile, newer.profile)) return false;
  if (older.save === null) return true;
  // Only the last runs counted are remembered. One from before them was left behind long ago.
  return hasPassed(newer, older.save) || !stillCounts(newer.profile, older.save.run);
}

/**
 * Whether `pair` holds anything that is lost when `stays` takes its place. That can be a run still in
 * play that is over there: it may have come further here. `passed` are runs that can't have.
 */
export function holdsMore(pair: Pair, stays: Pair, passed: Finished = []): boolean {
  if (!isWithin(pair.profile, stays.profile)) return true;
  const { save } = pair;
  if (save === null || save.run.status !== "playing") return false;
  if (stays.save !== null && isSameRun(stays.save.run, save.run)) {
    const { run } = stays.save;
    if (run.status === "playing") return isBehind(stays.save, save);
    const legs = legsWon(run);
    return isAhead(save.run, { legs, lostOn: run.status === "lost" ? legs : null, losses: [] });
  }
  const counted = countedOf(stays.profile, save.run);
  if (counted === null) return !passed.includes(keyOf(save.run));
  return isAhead(save.run, counted) || (stays.save === null && counted.over === null);
}

/** Whether `pair` is at least as far as `save` in its run, or has been and went on to another. */
function hasPassed(pair: Pair, save: RunSave): boolean {
  if (pair.save === null) return false;
  if (isSameRun(pair.save.run, save.run)) return !isBehind(pair.save, save);
  const counted = countedOf(pair.profile, save.run);
  return counted !== null && (counted.over !== null || !isAhead(save.run, counted));
}

/**
 * Whether `run` has finished a leg that the profile hasn't `counted` of it, whether it was won or lost with
 * a spare leg left. Up to the leg that ended it, a run that was counted as lost has all of it. That can be
 * an earlier leg than it had won before, when an older copy of the run was played on and lost.
 */
function isAhead(run: RunState, counted: Pick<CountedRun, "legs" | "lostOn" | "losses">): boolean {
  const won = legsWon(run);
  const lost = run.results.filter((r) => r.leg === won && !r.won).length;
  const [legs, losses] =
    counted.lostOn === counted.legs ? [counted.legs + 1, 0] : [counted.legs, counted.losses.length];
  return won > legs || (won === legs && lost > losses);
}

const legsWon = (run: RunState): number => run.results.filter((r) => r.won).length;

const isSameRun = (a: RunState, b: RunState): boolean => a.number === b.number && a.seed === b.seed;

/**
 * Of the same run: whether `a` came less far than `b`. One that is over is always further. Before that, the
 * legs won decide: a leg lost with a spare left is a result too, but it brings nobody on.
 */
function isBehind(a: RunSave, b: RunSave): boolean {
  const steps = ({ run, leg }: RunSave): readonly number[] => [
    run.status === "playing" ? 0 : 1,
    legsWon(run),
    run.results.length,
    leg?.play.actions.length ?? 0,
  ];
  const [mine, other] = [steps(a), steps(b)];
  const i = mine.findIndex((step, at) => step !== other[at]);
  return i >= 0 && (mine[i] ?? 0) < (other[i] ?? 0);
}
