import { describe, expect, it } from "vitest";
import { unlessEnded } from "./within";

const never = new Promise<never>(() => {});

function failsAfter(ms: number, message: string): Promise<never> {
  return new Promise((_resolve, reject) => setTimeout(() => reject(new Error(message)), ms));
}

describe("a step of a program that may end", () => {
  it("fails with the program's end, though its connection closed first", async () => {
    const step = failsAfter(0, "the connection is closed");
    await expect(unlessEnded(failsAfter(50, "the game closed"), step)).rejects.toThrow(
      "the game closed",
    );
  });

  it("stops at the program's end when nothing comes back", async () => {
    await expect(unlessEnded(failsAfter(0, "the game closed"), never)).rejects.toThrow(
      "the game closed",
    );
  });

  it("gives what came back, or its own error while the program runs", async () => {
    expect(await unlessEnded(never, Promise.resolve("a page"))).toBe("a page");
    const step = failsAfter(0, "no GPU process");
    await expect(unlessEnded(never, step, 10)).rejects.toThrow("no GPU process");
  });
});
