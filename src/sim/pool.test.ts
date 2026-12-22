import { describe, expect, it } from "vitest";
import { type Chunk, type ChunkDone, type PoolWorker, runPool } from "./pool";

type Handlers = Parameters<PoolWorker<number>["listen"]>[0];

/**
 * A fake worker that answers each chunk on the next tick with each task's index times ten, or,
 * with `dieWith`, ends with that exit code instead of answering its first chunk.
 */
function fakeWorker(log: string[], dieWith?: number): PoolWorker<number> {
  let on: Handlers | null = null;
  let stopped = false;
  return {
    send(chunk: Chunk) {
      setTimeout(() => {
        if (stopped || on === null) return;
        if (dieWith !== undefined) {
          on.exit(dieWith);
          return;
        }
        const results = Array.from(
          { length: chunk.to - chunk.from },
          (_, i) => (chunk.from + i) * 10,
        );
        on.message({ ...chunk, results } satisfies ChunkDone<number>);
      }, 0);
    },
    stop() {
      stopped = true;
      log.push("stopped");
      // A stopped worker ends with a non-zero code, as a terminated thread does.
      setTimeout(() => on?.exit(1), 0);
    },
    listen(handlers) {
      on = handlers;
    },
  };
}

describe("the worker pool", () => {
  it("gives every task's result in task order, and stops every worker", async () => {
    const log: string[] = [];
    const results = await runPool(23, 4, 3, () => fakeWorker(log));
    expect(results).toEqual(Array.from({ length: 23 }, (_, i) => i * 10));
    expect(log).toEqual(["stopped", "stopped", "stopped"]);
  });

  it("rejects when a worker ends on its own, even with no error", async () => {
    const log: string[] = [];
    let spawned = 0;
    const pool = runPool(40, 4, 3, () => fakeWorker(log, spawned++ === 1 ? 1 : undefined));
    await expect(pool).rejects.toThrow("a worker ended with exit code 1 before the batch did");
  });

  it("rejects when a worker ends with exit code 0 before the batch is done", async () => {
    const log: string[] = [];
    await expect(runPool(8, 4, 1, () => fakeWorker(log, 0))).rejects.toThrow("exit code 0");
    expect(log).toEqual(["stopped"]);
  });

  it("rejects when a worker reports an error", async () => {
    const pool = runPool(8, 4, 1, () => ({
      send() {},
      stop() {},
      listen(on) {
        setTimeout(() => on.error(new Error("the worker broke")), 0);
      },
    }));
    await expect(pool).rejects.toThrow("the worker broke");
  });
});
