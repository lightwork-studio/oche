import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLACEHOLDER_LADDER } from "../../src/core/content/ladder";
import { NEW_PROFILE } from "../../src/core/meta/profile";
import { encodeProfile } from "../../src/core/meta/profile-save";
import { decodeRunSave, encodeRunSave } from "../../src/core/run/save";
import { encodeSaveFile } from "../../src/core/save-file";
import { type CloudServer, createPc, type FakePc, Stopped } from "../testing/players-pcs";
import { decodeCloudSaves, encodeCloudSaves } from "./cloud-files";
import { MAX_CONFLICT_COPIES, SYNC_FILE } from "./cloud-sync";

/** Two PCs of a player who won a leg of 20 darts on the first and then started the second. */
async function twoPcs() {
  const server: CloudServer = { text: null };
  const [a, b] = [createPc(server, "a"), createPc(server, "b")];
  await visit(a, () => a.playLeg("first", 20));
  await visit(b);
  return { server, a, b };
}

/** The game, started and left again on a PC that is online, with `play` in between. */
async function visit(pc: FakePc, play: () => void = () => {}): Promise<void> {
  pc.download();
  await pc.start();
  play();
  await pc.send();
  pc.upload();
}

/** The same without the internet. */
async function offline(pc: FakePc, play: () => void): Promise<void> {
  await pc.start();
  play();
  await pc.send();
}

/** Everything both sides of `pc` have, to see that nothing was touched. */
const everything = (pc: FakePc) => ({
  saves: [...pc.files],
  states: [...pc.states],
  cloud: pc.steam.text,
});

/** `text`, a save file of any kind, as a game of a later version would write it. */
function fromNewerGame(text: string | null | undefined): string {
  const { format, version, data } = JSON.parse(text ?? "");
  return encodeSaveFile({ format, version: version + 1 }, { ...data, more: true });
}

const damaged = (text: string | null | undefined): string =>
  (text ?? "").replace(/\d/, (d) => `${9 - +d}`);
const SAVES = ["run", "run.backup", "profile", "profile.backup"];
const lastOf = (pc: FakePc): string => pc.log.at(-1) ?? "";
const seedOf = (text: string): string => decodeRunSave(text, PLACEHOLDER_LADDER).run.seed;

// The page says in the console what it finds wrong with a save.
beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

// The first game made takes seconds on a busy PC.
describe("one side has changed", { timeout: 30_000 }, () => {
  it("gives a new PC the run and the profile", async () => {
    const { a, b } = await twoPcs();
    expect(b.texts()).toEqual(a.texts());
    expect(b.darts()).toBe(20);
  });

  it("takes what was played elsewhere, and leaves no backup of what was there", async () => {
    const { a, b } = await twoPcs();
    await visit(a, () => a.playLeg("", 15));
    await visit(b);
    expect(b.darts()).toBe(35);
    expect(b.run()?.results).toHaveLength(2);
    for (const file of ["run", "profile"]) {
      expect(b.files.get(`${file}.backup`)).toBe(b.files.get(file));
    }
    expect([...b.kept("run"), ...b.kept("profile")]).toEqual([]);
  });

  it("sends what was played without Steam at the next start", async () => {
    const { a, b } = await twoPcs();
    await a.start({ sync: false });
    a.playLeg("", 15);
    await visit(a);
    await visit(b);
    expect(b.darts()).toBe(35);
  });

  it("never lets an older copy of the cloud replace newer progress", async () => {
    const { a, b, server } = await twoPcs();
    const old = server.text;
    await visit(a, () => a.playLeg("", 15));
    const now = a.texts();
    // Steam brings the old copy back, for example because the player picked it when it asked.
    server.text = old;
    await visit(a);
    expect(a.texts()).toEqual(now);
    // The cloud has the newer one again.
    await visit(b);
    expect(b.texts()).toEqual(now);
  });

  it("still knows the common past after weeks offline and refused uploads", async () => {
    const { a, b } = await twoPcs();
    a.steam.isFull = true;
    for (let i = 0; i < 40; i++) await offline(a, () => a.playLeg(`on-a-${i}`, 10, i % 3 > 0));
    a.steam.isFull = false;
    await visit(a);
    await visit(b);
    expect(b.darts()).toBe(20 + 400);
    expect(b.texts()).toEqual(a.texts());
    expect([...b.kept("run"), ...b.kept("profile")]).toEqual([]);
  });

  it("writes nothing when nothing has changed", async () => {
    const { a, b } = await twoPcs();
    for (const pc of [a, b]) {
      await visit(pc);
      const before = everything(pc);
      await visit(pc);
      await pc.send();
      expect(everything(pc)).toEqual(before);
    }
  });

  it.each([10, 11])("carries a version %i run in the middle of a leg over as it is", async (v) => {
    const { a, b } = await twoPcs();
    const text = readFileSync(`src/core/run/fixtures/run-v${v}.save`, "utf8");
    expect(decodeRunSave(text, PLACEHOLDER_LADDER).leg).not.toBeNull();
    a.files.set("run", text);
    a.steam.text = null;
    a.forget();
    await a.start();
    expect(decodeCloudSaves(a.steam.text ?? "").run).toBe(text);
    a.upload();
    b.files.clear();
    b.forget();
    b.download();
    await b.start();
    expect(b.files.get("run")).toBe(text);
  });
});

describe("both sides have changed", { timeout: 30_000 }, () => {
  it("keeps the side that counted more, adds nothing up, and keeps a copy of the rest", async () => {
    const { a, b } = await twoPcs();
    await visit(a, () => {
      a.playLeg("", 15, false);
      a.playLeg("on-a", 16);
    });
    await offline(b, () => {
      b.playLeg("", 30, false);
      b.playLeg("on-b", 31);
    });
    const ours = b.texts();
    await visit(b);
    expect(b.run()).toMatchObject({ seed: "on-b", number: 2, status: "playing" });
    expect(b.darts()).toBe(20 + 30 + 31);
    expect(b.texts().run).toBe(ours.run);
    // Nothing of the other's but its run, which is why its pair is kept, whole.
    expect(b.kept("run").map(seedOf)).toEqual(["on-a"]);
    expect(b.kept("profile")).toEqual([a.texts().profile]);

    await visit(a);
    expect(a.texts()).toEqual(b.texts());
  });

  it("doesn't bring back a run that ended on the other PC", async () => {
    const { a, b } = await twoPcs();
    // The last save on the first PC is never sent: it was quit a few darts into a leg.
    await a.start();
    expect(a.throwDarts(4)).toBe(4);
    await visit(b, () => {
      b.playLeg("", 30, false);
      b.playLeg("on-b", 31);
    });
    await visit(a);
    expect(a.run()).toMatchObject({ seed: "on-b", status: "playing" });
    expect(a.texts()).toEqual(b.texts());
    // The other PC had counted that run to its end, so nothing of it is lost.
    expect(a.kept("run")).toEqual([]);
  });

  it("still knows that a run is over when its end was long ago", async () => {
    const { a, b } = await twoPcs();
    await visit(b, () => {
      b.playLeg("", 9, false);
      // More runs than a profile remembers.
      for (let i = 0; i < 12; i++) b.playLeg(`on-b-${i}`, 9, false);
      b.playLeg("on-b", 9);
    });
    await offline(a, () => {
      for (let i = 0; i < 4; i++) a.playLeg("", 100);
    });
    expect(a.darts()).toBeGreaterThan(b.darts());
    await visit(a);
    expect(a.run()).toMatchObject({ seed: "on-b", status: "playing" });
    expect(a.darts()).toBe(420);
  });

  it("doesn't count the leg that a replaced run was in, now or later", async () => {
    const { a, b } = await twoPcs();
    await offline(a, () => expect(a.throwDarts(7)).toBe(7));
    await visit(b, () => {
      b.playLeg("", 30, false);
      b.playLeg("on-b", 31);
    });
    for (const pc of [a, b, a]) {
      await visit(pc);
      expect(pc.darts()).toBe(20 + 30 + 31);
    }
  });

  it("goes on with the run where it came further", async () => {
    const { a, b } = await twoPcs();
    await visit(a, () => a.playLeg("", 15));
    await offline(b, () => {
      for (const darts of [9, 10]) b.playLeg("", darts);
    });
    await visit(b);
    expect(b.run()?.results).toHaveLength(3);
    // One leg on the first PC, two on the second: the higher total, though the run is the other's.
    expect(b.profile().totals).toMatchObject({ darts: 39, legsWon: 3, runs: 1 });
    await visit(a);
    expect(a.texts()).toEqual(b.texts());
  });

  it("lets a run that is over stay over, though it was played on elsewhere", async () => {
    const { a, b } = await twoPcs();
    await visit(a, () => a.playLeg("", 15, false));
    await offline(b, () => {
      for (const darts of [30, 31, 32]) b.playLeg("", darts);
    });
    await visit(b);
    expect(b.run()).toMatchObject({ seed: "first", status: "lost" });
    expect(b.darts()).toBe(20 + 30 + 31 + 32);
    expect(b.kept("run").map(seedOf)).toEqual(["first"]);
  });

  it("keeps a copy of a run that came further than on the PC where it ended", async () => {
    const { a, b } = await twoPcs();
    await offline(a, () => {
      a.playLeg("", 15, false);
      // So the profile holds everything B's has, and the run is all there is to keep.
      for (let i = 0; i < 8; i++) a.playLeg("next", 15);
    });
    await visit(b, () => {
      for (let i = 0; i < 6; i++) b.playLeg("", 15);
    });
    await visit(a);
    await visit(b);
    for (const pc of [a, b]) expect(pc.run()?.seed).toBe("next");
    const kept = [a, b].flatMap((pc) => pc.kept("run"));
    const runs = kept.map((text) => decodeRunSave(text, PLACEHOLDER_LADDER).run);
    expect(runs.map((r) => [r.seed, r.status, r.results.length])).toContainEqual([
      "first",
      "playing",
      7,
    ]);
  });

  it("counts nothing again, however often each PC is opened in turn", async () => {
    const { a, b } = await twoPcs();
    await offline(b, () => {
      b.playLeg("", 30);
      b.throwDarts(5);
    });
    await visit(a, () => {
      a.throwDarts(7);
      a.playLeg("", 15);
    });
    await visit(b);
    await visit(a);
    const settled = [a.texts(), b.texts()];
    expect(settled[0]).toEqual(settled[1]);
    for (let i = 0; i < 4; i++) for (const pc of [a, b]) await visit(pc);
    expect([a.texts(), b.texts()]).toEqual(settled);
    expect(a.profile().totals.legsWon).toBe(2);
  });

  it("joins two PCs that both had saves before they were ever synced", async () => {
    const server: CloudServer = { text: null };
    const [a, b] = [createPc(server, "a"), createPc(server, "b")];
    await a.start({ sync: false });
    a.playLeg("on-a", 20);
    await b.start({ sync: false });
    b.playLeg("on-b", 30);
    for (const pc of [a, b, a]) await visit(pc);
    expect(a.darts()).toBe(30);
    expect(a.run()?.seed).toBe("on-b");
    expect(a.texts()).toEqual(b.texts());
    for (const pc of [a, b]) expect(pc.kept("run").map(seedOf)).toEqual(["on-a"]);
  });

  it("does no harm when nobody knows what both had in common", async () => {
    const { a, b } = await twoPcs();
    await visit(a, () => a.playLeg("", 15));
    await offline(b, () => b.playLeg("", 30));
    b.forget();
    await visit(b);
    await visit(a);
    for (const pc of [a, b]) expect(pc.darts()).toBe(50);
  });

  it("keeps the newest copies when there are too many", async () => {
    const { a, b } = await twoPcs();
    for (let i = 0; i < 10; i++) {
      for (const [pc, darts] of [
        [b, 21],
        [a, 20],
      ] as const) {
        const play = (): void => {
          pc.playLeg("", 30, false);
          pc.playLeg(`on-${pc.name}-${i}`, darts);
        };
        await (pc === b ? offline(pc, play) : visit(pc, play));
      }
      await visit(b);
      await visit(a);
    }
    expect(b.kept("run")).toHaveLength(MAX_CONFLICT_COPIES);
    expect(b.kept("profile")).toHaveLength(MAX_CONFLICT_COPIES);
    const seeds = [8, 1, 2].map((n) => seedOf(b.files.get(`run.conflict.${n}`) ?? ""));
    expect(seeds).toEqual(["on-a-7", "on-a-8", "on-a-9"]);
  });
});

describe("runs with starting styles", { timeout: 30_000 }, () => {
  it("starts a new run in the page's own game", async () => {
    const pc = createPc({ text: null }, "a");
    await pc.start();
    expect(pc.throwDarts(4, true)).toBe(4);
    expect(pc.run()).toMatchObject({ status: "playing" });
  });

  it("replaces a run in the middle of a leg in the page's own game, and counts both once", async () => {
    const { a, b } = await twoPcs();
    await visit(a, () => {
      expect(a.throwDarts(5)).toBe(5);
      expect(a.throwDarts(4, true)).toBe(4);
    });
    expect(a.run()).toMatchObject({ number: 2, status: "playing", results: [] });
    expect(a.run()?.seed).not.toBe("first");
    const { totals } = a.profile();
    // Of the leg left behind the finished visits count.
    expect(totals).toMatchObject({ runs: 2, legsWon: 1 });
    expect(totals.darts).toBeGreaterThan(20);
    await visit(b);
    expect(b.texts()).toEqual(a.texts());
  });

  it("joins PCs that played different styles, each run under its own", async () => {
    const { a, b } = await twoPcs();
    await visit(a, () => a.playLeg("", 15, false));
    await visit(b);
    await offline(a, () => {
      a.playLeg("on-a", 16, false, "old-pair");
      a.playLeg("on-a-2", 17, true, "handful");
    });
    await offline(b, () => {
      b.playLeg("on-b", 30, false, "all-weathers");
      b.playLeg("on-b-2", 31, true, "all-weathers");
    });
    for (const pc of [a, b, a, b]) await visit(pc);
    expect(a.texts()).toEqual(b.texts());
    const { styles, style } = a.profile();
    expect(Object.keys(styles)).toHaveLength(3);
    expect(styles).toMatchObject({
      "old-pair": { won: 0, lost: 1 },
      "all-weathers": { won: 0, lost: 1 },
    });
    // The next run is offered with the style of the run that is there to go on with.
    expect(style).toBe(a.run()?.style);
  });
});

describe("a reset", { timeout: 30_000 }, () => {
  it("reaches the other PC, which keeps a copy of what it took away", async () => {
    const { a, b } = await twoPcs();
    const before = b.texts();
    await visit(a, () => a.reset());
    await visit(b);
    expect(b.darts()).toBe(0);
    expect(b.kept("profile")).toEqual([before.profile]);
    await visit(a);
    expect(a.texts()).toEqual(b.texts());
  });

  it.each(["first", "last"] as const)(
    "wins over what another PC played meanwhile, when it is sent %s",
    async (order) => {
      const { a, b } = await twoPcs();
      await offline(a, () => {
        a.reset();
        // The run goes on without counting, and then there is a new one.
        a.playLeg("", 8, false);
        a.playLeg("after", 9);
      });
      await offline(b, () => {
        b.playLeg("", 30, false);
        b.playLeg("on-b", 31);
      });
      const theirs = b.texts();
      for (const pc of order === "first" ? [a, b, a] : [b, a, b]) await visit(pc);
      for (const pc of [a, b]) {
        expect(pc.profile().totals).toMatchObject({ darts: 9, legsWon: 1, legsLost: 0 });
        expect(pc.run()).toMatchObject({ seed: "after" });
        await visit(pc);
        expect(pc.darts()).toBe(9);
      }
      expect(b.kept("run")).toEqual([theirs.run]);
      expect(b.kept("profile")).toEqual([theirs.profile]);
    },
  );
});

describe("the daily run, which stays on its PC", { timeout: 30_000 }, () => {
  /** What counts of `pc`: runs, legs won, tries at today's run and the most legs won in it. */
  const shown = (pc: FakePc) => {
    const { runs, legsWon } = pc.profile().totals;
    return [runs, legsWon, pc.today()?.tries ?? 0, pc.today()?.best?.legs ?? 0];
  };

  it.each(["first", "last"] as const)(
    "counts once when both PCs were played on, and is sent %s",
    async (order) => {
      const { a, b } = await twoPcs();
      await offline(a, () => {
        for (let i = 0; i < 3; i++) a.playDaily(15);
      });
      expect(shown(a)).toEqual([2, 4, 1, 3]);
      await offline(b, () => {
        b.playLeg("", 15);
        b.playLeg("", 15);
      });
      for (const pc of order === "first" ? [a, b, a, b] : [b, a, b, a]) {
        await visit(pc);
      }
      // Six legs were won. Four are what the one that has more shows.
      for (const pc of [a, b]) expect(shown(pc)).toEqual([2, 4, 1, 3]);
      expect(a.texts()).toEqual(b.texts());
      // It is still there. Nothing of it counts any more but its score.
      await visit(a, () => a.playDaily(15));
      expect(a.daily()?.results).toHaveLength(4);
      expect(shown(a)).toEqual([2, 4, 1, 4]);
      // The next try counts, on either PC.
      await visit(a, () => a.playDaily(15, true, true));
      await visit(b, () => b.playDaily(15, true, true));
      await visit(a);
      for (const pc of [a, b]) expect(shown(pc)).toEqual([4, 6, 3, 4]);
    },
  );

  it("counts once when both PCs played it, under the same number", async () => {
    const { a, b } = await twoPcs();
    await offline(a, () => a.playDaily(15));
    await offline(b, () => {
      for (let i = 0; i < 4; i++) b.playDaily(15);
    });
    expect(a.daily()?.number).toBe(b.daily()?.number);
    for (const pc of [b, a, b, a]) await visit(pc);
    for (const pc of [a, b]) expect(shown(pc)).toEqual([2, 5, 1, 4]);
  });

  it("never shows more than was played, however many conflicts there are", async () => {
    const { a, b } = await twoPcs();
    let [runs, legs, tries] = [1, 1, 0];
    for (let i = 0; i < 3; i++) {
      // The run of the last time is over, and still in its slot.
      await offline(a, () => {
        a.playDaily(15);
        a.playDaily(15, false);
        a.playDaily(15, false);
        expect(a.daily()?.status).toBe("lost");
      });
      await offline(b, () => b.playLeg("", 15));
      [runs, legs, tries] = [runs + 1, legs + 2, tries + 1];
      for (const pc of [a, b, a, b]) {
        await visit(pc);
        const [r = 0, l = 0, t = 0] = shown(pc);
        expect(r, `conflict ${i}: runs`).toBeLessThanOrEqual(runs);
        expect(l, `conflict ${i}: legs`).toBeLessThanOrEqual(legs);
        expect(t, `conflict ${i}: tries`).toBeLessThanOrEqual(tries);
      }
    }
    expect(a.texts()).toEqual(b.texts());
    expect(shown(a)[2]).toBeGreaterThan(0);
  });

  it("goes on counting after a conflict that came without another one of them", async () => {
    const { a, b } = await twoPcs();
    await visit(a, () => a.playDaily(15));
    await visit(b);
    await offline(b, () => b.playLeg("", 15));
    await offline(a, () => a.playLeg("", 16));
    for (const pc of [b, a, b]) await visit(pc);
    await visit(a, () => a.playDaily(15));
    expect(shown(a)).toEqual([2, 4, 1, 2]);
  });

  it("brings nothing back that a reset on another PC took away", async () => {
    const { a, b } = await twoPcs();
    await offline(a, () => {
      for (let i = 0; i < 3; i++) a.playDaily(15);
    });
    await visit(b, () => {
      b.reset();
      b.playDaily(15);
    });
    const after = b.texts();
    await visit(a);
    expect(a.texts()).toEqual(after);
    expect(shown(a)).toEqual([1, 1, 1, 1]);
    // It can be played on, and doesn't count, not even its score, with its backup neither.
    await visit(a, () => a.playDaily(15));
    await visit(a);
    expect(a.daily()?.results).toHaveLength(4);
    expect(shown(a)).toEqual([1, 1, 1, 1]);
    // The other PC's, from after the reset, goes on counting.
    await visit(b, () => b.playDaily(15));
    await visit(a, () => a.playDaily(15, true, true));
    expect(shown(a)).toEqual([2, 3, 2, 2]);
  });

  it("stays from before a reset wherever the game stops as it hears of that", async () => {
    let stops = 0;
    for (; ; stops++) {
      const { a, b } = await twoPcs();
      await offline(a, () => {
        for (let i = 0; i < 3; i++) a.playDaily(15);
      });
      const before = shown(a);
      await visit(b, () => b.reset());
      a.download();
      const at = `stopped at ${stops}`;
      try {
        await a.start({ stopAt: stops });
        break;
      } catch (error) {
        if (!(error instanceof Stopped)) throw error;
      }
      // The next start has no Steam: all of it is as before, or all of it is reset.
      await a.start({ sync: false });
      expect([before, [0, 0, 0, 0]], at).toContainEqual(shown(a));
      await visit(a);
      await visit(a);
      expect(shown(a), at).toEqual([0, 0, 0, 0]);
      expect(a.daily()?.results, at).toHaveLength(3);
    }
    expect(stops).toBeGreaterThanOrEqual(8);
  });
});

describe("files that can't be used", { timeout: 30_000 }, () => {
  it("sends good saves over a damaged copy in the cloud, and keeps that", async () => {
    const { a, b, server } = await twoPcs();
    const bad = damaged(server.text);
    server.text = bad;
    const good = a.texts();
    await visit(a);
    expect(a.texts()).toEqual(good);
    expect(decodeCloudSaves(server.text)).toMatchObject(good);
    expect(a.files.get("cloud.corrupt")).toBe(bad);
    await visit(b);
    expect(b.texts()).toEqual(good);
  });

  it("takes the cloud's saves when the ones here are damaged, with their backups", async () => {
    const { a } = await twoPcs();
    await visit(a, () => a.playLeg("", 15));
    const good = a.texts();
    for (const name of SAVES) a.files.set(name, "damaged");
    await visit(a);
    expect(a.texts()).toEqual(good);
    expect(a.files.get("profile.corrupt.1")).toBe("damaged");
  });

  it("doesn't bring back a run whose end was in the damaged file", async () => {
    const { a } = await twoPcs();
    await a.start({ sync: false });
    a.playLeg("", 15, false);
    for (const name of ["run", "run.backup"]) a.files.set(name, "damaged");
    await visit(a);
    expect(a.run()).toBeNull();
    expect(a.darts()).toBe(35);
  });

  it("takes a finished run away from the other PC, though its file is gone here", async () => {
    /** PC B, before it hears that the run it has too is over. */
    const unaware = async () => {
      const { a, b } = await twoPcs();
      await a.start({ sync: false });
      a.playLeg("", 15, false);
      for (const name of ["run", "run.backup"]) a.files.delete(name);
      await visit(a);
      b.download();
      return b;
    };
    const b = await unaware();
    const old = b.texts();
    await b.start();
    const whole = b.texts();
    expect(b.run()).toBeNull();
    expect(b.darts()).toBe(35);
    expect(Object.fromEntries(b.files)).not.toHaveProperty("run");
    expect(Object.fromEntries(b.files)).not.toHaveProperty(["run.backup"]);
    b.playLeg("next", 9);
    expect(b.run()).toMatchObject({ seed: "next", number: 2 });
    // Wherever that stops, the page has the old pair or the new one, and the next start ends it.
    let stops = 0;
    for (; ; stops++) {
      const pc = await unaware();
      const at = `stopped at ${stops}`;
      try {
        await pc.start({ stopAt: stops });
        break;
      } catch (error) {
        if (!(error instanceof Stopped)) throw error;
      }
      await pc.start({ sync: false });
      expect([old, whole], at).toContainEqual(pc.texts());
      await pc.start();
      expect(pc.texts(), at).toEqual(whole);
    }
    // The state twice, and both saves with their backups.
    expect(stops).toBeGreaterThanOrEqual(6);
  });

  it("doesn't let an old backup replace the newer saves in the cloud", async () => {
    const { a, b } = await twoPcs();
    await visit(a, () => a.playLeg("", 15));
    const good = a.texts();
    a.files.set("run", "damaged");
    a.files.set("profile", "damaged");
    await visit(a);
    await visit(b);
    for (const pc of [a, b]) expect(pc.texts()).toEqual(good);
  });

  it("brings back what was lost while Steam was off", async () => {
    const { a, b } = await twoPcs();
    for (const name of SAVES) a.files.set(name, "damaged");
    await a.start({ sync: false });
    a.playLeg("after", 9);
    expect(a.darts()).toBe(9);
    await visit(a);
    await visit(b);
    for (const pc of [a, b]) expect(pc.darts()).toBe(20);
    expect(b.texts()).toEqual(a.texts());
  });

  it("doesn't let a restored old folder replace a run that came further, or lose either", async () => {
    const { a, b, server } = await twoPcs();
    const old = [...a.files];
    await visit(a, () => {
      a.playLeg("", 15);
      a.playLeg("", 16);
    });
    const good = a.texts();
    // Only the saves are put back, or also what the bridge knows of the cloud.
    for (const states of ["kept", "gone"]) {
      a.files.clear();
      for (const [name, text] of old) a.files.set(name, text);
      if (states === "gone") a.forget();
      await visit(a);
      expect(a.texts(), states).toEqual(good);
      expect(decodeCloudSaves(server.text ?? ""), states).toMatchObject(good);
    }
    await visit(b);
    expect(b.texts()).toEqual(good);
  });

  it("doesn't send saves that have lost something, or that can't be read", async () => {
    const { a } = await twoPcs();
    await visit(a, () => {
      a.playLeg("", 15, false);
      a.playLeg("next", 16);
    });
    const cloud = a.steam.text;
    const profile = a.files.get("profile") ?? "";
    a.files.set("profile", encodeProfile(NEW_PROFILE));
    await a.send();
    expect(lastOf(a)).toContain("lost something");
    a.files.set("profile", damaged(profile));
    await a.send();
    expect(lastOf(a)).toContain("checksum");
    a.files.set("profile", profile);
    a.files.set("run", damaged(a.files.get("run")));
    await a.send();
    expect(lastOf(a)).toContain("checksum");
    expect(a.steam.text).toBe(cloud);
  });

  it.each(["run", "profile"] as const)(
    "leaves both sides alone when the %s here is newer",
    async (file) => {
      const { a, b } = await twoPcs();
      await visit(b, () => b.playLeg("", 15));
      a.download();
      a.files.set(file, fromNewerGame(a.files.get(file)));
      const before = everything(a);
      await a.start();
      expect(lastOf(a)).toMatch(/^failed: .*newer/);
      expect(everything(a)).toEqual(before);
    },
  );

  it.each(["run", "profile", "file"] as const)(
    "leaves both sides alone when the cloud's %s is newer",
    async (part) => {
      const { a, server } = await twoPcs();
      const cloud = decodeCloudSaves(server.text ?? "");
      const history = [...cloud.history, { session: "newer", n: 1 }];
      server.text =
        part === "file"
          ? fromNewerGame(server.text)
          : encodeCloudSaves({ ...cloud, history, [part]: fromNewerGame(cloud[part]) });
      a.download();
      const before = everything(a);
      await a.start();
      expect(lastOf(a)).toMatch(/^failed: .*newer/);
      expect(everything(a)).toEqual(before);
    },
  );

  it("leaves both sides alone when the cloud's run has an upgrade this version doesn't", async () => {
    const { a, server } = await twoPcs();
    const cloud = decodeCloudSaves(server.text ?? "");
    const save = decodeRunSave(cloud.run ?? "", PLACEHOLDER_LADDER);
    const run = { ...save.run, unlocked: [...save.run.unlocked, "from-an-update"] };
    const history = [...cloud.history, { session: "newer", n: 1 }];
    server.text = encodeCloudSaves({ ...cloud, history, run: encodeRunSave({ ...save, run }) });
    a.download();
    const before = everything(a);
    await a.start();
    expect(lastOf(a)).toContain("from-an-update");
    expect(everything(a)).toEqual(before);
  });

  it("leaves both sides alone when the state is from a newer game", async () => {
    const { a, b } = await twoPcs();
    await visit(b, () => b.playLeg("", 15));
    a.download();
    a.states.set(SYNC_FILE, fromNewerGame(a.states.get(SYNC_FILE)));
    const before = everything(a);
    await a.start();
    expect(everything(a)).toEqual(before);
  });
});

describe("replacing the saves", { timeout: 60_000 }, () => {
  /** A PC with a conflict before it: both were played on, and the other side's pair stays. */
  const conflict = async () => {
    const { a, b } = await twoPcs();
    await offline(b, () => {
      b.playLeg("", 15, false);
      b.playLeg("on-b", 16);
    });
    await visit(a, () => {
      a.playLeg("", 30, false);
      a.playLeg("on-a", 31);
      a.playLeg("", 32);
    });
    b.download();
    return b;
  };

  it("ends the same wherever it stops, and shows the page the old pair or the new one", async () => {
    const [whole, before] = [await conflict(), await conflict()];
    const old = before.texts();
    await whole.start();
    expect(whole.run()?.seed).toBe("on-a");
    let stops = 0;
    for (; ; stops++) {
      const b = await conflict();
      const at = `stopped at ${stops}`;
      try {
        await b.start({ stopAt: stops });
        break;
      } catch (error) {
        if (!(error instanceof Stopped)) throw error;
      }
      // The next start has no Steam.
      await b.start({ sync: false });
      expect([old, whole.texts()], at).toContainEqual(b.texts());
      // The one after that stops in the same place, and only then all goes well.
      await b.start({ stopAt: stops }).catch((error) => expect(error).toBeInstanceOf(Stopped));
      await b.start();
      expect(b.texts(), at).toEqual(whole.texts());
      expect(b.kept("run"), at).toEqual(whole.kept("run"));
      expect(b.kept("profile"), at).toEqual(whole.kept("profile"));
      for (const name of SAVES) expect(b.files.get(name), at).toBe(whole.files.get(name));
    }
    // Two copies, the state twice, and both saves with their backups.
    expect(stops).toBeGreaterThanOrEqual(8);
  });

  it("ends the same whichever writes fail, and shows the page one whole pair until then", async () => {
    const [whole, before] = [await conflict(), await conflict()];
    const old = before.texts();
    await whole.start();
    for (let failFrom = 0; failFrom < 9; failFrom++) {
      for (const failUntil of [failFrom + 1, failFrom + 3, Number.POSITIVE_INFINITY]) {
        const b = await conflict();
        const at = `failed from ${failFrom} to ${failUntil}`;
        await b.start({ failFrom, failUntil });
        expect([old, whole.texts()], at).toContainEqual(b.texts());
        await b.start();
        expect(b.texts(), at).toEqual(whole.texts());
        expect(b.kept("run"), at).toEqual(whole.kept("run"));
        for (const name of SAVES) expect(b.files.get(name), at).toBe(whole.files.get(name));
      }
    }
  });

  it("goes on from the new pair while a file is still held", async () => {
    const b = await conflict();
    // The state is written after the two copies, and from then on nothing else is.
    await b.start({ failFrom: 3 });
    expect(b.run()?.seed).toBe("on-a");
    b.playLeg("", 33);
    await b.send();
    expect(b.darts()).toBe(20 + 30 + 31 + 32 + 33);
    await b.start({ sync: false });
    expect(b.run()?.results).toHaveLength(3);
    expect(b.darts()).toBe(20 + 30 + 31 + 32 + 33);
  });
});
