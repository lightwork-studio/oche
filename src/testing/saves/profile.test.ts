import { beforeAll, describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../../core/content/game";
import { COUNTED_RUNS, NEW_PROFILE, type Profile } from "../../core/meta/profile";
import { decodeProfile, encodeProfile } from "../../core/meta/profile-save";
import { track } from "../../core/meta/track";
import { createRng } from "../../core/rng";
import type { RunState } from "../../core/run/run";
import { decodeRunSave, encodeRunSave } from "../../core/run/save";
import { resumeRunSession, startRunSession } from "../../core/run/session";
import type { LegRecord } from "../../core/run/tally";
import { createHand } from "./hand";
import { EASY_LADDER } from "./legs";
import { STEP_MS } from "./twins";

/**
 * The profile counts what runs hold, and runs come to it from files: a run that is loaded again, its
 * backup, or a run that comes back after a later one. However often and in whatever order it sees the
 * saves of the same runs, it ends with the same totals.
 */

const OPTIONS = { ladder: EASY_LADDER };
const TIMEOUT = 120_000;

/** What the profile sees of a save: the run, and its leg in play so far. */
interface Sight {
  readonly run: RunState;
  readonly inPlay: LegRecord | null;
  /** The player left the run here for another one. */
  readonly left: boolean;
}

/** The saves of a run on `seed`, as they are read back, up to its end or to the middle of leg `until`. */
function savesOf(seed: string, number: number, until = Number.POSITIVE_INFINITY): Sight[] {
  const session = startRunSession(seed, OPTIONS, { number });
  const sights: Sight[] = [];
  const see = (left = false): void => {
    const loaded = resumeRunSession(
      decodeRunSave(encodeRunSave(session.save()), EASY_LADDER),
      OPTIONS,
    );
    sights.push({ run: loaded.run, inPlay: loaded.record(), left });
  };
  see();
  for (;;) {
    const hand = createHand(`${seed}/${session.leg}`, "plain");
    for (let darts = 0; !session.between; ) {
      if (!session.step(hand.input(session), STEP_MS).checkpoint) continue;
      hand.next();
      if (++darts % 20 === 0 && !session.between) see();
      if (session.run.leg === until && darts === 30) {
        see(true);
        return sights;
      }
    }
    see();
    if (session.run.status !== "playing") return sights;
    session.leaveShop();
    if (session.run.choice !== null) session.choose("riskier");
    session.nextLeg();
  }
}

/** The profile after it saw `sights` in turn, written to its file and read back each time. */
function counted(sights: readonly Sight[]): Profile {
  return sights.reduce<Profile>((profile, { run, inPlay, left }) => {
    const next = track(profile, run, inPlay, GAME_CONTENT, left).profile;
    return decodeProfile(encodeProfile(next));
  }, NEW_PROFILE);
}

/** What must be the same in any order: all of it but the order and the run things were earned in. */
function sums({ unlocks, achievements, ...profile }: Profile): unknown {
  const ids = (earned: Profile["unlocks"]): string[] => earned.map((e) => e.id).sort();
  return { ...profile, unlocks: ids(unlocks), achievements: ids(achievements) };
}

describe("a profile that sees the same runs", () => {
  let runs: readonly (readonly Sight[])[] = [];
  let once: Profile = NEW_PROFILE;
  beforeAll(() => {
    runs = [
      savesOf("counted-1", 1),
      savesOf("counted-2", 2, 1),
      savesOf("counted-3", 3),
      savesOf("counted-4", 4),
    ];
    once = counted(runs.flat());
  }, TIMEOUT);

  it("counts each run, leg and dart once", () => {
    const last = runs.map((sights) => sights.at(-1));
    const results = last.flatMap((s) => s?.run.results ?? []);
    const left = last.flatMap((s) => (s?.left && s.inPlay !== null ? [s.inPlay] : []));
    expect(left).toHaveLength(1);
    expect(runs.length).toBeLessThanOrEqual(COUNTED_RUNS);
    expect(once.totals).toMatchObject({
      runs: runs.length,
      runsWon: last.filter((s) => s?.run.status === "won").length,
      runsLost: last.filter((s) => s?.run.status === "lost").length,
      legsWon: results.filter((r) => r.won).length,
      legsLost: results.filter((r) => !r.won).length,
      darts: [...results, ...left].reduce((sum, r) => sum + r.darts, 0),
    });
    expect(results.length).toBeGreaterThan(5);
  });

  it("ends the same from the last save of each alone", () => {
    const { totals, bests, finishes, opponents } = counted(runs.flatMap((s) => s.slice(-1)));
    expect({ totals, bests, finishes, opponents }).toEqual({
      totals: once.totals,
      bests: once.bests,
      finishes: once.finishes,
      opponents: once.opponents,
    });
  });

  it("ends the same when it sees each save twice, and then its backup", () => {
    const again = runs.flatMap((sights) =>
      sights.flatMap((save, i) => [save, save, sights[i - 1] ?? save, save]),
    );
    expect(sums(counted(again))).toEqual(sums(once));
  });

  it("ends the same when the runs come backwards", () => {
    expect(sums(counted(runs.flat().reverse()))).toEqual(sums(once));
  });

  it.each([1, 2, 3, 4])("ends the same in any order (shuffle %i)", (n) => {
    const rng = createRng(`shuffle-${n}`);
    const shuffled = runs
      .flat()
      .map((save) => ({ save, at: rng.next() }))
      .sort((a, b) => a.at - b.at)
      .map(({ save }) => save);
    expect(sums(counted(shuffled))).toEqual(sums(once));
  });
});
