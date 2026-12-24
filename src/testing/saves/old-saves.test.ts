import { describe, expect, it } from "vitest";
import { FIRST_STYLE, STYLES } from "../../core/content/styles";
import { TIERS } from "../../core/content/tiers";
import { currentLeg } from "../../core/match/match";
import { SAVE_VERSION } from "../../core/run/save";
import { changesIn, load, problemsIn } from "./expected";
import { STARTS } from "./record";
import { endToday, FIRST_SET, readNotes, readSet, setVersions } from "./sets";
import { endOf, SHORTEST_REASON } from "./today";

/**
 * Real saves of every version since 6, written by the game's code of that version at every stage of a
 * run (`record.ts`). They load, keep what the run was dealt and bought, get for every newer field what
 * their version played with (`expected.ts`), and play their leg to the end it had then. docs/plan.md,
 * "Old saves in the tests", says when to add a set and what to do when the ends move.
 * `further.test.ts` plays some of them on.
 */

const TIMEOUT = { timeout: 120_000 };
/** The saves of a set that one test checks. */
const PART = 16;

/** What the test says to do about a leg that ends otherwise. */
const ENDS_ONLY =
  "Only the ends differ. If the change means to play a saved leg differently, see `pnpm saves:ends`";
const NOT_THE_ENDS =
  "A save lost something, or a migration made something else of it than its version played with (`expected.ts`). This is no matter for `pnpm saves:ends`";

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
      expect(
        end.why.length,
        `the reason for ${name} says too little. To replace it: pnpm saves:ends "<why>" "${name}"`,
      ).toBeGreaterThanOrEqual(SHORTEST_REASON);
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

  it.each(setVersions())("of version %i are from the short moments of a leg too", (version) => {
    const plays = readSet(version).flatMap(({ text }) => JSON.parse(text).data.leg?.play ?? []);
    expect(plays.some((play) => play.guardMs > 0)).toBe(true);
    expect(plays.some((play) => play.darts.some((d: { timedOut: boolean }) => d.timedOut))).toBe(
      true,
    );
    // Nobody could be on 1 before there was a twist that lets any bed finish the leg.
    if (version < 9) return;
    const inLeg = readSet(version).filter(({ text }) => JSON.parse(text).data.leg !== null);
    expect(inLeg.some(({ text }) => currentLeg(load(text).state.match).scores[0] === 1)).toBe(true);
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

  it.each(setVersions().filter((v) => v >= 12))(
    "of version %i are of every starting style, in a leg and in the shop",
    (version) => {
      const saves = readSet(version).map(({ text }) => JSON.parse(text).data);
      const stylesOf = (which: typeof saves): Set<string> => new Set(which.map((d) => d.run.style));
      const styles = expect.arrayContaining(["house-darts", "old-pair", "handful", "all-weathers"]);
      expect([...stylesOf(saves.filter((d) => d.leg !== null))]).toEqual(styles);
      expect([...stylesOf(saves.filter((d) => d.run.shop !== null))]).toEqual(styles);
    },
  );

  it.each(setVersions().filter((v) => v >= 13))(
    "of version %i are of every night, with and without hints, and of legs played again",
    (version) => {
      const saves = readSet(version).map(({ text }) => JSON.parse(text).data);
      for (const inLeg of [true, false]) {
        const there = saves.filter(({ leg }) => (leg !== null) === inLeg);
        const nights = new Set(there.map(({ run }) => `${run.terms.tier} ${run.terms.hints}`));
        expect([...nights].sort()).toEqual(
          ["saturday", "thursday", "tuesday"].flatMap((tier) => [`${tier} false`, `${tier} true`]),
        );
        // How often the leg to play was lost before. Only Tuesday Night has a second spare leg.
        const goes = there
          .filter(({ run }) => run.status === "playing")
          .map(({ run }) => run.results.filter((r: { leg: number }) => r.leg === run.leg).length);
        expect([...new Set(goes)].sort()).toEqual([0, 1, 2]);
      }
      const over = saves.filter(({ run }) => run.terms.spares > 0 && run.status !== "playing");
      const spent = over.filter(({ run }) => run.results.some((r: { won: boolean }) => !r.won));
      const ends = new Set(spent.map(({ run }) => run.status));
      expect([...ends].sort(), "a run lost after its spare legs, and one won with one").toEqual([
        "lost",
        "won",
      ]);
    },
  );

  it("of version 14 are of a rival who is wise to the player and of one who is braced", () => {
    const states = readSet(14).map(({ text }) => JSON.parse(text).data.leg?.play.effects ?? {});
    expect(states.some((s) => s.copycat?.last === -1)).toBe(true);
    expect(states.some((s) => s["same-old-double"]?.on === "braced")).toBe(true);
  });

  it("of the next version will be of every night, with and without hints", () => {
    const nights = new Set(STARTS.map(({ tier, hints = true }) => tier && `${tier} ${hints}`));
    const all = TIERS.flatMap(({ id }) => [`${id} false`, `${id} true`]);
    expect([...nights].filter(Boolean).sort(), "give each a start in `STARTS`").toEqual(all.sort());
  });

  it("of the next version will be of every starting style", () => {
    const styles = new Set(STARTS.map((start) => start.style ?? FIRST_STYLE));
    expect([...styles].sort(), "give each style a start in `STARTS` (`record.ts`)").toEqual(
      STYLES.map((s) => s.id).sort(),
    );
  });
});
