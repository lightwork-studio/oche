import { beforeAll, describe, expect, it } from "vitest";
import { CAREER } from "../core/career/game";
import { CAREER_FORMAT, encodeCareer } from "../core/career/save/save";
import { newPlayer } from "../core/career/testing/careers";
import { careerManager } from "../core/career/testing/manager";
import type { Career } from "../core/career/types";
import { checksumOf } from "../core/save-file";
import { CAREER_SLOT, careerSaves } from "./career-save";
import { PROFILE_SLOT } from "./profile-save";
import { DAILY_SLOT, RUN_SLOT } from "./run-save";
import { memorySaveStorage, slotFiles } from "./save-slot";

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

  it("leaves a newer game's career alone", () => {
    const [a] = moments;
    const { format } = CAREER_FORMAT;
    const version = CAREER_FORMAT.version + 1;
    const data = { shape: "new" };
    const checksum = checksumOf(format, version, JSON.stringify(data));
    const newer = JSON.stringify({ format, version, checksum, data });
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

describe("two windows", () => {
  it("never lose what the other has played", () => {
    const [a, b, c, d] = moments;
    const storage = memorySaveStorage();
    const one = careerSaves(storage);
    one.save(a);
    const two = careerSaves(storage);
    expect(two.load().status).toBe("loaded");
    expect(two.save(c)).toEqual({ ok: true });
    // The first window is behind and doesn't know. Its save is refused, and it gets the newer career.
    expect(one.save(b)).toEqual({ ok: false, reason: "elsewhere", career: c });
    expect(storage.files.get(FILES.save)).toBe(encodeCareer(c));
    // With that it can go on, and now the second window is the one behind.
    expect(one.save(d)).toEqual({ ok: true });
    expect(two.save(c)).toEqual({ ok: false, reason: "elsewhere", career: d });
    expect(storage.files.get(FILES.save)).toBe(encodeCareer(d));
  });

  it("start a new career over the other's only when asked to, with the old one as the backup", () => {
    const [a, b, c] = moments;
    const storage = memorySaveStorage();
    const one = careerSaves(storage);
    one.save(a);
    careerSaves(storage).save(c, { over: true });
    expect(one.save(b, { over: true })).toEqual({ ok: true });
    expect(storage.files.get(FILES.save)).toBe(encodeCareer(b));
    expect(storage.files.get(FILES.backup)).toBe(encodeCareer(c));
  });

  it("don't write over a career that hasn't been loaded", () => {
    const [a, b] = moments;
    const storage = memorySaveStorage({ [FILES.save]: encodeCareer(b) });
    expect(careerSaves(storage).save(a)).toEqual({ ok: false, reason: "elsewhere", career: b });
    expect(storage.files.get(FILES.save)).toBe(encodeCareer(b));
  });
});
