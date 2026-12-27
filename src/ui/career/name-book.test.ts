import { describe, expect, it } from "vitest";
import { decodeNames, encodeNames } from "../../core/career/names/file";
import { type Names, NO_NAMES, nameEvent } from "../../core/career/names/names";
import { createRng } from "../../core/rng";
import { encodeSaveFile } from "../../core/save-file";
import { memorySaveStorage, type SaveStorage } from "../../platform/save-slot";
import { NAMES_SLOT, type NameBook, nameBook as openBook } from "./name-book";

/** A second later each time somebody asks, for all windows. */
let now = 1000;
const clock = () => ++now;
const nameBook = (storage: SaveStorage | null): NameBook => openBook(storage, clock);

/** How many random sequences each of two windows goes through. */
const RUNS = 1000;
const cup = (name: string) => (names: Names) => nameEvent(names, "seaside", name);
const ONE = cup("Example Cup")(NO_NAMES);
const TWO = cup("Another Cup")(NO_NAMES);
const BACKUP = `${NAMES_SLOT}.backup`;
const cupIn = ({ names }: { names: Names }) => names.events.get("seaside");
const finals = (name: string) => (names: Names) => nameEvent(names, "world", name);
const NEWER = encodeSaveFile({ format: "oche-names", version: 2 }, {});

/** Files that refuse to be read, or written, while the test says so. */
function troubled(initial: Readonly<Record<string, string>> = {}) {
  const { files, ...storage } = memorySaveStorage(initial);
  const now = { held: false, full: false };
  const slow: SaveStorage = {
    read(name) {
      if (now.held) throw new Error("busy");
      return storage.read(name);
    },
    write(name, text) {
      if (now.held || now.full) throw new Error("the disk is full");
      storage.write(name, text);
    },
  };
  return { files, now, storage: slow };
}

const keptIn = (files: ReadonlyMap<string, string>) =>
  decodeNames(files.get(NAMES_SLOT) ?? "").events.get("seaside");

describe("the file of the names", () => {
  it("lies beside the career, and is there again the next time", () => {
    const storage = memorySaveStorage({ career: "the career" });
    const book = nameBook(storage);
    expect(book.names).toBe(NO_NAMES);
    // Whoever has no names has no file of them.
    expect([...storage.files.keys()]).toEqual(["career"]);
    expect(book.change(cup("Example Cup"))).toBeNull();
    expect(cupIn(nameBook(storage))).toBe("Example Cup");
    expect(storage.files.get("career")).toBe("the career");
  });

  it("gives the invented names back once it is taken away, though its backup is there", () => {
    const storage = memorySaveStorage({
      [NAMES_SLOT]: encodeNames(TWO),
      [BACKUP]: encodeNames(ONE),
    });
    storage.files.delete(NAMES_SLOT);
    const book = nameBook(storage);
    expect(book).toMatchObject({ trouble: null, open: true });
    expect(book.names).toBe(NO_NAMES);
    expect(book.change(cup("New Cup"))).toBeNull();
    expect(cupIn(nameBook(storage))).toBe("New Cup");
  });

  it("is read from its backup when it is damaged, and says so", () => {
    const book = nameBook(memorySaveStorage({ [NAMES_SLOT]: "{", [BACKUP]: encodeNames(ONE) }));
    expect(cupIn(book)).toBe("Example Cup");
    expect(book.trouble).toMatch(/the ones before it/);
    expect(book.open).toBe(true);
  });

  it("that nobody can read changes nothing, and a copy of it is kept", () => {
    const storage = memorySaveStorage({ [NAMES_SLOT]: "{" });
    const book = nameBook(storage);
    expect(book.names).toBe(NO_NAMES);
    expect(book.trouble).toMatch(/damaged.*A copy of it is kept/);
    expect(book.change(cup("Example Cup"))).toBeNull();
    expect(storage.files.get(`${NAMES_SLOT}.corrupt.1`)).toBe("{");
    expect(keptIn(storage.files)).toBe("Example Cup");
  });

  it("from a newer game is left alone", () => {
    const newer = encodeSaveFile({ format: "oche-names", version: 2 }, {});
    const storage = memorySaveStorage({ [NAMES_SLOT]: newer });
    const book = nameBook(storage);
    expect(book.open).toBe(false);
    expect(book.trouble).toMatch(/newer version/);
    expect(book.change(cup("Example Cup"))).toBe(book.trouble);
    expect(book.names).toBe(NO_NAMES);
    expect([...storage.files]).toEqual([[NAMES_SLOT, newer]]);
  });

  it("that another program holds is waited for, and never written over", () => {
    const files = memorySaveStorage({ [NAMES_SLOT]: encodeNames(ONE) });
    let held = true;
    const storage: SaveStorage = {
      read(name) {
        if (held) throw new Error("busy");
        return files.read(name);
      },
      write: files.write,
    };
    const book = nameBook(storage);
    expect(book.open).toBe(false);
    expect(book.trouble).toMatch(/another program/);
    expect(book.change(cup("Another Cup"))).toBe(book.trouble);
    held = false;
    book.look();
    expect(cupIn(book)).toBe("Example Cup");
    expect(book).toMatchObject({ open: true, trouble: null });
  });

  it("is open again after a held one has been taken away", () => {
    const files = memorySaveStorage({ [BACKUP]: encodeNames(ONE) });
    let held = true;
    const storage: SaveStorage = {
      read(name) {
        if (held) throw new Error("busy");
        return files.read(name);
      },
      write: files.write,
    };
    const book = nameBook(storage);
    held = false;
    book.look();
    expect(book).toMatchObject({ open: true, trouble: null });
    expect(book.names).toBe(NO_NAMES);
  });

  it("that can't be written leaves the names for as long as the game is open, and says so", () => {
    const files = memorySaveStorage();
    const storage: SaveStorage = {
      read: files.read,
      write() {
        throw new Error("the disk is full");
      },
    };
    const book = nameBook(storage);
    expect(book.change(cup("Example Cup"))).toMatch(/until you close the game/);
    expect(cupIn(book)).toBe("Example Cup");
    expect(nameBook(null).change(cup("Example Cup"))).toMatch(/until you close the game/);
  });

  it("takes a change on top of what another window has written", () => {
    const storage = memorySaveStorage({ [NAMES_SLOT]: encodeNames(ONE) });
    const [here, there] = [nameBook(storage), nameBook(storage)];
    there.change((names) => nameEvent(names, "world", "Example Finals"));
    here.change(cup("Another Cup"));
    expect(Object.fromEntries(here.names.events)).toEqual({
      seaside: "Another Cup",
      world: "Example Finals",
    });
    there.look();
    expect(there.names).toEqual(here.names);
  });
});

describe("names that couldn't be saved", () => {
  it("are saved as soon as that works again, whenever somebody looks", () => {
    const { files, now, storage } = troubled();
    const book = nameBook(storage);
    now.full = true;
    expect(book.change(cup("Example Cup"))).toMatch(/until you close the game/);
    book.look();
    expect(book.trouble).toMatch(/until you close the game/);
    now.full = false;
    book.look();
    expect(book.trouble).toBeNull();
    expect(keptIn(files)).toBe("Example Cup");
  });

  it("stay when another window has saved others since, and are saved with them", () => {
    const { files, now, storage } = troubled();
    const [here, there] = [nameBook(storage), nameBook(storage)];
    now.full = true;
    here.change(cup("Example Cup"));
    now.full = false;
    there.change(finals("Example Finals"));
    expect(here.change((names) => nameEvent(names, "floor", "Example Day"))).toBeNull();
    const all = { seaside: "Example Cup", world: "Example Finals", floor: "Example Day" };
    expect(Object.fromEntries(here.names.events)).toEqual(all);
    expect(Object.fromEntries(decodeNames(files.get(NAMES_SLOT) ?? "").events)).toEqual(all);
    there.look();
    expect(Object.fromEntries(there.names.events)).toEqual(all);
  });

  it("stay on show while another program holds the file, and while a newer game has one there", () => {
    const { files, now, storage } = troubled({ [NAMES_SLOT]: encodeNames(ONE) });
    const book = nameBook(storage);
    now.held = true;
    book.look();
    // What this window has is better than nothing.
    expect(cupIn(book)).toBe("Example Cup");
    expect(book).toMatchObject({ open: false, trouble: expect.stringMatching(/another program/) });
    now.held = false;
    files.set(NAMES_SLOT, NEWER);
    expect(book.change(cup("Another Cup"))).toMatch(/newer version.*you see last until/);
    expect(cupIn(book)).toBe("Example Cup");
    expect(files.get(NAMES_SLOT)).toBe(NEWER);
    // Whoever puts another one there can go on.
    files.set(NAMES_SLOT, encodeNames(TWO, 2));
    expect(book.change(finals("Example Finals"))).toBeNull();
    expect(cupIn(book)).toBe("Another Cup");
  });

  it("never go over a newer game's backup, nor its file", () => {
    for (const initial of [
      { [NAMES_SLOT]: NEWER, [BACKUP]: encodeNames(ONE) },
      { [NAMES_SLOT]: "{", [BACKUP]: NEWER },
      { [BACKUP]: NEWER },
    ]) {
      const { files, storage } = troubled(initial);
      const book = nameBook(storage);
      expect(book.change(cup("Another Cup"))).toMatch(/newer version/);
      expect([files.get(NAMES_SLOT), files.get(BACKUP)]).toEqual([
        initial[NAMES_SLOT],
        initial[BACKUP],
      ]);
    }
  });
});

describe("a file that is damaged while the game is open", () => {
  const again = /was damaged.*still here/;

  it("stops a change and says so, and has the names of this window again", () => {
    // With no backup, one that is older, and one that can't be read either.
    for (const backup of [null, encodeNames(TWO), "{"]) {
      const { files, storage } = troubled({
        [NAMES_SLOT]: encodeNames(ONE),
        ...(backup === null ? {} : { [BACKUP]: backup }),
      });
      const book = nameBook(storage);
      files.set(NAMES_SLOT, "{ damaged");
      expect(book.change(finals("Example Finals"))).toMatch(again);
      expect(Object.fromEntries(book.names.events)).toEqual({ seaside: "Example Cup" });
      expect(keptIn(files)).toBe("Example Cup");
      expect([...files.values()]).toContain("{ damaged");
      // Then it goes on.
      expect(book.change(finals("Example Finals"))).toBeNull();
      expect(book.trouble).toBeNull();
      expect(cupIn(nameBook(storage))).toBe("Example Cup");
    }
  });

  it("keeps the names while it can't be written either", () => {
    const { files, now, storage } = troubled({ [NAMES_SLOT]: encodeNames(ONE) });
    const book = nameBook(storage);
    files.set(NAMES_SLOT, "{");
    now.full = true;
    book.look();
    expect(book.trouble).toMatch(/until you close the game/);
    expect(cupIn(book)).toBe("Example Cup");
    now.full = false;
    book.look();
    expect(keptIn(files)).toBe("Example Cup");
  });

  it("gives what another window has kept in the backup since", () => {
    const { files, storage } = troubled({ [NAMES_SLOT]: encodeNames(ONE) });
    const [here, there] = [nameBook(storage), nameBook(storage)];
    there.change(cup("Another Cup"));
    there.change(finals("Example Finals"));
    files.set(NAMES_SLOT, "{");
    expect(here.change(finals("Mine"))).toMatch(/was damaged/);
    expect(Object.fromEntries(here.names.events)).toEqual({ seaside: "Another Cup" });
  });

  it("doesn't bring back names that were put back", () => {
    const { files, storage } = troubled({ [NAMES_SLOT]: encodeNames(ONE) });
    const book = nameBook(storage);
    expect(book.change(() => NO_NAMES)).toBeNull();
    files.set(NAMES_SLOT, "{");
    book.look();
    expect(book.names.events.size).toBe(0);
  });

  it("doesn't bring back names that were put back the next time either, with none to put into it", () => {
    const { files, storage } = troubled({ [NAMES_SLOT]: encodeNames(ONE) });
    const book = nameBook(storage);
    book.change(() => NO_NAMES);
    files.set(NAMES_SLOT, "{");
    book.look();
    const next = nameBook(storage);
    expect(next.names.events.size).toBe(0);
    expect(next.trouble).toBeNull();
  });

  it("changes a name or says why not, also with none to put into it again", () => {
    // The backup is this window's own, there is none, or it can't be read either.
    for (const backup of ["own", null, "{"]) {
      const { files, storage } = troubled({ [NAMES_SLOT]: encodeNames(ONE) });
      const book = nameBook(storage);
      book.change((names) => nameEvent(names, "seaside", null));
      files.set(NAMES_SLOT, "{");
      if (backup === null) files.delete(BACKUP);
      else if (backup !== "own") files.set(BACKUP, backup);
      expect(book.change(finals("Example Finals"))).toMatch(/is damaged.*A copy of it is kept/);
      expect(book.names.events.size).toBe(0);
      expect(book.change(finals("Example Finals"))).toBeNull();
      expect([book.trouble, all(book)]).toEqual([null, { world: "Example Finals" }]);
      expect(kept(files)).toEqual({ world: "Example Finals" });
      expect([...files.values()]).toContain("{");
    }
  });
});

const all = (of: { names: Names }) => Object.fromEntries(of.names.events);
const kept = (files: ReadonlyMap<string, string>) =>
  Object.fromEntries(decodeNames(files.get(NAMES_SLOT) ?? "").events);
const mark = (n: number) => `0000000${n}`;
/** Gives somebody in a career a name, or with null their own back. */
const person =
  (n: number, id: number, last: string | null) =>
  (names: Names): Names => {
    const own = names.careers.find(({ world }) => world === mark(n))?.people ?? [];
    const rest = own.filter((p) => p.id !== id);
    const named = {
      id,
      was: "Somebody Else",
      country: "NED",
      first: "Example",
      nickname: "",
    } as const;
    const people = last === null ? rest : [...rest, { ...named, last }];
    const others = names.careers.filter(({ world }) => world !== mark(n));
    return {
      ...names,
      careers: [...(people.length === 0 ? [] : [{ world: mark(n), people }]), ...others],
    };
  };
const careersOf = ({ names }: { names: Names }) =>
  names.careers.map(({ world }) => Number(world)).join("");
/** Everybody's names in the file and in the windows, for how often they change. */
const inCareers = (book: NameBook, ...careers: number[]) => {
  for (const n of careers) book.change(person(n, 1, `Name ${"abcdefghi"[n]}`));
};

describe("a file that is damaged with two windows open", () => {
  /** Looks into each window in turn, and says when the file stopped changing. */
  function settle(files: ReadonlyMap<string, string>, ...books: readonly NameBook[]): number {
    let last = -1;
    for (let i = 0; i < 6 * books.length; i++) {
      const before = files.get(NAMES_SLOT);
      books[i % books.length]?.look();
      if (files.get(NAMES_SLOT) !== before) last = i;
    }
    return last + 1;
  }

  it("has all their names again once both have looked, whoever does first", () => {
    for (const first of [0, 1]) {
      for (const backup of ["own", null, "{"]) {
        const { files, storage } = troubled();
        const books = [nameBook(storage), nameBook(storage)] as const;
        const [here, there] = books;
        here.change(cup("Example Cup"));
        here.change(finals("Put Back"));
        there.change(finals(""));
        there.change((names) => nameEvent(names, "world", null));
        there.change((names) => nameEvent(names, "floor", "Example Day"));
        files.set(NAMES_SLOT, "{");
        if (backup === null) files.delete(BACKUP);
        else if (backup !== "own") files.set(BACKUP, backup);
        const order = first === 0 ? books : ([there, here] as const);
        order[0].look();
        expect(order[0].trouble).toMatch(/was damaged\. The names you had here are still here/);
        order[1].look();
        // Nothing has gone for the other one, so there is nothing to say.
        expect(order[1].trouble).toBeNull();
        expect(settle(files, ...order)).toBeLessThanOrEqual(1);
        const names = { seaside: "Example Cup", floor: "Example Day" };
        expect([all(here), all(there), kept(files)]).toEqual([names, names, names]);
      }
    }
  });

  it("settles on the name that was given last, though each has had the other's before", () => {
    const { files, storage } = troubled({ [NAMES_SLOT]: encodeNames(cup("One")(NO_NAMES)) });
    const [here, there] = [nameBook(storage), nameBook(storage)];
    here.change(cup("Two"));
    there.look();
    there.change(cup("One"));
    files.set(NAMES_SLOT, "{");
    expect(settle(files, here, there)).toBeLessThanOrEqual(2);
    expect([all(here), all(there), kept(files)]).toEqual(Array(3).fill({ seaside: "One" }));
  });

  it("settles on the careers that came last, and the one that goes is told of by who had it", () => {
    const { files, storage } = troubled();
    const old = nameBook(storage);
    inCareers(old, 1, 2, 3, 4);
    expect(careersOf(old)).toBe("4321");
    const next = nameBook(storage);
    next.look(mark(5));
    inCareers(next, 5);
    // The question that ended the career before has said that the first one's would go.
    expect([careersOf(next), next.trouble]).toEqual(["5432", null]);
    files.set(NAMES_SLOT, "{");
    old.look();
    expect(old.trouble).toMatch(/still here/);
    next.look();
    expect([careersOf(next), next.trouble]).toEqual(["5432", null]);
    old.look();
    expect(careersOf(old)).toBe("5432");
    expect(old.trouble).toMatch(
      /^“Example Name b” is gone, from an earlier career: .* of 4 careers/,
    );
    expect(old.trouble).not.toContain("still here");
    expect(settle(files, old, next)).toBe(0);
    expect(careersOf(next)).toBe("5432");
  });

  it("says as it happens that names have gone with the repair", () => {
    const { files, storage } = troubled();
    const [here, there] = [nameBook(storage), nameBook(storage)];
    inCareers(here, 1, 2, 3, 4);
    there.look();
    inCareers(there, 5, 6);
    // The backup already has the fifth.
    files.set(NAMES_SLOT, "{");
    here.look();
    expect(careersOf(here)).toBe("5432");
    expect(here.trouble).toMatch(/was damaged\. “Example Name b” is gone.* Have a look/);
    expect(here.trouble).not.toContain("still here");
  });
});

describe("more careers than are kept", () => {
  it("leave the last ones, and a window says what it has lost, also of the career it is in", () => {
    const { now: disk, storage } = troubled();
    const [here, there] = [nameBook(storage), nameBook(storage)];
    here.look(mark(4));
    disk.full = true;
    inCareers(here, 1, 2, 3, 4);
    here.change(person(4, 2, "Another"));
    disk.full = false;
    inCareers(there, 5, 6, 7);
    here.look();
    there.look();
    expect([careersOf(here), careersOf(there), there.trouble]).toEqual(["7654", "7654", null]);
    expect(here.trouble).toMatch(
      /^“Example Name d” and 2 other names are gone, from earlier careers/,
    );
    inCareers(there, 8);
    here.look();
    expect(careersOf(here)).toBe("8765");
    expect(here.trouble).toMatch(
      /^“Example Name e” and 1 other name are gone, from this career: another window/,
    );
  });

  it("don't push out the one a player comes back to, and nothing goes in a circle", () => {
    const { files, storage } = troubled();
    inCareers(nameBook(storage), 1, 2, 3, 4, 5, 6);
    const books = [3, 4, 5, 6, 3].map((n) => {
      const book = nameBook(storage);
      book.look(mark(n));
      return book;
    });
    expect(books[4] && careersOf(books[4])).toBe("3654");
    const text = files.get(NAMES_SLOT);
    for (const book of [...books, ...books]) book.look();
    expect(files.get(NAMES_SLOT)).toBe(text);
    // To look again in the same career is not to come back to it.
    const [here, there] = [nameBook(storage), nameBook(storage)];
    here.look(mark(3));
    inCareers(there, 7);
    here.look(mark(3));
    expect(careersOf(here)).toBe("7365");
    books[0]?.look(mark(3));
    expect(books[0]?.trouble).toMatch(/gone/);
    for (const book of books) book.look();
    for (const book of books) expect(careersOf(book)).toBe(careersOf(books[1] as NameBook));
  });
});

describe("two windows", () => {
  it("say so when one loses to a name from the same second, and settle", () => {
    const { files, now: disk, storage } = troubled();
    const same = () => 5000;
    const [here, there] = [openBook(storage, same), openBook(storage, same)];
    disk.full = true;
    there.change(cup("B"));
    disk.full = false;
    here.change(cup("A"));
    there.look();
    expect([all(there), there.trouble]).toEqual([{ seaside: "B" }, null]);
    here.look();
    expect(all(here)).toEqual({ seaside: "B" });
    expect(here.trouble).toMatch(/later name.*That one counts/);
    const text = files.get(NAMES_SLOT);
    there.look();
    here.look();
    expect(files.get(NAMES_SLOT)).toBe(text);
  });

  it("say so when a name that couldn't be saved is older than another window's", () => {
    const { now: disk, storage } = troubled();
    const [here, there] = [nameBook(storage), nameBook(storage)];
    disk.full = true;
    here.change(cup("Mine"));
    disk.full = false;
    there.change(cup("Later"));
    expect(here.change(finals("Example Finals"))).toMatch(
      /^The change is made\. Another window has a later name/,
    );
    expect(all(here)).toEqual({ seaside: "Later", world: "Example Finals" });
  });

  it("have the last names there are once both have looked, whatever has happened to the file", {
    timeout: 60_000,
  }, () => {
    const KEYS = ["seaside", "world", "floor"];
    for (let run = 0; run < RUNS; run++) {
      const rng = createRng(`settled:${run}`);
      const { files, now: disk, storage } = troubled();
      const books = [nameBook(storage), nameBook(storage)] as const;
      const last = new Map<string, string | null>();
      /** Whoever was put back at some time, since the other window may only learn of that later. */
      const back = new Set<string>();
      /** The careers a window has dropped. If the other one goes on with it, that one's names are all there is. */
      const dropped = new Set<string>();
      const log: string[] = [];
      const why = () => `${run}: ${log.join()}`;
      /** Who has a name, by career. */
      const peopleOf = ({ names }: NameBook) =>
        new Map(
          names.careers.flatMap(({ world, people }) =>
            people.map((p) => [`${Number(world)}/${p.id}`, p.last] as [string, string]),
          ),
        );
      /** Whatever a window doesn't show any more was put back, or it says so. */
      const watched = (at: 0 | 1, does: () => void) => {
        const before = peopleOf(books[at]);
        does();
        const said = books[at].trouble ?? "";
        const after = peopleOf(books[at]);
        for (const who of before.keys()) {
          if (after.has(who) || back.has(who)) continue;
          expect(said, why()).toMatch(/gone/);
          expect(said, why()).not.toContain("still here");
        }
      };
      const careers = ["", ""];
      let career = 1;
      for (let step = 0; step < 30; step++) {
        const at = rng.int(0, 1) === 0 ? 0 : 1;
        const book = books[at];
        for (const [i, had] of careers.entries()) {
          const has = careersOf(books[i] ?? book);
          for (const n of had) if (!has.includes(n)) dropped.add(n);
          careers[i] = has;
        }
        const what = rng.int(0, 9);
        if (what === 0) disk.full = !disk.full;
        else if (what === 1) disk.held = !disk.held;
        else if (what === 2) {
          if (files.has(NAMES_SLOT)) files.set(NAMES_SLOT, "{".repeat(rng.int(1, 3)));
          if (rng.next() < 0.3) files.delete(BACKUP);
        } else if (what === 3) {
          // Somebody begins another career, or comes back to one.
          career = rng.int(1, 7);
          watched(at, () => book.look(mark(career)));
        } else if (what === 4) {
          watched(at, () => book.look());
        } else {
          // The same few names again and again, so one window's old name is another one's new.
          const name = [null, "One", "Two"][rng.int(0, 2)] ?? null;
          const isEvent = rng.next() < 0.5;
          const key = isEvent ? (KEYS[rng.int(0, 2)] ?? "") : `${rng.int(1, 7)}/${rng.int(1, 2)}`;
          const [n = 0, id = 0] = key.split("/").map(Number);
          let done = false;
          let isGiven = false;
          const before = peopleOf(book);
          let found = before;
          const said = book.change((names) => {
            done = true;
            const to = isEvent ? nameEvent(names, key, name) : person(n, id, name)(names);
            const is = isEvent ? names.events.get(key) : peopleOf(book).get(key);
            isGiven = (is ?? null) !== name;
            found = peopleOf({ ...book, names });
            return to;
          });
          if (!done) expect(said, why()).not.toBeNull();
          // What is gone by the career it makes room for was announced as that one began.
          const isGone = [...before.keys()].some((who) => !found.has(who) && !back.has(who));
          if (done && isGone) expect(said, why()).toMatch(/^The change is made\. .*gone/);
          if (isGiven) last.set(key, name);
          if (isGiven && name === null) back.add(key);
          log.push(`${at} ${key} ${name}${done ? "" : " (not done)"}`);
          continue;
        }
        log.push(["full", "held", "damage", `${at} comes to ${career}`, `${at} looks`][what] ?? "");
      }
      Object.assign(disk, { full: false, held: false });
      const [here, there] = books;
      // One look each is enough, but for one case: a career that had gone from one window and has got names there
      // again. The other one can still have older ones for it, which are written once more then.
      for (const at of [0, 1, 0, 1] as const) watched(at, () => books[at].look());
      const text = files.get(NAMES_SLOT);
      for (let i = 0; i < 6; i++) books[i % 2]?.look();
      expect(files.get(NAMES_SLOT), why()).toBe(text);
      const file = nameBook(storage);
      expect([here.names, there.names], why()).toEqual([file.names, file.names]);
      expect(file.names.careers.length, why()).toBeLessThanOrEqual(4);
      const events = [...last].filter(([key, name]) => KEYS.includes(key) && name !== null);
      expect(all(file), why()).toEqual(Object.fromEntries(events));
      // Those that are there have the last name.
      for (const [who, name] of peopleOf(file)) {
        if (!dropped.has(who[0] ?? "")) expect(name, `${who}, ${why()}`).toBe(last.get(who));
      }
    }
  });

  it("never lose a name to each other, whatever happens to the file in between", {
    timeout: 60_000,
  }, () => {
    const KEYS = [
      ["seaside", "world", "floor"],
      ["double-in", "winter-masters", "next"],
    ] as const;
    for (let run = 0; run < 300; run++) {
      const rng = createRng(`windows:${run}`);
      const { files, now, storage } = troubled();
      const books: NameBook[] = [nameBook(storage), nameBook(storage)];
      /** What each window has called the events that only it names. */
      const mine = [new Map<string, string>(), new Map<string, string>()];
      const log: string[] = [];
      for (let step = 0; step < 24; step++) {
        const at = rng.int(0, 1);
        const [book, own] = [books[at], mine[at]];
        if (book === undefined || own === undefined) throw new Error("no window");
        const what = rng.int(0, 5);
        if (what === 0) now.full = !now.full;
        else if (what === 1) now.held = !now.held;
        else if (what === 2) book.look();
        else {
          const key = KEYS[at]?.[rng.int(0, 2)] ?? "";
          const name = rng.next() < 0.2 ? null : `Name ${step}`;
          let done = false;
          const says = book.change((names) => {
            done = true;
            return nameEvent(names, key, name);
          });
          // What isn't done is said.
          if (!done) expect(says, log.join()).not.toBeNull();
          else if (name === null) own.delete(key);
          else own.set(key, name);
        }
        log.push(`${at}:${what}:${now.held ? "held" : ""}${now.full ? "full" : ""}`);
        const shown = Object.fromEntries(
          [...book.names.events].filter(([key]) => KEYS[at]?.includes(key as never)),
        );
        expect(shown, `${run}: ${log.join()}`).toEqual(Object.fromEntries(own));
      }
      Object.assign(now, { held: false, full: false });
      for (const book of [...books, ...books]) book.look();
      const all = Object.fromEntries([...(mine[0] ?? []), ...(mine[1] ?? [])]);
      for (const book of [...books, nameBook(storage)]) {
        expect(Object.fromEntries(book.names.events), `${run}: ${log.join()}`).toEqual(all);
        expect(book.trouble).toBeNull();
      }
      expect([...files.keys()].filter((name) => name.includes("corrupt"))).toEqual([]);
    }
  });
});
