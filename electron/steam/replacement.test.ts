import { expect, it } from "vitest";
import { memorySaveStorage } from "../../src/platform/save-slot";
import { createReplacement } from "./replacement";

const OLD = { run: "old run", "run.backup": "older run", profile: "old profile" };
const NEW = { run: "new run", profile: "new profile" };

/** The files of a PC, some of which another program holds. */
function pc() {
  const files = memorySaveStorage(OLD);
  const held = new Set<string>();
  const { write } = files;
  files.write = (name, text) => {
    if (held.has(name)) throw new Error("EBUSY");
    write(name, text);
  };
  return { files, held, replacement: createReplacement(files) };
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

it("leaves the files alone that there is no new text for", () => {
  const { files, replacement } = pc();
  replacement.carryOut(replacement.plan({ ...NEW, run: null }), { ...NEW, run: null });
  expect(files.files.get("run")).toBe(OLD.run);
  expect(files.files.get("run.backup")).toBe(OLD["run.backup"]);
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
  const { files, held, replacement } = pc();
  held.add("run");
  const plan = replacement.plan(NEW);
  replacement.carryOut(plan, NEW);
  held.clear();
  replacement.saves.write("run", "played on");
  replacement.goOn();
  expect(files.files.get("run")).toBe("played on");
  // Nor does the next start, which only knows the plan.
  const next = createReplacement(files);
  next.carryOut(plan, NEW);
  expect(files.files.get("run")).toBe("played on");
  expect(next.left()).toBeNull();
});
