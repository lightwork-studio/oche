import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { answerOn, isAnswered, pipeOf } from "./other-game";

/** Windows has named pipes. Elsewhere a socket's file does the same. */
const pipe = (): string => {
  const folder = join(tmpdir(), randomUUID());
  return process.platform === "win32" ? pipeOf(folder) : `${folder}.sock`;
};

describe("another running game", () => {
  it("is found while it runs, more than once, and not after it ended", async () => {
    const at = pipe();
    const game = answerOn(at);
    expect(await isAnswered(at)).toBe(true);
    expect(await isAnswered(at)).toBe(true);
    await new Promise((resolve) => game.close(resolve));
    expect(await isAnswered(at)).toBe(false);
  });

  it("is waited for when it has only just started", async () => {
    const at = pipe();
    const answered = isAnswered(at);
    await new Promise((resolve) => setTimeout(resolve, 250));
    const game = answerOn(at);
    expect(await answered).toBe(true);
    game.close();
  });

  it("is one on the same folder, however that is written", () => {
    const folder = join(tmpdir(), "Oche");
    expect(pipeOf(folder)).toBe(pipeOf(join(folder, "saves", "..")));
    expect(pipeOf(folder)).toBe(pipeOf(folder.toUpperCase()));
    expect(pipeOf(folder)).not.toBe(pipeOf(join(tmpdir(), "Oche Dev")));
  });
});
