import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  type Answer,
  answerCall,
  CALL_LIMIT_MS,
  type Call,
  createSteamClient,
  type SteamCalls,
  type Worker,
} from "./client";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A worker that answers when the test says so. */
function fakeWorker() {
  const calls: Call[] = [];
  const kill = vi.fn();
  const log = vi.fn();
  let onMessage = (_: Answer): void => {};
  let onExit = (_: number): void => {};
  const on = (event: "message" | "exit", listener: unknown): void => {
    if (event === "message") onMessage = listener as typeof onMessage;
    else onExit = listener as typeof onExit;
  };
  const worker = { postMessage: (call: Call) => calls.push(call), on, kill } as Worker;
  return {
    calls,
    kill,
    log,
    client: createSteamClient(worker, log),
    answers: (value: unknown) => onMessage({ ok: true, value }),
    fails: (message: string) => onMessage({ ok: false, message }),
    exits: (code: number) => onExit(code),
  };
}

it("makes one call after the other, and gives each its own answer", async () => {
  const { calls, client, answers, fails } = fakeWorker();
  const [read, write] = [client.readCloud("saves"), client.writeCloud("saves", "text")];
  expect(calls).toEqual([{ method: "readCloud", args: ["saves"] }]);
  answers("old");
  await expect(read).resolves.toBe("old");
  expect(calls.at(-1)).toEqual({ method: "writeCloud", args: ["saves", "text"] });
  fails("full");
  await expect(write).rejects.toThrow("full");
  const enabled = client.cloudEnabled();
  answers(true);
  await expect(enabled).resolves.toBe(true);
  // Nothing is timed any more.
  expect(vi.getTimerCount()).toBe(0);
});

it("gives up on a Steam that doesn't answer, and ends its process", async () => {
  const { calls, client, kill, log, answers } = fakeWorker();
  const waiting = Promise.allSettled([client.connect(), client.cloudEnabled()]);
  vi.advanceTimersByTime(CALL_LIMIT_MS - 1);
  expect(kill).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(kill).toHaveBeenCalledOnce();
  expect(log.mock.calls).toEqual([["Steam doesn't answer"]]);
  for (const { status } of await waiting) expect(status).toBe("rejected");
  await expect(client.cloudEnabled()).rejects.toThrow("doesn't answer");
  // Too late.
  answers({ account: "1", owned: true });
  expect(calls).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("fails every call once the process has ended", async () => {
  const { client, exits } = fakeWorker();
  const waiting = client.connect();
  exits(-1073741819);
  await expect(waiting).rejects.toThrow("the Steam process ended with -1073741819");
  await expect(client.readCloud("saves")).rejects.toThrow("ended");
});

it("says at once that the process has ended, though nobody waits for it", () => {
  const { exits, log } = fakeWorker();
  exits(-1073741819);
  exits(-1073741819);
  expect(log.mock.calls).toEqual([["the Steam process ended with -1073741819"]]);
});

it("ends the process when it is closed, whatever that is doing", async () => {
  const { client, kill, log, exits } = fakeWorker();
  const waiting = client.writeCloud("saves", "text");
  client.close();
  client.close();
  expect(kill).toHaveBeenCalledOnce();
  await expect(waiting).rejects.toThrow("closed");
  exits(0);
  expect(log).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("answers a call, and says what went wrong with one", () => {
  const steam = {
    readCloud: (name: string) => `${name}!`,
    cloudEnabled() {
      throw new Error("Steam is gone");
    },
  } as unknown as SteamCalls;
  expect(answerCall(steam, { method: "readCloud", args: ["saves"] })).toEqual({
    ok: true,
    value: "saves!",
  });
  expect(answerCall(steam, { method: "cloudEnabled", args: [] })).toEqual({
    ok: false,
    message: "Steam is gone",
  });
});
