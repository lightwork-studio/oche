import { describe, expect, it } from "vitest";
import { decodeNames, encodeNames } from "../../core/career/names/file";
import { type Names, NO_NAMES, nameEvent } from "../../core/career/names/names";
import { createRng } from "../../core/rng";
import { encodeSaveFile } from "../../core/save-file";
import { memorySaveStorage, type SaveStorage } from "../../platform/save-slot";
import { NAMES_SLOT, type NameBook, nameBook } from "./name-book";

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
    // Whoever puts the old one back can go on.
    files.set(NAMES_SLOT, encodeNames(TWO));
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
    expect(here.change(finals("Mine"))).toMatch(/ones before it/);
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
      for (const none of [NO_NAMES, nameEvent(ONE, "seaside", null)]) {
        const { files, storage } = troubled({ [NAMES_SLOT]: encodeNames(ONE) });
        const book = nameBook(storage);
        book.change(() => none);
        files.set(NAMES_SLOT, "{");
        if (backup === null) files.delete(BACKUP);
        else if (backup !== "own") files.set(BACKUP, backup);
        const says = book.change(finals("Example Finals"));
        if (backup === "own") {
          // Another window may have saved something in it that this one has never seen.
          expect(says).toMatch(
            /^The change is made\..*was damaged.*another window.*copy of it is kept/,
          );
          expect(book.trouble).toBeNull();
          expect([...files.values()]).toContain("{");
        } else {
          expect(says).toMatch(/is damaged/);
          expect(book.names.events.size).toBe(0);
          expect(book.change(finals("Example Finals"))).toBeNull();
        }
        const all = { world: "Example Finals" };
        expect(Object.fromEntries(book.names.events)).toEqual(all);
        expect(Object.fromEntries(decodeNames(files.get(NAMES_SLOT) ?? "").events)).toEqual(all);
      }
    }
  });
});

describe("a file that another window has begun anew over a damaged one", () => {
  const again = /was damaged.*still here/;
  const all = (of: { names: Names }) => Object.fromEntries(of.names.events);
  const kept = (files: ReadonlyMap<string, string>) =>
    Object.fromEntries(decodeNames(files.get(NAMES_SLOT) ?? "").events);

  it("gets the names again that only this window has, which says so", () => {
    // The other window's own backup, none, and one that can't be read either.
    for (const backup of ["own", null, "{"]) {
      const { files, storage } = troubled();
      const [here, there] = [nameBook(storage), nameBook(storage)];
      here.change(finals("Put Back"));
      here.change((names) => nameEvent(names, "world", null));
      there.change(cup("Example Cup"));
      files.set(NAMES_SLOT, "{");
      if (backup === null) files.delete(BACKUP);
      else if (backup !== "own") files.set(BACKUP, backup);
      if (here.change(finals("Example Finals"))?.startsWith("The change is made.") !== true) {
        expect(here.change(finals("Example Finals"))).toBeNull();
      }
      expect(kept(files)).toEqual({ world: "Example Finals" });
      // It looks because the player changes something, or without that.
      if (backup === null) there.look();
      else expect(there.change(cup("Later Cup"))).toMatch(again);
      expect(there.trouble).toMatch(again);
      const both = { seaside: "Example Cup", world: "Example Finals" };
      expect(all(there)).toEqual(both);
      expect(kept(files)).toEqual(both);
      here.look();
      expect([all(here), here.trouble]).toEqual([both, null]);
      // From there on it is a file like any other: what is put back is gone for both.
      expect(here.change((names) => nameEvent(names, "seaside", null))).toBeNull();
      there.look();
      expect([all(there), there.trouble]).toEqual([{ world: "Example Finals" }, null]);
    }
  });

  it("keeps the name it has for what both have named", () => {
    const { files, storage } = troubled();
    const [here, there] = [nameBook(storage), nameBook(storage)];
    here.change(cup("Example Cup"));
    there.change(finals("Example Finals"));
    files.set(NAMES_SLOT, "{");
    here.look();
    expect(here.change(cup("Newer Cup"))).toBeNull();
    there.change(cup("Last Cup"));
    expect(there.trouble).toMatch(/another window has a different one, that one counts/);
    expect(all(there)).toEqual({ seaside: "Newer Cup", world: "Example Finals" });
  });

  it("gets the last name of the window that looks second, and not the older one of the first", () => {
    // It can be a name both know, or one that only the second window has given.
    for (const later of [cup("Later Cup"), finals("Example Finals")]) {
      const { files, storage } = troubled({ [NAMES_SLOT]: encodeNames(ONE) });
      const [here, there] = [nameBook(storage), nameBook(storage)];
      there.change(later);
      const last = all(there);
      files.set(NAMES_SLOT, "{");
      here.look();
      expect(kept(files)).toEqual({ seaside: "Example Cup" });
      there.look();
      expect(there.trouble).toMatch(/was damaged.*still here\. Have a look/);
      expect(all(there)).toEqual(last);
      expect(kept(files)).toEqual(last);
      here.look();
      expect(all(here)).toEqual(last);
      if (last.seaside === "Example Cup") expect(here.trouble).toBeNull();
      else expect(here.trouble).toMatch(/another window has a different one/);
    }
  });

  it("says nothing where nothing of this window's is missing", () => {
    const { files, storage } = troubled({ [NAMES_SLOT]: encodeNames(ONE) });
    const [here, there] = [nameBook(storage), nameBook(storage)];
    files.set(NAMES_SLOT, "{");
    here.look();
    expect(here.change(finals("Example Finals"))).toBeNull();
    expect(there.change((names) => nameEvent(names, "floor", "Example Day"))).toBeNull();
    const names = { seaside: "Example Cup", world: "Example Finals", floor: "Example Day" };
    expect(all(there)).toEqual(names);
  });

  it("says it again when it happens again", () => {
    const { files, storage } = troubled();
    const [here, there] = [nameBook(storage), nameBook(storage)];
    here.change(cup("Put Back"));
    here.change(() => NO_NAMES);
    for (const damage of ["{", "{ again"]) {
      there.change(finals("Example Finals"));
      files.set(NAMES_SLOT, damage);
      here.look();
      expect(here.trouble).toMatch(/was damaged/);
      // Read once is enough.
      if (damage === "{") there.look();
      else expect(here.change(cup("Example Cup"))).toBeNull();
    }
    there.look();
    expect(all(there)).toEqual({ seaside: "Example Cup", world: "Example Finals" });
  });

  it("isn't gone over with older names by a window that couldn't repair it at once", () => {
    const { files, now, storage } = troubled({
      [NAMES_SLOT]: encodeNames(finals("Gone")(ONE)),
    });
    const [here, there] = [nameBook(storage), nameBook(storage)];
    files.set(NAMES_SLOT, "{");
    now.full = true;
    there.look();
    expect(there.trouble).toMatch(/still here.*until you close the game/);
    now.full = false;
    here.look();
    here.change(cup("Newest"));
    here.change((names) => nameEvent(names, "world", null));
    there.look();
    // The one put back is there again, since this window can't tell. Both say so.
    expect(all(there)).toEqual({ seaside: "Newest", world: "Gone" });
    expect(there.trouble).toMatch(/another window has a different one, that one counts/);
    here.look();
    expect(all(here)).toEqual(all(there));
    expect(here.trouble).toMatch(/put back have one again/);
    expect(there.change((names) => nameEvent(names, "world", null))).toBeNull();
    here.look();
    expect([all(here), here.trouble]).toEqual([{ seaside: "Newest" }, null]);
  });

  it("isn't gone over either with names that couldn't go into it again at once", () => {
    const { files, now, storage } = troubled({
      [NAMES_SLOT]: encodeNames(finals("Old Finals")(ONE)),
    });
    const [here, there] = [nameBook(storage), nameBook(storage)];
    here.change((names) => nameEvent(names, "world", null));
    files.set(NAMES_SLOT, "{");
    here.look();
    now.full = true;
    there.look();
    expect(all(there)).toEqual({ seaside: "Example Cup", world: "Old Finals" });
    now.full = false;
    here.change(finals("New Finals"));
    there.look();
    expect(all(there)).toEqual({ seaside: "Example Cup", world: "New Finals" });
    expect(kept(files)).toEqual(all(there));
  });

  it("still gets the names that couldn't go into it at once after it has been saved again", () => {
    const { files, now, storage } = troubled({ [NAMES_SLOT]: encodeNames(ONE) });
    const there = nameBook(storage);
    files.set(NAMES_SLOT, "{");
    files.delete(BACKUP);
    const here = nameBook(storage);
    here.look();
    here.change(finals("Example Finals"));
    now.full = true;
    there.look();
    now.full = false;
    expect(here.change(finals("New Finals"))).toBeNull();
    there.look();
    expect(all(there)).toEqual({ seaside: "Example Cup", world: "New Finals" });
    expect(kept(files)).toEqual(all(there));
  });

  it("is told from another one, though both had the same names over the same damage", () => {
    const { files, storage } = troubled({ [NAMES_SLOT]: encodeNames(ONE) });
    const [here, there] = [nameBook(storage), nameBook(storage)];
    files.set(NAMES_SLOT, "{");
    there.look();
    there.change(finals("Example Finals"));
    files.set(NAMES_SLOT, "{");
    files.delete(BACKUP);
    here.look();
    there.look();
    expect(all(there)).toEqual({ seaside: "Example Cup", world: "Example Finals" });
    expect(there.trouble).toMatch(again);
  });

  it("says so where a name that was put back is there again", () => {
    const { files, storage } = troubled({ [NAMES_SLOT]: encodeNames(finals("Gone")(ONE)) });
    const [here, there] = [nameBook(storage), nameBook(storage)];
    here.change((names) => nameEvent(names, "world", null));
    files.set(NAMES_SLOT, "{");
    files.delete(BACKUP);
    there.look();
    expect(here.change(cup("Another Cup"))).toMatch(/put back have one again\. Have a look/);
    expect(all(here)).toEqual({ seaside: "Example Cup", world: "Gone" });
    // Once it has been said, it goes on.
    expect(here.change((names) => nameEvent(names, "world", null))).toBeNull();
    expect(here.trouble).toBeNull();
  });

  it("says so, too, where the one put back had never been saved", () => {
    const { files, now, storage } = troubled({ [NAMES_SLOT]: encodeNames(ONE) });
    const [here, there] = [nameBook(storage), nameBook(storage)];
    here.change(finals("Example Finals"));
    files.set(NAMES_SLOT, "{");
    files.delete(BACKUP);
    now.full = true;
    there.look();
    there.change(finals("Unsaved Finals"));
    there.change((names) => nameEvent(names, "world", null));
    now.full = false;
    here.look();
    there.look();
    expect(all(there)).toEqual({ seaside: "Example Cup", world: "Example Finals" });
    expect(there.trouble).toMatch(/put back have one again/);
  });

  it("loses no name and brings none back without a word, whatever is damaged and full when", {
    timeout: 60_000,
  }, () => {
    const KEYS = ["seaside", "world", "floor", "next"];
    for (let run = 0; run < RUNS; run++) {
      const rng = createRng(`damaged:${run}`);
      const { files, now, storage } = troubled();
      const books: NameBook[] = [nameBook(storage), nameBook(storage)];
      /** What was last done to each name, by which window, and whether that window has said something since. */
      const last = new Map<string, { at: number; name: string | null; told: boolean }>();
      /** The names that were given while they couldn't be saved. They win without a word. */
      const unsaved = new Set<string | null>();
      const log: string[] = [];
      const hear = (at: number, says: string | null) => {
        if (!/damaged|ones before it/.test(says ?? "")) return;
        for (const done of last.values()) if (done.at === at) done.told = true;
      };
      for (let step = 0; step < 24; step++) {
        const at = rng.int(0, 1);
        const book = books[at];
        if (book === undefined) throw new Error("no window");
        const what = rng.int(0, 8);
        if (what === 0) now.full = !now.full;
        else if (what === 1) {
          if (files.has(NAMES_SLOT)) files.set(NAMES_SLOT, "{".repeat(rng.int(1, 3)));
          if (rng.next() < 0.3) files.delete(BACKUP);
        } else if (what === 2) book.look();
        else if (what === 3) now.held = !now.held;
        else {
          const key = KEYS[rng.int(0, 3)] ?? "";
          const name = rng.next() < 0.3 ? null : `Name ${step}`;
          let done = false;
          let isNothing = false;
          const says = book.change((names) => {
            done = true;
            isNothing = name === null && !names.events.has(key);
            return nameEvent(names, key, name);
          });
          if (!done) expect(says, log.join()).not.toBeNull();
          hear(at, says);
          // To put back what this window doesn't know as named says nothing about it.
          if (done && !isNothing) last.set(key, { at, name, told: false });
          if (done && (now.full || now.held)) unsaved.add(`${key}: ${name}`);
          log.push(`${at} ${key} ${name}${done ? "" : " (not done)"}`);
        }
        if (what < 4) log.push(["full", "damage", `${at} looks`, "held"][what] ?? "");
        hear(at, book.trouble);
      }
      Object.assign(now, { full: false, held: false });
      for (const at of [0, 1, 0, 1, 0, 1]) {
        books[at]?.look();
        hear(at, books[at]?.trouble ?? null);
      }
      if (files.get(NAMES_SLOT)?.startsWith("{{") || files.get(NAMES_SLOT) === "{") {
        // It is still damaged, since nobody has had anything newer to put into it. Then that is on show.
        for (const book of books) expect(book.trouble, `${run}: ${log.join()}`).not.toBeNull();
        continue;
      }
      const kept = all(nameBook(storage));
      for (const book of books) expect(all(book), `${run}: ${log.join()}`).toEqual(kept);
      for (const [key, { at, name, told }] of last) {
        const is = kept[key] ?? null;
        if (is === name || told || unsaved.has(`${key}: ${is}`)) continue;
        throw new Error(
          `${run}: ${key} is ${is}, not ${name}, and ${at} said nothing: ${log.join()}`,
        );
      }
    }
  });
});

describe("two windows", () => {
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
