import { beforeAll, describe, expect, it } from "vitest";
import { CAREER } from "../core/career/game";
import { playOn } from "../core/career/match/fixtures";
import { dartInHand } from "../core/career/match/match";
import { restoreMatch, snapshotMatch } from "../core/career/match/save";
import { COUNTED_LEGS } from "../core/career/player/form";
import V1_BOARD from "../core/career/save/fixtures/career-v1-board.save?raw";
import V1_PUB from "../core/career/save/fixtures/career-v1-pub.save?raw";
import { CAREER_FORMAT, encodeCareer } from "../core/career/save/save";
import { newPlayer, practised } from "../core/career/testing/careers";
import { careerManager } from "../core/career/testing/manager";
import type { Career } from "../core/career/types";
import { checksumOf } from "../core/save-file";
import { CAREER_SLOT, type CareerSaveResult, careerSaves } from "./career-save";
import { PROFILE_SLOT } from "./profile-save";
import { DAILY_SLOT, RUN_SLOT } from "./run-save";
import { memorySaveStorage, type SaveStorage, slotFiles } from "./save-slot";

const FILES = slotFiles(CAREER_SLOT);
const manager = careerManager(CAREER);

/** The same career at four moments, each a step or more after the one before. */
let moments: readonly [Career, Career, Career, Career];
beforeAll(() => {
  const a = CAREER.create(newPlayer("a slot"));
  const on = (career: Career): Career => {
    let next = career;
    for (let i = 0; i < 6; i++) next = manager.step(next);
    return next;
  };
  const b = on(a);
  const c = on(b);
  moments = [a, b, c, on(c)];
});

/** The first half of a file, as a write that was cut off leaves it. */
const halved = (text: string): string => text.slice(0, text.length / 2);
/** The career's file of a game after this one. */
function newerFile(): string {
  const { format } = CAREER_FORMAT;
  const version = CAREER_FORMAT.version + 1;
  const data = { shape: "new" };
  const checksum = checksumOf(format, version, JSON.stringify(data));
  return JSON.stringify({ format, version, checksum, data });
}
/** The career a window got back when its save was refused. */
function given(result: CareerSaveResult): Career {
  if (result.ok || result.reason !== "elsewhere" || result.career === null) {
    throw new Error("no career was given back");
  }
  return result.career;
}
const COPY = FILES.corrupt[0] ?? "";

describe("the career's save slot", () => {
  it("loads what was saved, and keeps the save before as the backup", () => {
    const [a, b] = moments;
    const storage = memorySaveStorage();
    const saves = careerSaves(storage);
    expect(saves.load()).toEqual({ status: "empty", problems: [] });
    expect(saves.save(a)).toEqual({ ok: true });
    expect(saves.save(b)).toEqual({ ok: true });
    expect(storage.files.get(FILES.backup)).toBe(encodeCareer(a));
    const loaded = careerSaves(storage).load();
    expect(loaded).toMatchObject({ status: "loaded", from: "save", problems: [] });
    if (loaded.status === "loaded") expect(loaded.value).toEqual(b);
  });

  it("loads a career whose player has given up more matches than legs count", () => {
    const leaving = careerManager(CAREER, {
      matches: () => "play",
      play(career) {
        if (career.match === null) return career;
        const { match, rng } = restoreMatch(career.match.snapshot);
        const thrown = playOn(match, rng, (m) => m.play.phase === "flight" && dartInHand(m) === 0);
        return CAREER.giveUp(CAREER.keepMatch(career, snapshotMatch(thrown.match, rng)));
      },
    });
    let career = practised(moments[0]);
    const whole = career.playedLegs;
    const storage = memorySaveStorage();
    const saves = careerSaves(storage);
    while (career.playedLegs.length < COUNTED_LEGS + 5) career = leaving.step(career);
    // None of the legs they have finished made room for one they left.
    expect(career.playedLegs.slice(0, COUNTED_LEGS)).toEqual(whole);
    expect(saves.save(career)).toEqual({ ok: true });
    expect(saves.prove()).toBe(true);
    const loaded = careerSaves(storage).load();
    expect(loaded).toMatchObject({ status: "loaded", from: "save", problems: [] });
    if (loaded.status === "loaded") expect(loaded.value).toEqual(career);
  }, 60_000);

  it("loads a match whose start the first builds with a throw at the bull have settled", () => {
    const found: Career[] = [];
    const player = careerManager(CAREER, {
      matches: () => "play",
      play(career) {
        found.push(career);
        return CAREER.giveUp(career);
      },
    });
    for (let career = moments[0]; found.length === 0; ) career = player.step(career);
    const [career] = found;
    if (career?.match == null) throw new Error("no match is at the board");
    const { match, rng } = restoreMatch(career.match.snapshot);
    const settled = CAREER.keepMatch(career, snapshotMatch(match, rng, true));
    if (settled.match === null) throw new Error("the match isn't kept");
    // They wrote the mark into the version before it.
    const snapshot = { ...settled.match.snapshot, version: 1 as const };
    const theirs = encodeCareer({ ...settled, match: { ...settled.match, snapshot } });
    expect(theirs).not.toBe(encodeCareer(settled));
    const storage = memorySaveStorage({ [FILES.save]: theirs });
    const saves = careerSaves(storage);
    const loaded = saves.load();
    expect(loaded).toMatchObject({ status: "loaded", from: "save", problems: [] });
    expect(loaded.status === "loaded" && loaded.value).toEqual(settled);
    expect(storage.files.get(FILES.save)).toBe(theirs);
    // It goes on from there, with theirs as the backup.
    expect(saves.save(settled)).toEqual({ ok: true });
    expect(storage.files.get(FILES.save)).toBe(encodeCareer(settled));
    expect(storage.files.get(FILES.backup)).toBe(theirs);
  });

  it("goes on with a career of version 1, and keeps its file as the backup", () => {
    const storage = memorySaveStorage({ [FILES.save]: V1_BOARD, [FILES.backup]: V1_PUB });
    const saves = careerSaves(storage);
    const loaded = saves.load();
    expect(loaded).toMatchObject({ status: "loaded", from: "save", problems: [] });
    if (loaded.status !== "loaded") throw new Error("it wasn't loaded");
    // Looking changes neither file.
    expect(Object.fromEntries(storage.files)).toEqual({
      [FILES.save]: V1_BOARD,
      [FILES.backup]: V1_PUB,
    });
    const next = CAREER.giveUp(loaded.value);
    expect(saves.save(next)).toEqual({ ok: true });
    expect(saves.prove()).toBe(true);
    expect(storage.files.get(FILES.save)).toBe(encodeCareer(next));
    expect(storage.files.get(FILES.backup)).toBe(V1_BOARD);
    // Should the new file be lost, the career goes on from the old one.
    storage.files.set(FILES.save, halved(encodeCareer(next)));
    const again = careerSaves(storage).load();
    expect(again).toMatchObject({ status: "loaded", from: "backup" });
    expect(again.status === "loaded" && again.value).toEqual(loaded.value);
  });

  it("goes on from the backup when the save is damaged, and keeps both", () => {
    const [a, b, c] = moments;
    const damaged = halved(encodeCareer(b));
    const storage = memorySaveStorage({ [FILES.save]: damaged, [FILES.backup]: encodeCareer(a) });
    const saves = careerSaves(storage);
    const loaded = saves.load();
    expect(loaded).toMatchObject({ status: "loaded", from: "backup" });
    if (loaded.status === "loaded") expect(loaded.value).toEqual(a);
    expect(storage.files.get(FILES.save)).toBe(damaged);
    expect(storage.files.get(COPY)).toBe(damaged);
    // The next save doesn't put the damaged one in the good backup's place.
    expect(saves.save(c)).toEqual({ ok: true });
    expect(storage.files.get(FILES.backup)).toBe(encodeCareer(a));
    expect(storage.files.get(FILES.save)).toBe(encodeCareer(c));
  });

  it("goes on from the backup when the save is whole and its parts don't fit together", () => {
    const [a, b] = moments;
    const { format, version } = CAREER_FORMAT;
    const { data } = JSON.parse(encodeCareer(b));
    const text = JSON.stringify({ ...data, money: { ...data.money, account: -5 } });
    const wrong = JSON.stringify({
      format,
      version,
      checksum: checksumOf(format, version, text),
      data: JSON.parse(text),
    });
    const storage = memorySaveStorage({ [FILES.save]: wrong, [FILES.backup]: encodeCareer(a) });
    expect(careerSaves(storage).load()).toMatchObject({ status: "loaded", from: "backup" });
    expect(storage.files.get(COPY)).toBe(wrong);
  });

  it("never makes a backup of a career that can't be loaded", () => {
    const [a, b, c, d] = moments;
    // Whole files both, whose careers no game could read.
    const broken = (career: Career): Career => ({ ...career, freshness: 500 });
    for (const proves of [false, true]) {
      const storage = memorySaveStorage();
      const saves = careerSaves(storage);
      saves.save(a);
      expect(saves.prove()).toBe(true);
      expect(saves.save(broken(b))).toEqual({ ok: true });
      if (proves) expect(saves.prove()).toBe(false);
      // From then on they are read before they are written, so they take no copies' places.
      for (let i = 0; i < 12; i++) {
        const more = { ...broken(c), step: c.step + i };
        expect(saves.save(more)).toMatchObject({ ok: false, reason: "invalid" });
        expect(storage.files.get(FILES.backup)).toBe(encodeCareer(a));
      }
      expect(storage.files.get(FILES.save)).toBe(encodeCareer(broken(b)));
      expect(FILES.corrupt.filter((name) => storage.files.has(name))).toEqual([COPY]);
      const loaded = careerSaves(storage).load();
      expect(loaded).toMatchObject({ status: "loaded", from: "backup" });
      if (loaded.status === "loaded") expect(loaded.value).toEqual(a);
      // The next good one goes in beside it, and is the backup after that.
      expect(saves.save(c)).toEqual({ ok: true });
      expect(storage.files.get(FILES.backup)).toBe(encodeCareer(a));
      expect(saves.save(d)).toEqual({ ok: true });
      expect(storage.files.get(FILES.backup)).toBe(encodeCareer(c));
      expect(storage.files.get(COPY)).toBe(encodeCareer(broken(b)));
      // Nor is every save read back for good, which takes too long between two darts.
      expect(saves.save(broken(d))).toEqual({ ok: true });
    }
  });

  it("keeps the good backup when the same window loads after saving one that can't be loaded", () => {
    const [a, b, c, d] = moments;
    const broken = encodeCareer({ ...b, freshness: 500 });
    for (const proves of [false, true]) {
      const storage = memorySaveStorage();
      const saves = careerSaves(storage);
      saves.save(a);
      expect(saves.save({ ...b, freshness: 500 })).toEqual({ ok: true });
      if (proves) expect(saves.prove()).toBe(false);
      const loaded = saves.load();
      expect(loaded).toMatchObject({ status: "loaded", from: "backup" });
      if (loaded.status === "loaded") expect(loaded.value).toEqual(a);
      expect(saves.save(c)).toEqual({ ok: true });
      expect(storage.files.get(FILES.save)).toBe(encodeCareer(c));
      expect(storage.files.get(FILES.backup)).toBe(encodeCareer(a));
      expect(storage.files.get(COPY)).toBe(broken);
      expect(saves.save(d)).toEqual({ ok: true });
      expect(storage.files.get(FILES.backup)).toBe(encodeCareer(c));
    }
  });

  it("leaves a newer game's career alone", () => {
    const [a] = moments;
    const newer = newerFile();
    const storage = memorySaveStorage({ [FILES.save]: newer });
    const saves = careerSaves(storage);
    expect(saves.load().status).toBe("newer");
    expect(saves.readOnly).toBe(true);
    for (const over of [false, true]) {
      expect(saves.save(a, { over })).toMatchObject({ ok: false, reason: "read-only" });
    }
    // Also when it turns up while the career is played.
    const playing = memorySaveStorage();
    const mine = careerSaves(playing);
    mine.save(a);
    playing.files.set(FILES.save, newer);
    expect(mine.save(moments[1])).toMatchObject({ ok: false, reason: "read-only" });
    expect([...storage.files.values(), playing.files.get(FILES.save)]).toEqual([newer, newer]);
  });

  it("saves again once a load finds the newer game's career gone, and nothing while it is there", () => {
    const [, b, c, d] = moments;
    const newer = newerFile();
    // Whether what it saved before that could be read back or not.
    for (const before of [b, { ...b, freshness: 500 }]) {
      const storage = memorySaveStorage();
      const saves = careerSaves(storage);
      expect(saves.save(before)).toEqual({ ok: true });
      expect(saves.prove()).toBe(before === b);
      storage.files.set(FILES.save, newer);
      for (let i = 0; i < 2; i++) {
        expect(saves.load().status).toBe("newer");
        for (const over of [false, true]) {
          expect(saves.save(d, { over })).toMatchObject({ ok: false, reason: "read-only" });
        }
        expect(storage.files.get(FILES.save)).toBe(newer);
      }
      storage.files.set(FILES.save, encodeCareer(c));
      expect(saves.load()).toMatchObject({ status: "loaded", value: { step: c.step } });
      expect(saves.save(d)).toEqual({ ok: true });
      expect(storage.files.get(FILES.save)).toBe(encodeCareer(d));
      expect(storage.files.get(FILES.backup)).toBe(encodeCareer(c));
    }
  });

  it("saves the next change once a newer game's career that came in meanwhile has gone", () => {
    const [a, b, c] = moments;
    const newer = newerFile();
    // Back to the career before it, to nothing at all, or to one that another window has gone on with.
    for (const then of ["mine", "nothing", "theirs"] as const) {
      const storage = memorySaveStorage();
      const saves = careerSaves(storage);
      expect(saves.save(a)).toEqual({ ok: true });
      storage.files.set(FILES.save, newer);
      for (const over of [false, true, false]) {
        expect(saves.save(b, { over })).toMatchObject({ ok: false, reason: "read-only" });
        expect(Object.fromEntries(storage.files)).toEqual({ [FILES.save]: newer });
      }
      if (then === "nothing") storage.files.delete(FILES.save);
      else storage.files.set(FILES.save, encodeCareer(then === "mine" ? a : c));
      const kept = saves.save(b);
      if (then === "theirs") {
        expect(given(kept)).toMatchObject({ step: c.step });
        expect(storage.files.get(FILES.save)).toBe(encodeCareer(c));
      } else {
        expect(kept).toEqual({ ok: true });
        expect(storage.files.get(FILES.save)).toBe(encodeCareer(b));
      }
    }
  });

  it("writes none of the other saves' files", () => {
    const others = [RUN_SLOT, DAILY_SLOT, PROFILE_SLOT].flatMap((slot) => {
      const { save, backup } = slotFiles(slot);
      return [save, backup];
    });
    const before = Object.fromEntries(others.map((name) => [name, `what is in ${name}`]));
    const storage = memorySaveStorage(before);
    const saves = careerSaves(storage);
    saves.load();
    for (const career of moments) saves.save(career);
    saves.save(moments[0], { over: true });
    for (const name of others) expect(storage.files.get(name)).toBe(before[name]);
    const own = [...storage.files.keys()].filter((name) => !others.includes(name));
    expect(own.every((name) => name.startsWith(CAREER_SLOT))).toBe(true);
  });
});

describe("one window", () => {
  it("goes on over its own backup when the save is damaged, however often", () => {
    const [a, b, c, d] = moments;
    const damage = (storage: ReturnType<typeof memorySaveStorage>): void => {
      storage.files.set(FILES.save, halved(encodeCareer(d)));
    };
    const storage = memorySaveStorage();
    const saves = careerSaves(storage);
    saves.save(a);
    saves.save(b);
    // The backup stays the first one through all of it.
    for (const career of [c, d, manager.step(d), c, d]) {
      damage(storage);
      expect(saves.save(career)).toEqual({ ok: true });
      expect(storage.files.get(FILES.save)).toBe(encodeCareer(career));
      expect(storage.files.get(FILES.backup)).toBe(encodeCareer(a));
    }

    // Also over one it has only loaded, or has been given back.
    const other = careerSaves(storage);
    other.load();
    other.save(a);
    damage(storage);
    expect(other.save(b)).toEqual({ ok: true });
    const mine = manager.step(given(saves.save(c)));
    expect(saves.save(mine)).toEqual({ ok: true });
    damage(storage);
    expect(saves.save(manager.step(mine))).toEqual({ ok: true });
  });

  it("knows its own in the backup after it has loaded again", () => {
    const [a, b, c, d] = moments;
    const damage = (storage: ReturnType<typeof memorySaveStorage>): void => {
      storage.files.set(FILES.save, halved(encodeCareer(d)));
    };
    // What another window has made of its own, which is the backup then.
    const storage = memorySaveStorage();
    const saves = careerSaves(storage);
    saves.save(a);
    const other = careerSaves(storage);
    other.load();
    other.save(b);
    saves.load();
    damage(storage);
    expect(saves.save(c)).toEqual({ ok: true });
    // And what it has saved itself, however often it looks.
    const again = memorySaveStorage();
    const one = careerSaves(again);
    one.save(a);
    one.save(b);
    for (let i = 0; i < 2; i++) one.load();
    damage(again);
    expect(one.save(c)).toEqual({ ok: true });
  });
});

describe("two windows", () => {
  it("have the save before as the backup, also when the other has gone back to an old one", () => {
    const [start] = moments;
    const step = (n: number): Career => ({ ...start, step: start.step + n });
    const storage = memorySaveStorage();
    const [one, two] = [careerSaves(storage), careerSaves(storage)];
    for (const n of [0, 1]) expect(one.save(step(n))).toEqual({ ok: true });
    two.load();
    for (const n of [2, 3, 0]) expect(two.save(step(n))).toEqual({ ok: true });
    expect(storage.files.get(FILES.backup)).toBe(encodeCareer(step(3)));
    expect(one.load()).toMatchObject({ value: { step: start.step } });
    expect(one.save(step(4))).toEqual({ ok: true });
    expect(storage.files.get(FILES.save)).toBe(encodeCareer(step(4)));
    expect(storage.files.get(FILES.backup)).toBe(encodeCareer(step(0)));
  });

  it("make the save before the backup, when it is one they have backed up before the other did", () => {
    const [a, b, c, d] = moments;
    // Whether the one in between can be read back or not.
    for (const between of [b, { ...b, freshness: 500 }]) {
      const storage = memorySaveStorage();
      const [one, two] = [careerSaves(storage), careerSaves(storage)];
      one.save(a);
      expect(one.save(between)).toEqual({ ok: true });
      expect(storage.files.get(FILES.backup)).toBe(encodeCareer(a));
      expect(two.save(c)).toMatchObject({ reason: "elsewhere" });
      expect(two.save(c, { over: true })).toEqual({ ok: true });
      expect(two.save(a)).toEqual({ ok: true });
      expect(storage.files.get(FILES.backup)).toBe(encodeCareer(c));
      expect(one.prove()).toBe(between === b);
      expect(given(one.save(d))).toMatchObject(a);
      expect(one.save(d, { over: true })).toEqual({ ok: true });
      expect(storage.files.get(FILES.backup)).toBe(encodeCareer(a));
    }
  });

  it("never lose what the other has played", () => {
    const [a, b, c, d] = moments;
    const storage = memorySaveStorage();
    const one = careerSaves(storage);
    one.save(a);
    const two = careerSaves(storage);
    expect(two.load().status).toBe("loaded");
    expect(two.save(c)).toEqual({ ok: true });
    // The first window is behind and doesn't know. Its save is refused, and it gets the newer career.
    const refused = one.save(b);
    expect(refused).toMatchObject({ ok: false, reason: "elsewhere", career: c });
    expect(storage.files.get(FILES.save)).toBe(encodeCareer(c));
    // Asking again with the old career, or one made from it, changes nothing.
    for (const old of [b, a, manager.step(b)]) {
      expect(one.save(old)).toMatchObject({ ok: false, reason: "elsewhere", career: c });
      expect(storage.files.get(FILES.save)).toBe(encodeCareer(c));
    }
    // With what it was given it can go on, and now the second window is the one behind.
    const further = manager.step(manager.step(given(refused)));
    expect(one.save(further)).toEqual({ ok: true });
    expect(storage.files.get(FILES.save)).toBe(encodeCareer(further));
    expect(two.save(d)).toMatchObject({ ok: false, reason: "elsewhere" });
    expect(two.save(d, { over: true })).toEqual({ ok: true });
    expect(two.save(c)).toEqual({ ok: true });
  });

  it("go on with the last career they were given, and not with one from before", () => {
    const [a, b, c, d] = moments;
    const storage = memorySaveStorage();
    const [one, two] = [careerSaves(storage), careerSaves(storage)];
    one.save(a);
    two.load();
    two.save(b);
    const first = given(one.save(a));
    two.save(c);
    expect(one.save(first)).toMatchObject({ ok: false, reason: "elsewhere", career: c });
    expect(one.save(first)).toMatchObject({ ok: false, reason: "elsewhere", career: c });
    // A load is an answer, too: it says what is there now.
    expect(one.load().status).toBe("loaded");
    expect(one.save(d)).toEqual({ ok: true });
  });

  it("keep refusing while what the other wrote can't be read", () => {
    const [a, b] = moments;
    const storage = memorySaveStorage();
    const one = careerSaves(storage);
    one.save(a);
    storage.files.set(FILES.save, halved(encodeCareer(b)));
    for (let i = 0; i < 2; i++) {
      expect(one.save(b)).toEqual({ ok: false, reason: "elsewhere", career: null });
    }
    expect(one.save(b, { over: true })).toEqual({ ok: true });
  });

  it("don't save over a file that was held a moment ago", () => {
    const [a, b, c] = moments;
    const files = memorySaveStorage();
    let held = 0;
    const storage: SaveStorage = {
      ...files,
      read: (name, haste) => {
        if (held-- > 0) throw new Error("another program has the file");
        return files.read(name, haste);
      },
    };
    const one = careerSaves(storage);
    one.save(a);
    const two = careerSaves(files);
    two.load();
    two.save(c);
    held = 1;
    expect(one.save(b)).toMatchObject({ ok: false, reason: "storage" });
    expect(files.files.get(FILES.save)).toBe(encodeCareer(c));
    expect(one.save(b)).toMatchObject({ ok: false, reason: "elsewhere", career: c });
  });

  it("start a new career over the other's only when asked to, with the old one as the backup", () => {
    const [a, b, c] = moments;
    const storage = memorySaveStorage();
    const one = careerSaves(storage);
    one.save(a);
    const two = careerSaves(storage);
    two.load();
    two.save(c);
    // The player has only been asked about the career this window knows.
    expect(one.save(b, { over: true })).toMatchObject({ reason: "elsewhere", career: c });
    expect(storage.files.get(FILES.save)).toBe(encodeCareer(c));
    // Now they have been about this one.
    expect(one.save(b, { over: true })).toEqual({ ok: true });
    expect(storage.files.get(FILES.save)).toBe(encodeCareer(b));
    expect(storage.files.get(FILES.backup)).toBe(encodeCareer(c));
  });

  it("don't start one over a career that has come since, where there was none or a damaged one", () => {
    const [a, b] = moments;
    for (const before of [{}, { [FILES.save]: halved(encodeCareer(a)) }]) {
      const storage = memorySaveStorage(before);
      const [one, two] = [careerSaves(storage), careerSaves(storage)];
      one.load();
      two.load();
      expect(two.save(b, { over: true })).toEqual({ ok: true });
      expect(one.save(a, { over: true })).toMatchObject({ reason: "elsewhere", career: b });
      expect(storage.files.get(FILES.save)).toBe(encodeCareer(b));
    }
  });

  it("know their own career from another one that got as far, after the file was held", () => {
    const [, a, b] = moments;
    const files = memorySaveStorage();
    let good = Number.POSITIVE_INFINITY;
    const storage: SaveStorage = {
      ...files,
      read(name, haste) {
        if (good-- <= 0) throw new Error("another program has the file");
        return files.read(name, haste);
      },
    };
    const theirs = { ...b, freshness: b.freshness === 50 ? 51 : 50 };
    // How far another one has got doesn't make it this window's.
    const behind = { ...a, step: a.step - 1, freshness: theirs.freshness };
    for (const there of [theirs, behind, a]) {
      files.files.clear();
      good = Number.POSITIVE_INFINITY;
      const one = careerSaves(storage);
      one.save(a);
      files.files.set(FILES.save, encodeCareer(theirs));
      // It sees that somebody has written, and then can't read what.
      good = 1;
      expect(one.save(b)).toMatchObject({ ok: false, reason: "locked" });
      good = Number.POSITIVE_INFINITY;
      files.files.set(FILES.save, encodeCareer(there));
      const again = one.save(b);
      if (there === a) expect(again).toEqual({ ok: true });
      else expect(again).toMatchObject({ reason: "elsewhere", career: there });
      expect(files.files.get(FILES.save)).toBe(encodeCareer(there === a ? b : there));
    }
  });

  it("don't write over a career that hasn't been loaded", () => {
    const [a, b] = moments;
    const storage = memorySaveStorage({ [FILES.save]: encodeCareer(b) });
    expect(careerSaves(storage).save(a)).toMatchObject({
      ok: false,
      reason: "elsewhere",
      career: b,
    });
    expect(storage.files.get(FILES.save)).toBe(encodeCareer(b));
  });
});
