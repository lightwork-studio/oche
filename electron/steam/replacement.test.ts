import { expect, it } from "vitest";
import { memorySaveStorage } from "../../src/platform/save-slot";
import type { FileStore } from "../file-store";
import { createReplacement } from "./replacement";

const OLD = { run: "old run", "run.backup": "older run", profile: "old profile" };
const NEW = { run: "new run", profile: "new profile" };

/** The files of a PC, some of which another program holds. */
function pc() {
  const files = memorySaveStorage(OLD);
  const held = new Set<string>();
  const change = (name: string, act: () => void): void => {
    if (held.has(name)) throw new Error("EBUSY");
    act();
  };
  const store: FileStore = {
    read: files.read,
    write: (name, text) => change(name, () => files.write(name, text)),
    remove: (name) => change(name, () => files.files.delete(name)),
  };
  return { files, held, store, replacement: createReplacement(store) };
}
const all = { ...NEW, "run.backup": NEW.run, "profile.backup": NEW.profile };

it("replaces both saves and their backups", () => {
  const { files, replacement } = pc();
  const plan = replacement.plan(NEW);
  expect(plan).toEqual({ ...OLD, "profile.backup": null });
  replacement.carryOut(plan, NEW);
  expect(Object.fromEntries(files.files)).toEqual(all);
  expect(replacement.left()).toBeNull();
});

it("removes a save the new pair doesn't have, with its backup, though one is held at first", () => {
  const { files, held, store, replacement } = pc();
  const without = { ...NEW, run: null };
  held.add("run");
  const plan = replacement.plan(without);
  replacement.carryOut(plan, without);
  expect(files.files.has("run.backup")).toBe(false);
  expect(files.files.get("run")).toBe(OLD.run);
  expect(replacement.saves.read("run")).toBeNull();
  expect(replacement.left()).toEqual({ run: OLD.run });
  held.clear();
  // The next start, which only knows the plan.
  const next = createReplacement(store);
  next.carryOut(plan, without);
  expect(Object.fromEntries(files.files)).toEqual({
    profile: NEW.profile,
    "profile.backup": NEW.profile,
  });
  expect(next.left()).toBeNull();
});

it("leaves a run alone that the page has begun since", () => {
  const { files, held, replacement } = pc();
  held.add("run");
  const without = { ...NEW, run: null };
  replacement.carryOut(replacement.plan(without), without);
  held.clear();
  replacement.saves.write("run", "begun since");
  replacement.goOn();
  expect(files.files.get("run")).toBe("begun since");
});

it("shows the new texts while a file is held, and writes them later", () => {
  const { files, held, replacement } = pc();
  held.add("profile");
  replacement.carryOut(replacement.plan(NEW), NEW);
  expect(files.files.get("profile")).toBe(OLD.profile);
  expect(replacement.saves.read("profile")).toBe(NEW.profile);
  expect(replacement.left()).toEqual({ profile: OLD.profile });
  held.clear();
  replacement.goOn();
  expect(files.files.get("profile")).toBe(NEW.profile);
  expect(replacement.left()).toBeNull();
});

it("never writes over what the page has saved since", () => {
  const { files, held, store, replacement } = pc();
  held.add("run");
  const plan = replacement.plan(NEW);
  replacement.carryOut(plan, NEW);
  held.clear();
  replacement.saves.write("run", "played on");
  replacement.goOn();
  expect(files.files.get("run")).toBe("played on");
  // Nor does the next start, which only knows the plan.
  const next = createReplacement(store);
  next.carryOut(plan, NEW);
  expect(files.files.get("run")).toBe("played on");
  expect(next.left()).toBeNull();
});
