/**
 * All the game asks of Steam. `steamworks.ts` answers with the real library, in a process of its own
 * (`worker.ts`), and tests with a fake (`electron/testing/fake-steam.ts`). Nothing of it reaches the
 * page. Any of it may throw.
 */
export interface SteamCalls {
  /** Connects to the Steam client that runs on this PC. Everything else comes after it. */
  connect(): SteamPlayer;
  /** Whether the player has an achievement on Steam. False too while Steam can't say. */
  hasAchievement(name: string): boolean;
  /** Gives it to the player. Says whether Steam took it: not before it has loaded their stats. */
  unlockAchievement(name: string): boolean;
  /** Whether the player has Steam Cloud switched on, for their account and for the game. */
  cloudEnabled(): boolean;
  /**
   * The text of a file in Steam Cloud, or null when there is none. Steam keeps a copy on this PC, and
   * brings it up to date before it starts the game and after the game has ended. This is that copy.
   */
  readCloud(name: string): string | null;
  /** Replaces the file. Throws unless Steam has it afterwards. */
  writeCloud(name: string, text: string): void;
}

export interface SteamPlayer {
  /** The signed-in account's ID. */
  readonly account: string;
  /** Whether the account may play the game. */
  readonly owned: boolean;
}

/** The same calls from the main process, which never waits for Steam. */
export type SteamClient = {
  readonly [K in keyof SteamCalls]: (
    ...args: Parameters<SteamCalls[K]>
  ) => Promise<ReturnType<SteamCalls[K]>>;
} & {
  /** Ends the process that talks to Steam, whatever it is doing. Every call fails from then on. */
  close(): void;
};

/** A message to the worker, and its answer. */
export interface Call {
  readonly method: keyof SteamCalls;
  readonly args: readonly unknown[];
}
export type Answer =
  { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly message: string };

/** The part of Electron's `UtilityProcess` the client needs. */
export interface Worker {
  postMessage(call: Call): void;
  on(event: "message", listener: (answer: Answer) => void): unknown;
  on(event: "exit", listener: (code: number) => void): unknown;
  kill(): unknown;
}

/** How long one call may take, in milliseconds, before Steam counts as gone. */
export const CALL_LIMIT_MS = 10_000;

/**
 * The client whose calls `worker` answers, one after the other. When a call takes too long or the
 * worker ends, it is given up on, and every call fails from then on: the next start tries again. `log`
 * is told at once, since nothing may be waiting for an answer then.
 */
export function createSteamClient(worker: Worker, log: (message: string) => void): SteamClient {
  interface Waiting {
    readonly call: Call;
    resolve(value: unknown): void;
    reject(error: Error): void;
  }
  /** The first one is with the worker. */
  const waiting: Waiting[] = [];
  let gone: Error | null = null;
  let timer: NodeJS.Timeout | undefined;
  const giveUp = (why: string): void => {
    if (gone !== null) return;
    gone = new Error(why);
    clearTimeout(timer);
    worker.kill();
    for (const { reject } of waiting.splice(0)) reject(gone);
  };
  const lose = (why: string): void => {
    if (gone === null) log(why);
    giveUp(why);
  };
  const next = (): void => {
    const first = waiting[0];
    if (first === undefined) return;
    timer = setTimeout(() => lose("Steam doesn't answer"), CALL_LIMIT_MS);
    worker.postMessage(first.call);
  };
  worker.on("message", (answer) => {
    clearTimeout(timer);
    const first = waiting.shift();
    if (answer.ok) first?.resolve(answer.value);
    else first?.reject(new Error(answer.message));
    if (gone === null) next();
  });
  worker.on("exit", (code) => lose(`the Steam process ended with ${code}`));

  const call =
    <K extends keyof SteamCalls>(method: K) =>
    (...args: Parameters<SteamCalls[K]>) =>
      new Promise<ReturnType<SteamCalls[K]>>((resolve, reject) => {
        if (gone !== null) {
          reject(gone);
          return;
        }
        waiting.push({
          call: { method, args },
          resolve: resolve as (value: unknown) => void,
          reject,
        });
        if (waiting.length === 1) next();
      });
  return {
    connect: call("connect"),
    hasAchievement: call("hasAchievement"),
    unlockAchievement: call("unlockAchievement"),
    cloudEnabled: call("cloudEnabled"),
    readCloud: call("readCloud"),
    writeCloud: call("writeCloud"),
    close: () => giveUp("the game has closed Steam"),
  };
}

/** The worker's side: does what `call` asks of `steam`. */
export function answerCall(steam: SteamCalls, { method, args }: Call): Answer {
  try {
    const ask = steam[method] as (...args: readonly unknown[]) => unknown;
    return { ok: true, value: ask(...args) };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}
