import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type HeldFiles, holdFiles } from "./held-files";
import { within } from "./within";

/** Starting the program that holds the files takes its time on a busy machine. */
const LIMIT = 60_000;
let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oche-let-go-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("files the tests hold", () => {
  const ways: [string, (held: HeldFiles) => Promise<void>][] = [
    ["release", (held) => held.release()],
    ["releaseNow", async (held) => held.releaseNow()],
  ];
  it.each(ways)(
    "are free at the first try after %s",
    async (_name, letGo) => {
      for (const block of ["all", "writes"] as const) {
        const files = ["a", "b"].map((name) => join(dir, name));
        for (const file of files) writeFileSync(file, "old");
        const held = await holdFiles(files, block);
        await letGo(held);
        for (const file of files) {
          expect(readFileSync(file, "utf8"), block).toBe("old");
          writeFileSync(`${file}.tmp`, "new");
          renameSync(`${file}.tmp`, file);
        }
        // Once more, as a test does that has let go already when it ends.
        await held.release();
      }
    },
    LIMIT,
  );
});

describe("within", () => {
  it("gives what it waited for, or says what never came", async () => {
    expect(await within(1000, "the answer didn't come", Promise.resolve(180))).toBe(180);
    await expect(within(1000, "it", Promise.reject(new Error("its own")))).rejects.toThrow(
      "its own",
    );
    await expect(within(10, "the answer didn't come", new Promise(() => {}))).rejects.toThrow(
      "the answer didn't come within 0.01 s",
    );
  });
});
