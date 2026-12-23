import { describe, expect, it } from "vitest";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { decodeRunSave, encodeRunSave, SAVE_VERSION } from "../../core/run/save";
import { type RunSession, resumeRunSession } from "../../core/run/session";
import { differences, inTodaysWords, type SaveData } from "./expected";
import { endOf, type OldSave } from "./record";
import { endToday, FIRST_SET, readNotes, readSet, setVersions } from "./sets";

/**
 * Real saves of every version since 6, written by the game's code of that version at every stage of a
 * run (`record.ts`). They load, keep what the run was dealt and bought, get for every newer field what
 * their version played with (`expected.ts`), and play their leg to the end it had then. docs/plan.md,
 * "Old saves in the tests", says when to add a set and what to do when the ends move.
 * `further.test.ts` plays some of them on.
 */

const LADDER = PLACEHOLDER_LADDER;
const TIMEOUT = { timeout: 120_000 };
/** The saves of a set that one test checks. */
const PART = 16;
const load = (text: string): RunSession =>
  resumeRunSession(decodeRunSave(text, LADDER), { ladder: LADDER });

/** What the test says to do about a leg that ends otherwise. */
const ENDS_ONLY =
  "Only the ends differ. If the change means to play a saved leg differently, see `pnpm saves:ends`";
const NOT_THE_ENDS =
  "A save lost something, or a migration made something else of it than its version played with (`expected.ts`). This is no matter for `pnpm saves:ends`";

/** What a save holds, as it is in its file. */
const plain = (data: unknown): SaveData => JSON.parse(JSON.stringify(data));

/** What is wrong with the save before its leg goes on. */
function changesIn(save: OldSave, version: number): string[] {
  const file = JSON.parse(save.text);
  if (file.version !== version) return [`is of version ${file.version}`];
  const session = load(save.text);
  const now = plain(session.save());
  const expected = inTodaysWords(version, file.data);
  // A run between two legs may start the next one as it loads.
  const wrong = differences(expected, file.data.leg === null ? { ...now, leg: null } : now);
  if (wrong.length > 0) return wrong.slice(0, 5);
  const again = encodeRunSave(session.save());
  return encodeRunSave(load(again).save()) === again ? [] : ["changes when it is saved again"];
}

/** The problems `check` finds in the saves, each with the name of its save. */
function problemsIn(saves: readonly OldSave[], check: (save: OldSave) => string[]): string[] {
  return saves.flatMap((save) => {
    try {
      return check(save).map((problem) => `${save.name}: ${problem}`);
    } catch (error) {
      return [`${save.name}: ${error instanceof Error ? error.message : String(error)}`];
    }
  });
}

describe("saves of older versions", () => {
  it("has a set for every version", () => {
    const versions = Array.from({ length: SAVE_VERSION - FIRST_SET + 1 }, (_, i) => i + FIRST_SET);
    expect(
      setVersions(),
      "a new save version needs its set of saves: run `pnpm saves:add` and commit what it writes",
    ).toEqual(versions);
  });

  /** The sets in parts, so that no test takes long. */
  const parts = setVersions().flatMap((version) => {
    const saves = readSet(version);
    return Array.from({ length: Math.ceil(saves.length / PART) }, (_, i) => ({
      version,
      from: i * PART + 1,
      saves: saves.slice(i * PART, (i + 1) * PART),
    }));
  });

  it.each(parts)(
    "of version $version load and keep what they had (from $from)",
    TIMEOUT,
    ({ version, saves }) => {
      expect(
        problemsIn(saves, (save) => changesIn(save, version)),
        NOT_THE_ENDS,
      ).toEqual([]);
    },
  );

  it.each(parts)(
    "of version $version end as they did (from $from)",
    TIMEOUT,
    ({ version, saves }) => {
      const ends = readNotes(version)?.ends ?? {};
      const problems = problemsIn(saves, (save) => {
        const [now, end] = [endOf(save), endToday(ends[save.name] ?? "")];
        return now === end ? [] : [`ends ${now}, not ${end}`];
      });
      if (problems.length === 0) return;
      const kept = problemsIn(saves, (save) => changesIn(save, version)).length === 0;
      expect(problems, kept ? ENDS_ONLY : NOT_THE_ENDS).toEqual([]);
    },
  );

  it.each(setVersions())("of version %i say what wrote them, and why an end moved", (version) => {
    const { commit, core, ends = {} } = readNotes(version) ?? {};
    const names = readSet(version).map((save) => save.name);
    expect(Object.keys(ends).sort()).toEqual(names.sort());
    expect(core).toMatch(/^[0-9a-f]{40}$/);
    if (commit !== null) expect(commit).toMatch(/^[0-9a-f]{10}$/);
    for (const [name, end] of Object.entries(ends)) {
      if (typeof end === "string") continue;
      expect(end.why.length, name).toBeGreaterThan(20);
      expect(end.now, name).not.toBe(end.then);
    }
  });

  it.each(setVersions())("of version %i are from every stage of a run", (version) => {
    const stages = new Set(
      readSet(version).map(({ text }) => {
        const { run, leg } = JSON.parse(text).data;
        if (leg !== null) return leg.play.phase;
        if (run.shop !== null) return "shop";
        return run.choice !== null && run.choice.picked === null ? "cards" : run.status;
      }),
    );
    expect([...stages]).toEqual(
      expect.arrayContaining(["aiming", "flight", "visit-over", "shop", "cards", "won", "lost"]),
    );
  });

  it.each(setVersions().filter((v) => v >= 10))(
    "of version %i are of a new player, a later run and one with a stand-in for its number",
    (version) => {
      const runs = readSet(version).map(({ text }) => JSON.parse(text).data.run);
      const most = Math.max(...runs.map((run) => run.unlocked.length));
      expect(runs.some((run) => run.number === 1 && run.unlocked.length < most)).toBe(true);
      expect(runs.some((run) => run.number > 1 && !run.provisional)).toBe(true);
      expect(runs.some((run) => run.number > 1 && run.provisional)).toBe(true);
    },
  );
});
