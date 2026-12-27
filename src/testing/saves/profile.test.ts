import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../../core/content/game";
import { STYLES } from "../../core/content/styles";
import { TIERS } from "../../core/content/tiers";
import {
  COUNTED_RUNS,
  type Counted,
  type CountedRun,
  NEW_PROFILE,
  type Profile,
} from "../../core/meta/profile";
import { decodeProfile, encodeProfile, PROFILE_FORMAT } from "../../core/meta/profile-save";
import { track } from "../../core/meta/track";
import { withMetUnlocks } from "../../core/meta/unlocks";
import { createRng } from "../../core/rng";
import { dailyRun } from "../../core/run/daily";
import { decodeDailySave, encodeDailySave } from "../../core/run/daily-save";
import type { NewRun, RunState } from "../../core/run/run";
import { decodeRunSave, encodeRunSave } from "../../core/run/save";
import { type RunSession, resumeRunSession, startRunSession } from "../../core/run/session";
import type { LegRecord } from "../../core/run/tally";
import { createHand, type Hand } from "./hand";
import { EASY_LADDER } from "./legs";
import { sealed } from "./sets";
import { STEP_MS } from "./twins";

/**
 * The profile counts what runs hold, and runs come to it from files: a run that is loaded again, its
 * backup, or a run that comes back after a later one. However often and in whatever order it sees the
 * saves of the same runs, it ends with the same totals. That goes for a run that was left and comes
 * back too. A leg that was lost and is played again counts as it went the last time when the player went
 * back to an older save, and every time it was played when a spare leg covered the loss.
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

/** `session` as its file has it. A daily run's is a file of its own. */
function again(session: RunSession): RunSession {
  const save = session.save();
  const read =
    save.run.daily === undefined
      ? decodeRunSave(encodeRunSave(save), EASY_LADDER)
      : decodeDailySave(encodeDailySave(save), EASY_LADDER);
  return resumeRunSession(read, OPTIONS);
}

function sightOf(session: RunSession, left = false): Sight {
  const loaded = again(session);
  return { run: loaded.run, inPlay: loaded.record(), left };
}

/** The starting style of run `number`: the first four have one each, and it starts over after that. */
const styleOfRun = (number: number): string => STYLES[(number - 1) % STYLES.length]?.id ?? "";

/** The night of run `number` and its hints, in turn too, from Tuesday Night on. */
const nightOfRun = (number: number): NewRun => ({
  tier: TIERS[(number - 1) % TIERS.length]?.id ?? "",
  hints: number % 2 === 1,
});

/** How often the leg `run` is on was lost before. */
const lossesHere = (run: RunState): number =>
  run.results.filter((r) => r.leg === run.leg && !r.won).length;

/** Where the player leaves a run: in a leg, at its `go` from 0, after so many darts of both in it. */
interface Leave {
  readonly leg: number;
  readonly go?: number;
  readonly darts: number;
}

/**
 * The saves of a run on `seed`, as they are read back, up to its end, or to `leave`. The run is on the
 * `night` of its number, or on what a run without one has.
 */
function savesOf(
  seed: string,
  number: number,
  leave?: Leave,
  night: NewRun = nightOfRun(number),
): Sight[] {
  const session = startRunSession(seed, OPTIONS, { number, style: styleOfRun(number), ...night });
  const sights: Sight[] = [];
  const see = (left = false): void => {
    sights.push(sightOf(session, left));
  };
  see();
  for (;;) {
    const go = lossesHere(session.run);
    const hand = createHand(`${seed}/${session.leg}${go === 0 ? "" : `/${go}`}`, "plain");
    for (let darts = 0; !session.between; ) {
      if (!session.step(hand.input(session), STEP_MS).checkpoint) continue;
      hand.next();
      if (++darts % 20 === 0 && !session.between) see();
      if (session.run.leg === leave?.leg && go === (leave.go ?? 0) && darts === leave.darts) {
        see(true);
        return sights;
      }
    }
    see();
    if (session.run.status !== "playing") return sights;
    toNextLeg(session);
  }
}

/** To the next leg, or to the same one again after it was lost with a spare left. */
function toNextLeg(session: RunSession): void {
  if (session.run.shop !== null) session.leaveShop();
  if (session.run.choice?.picked === null) session.choose("riskier");
  session.nextLeg();
}

/**
 * A run that is lost, and then goes on from the start of its last leg and wins that. On a night with spare
 * legs the last of them went on the same leg.
 */
function lostAndWon(
  number: number,
  night: NewRun = {},
): { before: Sight[]; lost: Sight; won: Sight } {
  for (let i = 1; i <= 50; i++) {
    const seed = `lost-and-won-${i}`;
    const start = { number, style: styleOfRun(number), ...night };
    let session = startRunSession(seed, OPTIONS, start);
    const before: Sight[] = [];
    let legStart = again(session);
    const play = (hand: Hand): void => {
      while (!session.between) {
        if (session.step(hand.input(session), STEP_MS).checkpoint) hand.next();
      }
    };
    play(createHand(`${seed}/0`, "plain"));
    while (session.run.status === "playing") {
      before.push(sightOf(session));
      toNextLeg(session);
      legStart = again(session);
      const go = lossesHere(session.run);
      play(createHand(`${seed}/${session.leg}${go === 0 ? "" : `/${go}`}`, "plain"));
    }
    if (session.run.status === "won" || before.length === 0) continue;
    if (session.run.terms.spares > 0 && lossesHere(session.run) < 2) continue;
    const lost = sightOf(session);
    for (let tries = 1; tries <= 20; tries++) {
      session = again(legStart);
      play(createHand(`${seed}/again/${tries}`, "plain"));
      if (session.run.status !== "lost") return { before, lost, won: sightOf(session) };
    }
  }
  throw new Error("no run is lost and then won");
}

/** `from` after it saw `sights` in turn, written to its file and read back each time. */
function counted(sights: readonly Sight[], from = NEW_PROFILE): Profile {
  return sights.reduce<Profile>((profile, { run, inPlay, left }) => {
    const next = track(profile, run, inPlay, GAME_CONTENT, left).profile;
    return decodeProfile(encodeProfile(next));
  }, from);
}

/** What must be the same in any order: all of it but the order and the run things were earned in. */
function sums({ unlocks, achievements, daily, ...profile }: Profile): unknown {
  const ids = (earned: Profile["unlocks"]): string[] => earned.map((e) => e.id).sort();
  const days = [...daily.days].sort((a, b) => (a.day < b.day ? -1 : 1));
  return {
    ...profile,
    ...{ unlocks: ids(unlocks), achievements: ids(achievements), daily: { ...daily, days } },
  };
}

describe("a profile that sees the same runs", () => {
  /** Whether the run of `sights` loses a leg, plays it again on a spare one and wins it. */
  const winsALostLeg = (sights: readonly Sight[]): boolean => {
    const legs = sights.at(-1)?.run.results ?? [];
    return legs.some((r, i) => !r.won && legs[i + 1]?.won === true);
  };
  /** A run that does. Which seeds have one changes with who stands at the legs, so it is looked for. */
  const lostLegWon = (number: number): Sight[] => {
    for (let i = 4; i < 40; i++) {
      const sights = savesOf(`counted-${i}`, number);
      if (winsALostLeg(sights)) return sights;
    }
    throw new Error("no run loses a leg and wins it on a spare one");
  };
  let runs: readonly (readonly Sight[])[] = [];
  let once: Profile = NEW_PROFILE;
  beforeAll(() => {
    runs = [
      savesOf("counted-1", 1),
      savesOf("counted-2", 2, { leg: 1, darts: 30 }),
      savesOf("counted-3", 3),
      lostLegWon(4),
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
    // Each run with the style it was started with, and the last one's is offered next.
    const ended = last.flatMap((s) =>
      s === undefined || s.run.status === "playing" ? [] : [s.run],
    );
    expect(once.styles).toEqual(
      Object.fromEntries(
        ended.map(({ style, status }) => [
          style,
          { won: status === "won" ? 1 : 0, lost: status === "lost" ? 1 : 0 },
        ]),
      ),
    );
    expect(ended.length).toBe(3);
    expect(once.style).toBe(styleOfRun(runs.length));
    // The same for the nights. Two runs can share one.
    const won = Object.values(once.tiers).reduce((sum, tally) => sum + tally.won, 0);
    expect(won).toBe(once.totals.runsWon);
    for (const { id } of TIERS) {
      const of = ended.filter((run) => run.terms.tier === id);
      const wins = of.filter((run) => run.status === "won").length;
      expect(once.tiers[id], id).toEqual(
        of.length === 0 ? undefined : { won: wins, lost: of.length - wins },
      );
    }
    expect(once).toMatchObject(nightOfRun(runs.length));
    // Legs were lost and played again, and one of those was won then.
    expect(runs.some(winsALostLeg)).toBe(true);
  });

  it("ends the same from the last save of each alone", () => {
    const told = ({ counted: _, unlocks: __, achievements: ___, ...rest }: Profile) => rest;
    expect(told(counted(runs.flatMap((s) => s.slice(-1))))).toEqual(told(once));
  });

  it("ends the same when it sees each save twice, and then its backup", () => {
    const twice = runs.flatMap((sights) =>
      sights.flatMap((save, i) => [save, save, sights[i - 1] ?? save, save]),
    );
    expect(sums(counted(twice))).toEqual(sums(once));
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

describe("a profile that sees daily runs among the others", () => {
  const [FIRST, SECOND] = ["2026-12-23", "2026-12-24"];
  /** The saves of a try at the daily run of `day`. Each number throws its own darts. */
  const triesAt = (day: string, number: number, leave?: Leave): Sight[] => {
    const { seed, start } = dailyRun(day, "5a04554b");
    return savesOf(seed, number, leave, start);
  };
  const runs = [
    triesAt(FIRST, 1),
    savesOf("counted-2", 2, { leg: 1, darts: 30 }),
    triesAt(SECOND, 3, { leg: 0, darts: 20 }),
    triesAt(SECOND, 4),
    savesOf("counted-3", 5),
  ];
  const once = counted(runs.flat());

  it("counts each try once, and keeps the best of each day", () => {
    const results = runs.flatMap((s) => s.at(-1)?.run.results ?? []);
    expect(once.totals).toMatchObject({
      runs: runs.length,
      legsWon: results.filter((r) => r.won).length,
      legsLost: results.filter((r) => !r.won).length,
    });
    const legs = (sights: readonly Sight[] | undefined): number =>
      (sights?.at(-1)?.run.results ?? []).filter((r) => r.won).length;
    expect(once.daily.days).toMatchObject([
      { day: FIRST, tries: 1, best: { legs: legs(runs[0]) } },
      { day: SECOND, tries: 2, best: { legs: legs(runs[3]) } },
    ]);
  });

  it.each([1, 2, 3, 4])("ends the same in any order (shuffle %i)", (n) => {
    const rng = createRng(`daily-shuffle-${n}`);
    const shuffled = [...runs.flat(), ...runs.flat()]
      .map((save) => ({ save, at: rng.next() }))
      .sort((a, b) => a.at - b.at)
      .map(({ save }) => save);
    // The other runs leave their own choices behind, and those come in another order here.
    const { style, tier, hints } = once;
    expect(sums({ ...counted(shuffled), style, tier, hints })).toEqual(sums(once));
  });

  // It counts the same saves again for every place the update can come.
  const updated = { timeout: TIMEOUT };
  it("goes on from version 3, wherever in the run before them the update came", updated, () => {
    const before = savesOf("counted-3", 1);
    const after = [...triesAt(FIRST, 2), ...triesAt(SECOND, 3, { leg: 0, darts: 20 })];
    const straight = sums(counted([...before, ...after]));
    for (let i = 0; i <= before.length; i++) {
      const then = updatedFrom3(counted(before.slice(0, i)));
      expect(then.daily).toEqual(NO_DAILY);
      const rest = [...before.slice(i), ...after];
      expect(sums(counted(rest, then)), `updated after ${i} saves`).toEqual(straight);
      const all = [...before, ...after];
      expect(sums(counted(all, then)), `seen again after ${i}`).toEqual(straight);
    }
  });

  it("keeps all that version 3 had", () => {
    const file = new URL("../../core/meta/fixtures/profile-v3.save", import.meta.url);
    const text = readFileSync(file, "utf8");
    const { version, data } = JSON.parse(text);
    expect(version).toBe(3);
    expect(decodeProfile(text)).toEqual({
      ...data,
      counted: inVersion5(data.counted),
      daily: NO_DAILY,
    });
  });

  it("goes on from version 4, wherever in all of it the update came", updated, () => {
    const sights = [
      ...savesOf("counted-3", 1, { leg: 1, darts: 30 }),
      ...triesAt(FIRST, 2, { leg: 1, darts: 20 }),
      ...triesAt(FIRST, 3, { leg: 0, darts: 20 }),
    ];
    const straight = sums(counted(sights));
    for (let i = 0; i <= sights.length; i++) {
      const then = updatedFrom4(counted(sights.slice(0, i)));
      expect(sums(counted(sights.slice(i), then)), `updated after ${i} saves`).toEqual(straight);
      expect(sums(counted(sights, then)), `seen again after ${i}`).toEqual(straight);
    }
  });

  it("keeps all that version 4 had", () => {
    const file = new URL("../../core/meta/fixtures/profile-v4.save", import.meta.url);
    const text = readFileSync(file, "utf8");
    const { version, data } = JSON.parse(text);
    expect(version).toBe(4);
    expect(data.daily.counted.runs).toHaveLength(3);
    expect(decodeProfile(text)).toEqual({
      ...data,
      counted: inVersion5(data.counted),
      daily: { ...data.daily, counted: inVersion5(data.daily.counted) },
    });
  });
});

/** What a profile from before the daily run gets for it, when it was never reset. Written here by hand, as the migration has its own. */
const NO_DAILY = { since: 0, counted: { floor: 0, runs: [] }, days: [] };

/** What a counted run was until version 4: its seed told it from the others, where its ID does now. */
type WithSeed = Omit<CountedRun, "id"> & { readonly seed: string };
interface SeedsCounted {
  readonly floor: number;
  readonly runs: readonly WithSeed[];
}

function withSeeds({ floor, runs }: Counted): SeedsCounted {
  const seeded = runs.map(({ run, id, ...rest }): WithSeed => {
    // The runs here have the ID that those from before version 5 get: the number and the seed.
    expect(id).toMatch(new RegExp(`^${run} .`));
    return { run, seed: id.slice(`${run} `.length), ...rest };
  });
  return { floor, runs: seeded };
}

/** What version 4 held of `profile`. */
const inVersion4 = ({ counted, daily, ...profile }: Profile) => ({
  ...profile,
  counted: withSeeds(counted),
  daily: { ...daily, counted: withSeeds(daily.counted) },
});

/** What version 5 makes of the runs an older profile counted. Written here by hand, as the migration has its own. */
const inVersion5 = ({ floor, runs }: SeedsCounted): Counted => ({
  floor,
  runs: runs.map(({ seed, ...run }) => ({ ...run, id: `${run.run} ${seed}` })),
});

/** What version 3 held of `profile`, which has seen no daily run. */
function inVersion3(profile: Profile) {
  const { daily, ...rest } = inVersion4(profile);
  expect(daily).toEqual(NO_DAILY);
  return rest;
}

/** `profile` after the game was updated from version 3 to today's, as the game loads it. */
function updatedFrom3(profile: Profile): Profile {
  return withMetUnlocks(decodeProfile(sealed(3, inVersion3(profile), PROFILE_FORMAT)));
}

/** The same from version 4. */
function updatedFrom4(profile: Profile): Profile {
  return withMetUnlocks(decodeProfile(sealed(4, inVersion4(profile), PROFILE_FORMAT)));
}

describe("a run that comes back", () => {
  const whole = savesOf("counted-2", 2);
  const other = savesOf("counted-3", 3);
  const leftAt = (darts: number): Sight[] => savesOf("counted-2", 2, { leg: 1, darts });

  it("after it was left in a leg counts as if it had never been left", () => {
    expect(whole.length).toBeGreaterThan(leftAt(30).length);
    const straight = counted([...other, ...whole]);
    expect(sums(counted([...leftAt(30), ...other, ...whole]))).toEqual(sums(straight));
    expect(sums(counted([...leftAt(12), ...other, ...leftAt(30), ...whole]))).toEqual(
      sums(straight),
    );
  });

  it("and is left in the same leg twice counts the most of it, in either order", () => {
    const [early, late] = [leftAt(12).slice(-1), leftAt(30).slice(-1)];
    const most = counted([...other, ...late]);
    expect(most.totals.darts).toBeGreaterThan(counted([...other, ...early]).totals.darts);
    for (const seen of [
      [early, late],
      [late, early],
      [late, early, late],
      [early, other, late, early, late],
    ]) {
      expect(sums(counted([...other, ...seen.flat()]))).toEqual(sums(most));
    }
    // The rest of the leg counts once, whatever was seen last.
    const straight = sums(counted([...other, ...whole]));
    expect(sums(counted([...other, ...late, ...early, ...whole]))).toEqual(straight);
  });

  it("from a leg it lost, and wins it, counts that leg as won, and once", {
    timeout: TIMEOUT,
  }, () => {
    const { before, lost, won } = lostAndWon(1);
    const [had, after, only] = [
      counted([...before, lost]),
      counted([...before, lost, won]),
      counted([...before, won]),
    ];
    expect(had.totals).toMatchObject({ runs: 1, runsLost: 1, legsLost: 1 });
    expect(after.totals).toMatchObject({
      ...{ runs: 1, runsLost: 0, runsWon: only.totals.runsWon },
      ...{ legsLost: 0, legsWon: before.length + 1, riskyWins: only.totals.riskyWins },
    });
    expect(after.opponents).toEqual(only.opponents);
    expect(after.finishes).toEqual(only.finishes);
    expect(had.styles[styleOfRun(1)]).toEqual({ won: 0, lost: 1 });
    expect(after.styles[styleOfRun(1)]).toEqual({ won: only.totals.runsWon, lost: 0 });
    // Of the leg played twice, the longer try counts.
    const dartsIn = (sight: Sight): number => sight.run.results.at(-1)?.darts ?? 0;
    const earlier = counted(before).totals.darts;
    expect(after.totals.darts).toBe(earlier + Math.max(dartsIn(lost), dartsIn(won)));
    expect(sums(counted([...before, lost, won, won, lost, won]))).toEqual(sums(after));
  });
});

describe("a run with a leg played again on a spare leg that comes back", () => {
  /** A run on Tuesday Night whose leg `leg` is lost once, and then won or lost for good. */
  interface Spared {
    readonly seed: string;
    readonly leg: number;
    readonly whole: readonly Sight[];
  }
  const NIGHT: NewRun = { tier: "tuesday" };
  const other = savesOf("counted-3", 3);
  let spared: Spared;

  const leftAt = (leave: Omit<Leave, "leg">): Sight[] =>
    savesOf(spared.seed, 2, { leg: spared.leg, ...leave }, NIGHT);

  beforeAll(() => {
    for (let i = 1; i <= 60; i++) {
      const seed = `spared-${i}`;
      const whole = savesOf(seed, 2, undefined, NIGHT);
      const legs = whole.at(-1)?.run.results ?? [];
      const at = legs.findIndex((r) => !r.won);
      // Past a leg won first, and lost once before it is won.
      if (at < 1 || legs[at + 1]?.won !== true || legs.length < at + 3) continue;
      spared = { seed, leg: legs[at]?.leg ?? 0, whole };
      return;
    }
    throw new Error("no leg is lost once and then won");
  }, TIMEOUT);

  it("after it was left in either go at the leg counts as if it had never been left", () => {
    const { whole } = spared;
    const straight = sums(counted([...other, ...whole]));
    const [first, again] = [leftAt({ darts: 30 }), leftAt({ go: 1, darts: 30 })];
    expect(first.at(-1)?.left && again.at(-1)?.left).toBe(true);
    for (const seen of [
      [first, other, whole],
      [again, other, whole],
      [first, other, again, whole],
      [again, other, first, again, whole],
      [again, other, first, whole],
      [whole, other, first, again],
    ]) {
      expect(sums(counted(seen.flat()))).toEqual(straight);
    }
  });

  it("and is left in both goes counts the darts of both, in either order", () => {
    const late = leftAt({ go: 1, darts: 30 }).slice(-1);
    const [early, before] = [leftAt({ go: 1, darts: 12 }), leftAt({ darts: 30 })].map((s) =>
      s.slice(-1),
    ) as [Sight[], Sight[]];
    const most = counted([...other, ...late]);
    const { run, inPlay } = late[0] as Sight;
    const darts = [...run.results, ...(inPlay === null ? [] : [inPlay])];
    expect(most.totals.darts - counted(other).totals.darts).toBe(
      darts.reduce((sum, r) => sum + r.darts, 0),
    );
    expect(most.totals.legsLost - counted(other).totals.legsLost).toBe(1);
    for (const seen of [
      [early, late],
      [late, early],
      [before, late],
      [late, before],
      [before, early, late, before, early],
    ]) {
      expect(sums(counted([...other, ...seen.flat()]))).toEqual(sums(most));
    }
  });

  it("from an older save in which that leg isn't lost yet, and wins it, takes the loss back", () => {
    const { leg, whole } = spared;
    const upTo = whole.findIndex(({ run }) => run.leg === leg && lossesHere(run) === 1);
    const [before, lost] = [whole.slice(0, upTo), whole.slice(0, upTo + 1)];
    const start = before.filter(({ inPlay }) => (inPlay?.darts ?? 0) === 0).at(-1) as Sight;
    /** The leg won at the first go, as the player who went back might. */
    const won = wonFrom(start.run);
    const [after, only] = [counted([...lost, won]), counted([...before, won])];
    expect(counted(lost).totals).toMatchObject({ legsLost: 1, runsLost: 0 });
    expect(after.totals).toMatchObject({ legsLost: 0, legsWon: only.totals.legsWon, runsLost: 0 });
    expect(after.opponents).toEqual(only.opponents);
    expect(sums(counted([...lost, won, lost.at(-1) as Sight, won]))).toEqual(sums(after));
  });

  /** `run`, between two legs or at the start of one, after it won the leg it is on. */
  function wonFrom(run: RunState): Sight {
    for (let tries = 1; tries <= 40; tries++) {
      const session = resumeRunSession({ run, leg: null }, OPTIONS);
      if (session.between) toNextLeg(session);
      const hand = createHand(`won-from/${tries}`, "plain");
      while (!session.between) {
        if (session.step(hand.input(session), STEP_MS).checkpoint) hand.next();
      }
      if (session.run.results.at(-1)?.won === true) return sightOf(session);
    }
    throw new Error("the leg is never won");
  }

  it("lost for good with no spare left, and won from its last start, keeps the losses before", {
    timeout: TIMEOUT,
  }, () => {
    const { before, lost, won } = lostAndWon(1, NIGHT);
    const [had, after, only] = [
      counted([...before, lost]),
      counted([...before, lost, won]),
      counted([...before, won]),
    ];
    const { spares } = lost.run.terms;
    expect(had.totals).toMatchObject({ runs: 1, runsLost: 1, legsLost: spares + 1 });
    expect(after.totals).toMatchObject({
      ...{ runs: 1, runsLost: 0, runsWon: only.totals.runsWon },
      ...{ legsLost: spares, legsWon: only.totals.legsWon },
    });
    expect(after.opponents).toEqual(only.opponents);
    expect(had.tiers).toEqual({ tuesday: { won: 0, lost: 1 } });
    expect(after.tiers).toEqual(
      only.totals.runsWon === 1
        ? { tuesday: { won: 1, lost: 0 } }
        : { tuesday: { won: 0, lost: 0 } },
    );
    expect(sums(counted([...before, lost, won, won, lost, won]))).toEqual(sums(after));
  });
});

/** What all runs were played on before version 3. Written here by hand, as the migration has its own. */
const ONLY_NIGHT = "thursday";

/** What versions 1 and 2 kept of a run they counted. */
interface CountedBefore {
  readonly run: number;
  readonly seed: string;
  /** The finished legs, a lost last one among them. */
  readonly legs: number;
  readonly over: "won" | "lost" | null;
  /** The darts of that lost leg, or of the one the run was left in. */
  readonly left: unknown;
  readonly lostTo: string | null;
}

/** What version 2 held of `profile`, whose runs had no night, and so lost one leg at most. */
function inVersion2(before: Profile): Data {
  const { tiers: _, tier: __, hints: ___, ...profile } = inVersion3(before);
  const runs = profile.counted.runs.map(({ lostOn: _, losses, legs, ...run }): CountedBefore => {
    expect(losses.length).toBeLessThanOrEqual(1);
    return { ...run, legs: legs + (run.over === "lost" ? 1 : 0), lostTo: losses[0] ?? null };
  });
  return { ...profile, counted: { ...profile.counted, runs } };
}
type Data = Readonly<Record<string, unknown>>;

/** What today's version makes of the runs a profile of version 1 or 2 counted: its won legs, what can be taken back, and the IDs. */
function countedToday(before: { floor: number; runs: readonly CountedBefore[] }): unknown {
  return inVersion5({
    floor: before.floor,
    runs: before.runs.map(({ legs, lostTo, ...run }) => {
      const lost = run.over === "lost";
      return {
        ...run,
        legs: lost ? legs - 1 : legs,
        lostOn: lost ? legs - 1 : null,
        losses: lost ? [lostTo] : [],
      } as WithSeed;
    }),
  });
}

describe("a profile of version 2, from before there were nights and spare legs", () => {
  /** `profile` after the game was updated from version 2 to today's, as the game loads it. */
  const updated = (profile: Profile): Profile =>
    withMetUnlocks(decodeProfile(sealed(2, inVersion2(profile), PROFILE_FORMAT)));

  it("keeps all it had, with its runs counted for the only night", () => {
    const file = new URL("../../core/meta/fixtures/profile-v2.save", import.meta.url);
    const text = readFileSync(file, "utf8");
    const { version, data } = JSON.parse(text);
    expect(version).toBe(2);
    expect(data.totals).toMatchObject({ runsWon: 0, runsLost: 4 });
    expect(decodeProfile(text)).toEqual({
      ...data,
      ...{ tiers: { [ONLY_NIGHT]: { won: 0, lost: 4 } }, tier: ONLY_NIGHT, hints: true },
      counted: countedToday(data.counted),
      daily: {
        since: data.counted.floor,
        counted: { floor: data.counted.floor, runs: [] },
        days: [],
      },
    });
  });

  it("counts on to the same totals, wherever in a run the update came", {
    timeout: TIMEOUT,
  }, () => {
    const sights = [
      ...savesOf("counted-1", 1, undefined, {}),
      ...savesOf("counted-2", 2, { leg: 1, darts: 30 }, {}),
      ...savesOf("counted-3", 3, undefined, {}),
    ];
    const straight = sums(counted(sights));
    for (let i = 0; i <= sights.length; i++) {
      const then = updated(counted(sights.slice(0, i)));
      expect(sums(counted(sights.slice(i), then)), `updated after ${i} saves`).toEqual(straight);
      // A save that comes again after the update counts no second time.
      expect(sums(counted(sights, then)), `seen again after ${i}`).toEqual(straight);
    }
  });

  it("counts a run with spare legs after the update as a new player's profile does", () => {
    const old = savesOf("counted-1", 1, undefined, {});
    const next = savesOf("counted-4", 4);
    expect(sums(counted(next, updated(counted(old))))).toEqual(sums(counted([...old, ...next])));
  });

  it("takes a lost run back that is won after the update", { timeout: TIMEOUT }, () => {
    const { before, lost, won } = lostAndWon(2);
    const then = updated(counted([...before, lost]));
    expect(then.tiers).toEqual({ [ONLY_NIGHT]: { won: 0, lost: 1 } });
    expect(sums(counted([won], then))).toEqual(sums(counted([...before, lost, won])));
  });
});

describe("a profile of version 1, from before there were starting styles", () => {
  /** What all runs were played with then. Written here by hand, as the migration has its own. */
  const ONLY_STYLE = "house-darts";

  /** The profile's file as version 1 wrote it, which knew no styles and had none to unlock. */
  function asVersion1(profile: Profile): string {
    const { styles: _, style: __, ...rest } = inVersion2(profile);
    const known = profile.unlocks.filter(({ id }) => !STYLES.some((s) => s.id === id));
    return sealed(1, { ...rest, unlocks: known }, PROFILE_FORMAT);
  }

  /** `profile` after the game was updated from version 1 to today's, as the game loads it. */
  const updated = (profile: Profile): Profile => withMetUnlocks(decodeProfile(asVersion1(profile)));

  it("keeps all it had, with its runs counted for the only style", () => {
    const file = new URL("../../core/meta/fixtures/profile-v1.save", import.meta.url);
    const text = readFileSync(file, "utf8");
    const { version, data } = JSON.parse(text);
    expect(version).toBe(1);
    expect(data.totals).toMatchObject({ runsWon: 3, runsLost: 1 });
    expect(decodeProfile(text)).toEqual({
      ...data,
      styles: { [ONLY_STYLE]: { won: 3, lost: 1 } },
      style: ONLY_STYLE,
      ...{ tiers: { [ONLY_NIGHT]: { won: 3, lost: 1 } }, tier: ONLY_NIGHT, hints: true },
      counted: countedToday(data.counted),
      daily: {
        since: data.counted.floor,
        counted: { floor: data.counted.floor, runs: [] },
        days: [],
      },
    });
  });

  it("counts on to the same totals, wherever in a run the update came", {
    timeout: TIMEOUT,
  }, () => {
    // Both of these have the first style, which is the one there was.
    const sights = [
      ...savesOf("counted-1", 1, undefined, {}),
      ...savesOf("counted-5", 5, undefined, {}),
    ];
    expect(new Set(sights.map((s) => s.run.style))).toEqual(new Set([ONLY_STYLE]));
    const straight = counted(sights);
    for (let i = 0; i <= sights.length; i++) {
      const then = updated(counted(sights.slice(0, i)));
      expect(sums(counted(sights.slice(i), then)), `updated after ${i} saves`).toEqual(
        sums(straight),
      );
      // A save that comes again after the update counts no second time.
      expect(sums(counted(sights, then)), `seen again after ${i}`).toEqual(sums(straight));
    }
  });

  it("takes a lost run back that is won after the update", { timeout: TIMEOUT }, () => {
    const { before, lost, won } = lostAndWon(1);
    const then = updated(counted([...before, lost]));
    expect(then.styles).toEqual({ [ONLY_STYLE]: { won: 0, lost: 1 } });
    expect(sums(counted([won], then))).toEqual(sums(counted([...before, lost, won])));
  });
});
