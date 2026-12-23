import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { decodeRunSave, encodeRunSave, SAVE_VERSION } from "../../core/run/save";
import { type RunSession, resumeRunSession } from "../../core/run/session";
import { createHand } from "./hand";
import { endOf, type OldSave } from "./record";
import { FIRST_SET, readEnds, readSet, setVersions } from "./sets";
import { nothingSeen, playLeg, playTwins } from "./twins";

/**
 * Real saves of every version since 6, written by the game's code of that version at every stage of a
 * run (`record.ts`): they load, keep what the run was dealt and bought, and play their leg to the end
 * it had then. docs/plan.md, "Old saves in the tests", says when to add a set and what to do when
 * the ends move.
 */

const LADDER = PLACEHOLDER_LADDER;
const TIMEOUT = { timeout: 120_000 };
const load = (text: string): RunSession =>
  resumeRunSession(decodeRunSave(text, LADDER), { ladder: LADDER });

type Data = Record<string, unknown>;

/**
 * What an old file held, under today's names. A new version that renames or reshapes a field gets its
 * line here, written by hand and not with the migration, which is what this checks.
 */
function inTodaysWords(version: number, { run, leg }: { run: Data; leg: unknown }): Data {
  const now = { ...run };
  // The key of the tables that dealt the leg is only kept while they are today's (`run/deal.ts`).
  delete now.deal;
  if (version < 7 && run.choice !== null) {
    // An opponent was their name and their strength, and is an ID beside it.
    const card = (value: unknown): Data => {
      const { opponent, ...rest } = value as { opponent: { name: string; profile: Data } };
      const id = opponent.name.toLowerCase().replaceAll(" ", "-");
      return { ...rest, opponent: id, ...opponent.profile };
    };
    const { riskier, safer, picked } = run.choice as Data;
    now.choice = { riskier: card(riskier), safer: card(safer), picked };
  }
  // A run between two legs may start the next one as it loads.
  return leg === null ? { run: now } : { run: now, leg };
}

/** Every field of `old` that isn't the same in `now`. Fields that came later don't count. */
function lost(old: unknown, now: unknown, path = ""): string[] {
  if (typeof old === "object" && old !== null && typeof now === "object" && now !== null) {
    if (Array.isArray(old) && old.length !== (now as unknown[]).length) return [`${path}.length`];
    return Object.entries(old).flatMap(([key, value]) =>
      lost(value, (now as Data)[key], path === "" ? key : `${path}.${key}`),
    );
  }
  return Object.is(old, now)
    ? []
    : [`${path} was ${JSON.stringify(old)} and is ${JSON.stringify(now)}`];
}

/** What is wrong with the save, with its name. */
function problemsOf(save: OldSave, version: number, end: string | undefined): string[] {
  const said = (what: string): string => `${save.name}: ${what}`;
  try {
    const session = load(save.text);
    const kept = lost(inTodaysWords(version, JSON.parse(save.text).data), session.save());
    if (kept.length > 0) return kept.slice(0, 5).map(said);
    const again = encodeRunSave(session.save());
    if (encodeRunSave(load(again).save()) !== again)
      return [said("changes when it is saved again")];
    const now = endOf(save);
    return now === end ? [] : [said(`ends ${now}, not ${end}`)];
  } catch (error) {
    return [said(error instanceof Error ? error.message : String(error))];
  }
}

describe("saves of older versions", () => {
  it("has a set for every version", () => {
    const versions = Array.from({ length: SAVE_VERSION - FIRST_SET + 1 }, (_, i) => i + FIRST_SET);
    expect(
      setVersions(),
      "a new save version needs its set of saves: run `pnpm saves:add` and commit what it writes",
    ).toEqual(versions);
  });

  it.each(setVersions())(
    "of version %i load, keep what they had and end as they did",
    TIMEOUT,
    (v) => {
      const saves = readSet(v);
      const ends = readEnds(v);
      expect(Object.keys(ends).sort()).toEqual(saves.map((s) => s.name).sort());
      const problems = saves.flatMap((save) => problemsOf(save, v, ends[save.name]));
      expect(
        problems,
        "if only the ends differ, and the change means to play a saved leg differently, run `pnpm saves:ends`",
      ).toEqual([]);
    },
  );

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

  it.each(Array.from({ length: SAVE_VERSION }, (_, i) => i + 1))(
    "of version %i go on being saved and loaded to the end of their leg",
    TIMEOUT,
    (version) => {
      const file = new URL(`../../core/run/fixtures/run-v${version}.save`, import.meta.url);
      const session = load(readFileSync(file, "utf8"));
      const seed = `fixture-v${version}`;
      const seen = nothingSeen();
      if (session.between) {
        if (session.run.shop !== null) session.leaveShop();
        if (session.run.choice !== null) session.choose("riskier");
        session.nextLeg();
      }
      playLeg(playTwins(session, seed, seen), createHand(seed, "plain"), seen);
      expect(seen.saves).toBeGreaterThan(1);
    },
  );
});
