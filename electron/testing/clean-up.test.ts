import { describe, expect, it } from "vitest";
import { thenCleanUp } from "./clean-up";

describe("the clean-up after a test", () => {
  const fails = (message: string) => () => {
    throw new Error(message);
  };

  it("runs every step though some fail, and says what failed first", async () => {
    const ran: string[] = [];
    const run = thenCleanUp(async () => {
      ran.push("test");
      throw new Error("the test's own");
    }, [
      () => [fails("a program"), async () => ran.push("another program")],
      () => [fails("a held file")],
      () => [() => ran.push("folder")],
    ]);
    await expect(run).rejects.toThrow("the test's own");
    expect(ran).toEqual(["test", "another program", "folder"]);
  });

  it("fails when only the clean-up does, and otherwise not at all", async () => {
    await expect(thenCleanUp(async () => {}, [() => [fails("a program")]])).rejects.toThrow(
      "a program",
    );
    await thenCleanUp(async () => {}, [() => [async () => {}]]);
  });

  it("looks at what there is to clean up only once the test is over", async () => {
    const open: string[] = [];
    const closed: string[] = [];
    await thenCleanUp(async () => {
      open.push("a", "b");
    }, [() => open.map((name) => () => closed.push(name))]);
    expect(closed).toEqual(["a", "b"]);
  });
});
