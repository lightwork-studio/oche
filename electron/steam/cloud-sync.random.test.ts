import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLACEHOLDER_LADDER } from "../../src/core/content/ladder";
import { NEW_PROFILE, type Profile, type Totals } from "../../src/core/meta/profile";
import { createRng } from "../../src/core/rng";
import type { RunState } from "../../src/core/run/run";
import { decodeRunSave } from "../../src/core/run/save";
import {
  type CloudServer,
  createPc,
  type FakePc,
  Stopped,
  type Trouble,
} from "../testing/players-pcs";
import { decodeCloudSaves } from "./cloud-files";
import { MAX_CONFLICT_COPIES } from "./cloud-sync";
import { readPair } from "./pair";

/**
 * A player with two or three PCs who plays on all of them, offline too, while everything goes wrong
 * that can. A referee beside them writes down what is really thrown, on which PC, and which copies
 * can know of it. It knows nothing of how the sync works, only of the texts that go to and fro.
 */

/** What happens besides playing. */
const LIVES = {
  "all goes well": {},
  "the game stops in the middle of a write": { stops: true },
  "another program holds the files": { held: true },
  "the cloud is full now and then": { full: true },
  "the player resets their progress": { resets: true },
  "the state of the sync gets lost": { forgets: true },
  "files are damaged": { damage: true },
  "all of it together": { stops: true, held: true, full: true, resets: true },
} satisfies Record<string, Life>;

interface Life {
  readonly stops?: boolean;
  readonly held?: boolean;
  readonly full?: boolean;
  readonly resets?: boolean;
  readonly forgets?: boolean;
  readonly damage?: boolean;
}

/** `ROUNDS=500 ONLY=17` plays more of each life, or only one of them. */
const ROUNDS = Number(process.env.ROUNDS ?? 2);
const ONLY = process.env.ONLY === undefined ? null : Number(process.env.ONLY);
const STEPS = 14;

/** Something played: darts, and how a leg they were in ended. */
interface Played {
  readonly darts: number;
  readonly won: number;
  readonly lost: number;
  /** Its run: the seed, and for a daily run, whose tries share one, a name of the try's own. */
  readonly seed: string;
  /** The starting style of the run. */
  readonly style: string;
  readonly isDaily: boolean;
}

/** What a copy of the saves may know of. */
interface Known {
  readonly played: ReadonlySet<Played>;
  /** What of that it may not have after all, since the sync that would have brought it failed. */
  readonly unsure: ReadonlySet<Played>;
  /** What a reset took away. */
  readonly gone: ReadonlySet<Played>;
  /** The seeds of the runs that are over. */
  readonly over: ReadonlySet<string>;
  /** The leg each of those runs ended in, as a count of legs (`legsSeen`). */
  readonly ended: ReadonlyMap<string, number>;
  /** Whether it may have been reset by a sync that didn't get to its end. */
  readonly mayBeReset: boolean;
}
const NOTHING: Known = {
  played: new Set(),
  unsure: new Set(),
  gone: new Set(),
  over: new Set(),
  ended: new Map(),
  mayBeReset: false,
};
const legsWon = (run: RunState): number => run.results.filter((r) => r.won).length;
/** How many legs `run` has seen an end of, won or lost. One lost twice is still one. */
const legsSeen = (run: RunState): number => new Set(run.results.map((r) => r.leg)).size;
/** Whether `a` came as far as `b`, two copies of a run: the legs won decide, and then how often one was lost. */
const cameAsFar = (a: RunState, b: RunState): boolean =>
  legsWon(a) === legsWon(b) ? a.results.length >= b.results.length : legsWon(a) > legsWon(b);
const longer = (a: Known["ended"], b: Known["ended"]): Known["ended"] =>
  new Map([...a, ...[...b].map(([s, n]) => [s, Math.max(n, a.get(s) ?? 0)] as const)]);
const both = (a: Known, b: Known): Known => ({
  played: new Set([...a.played, ...b.played]),
  unsure: new Set([...a.unsure, ...b.unsure]),
  gone: new Set([...a.gone, ...b.gone]),
  over: new Set([...a.over, ...b.over]),
  ended: longer(a.ended, b.ended),
  mayBeReset: a.mayBeReset || b.mayBeReset,
});

function referee(pcs: readonly FakePc[]) {
  const copies = new Map<string, Known>();
  const known = new Map<FakePc, Known>();
  const of = (pc: FakePc): Known => known.get(pc) ?? NOTHING;
  /** How many tries at the daily run were started on each PC. */
  const tries = new Map<FakePc, number>();
  const inCloud = (pc: FakePc): Known => copies.get(pc.steam.text ?? "") ?? NOTHING;
  /** Totals that never go down but by a reset. */
  const RISING = ["runs", "runsWon", "legsWon", "darts", "scored", "tons", "bulls"] as const;
  type Shown = {
    readonly totals: Totals;
    readonly styles: Profile["styles"];
    readonly earned: ReadonlySet<string>;
  };
  const shownBy = ({ totals, styles, unlocks, achievements }: Profile): Shown => ({
    totals,
    styles,
    earned: new Set([...unlocks, ...achievements].map((e) => e.id)),
  });
  const shown = new Map<FakePc, Shown>();
  const isAtLeast = (now: Shown, than: Shown | undefined, at: string): void => {
    if (than === undefined) return;
    for (const f of RISING)
      expect(now.totals[f], `${at}: ${f}`).toBeGreaterThanOrEqual(than.totals[f]);
    for (const [id, { won }] of Object.entries(than.styles))
      expect(now.styles[id]?.won, `${at}: runs won with ${id}`).toBeGreaterThanOrEqual(won);
    for (const id of than.earned) expect(now.earned.has(id), `${at}: ${id}`).toBe(true);
  };
  /**
   * The run that was played here is still here, or it came as far elsewhere, or there is a copy: here,
   * or on the PC that chose another one over it.
   */
  const isNotLost = (pc: FakePc, run: RunState | null, at: string): void => {
    if (run?.status !== "playing") return;
    const kept = pcs.map((p) => p.kept("run"));
    const copies = kept.flat().map((text) => decodeRunSave(text, PLACEHOLDER_LADDER).run);
    const had = [pc.run(), ...copies].some((r) => r?.seed === run.seed && cameAsFar(r, run));
    const counted = pc.profile().counted.runs.find((r) => r.seed === run.seed);
    // What was counted of the leg after those it has won here: that it was won too, or how often it was lost.
    const won = legsWon(run);
    const lost = run.results.filter((r) => r.leg === won).length;
    const isCounted =
      counted !== undefined &&
      (counted.legs > won ||
        (counted.legs === won && counted.losses.length >= lost) ||
        // Lost in the last leg it finished here, or later: that is all of it, as `ended` has it. The sync that
        // brought it may have failed only after that.
        (counted.lostOn !== null && counted.lostOn + 1 >= legsSeen(run)));
    const known = of(pc).ended.get(run.seed) ?? -1;
    const hasRoom = kept.every((texts) => texts.length < MAX_CONFLICT_COPIES);
    const isLost = !had && !isCounted && known < legsSeen(run) && hasRoom;
    expect(isLost, `${at}: ${run.seed}`).toBe(false);
  };
  /** Of two copies of a run, the game never goes on with the one that has fewer legs won. */
  const wentBack = (now: RunState | null, than: RunState | null, at: string): void => {
    if (now?.status !== "playing" || than?.status !== "playing" || now.seed !== than.seed) return;
    expect(legsWon(now), `${at}: legs of ${now.seed}`).toBeGreaterThanOrEqual(legsWon(than));
  };
  /** Nothing shows more than was played. */
  const check = (pc: FakePc, at: string): void => {
    const { played, gone, over } = of(pc);
    const counts = [...played].filter((p) => !gone.has(p));
    const sum = (f: "darts" | "won" | "lost"): number => counts.reduce((n, p) => n + p[f], 0);
    const { totals, styles, style } = pc.profile();
    expect(totals.darts, `${at}: darts`).toBeLessThanOrEqual(sum("darts"));
    expect(totals.legsWon, `${at}: legs won`).toBeLessThanOrEqual(sum("won"));
    expect(totals.legsLost, `${at}: legs lost`).toBeLessThanOrEqual(sum("lost"));
    const seeds = new Set(counts.map((p) => p.seed));
    expect(totals.runs, `${at}: runs`).toBeLessThanOrEqual(seeds.size);
    const runsWith = (id: string): number =>
      new Set(counts.filter((p) => p.style === id).map((p) => p.seed)).size;
    for (const [id, { won, lost }] of Object.entries(styles))
      expect(won + lost, `${at}: runs with ${id}`).toBeLessThanOrEqual(runsWith(id));
    if (style !== NEW_PROFILE.style)
      expect(runsWith(style), `${at}: runs with the last style`).toBeGreaterThan(0);
    // Today's tries, but for those a reset came in: nothing of them counts any more.
    const legs = new Map<string, number>();
    for (const p of played) if (p.isDaily) legs.set(p.seed, (legs.get(p.seed) ?? 0) + p.won);
    for (const p of gone) legs.delete(p.seed);
    const today = pc.today();
    expect(today?.tries ?? 0, `${at}: tries`).toBeLessThanOrEqual(legs.size);
    expect(today?.best?.legs ?? 0, `${at}: the day's best`).toBeLessThanOrEqual(
      Math.max(0, ...legs.values()),
    );
    const run = pc.run();
    // A reset keeps the run it came in, whatever another PC has made of that.
    if (run !== null && over.has(run.seed) && gone.size === 0 && !of(pc).mayBeReset)
      expect(run.status, `${at}: ${run.seed}`).not.toBe("playing");
  };
  return {
    check,
    /** The game starts by `start`, which may take in the cloud's copy. */
    async starts(pc: FakePc, at: string, start: () => Promise<void>, isWhole: boolean) {
      const before = shown.get(pc);
      const run = pc.run();
      const cloud = pc.steam.text;
      const theirs = inCloud(pc);
      const tried = pc.log.length;
      // Until the sync is done, nobody can say what the copy here knows. At most it is all of this.
      const old = of(pc);
      const most: Known = {
        ...old,
        played: both(old, theirs).played,
        unsure: new Set([...old.unsure, ...[...theirs.played].filter((p) => !old.played.has(p))]),
        mayBeReset: old.mayBeReset || theirs.gone.size > 0,
      };
      known.set(pc, most);
      const taken = pc.steam.text;
      let failed = true;
      try {
        await start();
        failed = pc.log.slice(tried).some((m) => m.startsWith("failed"));
        if (!pc.isSyncing()) known.set(pc, old);
        else if (!failed) known.set(pc, both(old, theirs));
      } finally {
        // Also when the game stopped: the copy may have gone out.
        if (pc.steam.text !== taken && pc.steam.text !== null) copies.set(pc.steam.text, of(pc));
      }
      check(pc, at);
      if (isWhole) isNotLost(pc, run, at);
      const now = shownBy(pc.profile());
      if (of(pc).gone.size === 0 && !of(pc).mayBeReset && isWhole) {
        isAtLeast(now, before, `${at}, before`);
        wentBack(pc.run(), run, `${at}, before`);
        if (cloud !== null && !failed && pc.isSyncing()) {
          const theirs = readPair(decodeCloudSaves(cloud));
          isAtLeast(now, shownBy(theirs.profile), `${at}, in the cloud`);
          wentBack(pc.run(), theirs.save?.run ?? null, `${at}, in the cloud`);
        }
      }
      shown.set(pc, now);
    },
    /** Files of the saves are damaged or gone, and with them what only they knew. */
    damages(pc: FakePc) {
      known.set(pc, { ...of(pc), over: new Set() });
    },
    async sends(pc: FakePc, send: () => Promise<void>) {
      const before = pc.steam.text;
      try {
        await send();
      } finally {
        if (pc.steam.text !== before && pc.steam.text !== null) copies.set(pc.steam.text, of(pc));
      }
    },
    /** The player plays, by `play`, which says how many darts were thrown. */
    plays(pc: FakePc, at: string, play: () => number) {
      const legs = () => pc.run()?.results ?? [];
      const old = pc.run();
      const had = legs();
      const darts = play();
      const run = pc.run();
      if (run === null) return;
      const fresh = old?.seed === run.seed ? legs().slice(had.length) : legs();
      const won = fresh.filter((l) => l.won).length;
      const { played, unsure, gone, over, ended, mayBeReset } = of(pc);
      known.set(pc, {
        unsure,
        mayBeReset,
        played: new Set([
          ...played,
          {
            ...{ darts, won, lost: fresh.length - won },
            ...{ seed: run.seed, style: run.style, isDaily: false },
          },
        ]),
        gone,
        over: run.status === "playing" ? over : new Set([...over, run.seed]),
        ended:
          run.status === "playing" ? ended : longer(ended, new Map([[run.seed, legsSeen(run)]])),
      });
      check(pc, at);
      shown.set(pc, shownBy(pc.profile()));
    },
    /** The player finishes a leg of the daily run on this PC, or of a new try. */
    playsDaily(pc: FakePc, at: string, darts: number, won: boolean, again: boolean) {
      const goesOn = pc.daily()?.status === "playing" && !again;
      if (!goesOn) tries.set(pc, (tries.get(pc) ?? 0) + 1);
      pc.playDaily(darts, won, again);
      const seed = `daily ${tries.get(pc)} on ${pc.name}`;
      const style = pc.daily()?.style ?? "";
      const leg = { darts, won: won ? 1 : 0, lost: won ? 0 : 1, seed, style, isDaily: true };
      known.set(pc, { ...of(pc), played: new Set([...of(pc).played, leg]) });
      check(pc, at);
      shown.set(pc, shownBy(pc.profile()));
    },
    resets(pc: FakePc) {
      pc.reset();
      const { played, unsure, over, ended } = of(pc);
      const gone = new Set([...played].filter((p) => !unsure.has(p)));
      known.set(pc, { played, unsure, gone, over, ended, mayBeReset: false });
      expect(pc.darts()).toBe(0);
      shown.set(pc, shownBy(pc.profile()));
    },
  };
}

async function live(life: Life, seed: string): Promise<void> {
  const rng = createRng(seed);
  const chance = (p: number): boolean => rng.next() < p;
  const upTo = (n: number): number => Math.floor(rng.next() * n);
  const server: CloudServer = { text: null };
  const pcs = ["a", "b", "c"].slice(0, 2 + upTo(2)).map((name) => createPc(server, name));
  const judge = referee(pcs);
  /** Says whether the game stopped. */
  const stopped = async (work: () => Promise<void>): Promise<boolean> => {
    try {
      await work();
      return false;
    } catch (error) {
      if (error instanceof Stopped) return true;
      throw error;
    }
  };

  for (let step = 0; step < STEPS; step++) {
    const pc = pcs[upTo(pcs.length)] as FakePc;
    const at = `${seed}, step ${step}, ${pc.name}`;
    const online = chance(0.6);
    if (online) pc.download(chance(0.8) ? "cloud" : "this PC");
    if (life.full) pc.steam.isFull = chance(0.4);
    if (life.forgets && chance(0.15)) pc.forget();
    let isWhole = true;
    if (life.damage && chance(0.25)) {
      const files = [...pc.files.keys()].filter((f) => /^(run|profile)(\.backup)?$/.test(f));
      for (const file of files) {
        if (chance(0.35)) pc.files.set(file, `${pc.files.get(file)}!`);
        else if (chance(0.25)) pc.files.delete(file);
      }
      judge.damages(pc);
      isWhole = false;
    }
    // Now and then a long time without a cloud.
    const sessions = !online && chance(0.1) ? 12 : 1;
    for (let session = 0; session < sessions; session++) {
      if (life.stops && chance(0.5)) {
        await stopped(() =>
          judge.starts(pc, `${at}, stopped`, () => pc.start({ stopAt: upTo(12) }), isWhole),
        );
      }
      const failFrom = upTo(12);
      const trouble: Trouble =
        life.held && chance(0.5) ? { failFrom, failUntil: failFrom + 1 + upTo(6) } : {};
      const sync = chance(0.85);
      await judge.starts(pc, at, () => pc.start({ ...trouble, sync }), isWhole);
      for (let play = upTo(4); play > 0; play--) {
        const isNew = chance(0.1);
        if (chance(0.3)) judge.playsDaily(pc, at, 9 + upTo(30), chance(0.7), chance(0.2));
        else if (chance(0.5)) judge.plays(pc, at, () => pc.throwDarts(1 + upTo(8), isNew));
        else {
          const darts = 9 + upTo(30);
          const won = chance(0.65);
          const tier = chance(0.5) ? "tuesday" : undefined;
          judge.plays(pc, at, () => {
            pc.playLeg(`${pc.name}-${step}-${session}-${play}`, darts, won, undefined, tier);
            return darts;
          });
        }
        if (life.resets && chance(0.08)) judge.resets(pc);
        const stopAt = life.stops && chance(0.2) ? { stopAt: upTo(4) } : {};
        if (chance(0.6) && (await stopped(() => judge.sends(pc, () => pc.send(stopAt))))) break;
      }
    }
    if (online && chance(0.85)) pc.upload();
  }

  const round = async (n: number): Promise<void> => {
    for (const pc of pcs) {
      pc.steam.isFull = false;
      pc.download();
      await judge.starts(pc, `${seed}, end ${n}, ${pc.name}`, () => pc.start(), true);
      pc.upload();
    }
  };
  if (life.damage) {
    // A save that is only left as its backup is sent once the page has written it anew.
    for (const pc of pcs) {
      const at = `${seed}, mended, ${pc.name}`;
      await judge.starts(pc, at, () => pc.start({ sync: false }), true);
      judge.plays(pc, at, () => {
        pc.playLeg(`${pc.name}-mended`, 9);
        return 9;
      });
    }
  }
  // Once everybody was there, opening the game changes nothing any more.
  await round(1);
  const cloud = server.text;
  await round(2);
  await round(3);
  expect(server.text, seed).toBe(cloud);
  if (cloud === null) return;
  const { run, profile } = decodeCloudSaves(cloud);
  for (const pc of pcs) expect(pc.texts(), `${seed}, ${pc.name}`).toEqual({ run, profile });
}

describe("a player with several PCs", () => {
  beforeAll(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterAll(() => {
    vi.restoreAllMocks();
  });

  it.each(Object.entries(LIVES))(
    "counts nothing twice and loses nothing earned when %s",
    async (name, life) => {
      for (let i = ONLY ?? 0; i < (ONLY === null ? ROUNDS : ONLY + 1); i++)
        await live(life, `${name} ${i}`);
    },
    (ROUNDS + 5) * 30_000,
  );
});
