/**
 * A pool of workers that play a batch's tasks in chunks: each worker gets a chunk of task indices,
 * sends back their results, and gets the next chunk until none are left. Results land at their
 * task's index, so the order never depends on which worker was faster.
 *
 * The workers are abstract (`PoolWorker`), so the pool runs over Node's worker threads in the
 * command line (`cli.ts`) and over fakes in tests.
 */
export interface Chunk {
  readonly from: number;
  readonly to: number;
}

export interface ChunkDone<T> extends Chunk {
  readonly results: readonly T[];
}

export interface PoolWorker<T> {
  /** Sends the worker a chunk to play. */
  send(chunk: Chunk): void;
  /** Stops the worker. */
  stop(): void;
  /** Listens to what the worker says, and to its end. */
  listen(handlers: {
    readonly message: (done: ChunkDone<T>) => void;
    readonly error: (error: unknown) => void;
    readonly exit: (code: number) => void;
  }): void;
}

/**
 * Plays tasks 0 to `total - 1` on `count` workers from `spawn`, `chunk` at a time, and gives their
 * results in task order. Rejects, and stops every worker, when a worker reports an error, or ends
 * (with any exit code) before the pool stopped it, so a worker that dies never leaves the batch
 * waiting.
 */
export function runPool<T>(
  total: number,
  chunk: number,
  count: number,
  spawn: () => PoolWorker<T>,
  onProgress: (done: number) => void = () => {},
): Promise<T[]> {
  const results: T[] = new Array(total);
  const queue: Chunk[] = [];
  for (let from = 0; from < total; from += chunk) {
    queue.push({ from, to: Math.min(total, from + chunk) });
  }
  let done = 0;
  return new Promise((resolve, reject) => {
    let settled = false;
    const pool = Array.from({ length: count }, () => ({ worker: spawn(), stopped: false }));
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      for (const p of pool) {
        if (!p.stopped) {
          p.stopped = true;
          p.worker.stop();
        }
      }
      reject(error);
    };
    let live = pool.length;
    const next = (p: (typeof pool)[number]): void => {
      if (settled) return;
      const work = queue.shift();
      if (work !== undefined) {
        p.worker.send(work);
        return;
      }
      p.stopped = true;
      p.worker.stop();
      live--;
      if (live === 0) {
        settled = true;
        resolve(results);
      }
    };
    for (const p of pool) {
      p.worker.listen({
        message: (message) => {
          message.results.forEach((r, i) => {
            results[message.from + i] = r;
          });
          done += message.results.length;
          onProgress(done);
          next(p);
        },
        error: fail,
        exit: (code) => {
          if (!p.stopped)
            fail(new Error(`a worker ended with exit code ${code} before the batch did`));
        },
      });
    }
    for (const p of pool) next(p);
  });
}
