import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { folderProblem } from "./user-data";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oche-user-data-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the user data folder", () => {
  it("is made when it is missing, and left empty", () => {
    const folder = join(dir, "not", "there");
    expect(folderProblem(folder)).toBeNull();
    expect(existsSync(folder)).toBe(true);
    expect(readdirSync(folder)).toEqual([]);
  });

  it("is a problem, with the reason, when a file is in its place", () => {
    writeFileSync(join(dir, "file"), "not a folder");
    expect(folderProblem(join(dir, "file"))).toMatch(/EEXIST|ENOTDIR/);
    expect(folderProblem(join(dir, "file", "Oche"))).toMatch(/EEXIST|ENOTDIR|ENOENT/);
  });
});
