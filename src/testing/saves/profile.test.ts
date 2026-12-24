import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../../core/content/game";
import { STYLES } from "../../core/content/styles";
import { COUNTED_RUNS, NEW_PROFILE, type Profile } from "../../core/meta/profile";
import { decodeProfile, encodeProfile, PROFILE_FORMAT } from "../../core/meta/profile-save";
import { track } from "../../core/meta/track";
import { withMetUnlocks } from "../../core/meta/unlocks";
import { createRng } from "../../core/rng";
import type { RunState } from "../../core/run/run";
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
 * back too, and a leg that is played again after it was lost counts as it went the last time.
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

const again = (session: RunSession): RunSession =>
  resumeRunSession(decodeRunSave(encodeRunSave(session.save()), EASY_LADDER), OPTIONS);

function sightOf(session: RunSession, left = false): Sight {
  const loaded = again(session);
  return { run: loaded.run, inPlay: loaded.record(), left };
}

/** The starting style of run `number`: the first four have one each, and it starts over after that. */
const styleOfRun = (number: number): string => STYLES[(number - 1) % STYLES.length]?.id ?? "";

/**
 * The saves of a run on `seed`, as they are read back, up to its end, or to `leave`, where the player
 * leaves it: a leg, and the darts of both in it.
 */
function savesOf(
  seed: string,
  number: number,
  leave?: { readonly leg: number; readonly darts: number },
): Sight[] {
  const session = startRunSession(seed, OPTIONS, { number, style: styleOfRun(number) });
  const sights: Sight[] = [];
  const see = (left = false): void => {
    sights.push(sightOf(session, left));
  };
  see();
  for (;;) {
    const hand = createHand(`${seed}/${session.leg}`, "plain");
    for (let darts = 0; !session.between; ) {
      if (!session.step(hand.input(session), STEP_MS).checkpoint) continue;
      hand.next();
      if (++darts % 20 === 0 && !session.between) see();
      if (session.run.leg === leave?.leg && darts === leave.darts) {
        see(true);
        return sights;
      }
    }
    see();
    if (session.run.status !== "playing") return sights;
    toNextLeg(session);
  }
}

function toNextLeg(session: RunSession): void {
  session.leaveShop();
  if (session.run.choice !== null) session.choose("riskier");
  session.nextLeg();
}

/** A run that is lost, and then goes on from the start of its last leg and wins that. */
function lostAndWon(number: number): { before: Sight[]; lost: Sight; won: Sight } {
  for (let i = 1; i <= 50; i++) {
    const seed = `lost-and-won-${i}`;
    let session = startRunSession(seed, OPTIONS, { number, style: styleOfRun(number) });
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
      play(createHand(`${seed}/${session.leg}`, "plain"));
    }
    if (session.run.status === "won" || before.length === 0) continue;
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
      savesOf("counted-2", 2, { leg: 1, darts: 30 }),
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
  });

  it("ends the same from the last save of each alone", () => {
    const { totals, bests, finishes, opponents, styles, style } = counted(
      runs.flatMap((s) => s.slice(-1)),
    );
    expect({ totals, bests, finishes, opponents, styles, style }).toEqual({
      totals: once.totals,
      bests: once.bests,
      finishes: once.finishes,
      opponents: once.opponents,
      styles: once.styles,
      style: once.style,
    });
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

describe("a profile of version 1, from before there were starting styles", () => {
  /** What all runs were played with then. Written here by hand, as the migration has its own. */
  const ONLY_STYLE = "house-darts";

  /** The profile's file as version 1 wrote it, which knew no styles and had none to unlock. */
  function asVersion1({ styles: _, style: __, ...profile }: Profile): string {
    const known = profile.unlocks.filter(({ id }) => !STYLES.some((s) => s.id === id));
    return sealed(1, { ...profile, unlocks: known }, PROFILE_FORMAT);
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
    });
  });

  it("counts on to the same totals, wherever in a run the update came", () => {
    // Both of these have the first style, which is the one there was.
    const sights = [...savesOf("counted-1", 1), ...savesOf("counted-5", 5)];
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
