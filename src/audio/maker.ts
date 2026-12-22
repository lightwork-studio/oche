import type { Sound } from "./dsp";
import { type EffectId, effectSteps } from "./effects";
import type { Job, Made } from "./jobs";

/**
 * Has sounds made in the audio worker, one job after another, in the order they are asked for.
 *
 * Where the page can't have a worker, or the worker fails to start, the effects are made on the
 * main thread instead, in the time the page has left between its frames. Most take a few
 * milliseconds, but on a fast PC the 180 takes 50 and the checkout 30, so they are made in steps
 * (`effectSteps`), no more at a time than fits. The music and the crowd take far too long for that,
 * so there they stay silent.
 */
export interface SoundMaker {
  /** Resolves to what `job` makes, or to null when it can't be made. Never rejects. */
  make<K extends Job["kind"]>(job: Job & { kind: K }): Promise<Made<K> | null>;
  dispose(): void;
}

export interface MakerRequest {
  readonly id: number;
  readonly job: Job;
}

export type MakerReply =
  { readonly id: number; readonly made: Made } | { readonly id: number; readonly error: string };

/** The part of a `Worker` the maker uses. */
export type MakerWorker = Pick<
  Worker,
  "postMessage" | "terminate" | "addEventListener" | "removeEventListener"
>;

function browserWorker(): MakerWorker | null {
  if (typeof Worker !== "function") return null;
  return new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "audio" });
}

export function createSoundMaker(
  startWorker: () => MakerWorker | null = browserWorker,
): SoundMaker {
  interface Waiting {
    readonly job: Job;
    readonly done: (made: Made | null) => void;
  }
  const waiting = new Map<number, Waiting>();
  let ids = 0;
  let disposed = false;
  let worker: MakerWorker | null = null;
  /** The main thread's own jobs, each after the last, once there is no worker. */
  let local: Promise<unknown> = Promise.resolve();

  const onMessage = (event: Event): void => {
    const reply = (event as MessageEvent<MakerReply>).data;
    const job = waiting.get(reply.id);
    waiting.delete(reply.id);
    if ("error" in reply) console.warn(`oche: a sound couldn't be made: ${reply.error}`);
    job?.done("made" in reply ? reply.made : null);
  };
  const onError = (event: Event): void => {
    event.preventDefault();
    stopWorker();
    console.warn("oche: the audio worker failed, so there is no music and no crowd");
    const left = [...waiting.values()];
    waiting.clear();
    for (const { job, done } of left) void here(job).then(done);
  };
  const stopWorker = (): void => {
    worker?.removeEventListener("message", onMessage);
    worker?.removeEventListener("error", onError);
    worker?.terminate();
    worker = null;
  };
  /** Makes a job on this thread, if it is small enough. */
  const here = (job: Job): Promise<Made | null> => {
    if (job.kind !== "effect") return Promise.resolve(null);
    const made = local.then(() => makeInSteps(job.id, () => disposed));
    local = made.catch(() => {});
    return made.catch(() => null);
  };

  try {
    worker = startWorker();
    worker?.addEventListener("message", onMessage);
    worker?.addEventListener("error", onError);
  } catch {
    worker = null;
  }

  return {
    make<K extends Job["kind"]>(job: Job & { kind: K }) {
      const made = new Promise<Made | null>((resolve) => {
        if (disposed) {
          resolve(null);
        } else if (worker === null) {
          void here(job).then(resolve);
        } else {
          const id = ids++;
          waiting.set(id, { job, done: resolve });
          worker.postMessage({ id, job } satisfies MakerRequest);
        }
      });
      return made as Promise<Made<K> | null>;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopWorker();
      for (const { done } of waiting.values()) done(null);
      waiting.clear();
    },
  };
}

/** How long the page works on the effects at a time where the browser can't say when it is idle. */
const SLICE_MS = 4;
/** The least idle time worth starting a step in, in milliseconds. */
const STEP_MS = 4;
/** How long a page that is never idle puts the next step off, in milliseconds. */
const IDLE_WAIT_MS = 250;

/** Makes an effect in the page's idle time, or gives null once `stopped`. */
async function makeInSteps(id: EffectId, stopped: () => boolean): Promise<Sound | null> {
  const steps = effectSteps(id);
  for (;;) {
    const left = await idle();
    if (stopped()) return null;
    do {
      const step = steps.next();
      if (step.done) return step.value;
    } while (left() > STEP_MS);
  }
}

/** Waits until the page has time to spare. Resolves to what says how much is left of it, in ms. */
function idle(): Promise<() => number> {
  if (typeof requestIdleCallback === "function") {
    return new Promise((resolve) => {
      requestIdleCallback((time) => resolve(() => time.timeRemaining()), { timeout: IDLE_WAIT_MS });
    });
  }
  return nextTask().then(() => {
    const until = performance.now() + SLICE_MS + STEP_MS;
    return () => until - performance.now();
  });
}

/** Lets the page draw and handle input before going on. */
export function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}
