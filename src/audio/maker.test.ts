import { describe, expect, it, vi } from "vitest";
import { buffersIn, createWorkshop, type Job } from "./jobs";
import { createSoundMaker, type MakerReply, type MakerRequest, type MakerWorker } from "./maker";

/** A worker that does its jobs when the test says so. */
function fakeWorker() {
  const events = new EventTarget();
  const work = createWorkshop();
  const requests: MakerRequest[] = [];
  let terminated = 0;
  const worker: MakerWorker = {
    postMessage: (message: unknown) => {
      requests.push(message as MakerRequest);
    },
    terminate: () => {
      terminated++;
    },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  };
  return {
    worker,
    requests,
    terminations: () => terminated,
    reply: (data: MakerReply) => events.dispatchEvent(new MessageEvent("message", { data })),
    /** Does the oldest job left, as `worker.ts` does. */
    doNext() {
      const next = requests.shift();
      if (next === undefined) throw new Error("no job");
      this.reply({ id: next.id, made: work(next.job) });
    },
    fail: () => events.dispatchEvent(new Event("error", { cancelable: true })),
  };
}

const THROW: Job & { kind: "effect" } = { kind: "effect", id: "throw" };
const PRESS: Job & { kind: "effect" } = { kind: "effect", id: "press" };
const CHEER: Job & { kind: "reaction" } = { kind: "reaction", id: "cheer-1" };

describe("the sound maker", () => {
  it("sends every job to the worker, and gives each answer to the one who asked", async () => {
    const w = fakeWorker();
    const maker = createSoundMaker(() => w.worker);
    const thrown = maker.make(THROW);
    const press = maker.make(PRESS);
    expect(w.requests.map((r) => r.job)).toEqual([THROW, PRESS]);
    w.requests.reverse();
    w.doNext();
    w.doNext();
    const work = createWorkshop();
    expect(await thrown).toEqual(work(THROW));
    expect(await press).toEqual(work(PRESS));
  });

  it("gives nothing for a job the worker couldn't do, and goes on", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const w = fakeWorker();
    const maker = createSoundMaker(() => w.worker);
    const first = maker.make(THROW);
    const second = maker.make(PRESS);
    w.reply({ id: w.requests.shift()?.id ?? -1, error: "out of memory" });
    w.doNext();
    expect(await first).toBeNull();
    expect(await second).not.toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("makes the effects on the page when the worker fails, and only those", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const w = fakeWorker();
    const maker = createSoundMaker(() => w.worker);
    const waiting = [maker.make(THROW), maker.make(CHEER)];
    w.fail();
    expect(w.terminations()).toBe(1);
    expect((await Promise.all(waiting)).map((made) => made !== null)).toEqual([true, false]);
    expect(await maker.make(PRESS)).not.toBeNull();
    expect(await maker.make({ kind: "music", venue: "back-room", index: 0 })).toBeNull();
    expect(w.requests).toHaveLength(2);
    warn.mockRestore();
  });

  it("does the same where the page can't have a worker", async () => {
    for (const start of [
      () => null,
      () => {
        throw new Error("SecurityError");
      },
    ]) {
      const maker = createSoundMaker(start);
      expect(await maker.make(THROW)).not.toBeNull();
      expect(await maker.make({ kind: "bed", venue: "back-room" })).toBeNull();
    }
  });

  it("makes the effects in the page's idle time, a few steps to a turn", async () => {
    // An idle page that has time for a single step each turn.
    const turns: (() => void)[] = [];
    const idle = vi.fn((run: (time: { timeRemaining: () => number }) => void) =>
      turns.push(() => run({ timeRemaining: () => 0 })),
    );
    vi.stubGlobal("requestIdleCallback", idle);
    try {
      const maker = createSoundMaker(() => null);
      let made: unknown = null;
      void maker.make({ kind: "effect", id: "maximum" }).then((sound) => {
        made = sound;
      });
      const flush = () => new Promise((resolve) => setTimeout(resolve));
      await flush();
      let count = 0;
      for (let next = turns.shift(); next !== undefined; next = turns.shift()) {
        expect(made).toBeNull();
        next();
        count++;
        await flush();
      }
      // The longest effect, spread over many turns, and complete.
      expect(count).toBeGreaterThan(20);
      expect(made).toEqual(createWorkshop()({ kind: "effect", id: "maximum" }));
      // A page that is never idle still gets its sounds.
      expect(idle.mock.lastCall).toEqual([expect.any(Function), { timeout: expect.any(Number) }]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("stops the worker and leaves nobody waiting when disposed", async () => {
    const w = fakeWorker();
    const maker = createSoundMaker(() => w.worker);
    const waiting = maker.make(THROW);
    maker.dispose();
    maker.dispose();
    expect(await waiting).toBeNull();
    expect(await maker.make(PRESS)).toBeNull();
    expect(w.terminations()).toBe(1);
  });

  it("hands over every channel it made, once each", { timeout: 60_000 }, () => {
    const work = createWorkshop();
    const cheer = work(CHEER);
    const buffers = buffersIn(cheer);
    expect(buffers).toHaveLength(2);
    expect(new Set(buffers).size).toBe(2);
    expect(buffersIn(work({ kind: "music", venue: "league-final", index: 0 }))).toHaveLength(4);
  });
});
