import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { GAME_CONTENT } from "../../src/core/content/game";
import { PLACEHOLDER_LADDER } from "../../src/core/content/ladder";
import { FIRST_STYLE, STYLES } from "../../src/core/content/styles";
import { legLost, legWon, runWith } from "../../src/core/meta/fixtures";
import { countRun, NEW_PROFILE, type Profile } from "../../src/core/meta/profile";
import { decodeProfile, encodeProfile } from "../../src/core/meta/profile-save";
import { autoplayInput } from "../../src/core/run/autoplay";
import { loseLeg } from "../../src/core/run/losing";
import type { RunState } from "../../src/core/run/run";
import { encodeRunSave } from "../../src/core/run/save";
import { resumeRunSession, startRunSession } from "../../src/core/run/session";
import {
  type Finished,
  finishedIn,
  goesOnFrom,
  holdsMore,
  joinPairs,
  MAX_FINISHED,
  type Pair,
  readPair,
} from "./pair";

const run = (number: number, seed: string, legs: number, isLost = false): RunState => ({
  ...runWith(
    [...Array.from({ length: legs }, () => legWon()), ...(isLost ? [legLost()] : [])],
    {},
    seed,
  ),
  number,
  ...(isLost ? { status: "lost" as const, leg: legs } : {}),
});
const count = (profile: Profile, ...runs: RunState[]): Profile =>
  runs.reduce((p, r) => countRun(p, r, GAME_CONTENT), profile);
/** What a PC has after all of `runs`, the last of them in its file. */
const pairOf = (...runs: RunState[]): Pair => {
  const last = runs.at(-1);
  return readPair({
    run: last === undefined ? null : encodeRunSave({ run: last, leg: null }),
    profile: encodeProfile(count(NEW_PROFILE, ...runs)),
  });
};
/** Joins them both ways round, which gives the same, and says which run stays. */
function join(a: Pair, b: Pair, known: Finished = []) {
  const finished = finishedIn([known], [a, b]);
  const [one, other] = [joinPairs(a, b, finished), joinPairs(b, a, finished)];
  expect(one.pair.texts).toEqual(other.pair.texts);
  expect(one.replaced?.texts).toEqual(other.replaced?.texts);
  return { ...one, stays: one.pair.save?.run };
}

it("reads a profile with everything counted that its run holds", () => {
  const texts = {
    run: encodeRunSave({ run: run(1, "a", 2), leg: null }),
    profile: encodeProfile(count(NEW_PROFILE, run(1, "a", 1))),
  };
  expect(readPair(texts).profile.totals.legsWon).toBe(2);
  expect(readPair({ ...texts, profile: null }).profile.totals.legsWon).toBe(2);
});

it("doesn't take unlocks met before the game had them for the saved run's, joined or not", () => {
  // Version 1's last run is still in play. That player did enough for all three styles before.
  const old = readPair({
    run: encodeRunSave({ run: run(8, "fixture-profile-8", 4), leg: null }),
    profile: readFileSync("src/core/meta/fixtures/profile-v1.save", "utf8"),
  });
  const bulls = runWith([legWon({}, { bulls: 30 })], { number: 1 }, "b");
  const other = readPair({ run: encodeRunSave({ run: bulls, leg: null }), profile: null });
  const { pair, stays } = join(old, other);
  expect(stays).toMatchObject({ number: 8, status: "playing" });
  const written = decodeProfile(pair.texts.profile ?? "").unlocks;
  // The other PC's own unlock is in what the join wrote.
  expect(written).toContainEqual({ id: "cannonballs", run: 1 });
  for (const { id } of STYLES.filter((s) => s.id !== FIRST_STYLE)) {
    expect(written).toContainEqual({ id, run: 0 });
    expect(old.profile.unlocks).toContainEqual({ id, run: 0 });
  }
});

it("goes on with the run that came further, and never with one that is over elsewhere", () => {
  expect(join(pairOf(run(1, "a", 1)), pairOf(run(1, "a", 3))).stays?.results).toHaveLength(3);
  const over = pairOf(run(1, "a", 1, true));
  expect(join(over, pairOf(run(1, "a", 3))).stays?.status).toBe("lost");
  // Another PC than these two saw its end.
  const [dead, less] = [pairOf(run(1, "a", 4)), pairOf(run(1, "b", 1))];
  expect(join(dead, less).stays?.seed).toBe("a");
  expect(join(dead, less, ["1 a"]).stays?.seed).toBe("b");
});

it("goes on with the PC that has seen the other's run, though it has thrown less", () => {
  const long = pairOf(run(1, "x", 5, true), run(2, "a", 1));
  const seen = pairOf(run(2, "a", 1), run(3, "b", 0));
  expect(long.profile.totals.darts).toBeGreaterThan(seen.profile.totals.darts);
  expect(join(long, seen).stays?.seed).toBe("b");
});

it("goes on with the one that counted more when neither knows the other's run", () => {
  const [more, less] = [pairOf(run(1, "a", 3)), pairOf(run(1, "b", 2))];
  expect(join(more, less)).toMatchObject({ stays: { seed: "a" }, replaced: less });
  // With as much on both sides it is still the same one everywhere.
  join(pairOf(run(1, "a", 2)), pairOf(run(1, "b", 2)));
});

it("prefers any run to none", () => {
  const none = pairOf(run(1, "x", 5));
  const without = readPair({ ...none.texts, run: null });
  expect(join(without, pairOf(run(2, "a", 1))).stays?.seed).toBe("a");
});

it("keeps the replaced pair only when something of it would be lost", () => {
  const [old, on] = [pairOf(run(1, "a", 1)), pairOf(run(1, "a", 2))];
  expect(holdsMore(old, on, [])).toBe(false);
  expect(holdsMore(on, old, [])).toBe(true);
  expect(join(old, on).replaced).toBeNull();
  // Lower totals, but a run of its own.
  expect(join(pairOf(run(1, "b", 1)), on).replaced?.save?.run.seed).toBe("b");
});

it("keeps a run in play that came further than where it is over", () => {
  const over = pairOf(run(1, "a", 2, true));
  const further = pairOf(run(1, "a", 5));
  expect(join(over, further)).toMatchObject({ stays: { status: "lost" }, replaced: further });
  // The other PC has gone on to another run since.
  const later = pairOf(run(1, "a", 2, true), run(2, "b", 5));
  expect(join(later, further)).toMatchObject({ stays: { seed: "b" }, replaced: further });
  // Up to the leg it ended in, the PC where it is over has all of it.
  expect(join(later, pairOf(run(1, "a", 3))).replaced).toBeNull();
});

/** Run `number` on Tuesday Night, which has two spare legs, with its legs as they went: "WLW". */
const tuesday = (legs: string, number = 1, seed = "a"): RunState => ({
  ...runWith(
    [...legs].map((l) => (l === "W" ? legWon() : legLost({ gold: 0, basePay: 0 }))),
    { tier: "tuesday" },
    seed,
  ),
  number,
});
const legsOf = (state: RunState | undefined): string =>
  (state?.results ?? []).map((r) => (r.won ? "W" : "L")).join("");

it.each([
  ["WW", "WL"],
  ["WW", "WLL"],
  ["WWW", "WLL"],
  ["WWW", "WLLW"],
])("goes on with %s, not with %s: the legs won say how far a run came", (further, lost) => {
  const [stays, other] = [pairOf(tuesday(further)), pairOf(tuesday(lost))];
  expect(legsOf(join(stays, other).stays)).toBe(further);
  // With as many legs won, the losses say it.
  expect(legsOf(join(pairOf(tuesday("WL")), pairOf(tuesday("W"))).stays)).toBe("WL");
  expect(goesOnFrom(other, stays)).toBe(false);
});

it("goes on with the copy that won its first leg, not with one three darts into playing it again", () => {
  const session = startRunSession(
    "a",
    { ladder: PLACEHOLDER_LADDER },
    { tier: "tuesday", number: 1 },
  );
  loseLeg(session);
  session.nextLeg();
  let thrown = 0;
  for (let i = 0; i < 20_000 && thrown < 3; i++) {
    const { events } = session.step(autoplayInput(session), 1000 / 60);
    thrown += events.filter((e) => e.type === "released" && e.player === 0).length;
  }
  expect(thrown).toBe(3);
  const save = session.save();
  const replay = readPair({
    run: encodeRunSave(save),
    profile: encodeProfile(count(NEW_PROFILE, save.run)),
  });
  expect(legsOf(join(replay, pairOf(tuesday("W"))).stays)).toBe("W");
});

/** Run 1 on Tuesday Night after `legs`, `actions` into its next leg, on a PC with `more` darts in its past. */
function inLeg(legs: string, actions: number, more = 0): Pair {
  const session = resumeRunSession(
    { run: tuesday(legs), leg: null },
    { ladder: PLACEHOLDER_LADDER },
  );
  const thrown = () => session.save().leg?.play.actions.length ?? 0;
  for (let i = 0; i < 40_000 && thrown() < actions; i++) {
    session.step(autoplayInput(session), 1000 / 60);
  }
  expect(thrown()).toBe(actions);
  const save = session.save();
  const { totals, ...profile } = count(NEW_PROFILE, save.run);
  return readPair({
    run: encodeRunSave(save),
    profile: encodeProfile({ ...profile, totals: { ...totals, darts: totals.darts + more } }),
  });
}

it("goes on with a lost leg rather than with the same leg before it was over, so no spare comes back", () => {
  const [lost, before] = [pairOf(tuesday("WL")), inLeg("W", 30, 500)];
  expect(before.profile.totals.darts).toBeGreaterThan(lost.profile.totals.darts);
  expect(legsOf(join(lost, before).stays)).toBe("WL");
});

it("knows which of two copies in the same leg came further in it", () => {
  const [further, less] = [inLeg("W", 30), inLeg("W", 0)];
  expect(holdsMore(further, less)).toBe(true);
  expect(holdsMore(less, further)).toBe(false);
});

it("keeps a run in play that came further in legs than where it is over, however often it lost", () => {
  const [over, further] = [pairOf(tuesday("WLLL")), pairOf(tuesday("WWW"))];
  expect(over.save?.run.status).toBe("lost");
  // The profile there may have counted it all: the run itself is still lost with it.
  const all = encodeProfile(count(over.profile, tuesday("WWW"), tuesday("WLLL")));
  const stays = readPair({ ...over.texts, profile: all });
  expect(holdsMore(further, stays)).toBe(true);
  expect(holdsMore(further, over)).toBe(true);
  // Up to the leg it ended in, it has nothing more.
  expect(holdsMore(pairOf(tuesday("W")), over)).toBe(false);
});

it("knows a run that came one leg further than its count, which was lost on an earlier leg", () => {
  // Four legs were counted, and then an older copy of the run was lost on its second.
  const counted = count(NEW_PROFILE, tuesday("WWWW"), tuesday("WLLL"), run(2, "b", 9));
  expect(counted.counted.runs[0]).toMatchObject({ legs: 4, over: "lost", lostOn: 1 });
  const stays = readPair({
    run: encodeRunSave({ run: run(2, "b", 9), leg: null }),
    profile: encodeProfile(counted),
  });
  expect(holdsMore(pairOf(tuesday("WWWWW")), stays)).toBe(true);
  expect(holdsMore(pairOf(tuesday("WWWW")), stays)).toBe(false);
  // Lost on the fifth itself, that leg was counted.
  const later = pairOf(tuesday("WWWWLLL"), run(2, "b", 9));
  expect(holdsMore(pairOf(tuesday("WWWWW")), later)).toBe(false);
});

it("knows a leg that was lost once more than was counted", () => {
  const stays = pairOf(tuesday("WL"), tuesday("LLWWW", 2, "b"));
  expect(holdsMore(pairOf(tuesday("WLL")), stays)).toBe(true);
  expect(holdsMore(pairOf(tuesday("WL")), stays)).toBe(false);
});

it("knows a lost leg that is played again from one that was won", () => {
  const [once, twice, won] = ["WL", "WLL", "WLW"].map((legs) => pairOf(tuesday(legs))) as [
    Pair,
    Pair,
    Pair,
  ];
  // Two PCs that went on to another run each know as much of this one as they counted.
  const later = (pair: Pair): Pair => {
    const { run: last } = pair.save as NonNullable<Pair["save"]>;
    return pairOf(last, run(2, "b", 5));
  };
  expect(holdsMore(twice, later(once))).toBe(true);
  expect(holdsMore(won, later(once))).toBe(true);
  expect(holdsMore(once, later(twice))).toBe(false);
  expect(holdsMore(once, later(won))).toBe(false);
  expect(goesOnFrom(later(once), once)).toBe(true);
  expect(goesOnFrom(later(once), pairOf(tuesday("W")))).toBe(true);
  expect(goesOnFrom(later(once), twice)).toBe(false);
});

it("doesn't bring a finished run back in the place of none", () => {
  const ended = pairOf(run(1, "a", 2), run(1, "a", 2, true));
  const without = readPair({ run: null, profile: encodeProfile(ended.profile) });
  expect(join(without, pairOf(run(1, "a", 2)))).toMatchObject({ pair: without, replaced: null });
});

it("knows a pair that was played on", () => {
  const old = pairOf(run(1, "a", 1));
  expect(goesOnFrom(pairOf(run(1, "a", 2)), old)).toBe(true);
  expect(goesOnFrom(pairOf(run(1, "a", 1, true), run(2, "b", 0)), old)).toBe(true);
  expect(goesOnFrom(old, pairOf(run(1, "a", 2)))).toBe(false);
  expect(goesOnFrom(readPair({ ...old.texts, run: null }), old)).toBe(false);
});

it("remembers the last finished runs", () => {
  const many = Array.from({ length: MAX_FINISHED }, (_, i) => `${i} old`);
  const finished = finishedIn([many], [pairOf(run(7, "a", 1, true), run(8, "b", 1))]);
  expect(finished).toHaveLength(MAX_FINISHED);
  expect(finished.at(-1)).toBe("7 a");
});
