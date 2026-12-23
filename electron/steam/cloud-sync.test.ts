import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLACEHOLDER_LADDER } from "../../src/core/content/ladder";
import { encodeProfile } from "../../src/core/meta/profile-save";
import { createRng } from "../../src/core/rng";
import { decodeRunSave, encodeRunSave } from "../../src/core/run/save";
import { encodeSaveFile } from "../../src/core/save-file";
import { createRunGame } from "../../src/render/run-scene";
import { createPc, type FakePc, Stopped } from "../testing/players-pcs";
import { decodeCloudSaves, encodeCloudSaves } from "./cloud-files";
import { MAX_CONFLICT_COPIES } from "./cloud-sync";

/** Two PCs of a player who won a leg of 20 darts on the first and then started the second. */
function twoPcs() {
  const server = { text: null as string | null };
  const [a, b] = [createPc(server, "a"), createPc(server, "b")];
  a.start();
  a.playLeg("first", 20);
  a.send();
  a.upload();
  visit(b);
  return { server, a, b };
}

/** The game, started and left again on a PC that is online, with `play` in between. */
function visit(pc: FakePc, play: () => void = () => {}): void {
  pc.download();
  pc.start();
  play();
  pc.send();
  pc.upload();
}

/** Everything both sides of `pc` have, to see that nothing was touched. */
const everything = (pc: FakePc) => ({
  saves: [...pc.saves.files],
  cloud: pc.steam.text,
});

/** `text`, a save file of any kind, as a game of a later version would write it. */
function fromNewerGame(text: string): string {
  const { format, version, data } = JSON.parse(text);
  return encodeSaveFile({ format, version: version + 1 }, { ...data, more: true });
}

const damaged = (text: string | null): string => (text ?? "").replace(/\d/, (d) => `${9 - +d}`);

describe("one side has changed", () => {
  it("gives a new PC the run and the profile", () => {
    const { a, b } = twoPcs();
    expect(b.saves.files.get("run")).toBe(a.saves.files.get("run"));
    expect(b.saves.files.get("profile")).toBe(a.saves.files.get("profile"));
    expect(b.darts()).toBe(20);
  });

  it("takes what was played elsewhere, and keeps the replaced saves as the backup", () => {
    const { a, b } = twoPcs();
    const before = b.saves.files.get("run");
    visit(a, () => a.playLeg("", 15));
    visit(b);
    expect(b.darts()).toBe(35);
    expect(b.run()?.results).toHaveLength(2);
    expect(b.saves.files.get("run.backup")).toBe(before);
    expect(b.kept("run")).toEqual([]);
    expect(b.kept("profile")).toEqual([]);
  });

  it("sends what was played without Steam at the next start", () => {
    const { a, b } = twoPcs();
    a.startWithoutSteam();
    a.playLeg("", 15);
    visit(a);
    visit(b);
    expect(b.darts()).toBe(35);
  });

  it("never lets an older copy of the cloud replace newer progress", () => {
    const { a, b, server } = twoPcs();
    const old = server.text;
    visit(a, () => a.playLeg("", 15));
    const run = a.saves.files.get("run");
    // Steam brings the old copy back, for example because the player picked it when it asked.
    server.text = old;
    visit(a);
    expect(a.darts()).toBe(35);
    expect(a.saves.files.get("run")).toBe(run);
    // The cloud has the newer one again.
    visit(b);
    expect(b.darts()).toBe(35);
  });

  it("carries a reset to the other PC, with a copy of what it took away", () => {
    const { a, b } = twoPcs();
    const before = b.saves.files.get("profile");
    visit(a, () => a.reset());
    visit(b);
    expect(b.darts()).toBe(0);
    expect(b.kept("profile")).toEqual([before]);
    visit(a);
    expect(a.darts()).toBe(0);
  });

  it("writes nothing when nothing has changed", () => {
    const { a } = twoPcs();
    visit(a);
    const files = [...a.saves.files, ...a.states.files];
    const cloud = a.steam.text;
    a.start();
    a.send();
    a.send();
    expect([...a.saves.files, ...a.states.files]).toEqual(files);
    expect(a.steam.text).toBe(cloud);
  });

  it("carries a run in the middle of a leg over as it is", () => {
    const { a, b } = twoPcs();
    const file = "src/core/run/fixtures/run-v10.save";
    const text = readFileSync(file, "utf8");
    expect(decodeRunSave(text, PLACEHOLDER_LADDER).leg).not.toBeNull();
    visit(a, () => a.saves.write("run", text));
    visit(b);
    expect(b.saves.files.get("run")).toBe(text);
  });
});

describe("both sides have changed", () => {
  it("adds up what both played, keeps the run that came further and a copy of the rest", () => {
    const { a, b } = twoPcs();
    b.start();
    b.playLeg("", 30, false);
    b.playLeg("on-b", 31);
    const theirs = [b.saves.files.get("run"), b.saves.files.get("profile")];
    visit(a, () => {
      a.playLeg("", 15);
      a.playLeg("", 16);
    });
    const ours = a.saves.files.get("profile");

    visit(b);
    expect(b.darts()).toBe(20 + 30 + 31 + 15 + 16);
    expect(b.profile().totals).toMatchObject({ runs: 2, legsWon: 4, legsLost: 1, runsLost: 1 });
    expect(b.run()).toMatchObject({ seed: "first", number: 1, status: "playing" });
    expect(b.run()?.results).toHaveLength(3);
    expect(b.kept("run")).toEqual([theirs[0]]);
    expect(b.kept("profile").sort()).toEqual([ours, theirs[1]].sort());

    visit(a);
    expect(a.profile()).toEqual(b.profile());
    expect(a.run()).toEqual(b.run());
  });

  it("goes on counting the run that stays, under a number of its own", () => {
    const { a, b } = twoPcs();
    b.start();
    b.playLeg("", 30, false);
    b.playLeg("on-b", 31);
    b.playLeg("", 32);
    visit(a, () => {
      a.playLeg("", 15, false);
      a.playLeg("on-a", 16);
    });
    visit(b, () => {
      expect(b.run()).toMatchObject({ seed: "on-b", number: 3 });
      b.playLeg("", 33);
    });
    expect(b.profile().totals).toMatchObject({ darts: 20 + 30 + 31 + 32 + 33 + 15 + 16, runs: 3 });
    expect(b.kept("run").map((t) => decodeRunSave(t, PLACEHOLDER_LADDER).run.seed)).toEqual([
      "on-a",
    ]);
  });

  it("goes on counting it after the other PC has played more runs than a profile remembers", () => {
    const { a, b } = twoPcs();
    b.start();
    for (const darts of [30, 31, 32]) b.playLeg("", darts);
    visit(a, () => {
      for (let i = 0; i < 12; i++) a.playLeg(`on-a-${i}`, 10, false);
    });
    visit(b, () => b.playLeg("", 33));
    expect(b.run()?.number).toBeGreaterThan(b.profile().counted.floor);
    expect(b.darts()).toBe(20 + 30 + 31 + 32 + 33 + 120);
  });

  it("keeps a run that is still being played rather than one that is over", () => {
    const { a, b } = twoPcs();
    b.start();
    for (const darts of [30, 31, 32]) b.playLeg("", darts);
    b.playLeg("", 33, false);
    visit(a, () => a.playLeg("", 15));
    visit(b);
    expect(b.run()).toMatchObject({ status: "playing" });
    expect(b.run()?.results).toHaveLength(2);
    // The leg that ended the run on the other PC can still be won here, and counts as a new one.
    visit(b, () => b.playLeg("", 16));
    expect(b.darts()).toBe(20 + 30 + 31 + 32 + 33 + 15 + 16);
  });

  it("joins two PCs that both had saves before they were ever synced", () => {
    const server = { text: null };
    const [a, b] = [createPc(server, "a"), createPc(server, "b")];
    a.startWithoutSteam();
    a.playLeg("on-a", 20);
    b.startWithoutSteam();
    b.playLeg("on-b", 30);
    visit(a);
    visit(b);
    visit(a);
    expect(a.darts()).toBe(50);
    expect(a.profile()).toEqual(b.profile());
  });

  it("counts nothing twice when nobody knows what both had in common", () => {
    const { a, b } = twoPcs();
    visit(a, () => a.playLeg("", 15));
    b.start();
    b.playLeg("", 30);
    b.forget();
    visit(b);
    // The 20 they shared, and the higher of the 15 and the 30.
    expect(b.darts()).toBe(50);
    visit(a);
    expect(a.darts()).toBe(50);
  });

  it("leaves a reset in force, and counts what the other PC played since", () => {
    const { a, b } = twoPcs();
    b.start();
    b.playLeg("", 30, false);
    b.playLeg("on-b", 31);
    visit(a, () => a.reset());
    visit(b);
    expect(b.darts()).toBe(61);
    visit(a);
    expect(a.darts()).toBe(61);
  });

  it("makes room for the newest copies", () => {
    const { a, b } = twoPcs();
    for (let i = 0; i < 10; i++) {
      b.start();
      b.playLeg(`on-b-${i}`, 20, false);
      visit(a, () => a.playLeg(`on-a-${i}`, 20, false));
      visit(b);
      visit(a);
    }
    const files = b.saves.files;
    expect(b.kept("run")).toHaveLength(MAX_CONFLICT_COPIES);
    const seeds = [1, 2].map(
      (n) => decodeRunSave(files.get(`run.conflict.${n}`) ?? "", PLACEHOLDER_LADDER).run.seed,
    );
    expect(seeds).toEqual(["on-a-9", "on-a-8"]);
    expect(b.darts()).toBe(20 + 400);
  });

  it("gives the page a run it goes on with, without counting anything again", () => {
    const { a, b } = twoPcs();
    b.start();
    b.playLeg("", 30, false);
    b.playLeg("on-b", 31);
    b.playLeg("", 32);
    visit(a, () => {
      a.playLeg("", 15, false);
      a.playLeg("on-a", 16);
    });
    visit(b);
    const counted = b.profile().totals;
    const game = createRunGame("page", { storage: b.saves, start: "title" });
    game.flush();
    expect(b.run()).toMatchObject({ seed: "on-b", number: 3 });
    expect(b.profile().totals).toEqual(counted);
  });
});

describe("files that can't be used", () => {
  it("sends good saves over a damaged copy in the cloud, and keeps that", () => {
    const { a, b } = twoPcs();
    const bad = damaged(a.steam.text);
    a.steam.text = bad;
    a.start();
    expect(a.darts()).toBe(20);
    expect(decodeCloudSaves(a.steam.text ?? "").profile).toBe(a.saves.files.get("profile"));
    expect(a.saves.files.get("cloud.conflict.1")).toBe(bad);
    a.upload();
    visit(b);
    expect(b.darts()).toBe(20);
  });

  it("takes the cloud's saves when the ones here are damaged, with their backups", () => {
    const { a } = twoPcs();
    visit(a, () => a.playLeg("", 15));
    for (const name of ["run", "run.backup", "profile", "profile.backup"]) {
      a.saves.files.set(name, "damaged");
    }
    visit(a);
    expect(a.darts()).toBe(35);
    expect(a.run()?.results).toHaveLength(2);
    expect(a.saves.files.get("profile.corrupt.1")).toBe("damaged");
  });

  it("doesn't let a backup replace the newer saves in the cloud", () => {
    const { a, b } = twoPcs();
    visit(a, () => a.playLeg("", 15));
    a.saves.files.set("run", "damaged");
    a.saves.files.set("profile", "damaged");
    visit(a);
    visit(b);
    for (const pc of [a, b]) {
      expect(pc.darts()).toBe(35);
      expect(pc.run()?.results).toHaveLength(2);
    }
  });

  it("brings back what was lost while Steam was off", () => {
    const { a, b } = twoPcs();
    for (const name of [...a.saves.files.keys()]) a.saves.files.set(name, "damaged");
    a.startWithoutSteam();
    a.saves.files.delete("run");
    a.playLeg("after", 9);
    expect(a.darts()).toBe(9);
    visit(a);
    expect(a.darts()).toBeGreaterThanOrEqual(20);
    visit(b);
    expect(b.darts()).toBe(a.darts());
  });

  it("doesn't send saves that have lost something, or that can't be read", () => {
    const { a } = twoPcs();
    visit(a);
    const cloud = a.steam.text;
    const profile = a.saves.files.get("profile") ?? "";
    a.saves.files.set("profile", encodeProfile({ ...a.profile(), achievements: [] }));
    expect(() => a.send()).toThrow("lost something");
    a.saves.files.set("profile", damaged(profile));
    expect(() => a.send()).toThrow("checksum");
    a.saves.files.set("profile", profile);
    a.saves.files.set("run", damaged(a.saves.files.get("run") ?? ""));
    expect(() => a.send()).toThrow("checksum");
    expect(a.steam.text).toBe(cloud);
  });

  it.each(["run", "profile"] as const)(
    "leaves both sides alone when the %s here is newer",
    (file) => {
      const { a, b } = twoPcs();
      visit(b, () => b.playLeg("", 15));
      a.download();
      a.saves.files.set(file, fromNewerGame(a.saves.files.get(file) ?? ""));
      const before = everything(a);
      expect(() => a.start()).toThrow("newer game");
      expect(everything(a)).toEqual(before);
    },
  );

  it.each(["run", "profile", "file"] as const)(
    "leaves both sides alone when the cloud's %s is newer",
    (part) => {
      const { a, server } = twoPcs();
      const cloud = decodeCloudSaves(server.text ?? "");
      const history = [...cloud.history, { session: "newer", n: 1 }];
      server.text =
        part === "file"
          ? fromNewerGame(server.text ?? "")
          : encodeCloudSaves({ ...cloud, history, [part]: fromNewerGame(cloud[part] ?? "") });
      a.download();
      const before = everything(a);
      expect(() => a.start()).toThrow("newer game");
      expect(everything(a)).toEqual(before);
    },
  );

  it("leaves both sides alone when the cloud's run has an upgrade this version doesn't", () => {
    const { a, server } = twoPcs();
    const cloud = decodeCloudSaves(server.text ?? "");
    const save = decodeRunSave(cloud.run ?? "", PLACEHOLDER_LADDER);
    const run = { ...save.run, unlocked: [...save.run.unlocked, "from-an-update"] };
    const history = [...cloud.history, { session: "newer", n: 1 }];
    server.text = encodeCloudSaves({ ...cloud, history, run: encodeRunSave({ ...save, run }) });
    a.download();
    const before = everything(a);
    expect(() => a.start()).toThrow("from-an-update");
    expect(everything(a)).toEqual(before);
  });

  it("leaves both sides alone while another program holds a save", () => {
    const { a, b } = twoPcs();
    visit(b, () => b.playLeg("", 15));
    a.download();
    const before = everything(a);
    const { read } = a.saves;
    a.saves.read = (name) => {
      if (name === "profile") throw new Error("EBUSY");
      return read(name);
    };
    expect(() => a.start()).toThrow("EBUSY");
    a.saves.read = read;
    expect(everything(a)).toEqual(before);
    a.start();
    expect(a.darts()).toBe(35);
  });

  it("changes nothing when Steam took too long", () => {
    const { a, b } = twoPcs();
    visit(b, () => b.playLeg("", 15));
    a.download();
    const before = everything(a);
    expect(() => a.start({ late: true })).toThrow("too long");
    expect(everything(a)).toEqual(before);
  });
});

describe("stopping in the middle", () => {
  it("ends the same wherever a start with a conflict stops", () => {
    const conflict = () => {
      const { a, b } = twoPcs();
      b.start();
      b.playLeg("", 30, false);
      b.playLeg("on-b", 31);
      b.playLeg("", 32);
      visit(a, () => {
        a.playLeg("", 15, false);
        a.playLeg("on-a", 16);
      });
      b.download();
      return b;
    };
    const whole = conflict();
    whole.start();
    let stops = 0;
    for (; ; stops++) {
      const b = conflict();
      try {
        b.start({ stopAt: stops });
        break;
      } catch (error) {
        if (!(error instanceof Stopped)) throw error;
      }
      // Once more in the same place, and then to the end.
      try {
        b.start({ stopAt: stops });
      } catch (error) {
        if (!(error instanceof Stopped)) throw error;
      }
      b.start();
      expect(b.profile(), `stopped at ${stops}`).toEqual(whole.profile());
      expect(b.run(), `stopped at ${stops}`).toEqual(whole.run());
      expect(b.kept("run")).toEqual(whole.kept("run"));
    }
    // The three copies, the state and both saves with their backups, and the upload.
    expect(stops).toBeGreaterThan(9);
  });

  /**
   * A player with three PCs who is often offline, whose game often stops in the middle of a sync, and
   * who picks either side when Steam asks. In the end every dart thrown counts once on all of them.
   * After some tangles of uploads that Steam threw away, nobody knows what two copies have in common.
   * Then fewer may count, but never more, and never less than a PC had shown.
   */
  it("counts every dart once, whatever happens in between", () => {
    let exact = 0;
    for (let round = 0; round < 30; round++) {
      const rng = createRng(`pcs-${round}`);
      const chance = (p: number): boolean => rng.next() < p;
      const upTo = (n: number): number => Math.floor(rng.next() * n);
      const { a, b, server } = twoPcs();
      const pcs = [a, b, createPc(server, "c")];
      visit(pcs[2] as FakePc);
      let thrown = 20;
      const orStopped = (work: () => void): boolean => {
        try {
          work();
          return false;
        } catch (error) {
          if (error instanceof Stopped) return true;
          throw error;
        }
      };
      for (let step = 0; step < 20; step++) {
        const pc = pcs[upTo(3)] as FakePc;
        const before = pc.darts();
        const online = chance(0.6);
        if (online) pc.download(chance(0.5) ? "cloud" : "this PC");
        if (chance(0.4)) orStopped(() => pc.start({ stopAt: upTo(9) }));
        pc.start();
        expect(pc.darts(), `round ${round}, step ${step}`).toBeGreaterThanOrEqual(before);
        for (let leg = upTo(4); leg > 0; leg--) {
          const darts = 9 + upTo(30);
          pc.playLeg(`${step}-${leg}`, darts, chance(0.6));
          thrown += darts;
          const stopAt = chance(0.2) ? upTo(3) : undefined;
          if (chance(0.7) && orStopped(() => pc.send(stopAt))) break;
        }
        if (online && chance(0.8)) pc.upload();
      }
      for (let i = 0; i < 3; i++) for (const pc of pcs) visit(pc);
      const [first, ...others] = pcs.map((pc) => pc.profile());
      for (const other of others) expect(other).toEqual(first);
      const lost = pcs.some((pc) => pc.log.some((m) => m.includes("isn't known")));
      if (lost) expect(a.darts(), `round ${round}`).toBeLessThanOrEqual(thrown);
      else expect(a.darts(), `round ${round}`).toBe(thrown);
      if (!lost) exact++;
    }
    expect(exact).toBeGreaterThan(15);
  }, 60_000);
});

it("keeps the run's own data when only its number changes", () => {
  const { a, b } = twoPcs();
  b.start();
  b.playLeg("", 30, false);
  b.playLeg("on-b", 31);
  b.playLeg("", 32);
  const before = decodeRunSave(b.saves.files.get("run") ?? "", PLACEHOLDER_LADDER);
  visit(a, () => {
    a.playLeg("", 15, false);
    a.playLeg("on-a", 16);
  });
  visit(b);
  const run = { ...before.run, number: 3 };
  expect(b.saves.files.get("run")).toBe(encodeRunSave({ ...before, run }));
});
