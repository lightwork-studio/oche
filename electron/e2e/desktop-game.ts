import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { constants, setPriority, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type CDPSession, chromium, type Page } from "@playwright/test";
import { GAME_ORIGIN } from "../game-files";
import { STEAM_APP_ID_VARIABLE } from "../steam/config";
import { thenCleanUp } from "../testing/clean-up";
import { type HeldFiles, holdFiles, scanNewFiles } from "../testing/held-files";
import { unlessEnded, within } from "../testing/within";
import { pageAfterCrash, startedPage } from "./game-page";

export const DESKTOP_DIR = fileURLToPath(new URL("../../dist-desktop/", import.meta.url));
export const APP_DIR = join(DESKTOP_DIR, "win-unpacked");
/** Screenshots for the PR. They live beside Playwright's own folder, which it empties. */
export const SHOTS_DIR = fileURLToPath(
  new URL("../../test-results/desktop-shots/", import.meta.url),
);

/** CI's runners have no GPU, so there WebGL runs in software. */
const GPU_ARGS = process.env.CI ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : [];

/**
 * How long the game may take to start, to show its page and to end. It needs a second or so, and on two busy
 * cores it once took more than 20 s to end. Each of these says what didn't happen, so the log of a failed
 * test names the step it stopped at.
 */
const START_MS = 60_000;
const PAGE_MS = 60_000;
const END_MS = 60_000;
/** How long PowerShell may take. It waits up to 30 s for a window, and takes a few seconds to start. */
const POWERSHELL_MS = 60_000;
/** How long the game may take to tell what a test asks its browser, or to crash when it is told to. */
const REPLY_MS = 30_000;

/** The address of the game's page. */
const GAME_PAGE = `${GAME_ORIGIN}/`;

/** The packaged game's process, with or without a page. */
export interface DesktopProgram {
  readonly pid: number;
  /** What the game has logged so far. */
  output(): string;
  /** Waits for the game to close by itself, with all its processes, and gives its exit code. */
  closed(): Promise<number | null>;
  /** Ends the game's processes at once, as a crash does, and waits until they are gone. */
  kill(): Promise<void>;
}

export interface DesktopGame extends DesktopProgram {
  readonly page: Page;
  /** Errors the page logged, but for those a test empties. */
  readonly errors: string[];
  /**
   * Crashes `page`, and waits until it has. `page` is the game's page now: a later one has to be crashed by
   * the connection it came from.
   */
  crash(page: Page): Promise<void>;
  /** Connects anew, for the page that takes a crashed one's place. Playwright gives up on those. */
  nextPage(): Promise<Page>;
  /** The command line of the process that draws. */
  gpuCommandLine(): Promise<string>;
}

/** A user data folder of the test's own, and the way to start the packaged game on it. */
export interface Desktop {
  readonly dir: string;
  /** Puts a file in the user data folder, for example `settings/display.json`. */
  put(path: string, text: string): void;
  /**
   * Starts the game, on Steam's app `steamAppId` when there is one. Otherwise it leaves Steam alone,
   * whatever app ID the game has: nobody's own Steam may see the tests' games.
   */
  start(steamAppId?: number): Promise<DesktopGame>;
  /** Holds `files` as `holdFiles` does, at most until the test is over. */
  hold(files: readonly string[], block: "all" | "writes"): Promise<HeldFiles>;
  /** Scans the new files in the folder's `folder` as `scanNewFiles` does, at most until the test is over. */
  scan(folder: string, ms: number): Promise<Pick<HeldFiles, "release">>;
  /** Starts the game on `folder` in the folder, when it isn't expected to get as far as a page. */
  launch(folder: string): DesktopProgram;
}

/** A started game, with what the ways to end it need. */
interface Program extends DesktopProgram {
  /** Chromium's debugging address, once it listens there. */
  readonly endpoint: Promise<string>;
  /** Fails with the exit code and what the game logged, once it has ended. */
  readonly ended: Promise<never>;
  /** Every process of the game seen so far: its own, and the ones it started. */
  readonly pids: Set<number>;
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function launchGame(dir: string, running: Set<Program>, steamAppId?: number): Program {
  const child: ChildProcess = spawn(
    join(APP_DIR, "Oche.exe"),
    [`--user-data-dir=${dir}`, "--remote-debugging-port=0", ...GPU_ARGS],
    {
      stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, [STEAM_APP_ID_VARIABLE]: String(steamAppId ?? "off") },
    },
  );
  const { pid } = child;
  if (pid === undefined) throw new Error("the game has no process");
  const pids = new Set([pid]);
  let output = "";
  const exit = new Promise<number | null>((resolve) => child.once("exit", resolve));
  const logged = new Promise<void>((resolve) => child.once("close", () => resolve()));
  const ended = exit.then(async (code) => {
    // Its last words can come after its end. A process it left behind could keep the log open.
    await Promise.race([logged, new Promise((resolve) => setTimeout(resolve, 1000))]);
    throw new Error(`the game closed with ${code}:\n${output}`);
  });
  const listening = new Promise<string>((resolve) => {
    child.stderr?.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
      const url = /DevTools listening on (ws:\S+)/.exec(output)?.[1];
      if (url !== undefined) resolve(url);
    });
  });
  const endpoint = Promise.race([listening, ended]);
  // Nobody waits for these when the game isn't expected to have a page, or to end.
  ended.catch(() => {});
  endpoint.catch(() => {});
  const closed = async (): Promise<number | null> => {
    const deadline = Date.now() + END_MS;
    const code = await within(END_MS, "the game didn't end", exit);
    // The processes the game started can outlive it for a moment, with its files still open.
    while ([...pids].some(isRunning)) {
      if (Date.now() > deadline) {
        throw new Error(`the game's processes didn't end within ${END_MS / 1000} s`);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    running.delete(program);
    return code;
  };
  const program: Program = {
    pid,
    pids,
    endpoint,
    ended,
    output: () => output,
    closed,
    async kill() {
      for (const each of pids) {
        try {
          process.kill(each, "SIGKILL");
        } catch {
          // Gone already.
        }
      }
      await closed();
    },
  };
  running.add(program);
  return program;
}

/**
 * Starts the packaged `Oche.exe` and connects over Chromium's debugging port. Playwright's own
 * Electron launcher needs the main process's debugger, which the packaged game refuses.
 */
async function startGame(
  dir: string,
  running: Set<Program>,
  steamAppId?: number,
): Promise<DesktopGame> {
  const program = launchGame(dir, running, steamAppId);
  const endpoint = await within(START_MS, "the game didn't start", program.endpoint);
  const { ended } = program;
  const browser = await unlessEnded(
    ended,
    chromium.connectOverCDP(endpoint, { timeout: START_MS }),
  );
  const cdp: CDPSession = await within(
    REPLY_MS,
    "the game took no command",
    unlessEnded(ended, browser.newBrowserCDPSession()),
  );
  /** The game's processes now, by what they do. */
  const processes = async () => {
    const { processInfo } = await within(
      REPLY_MS,
      "the game didn't say which processes it has",
      cdp.send("SystemInfo.getProcessInfo"),
    );
    for (const { id } of processInfo) program.pids.add(id);
    return processInfo;
  };
  /** The process that draws. The debugging port can be open a moment before it is there. */
  const gpu = async (): Promise<number> => {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const found = (await processes()).find(({ type }) => type === "GPU");
      if (found !== undefined) return found.id;
      if (Date.now() > deadline) throw new Error("the game has no GPU process");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  // Chromium lets the process that draws go before all others. Drawing in software takes every
  // core there is, and on CI's two that left the page and the test waiting for up to minutes.
  const calmDown = async () => {
    if (process.env.CI) setPriority(await gpu(), constants.priority.PRIORITY_BELOW_NORMAL);
  };
  const errors: string[] = [];
  // The search goes first, and hears of a crash from then on.
  const search = startedPage(browser, GAME_PAGE, {
    limitMs: PAGE_MS,
    ended,
    seen(page) {
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
    },
  });
  const [page] = await Promise.all([search, unlessEnded(ended, calmDown())]);
  return {
    page,
    pid: program.pid,
    errors,
    output: program.output,
    closed: program.closed,
    async crash(page) {
      const cdp = await within(
        REPLY_MS,
        "the page took no command",
        page.context().newCDPSession(page),
      );
      const gone = page.waitForEvent("crash", { timeout: 0 });
      // It never answers: the page is gone.
      void cdp.send("Page.crash").catch(() => {});
      await within(REPLY_MS, "the page didn't crash", gone);
    },
    nextPage: () => pageAfterCrash(endpoint, GAME_PAGE, { limitMs: PAGE_MS, ended }),
    async kill() {
      await processes();
      await program.kill();
    },
    async gpuCommandLine() {
      return powershell(
        `(Get-CimInstance Win32_Process -Filter 'ProcessId=${await gpu()}').CommandLine`,
      );
    },
  };
}

/**
 * Runs `use` with a user data folder of its own. Then it stops every game that `use` started and lets go of
 * every file it holds, also when it failed: a held file would keep the folder from being removed. Only a test
 * that runs into its own time limit leaves its folder behind: Playwright doesn't wait for the clean-up then.
 */
export async function withDesktop(use: (desktop: Desktop) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "oche-desktop-"));
  const running = new Set<Program>();
  const holds: Pick<HeldFiles, "release">[] = [];
  const desktop: Desktop = {
    dir,
    put(path, text) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    },
    start: (steamAppId) => startGame(dir, running, steamAppId),
    async hold(files, block) {
      const held = await holdFiles(files, block);
      holds.push(held);
      return held;
    },
    async scan(folder, ms) {
      const scanner = await scanNewFiles(join(dir, folder), ms);
      holds.push(scanner);
      return scanner;
    },
    launch: (folder) => launchGame(join(dir, folder), running),
  };
  await thenCleanUp(
    () => use(desktop),
    [
      () => [...running].map((program) => () => program.kill()),
      () => holds.map((held) => () => held.release()),
      // Windows lets go of a closed program's files a moment later.
      () => [() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })],
    ],
  );
}

function powershell(script: string): string {
  const args = ["-NoProfile", "-NonInteractive", "-Command", script];
  const limits = { windowsHide: true, timeout: POWERSHELL_MS };
  try {
    return execFileSync("powershell.exe", args, { encoding: "utf8", ...limits }).trim();
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ETIMEDOUT")) throw error;
    const [asked] = script.trim().split("\n").slice(-1);
    throw new Error(`PowerShell didn't end within ${POWERSHELL_MS / 1000} s: ${asked?.trim()}`);
  }
}

/** Whether Steam is installed for this user, running or not. */
export function hasSteam(): boolean {
  const found = powershell(
    `Test-Path HKCU:\\Software\\Valve\\Steam, HKLM:\\SOFTWARE\\WOW6432Node\\Valve\\Steam`,
  );
  return found.includes("True");
}

/** Waits for the error box of process `pid`, closes it as the player does, and gives its text. */
export function closeErrorBox(pid: number): string {
  return powershell(`
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    [Console]::OutputEncoding = [Text.Encoding]::UTF8
    $process = Get-Process -Id ${pid}
    for ($i = 0; $process.MainWindowTitle -ne 'Error'; $i++) {
      if ($i -ge 300) { throw 'the game shows no error box' }
      Start-Sleep -Milliseconds 100
      $process.Refresh()
    }
    $box = [Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
    $box.FindAll('Descendants', [Windows.Automation.Condition]::TrueCondition) |
      ForEach-Object { $_.Current.Name }
    [void]$process.CloseMainWindow()`);
}

const WINDOW_API = `
    Add-Type -Namespace Win32 -Name User -MemberDefinition @'
      [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int command);
      [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr window, int x, int y, int width, int height, bool draw);
'@`;

/** Waits for the window of process `pid`, which the game shows once its page is there. */
const windowOf = (pid: number): string => `
    $ErrorActionPreference = 'Stop'
    $process = Get-Process -Id ${pid}
    for ($i = 0; $process.MainWindowHandle -eq 0; $i++) {
      if ($i -ge 300) { throw 'the game has no window' }
      Start-Sleep -Milliseconds 100
      $process.Refresh()
    }`;

function callWindow(pid: number, call: string): void {
  powershell(`${WINDOW_API}${windowOf(pid)}
    $window = $process.MainWindowHandle
    [void][Win32.User]::${call}`);
}

/** Minimizes the window of process `pid`, or brings it back, from outside the game. */
export function minimizeWindow(pid: number, minimize: boolean): void {
  callWindow(pid, `ShowWindow($window, ${minimize ? 6 : 9})`);
}

/** Gives the window of process `pid` another place and size, as Windows does when it snaps it. */
export function snapWindow(pid: number, width: number, height: number): void {
  callWindow(pid, `MoveWindow($window, 0, 0, ${width}, ${height}, $true)`);
}

export interface MousePlace {
  readonly x: number;
  readonly y: number;
}

/**
 * Flicks with the mouse of Windows itself, not the page's: from `at` in the client area of the window of
 * process `pid`, it holds the button for a while, pushes up by `length` and lets go. Gives where the pointer
 * of Windows was before that and is after it.
 */
export function flickWithMouse(
  pid: number,
  at: MousePlace,
  length: number,
): { before: MousePlace; after: MousePlace } {
  const told = powershell(`
    Add-Type -Namespace Win32 -Name Mouse -MemberDefinition @'
      [StructLayout(LayoutKind.Sequential)] public struct Place { public int X; public int Y; }
      [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr window, ref Place place);
      [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
      [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
      [DllImport("user32.dll")] public static extern bool GetCursorPos(out Place place);
      [DllImport("user32.dll")] public static extern void mouse_event(uint what, int x, int y, uint data, UIntPtr extra);
'@${windowOf(pid)}
    $mouse = [Win32.Mouse]
    $place = New-Object Win32.Mouse+Place
    $place.X = ${Math.round(at.x)}
    $place.Y = ${Math.round(at.y)}
    [void]$mouse::SetForegroundWindow($process.MainWindowHandle)
    [void]$mouse::ClientToScreen($process.MainWindowHandle, [ref]$place)
    [void]$mouse::SetCursorPos($place.X, $place.Y)
    $mouse::mouse_event(1, 1, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 3000
    [void]$mouse::GetCursorPos([ref]$place)
    "$($place.X) $($place.Y)"
    $mouse::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 3000
    foreach ($i in 1..10) {
      $mouse::mouse_event(1, 0, ${-Math.round(length / 10)}, 0, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 10
    }
    $mouse::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 3000
    [void]$mouse::GetCursorPos([ref]$place)
    "$($place.X) $($place.Y)"`);
  const [before, after] = told.split(/\r?\n/).map((line) => {
    const [x = Number.NaN, y = Number.NaN] = line.split(" ").map(Number);
    return { x, y };
  });
  if (before === undefined || after === undefined) throw new Error(`no places in: ${told}`);
  return { before, after };
}

/** The title of the window of process `pid`. */
export function titleOf(pid: number): string {
  return powershell(`${windowOf(pid)}
    $process.MainWindowTitle`);
}

/**
 * How many frames a second the game draws of its scene, over at least `ms` milliseconds and
 * `atLeast` frames. It never answers for a game that draws nothing.
 */
export function drawnPerSecond(page: Page, ms: number, atLeast: number): Promise<number> {
  return page.evaluate(
    ([span, count]) =>
      new Promise<number>((resolve) => {
        const gl = WebGL2RenderingContext.prototype;
        const { drawElements } = gl;
        let drew = false;
        let frames = 0;
        gl.drawElements = function (...args) {
          drew = true;
          drawElements.apply(this, args);
        };
        const start = performance.now();
        const tick = (): void => {
          if (drew) frames++;
          drew = false;
          const elapsed = performance.now() - start;
          if (elapsed < span || frames < count) {
            requestAnimationFrame(tick);
            return;
          }
          gl.drawElements = drawElements;
          resolve((frames * 1000) / elapsed);
        };
        requestAnimationFrame(tick);
      }),
    [ms, atLeast] as const,
  );
}

/**
 * How many frames a second the page gets when each changes only a small square, on an empty page in
 * the game's place. That costs a software GPU next to nothing, so it shows what the screen allows.
 */
export async function emptyFramesPerSecond(page: Page, ms: number): Promise<number> {
  await page.goto("about:blank");
  return page.evaluate(
    (span) =>
      new Promise<number>((resolve) => {
        const square = document.createElement("div");
        square.style.cssText = "position: fixed; width: 16px; height: 16px";
        document.body.append(square);
        const start = performance.now();
        let frames = 0;
        const tick = (): void => {
          frames++;
          square.style.background = frames % 2 === 0 ? "red" : "blue";
          const elapsed = performance.now() - start;
          if (elapsed < span) requestAnimationFrame(tick);
          else resolve((frames * 1000) / elapsed);
        };
        requestAnimationFrame(tick);
      }),
    ms,
  );
}

/** The time between frames over the next `count` of them, in milliseconds. */
export async function frameTimes(
  page: Page,
  count: number,
): Promise<{ readonly median: number; readonly longest: number }> {
  const gaps = await page.evaluate(
    (frames) =>
      new Promise<number[]>((resolve) => {
        const times: number[] = [];
        const tick = (now: number): void => {
          times.push(now);
          if (times.length > frames) resolve(times.slice(1).map((t, i) => t - (times[i] ?? t)));
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    count,
  );
  gaps.sort((a, b) => a - b);
  return { median: Math.round(gaps[count >> 1] ?? 0), longest: Math.round(gaps.at(-1) ?? 0) };
}
