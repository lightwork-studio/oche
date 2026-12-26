import { describe, expect, it } from "vitest";
import { decodeNames, encodeNames } from "../../core/career/names/file";
import { type Names, NO_NAMES, nameEvent } from "../../core/career/names/names";
import { encodeSaveFile } from "../../core/save-file";
import { memorySaveStorage, type SaveStorage } from "../../platform/save-slot";
import { NAMES_SLOT, nameBook } from "./name-book";

const cup = (name: string) => (names: Names) => nameEvent(names, "seaside", name);
const ONE = cup("Example Cup")(NO_NAMES);
const TWO = cup("Another Cup")(NO_NAMES);
const BACKUP = `${NAMES_SLOT}.backup`;
const cupIn = ({ names }: { names: Names }) => names.events.get("seaside");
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
