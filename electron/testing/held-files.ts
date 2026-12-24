import { type ChildProcess, spawn } from "node:child_process";
import * as nodeFs from "node:fs";
import { chmodSync } from "node:fs";
import { dirname } from "node:path";
import type { WriteCalls } from "../file-store";
import { within } from "./within";

/** Files another program holds, until the test lets go of them. */
export interface HeldFiles {
  /** Lets go, and resolves once the files are free. More calls do no harm. */
  release(): Promise<void>;
  /** Lets go in the middle of a call that keeps everything waiting, and returns once the files are free. */
  releaseNow(): void;
}

/** How long the system may take to end the program that holds the files, on a PC at full load. */
const LET_GO_LIMIT_MS = 30_000;
/** How long the program that holds them may take to start. */
const HOLD_LIMIT_MS = 30_000;

/**
 * Holds `files` as a virus scanner or a backup program does. `all` keeps everybody else from
 * reading them too, `writes` only from replacing them.
 *
 * On Windows another process really opens them without sharing them, so the calls fail as they do
 * for a player. Other systems have no such locks, so there the files' permissions do it.
 */
export async function holdFiles(
  files: readonly string[],
  block: "all" | "writes",
): Promise<HeldFiles> {
  if (process.platform !== "win32") {
    const paths = block === "all" ? files : files.map((file) => dirname(file));
    for (const path of paths) chmodSync(path, block === "all" ? 0o000 : 0o555);
    return freed(() => {
      for (const path of paths) chmodSync(path, block === "all" ? 0o644 : 0o755);
    });
  }
  const share = block === "all" ? "None" : "Read";
  const list = files.map((file) => `'${file.replaceAll("'", "''")}'`).join(",");
  const script = `
    $ErrorActionPreference = 'Stop'
    $held = foreach ($file in @(${list})) { [IO.File]::Open($file, 'Open', 'Read', '${share}') }
    [Console]::Out.WriteLine('held')
    Start-Sleep -Seconds 600`;
  const { child, ended } = await powershellThatSays("held", script);
  return {
    async release() {
      child.kill();
      await ended();
    },
    releaseNow() {
      child.kill();
      for (const file of files) waitUntilFree(file);
    },
  };
}

/** Files that `letGo` frees on the spot, both ways. */
function freed(letGo: () => void): HeldFiles {
  return { release: async () => letGo(), releaseNow: letGo };
}

/**
 * Waits until nobody holds `file`, without giving the thread away. The program that held it has only been
 * told to end, and on a busy PC that takes a few hundred milliseconds.
 */
function waitUntilFree(file: string): void {
  const deadline = Date.now() + LET_GO_LIMIT_MS;
  for (;;) {
    try {
      // To read and write it, which either way of holding a file refuses.
      nodeFs.closeSync(nodeFs.openSync(file, "r+"));
      return;
    } catch (error) {
      if (Date.now() > deadline) throw new Error(`${file} is still held`, { cause: error });
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}

/** What `holdOne` holds, for `HOLDING_FS`. */
const heldOnes = new Set<string>();

/**
 * Holds `file` and nothing beside it, which `holdFiles` can't do outside of Windows: there, only a
 * whole folder can be kept from having its files replaced. So a store that is to notice has to be made
 * with `HOLDING_FS`, which refuses it as Windows does.
 */
export async function holdOne(file: string, block: "all" | "writes"): Promise<HeldFiles> {
  if (process.platform === "win32") return holdFiles([file], block);
  const unread = block === "all" ? await holdFiles([file], "all") : null;
  heldOnes.add(file);
  return freed(() => {
    if (heldOnes.delete(file)) unread?.releaseNow();
  });
}

/** The file system for a store whose files `holdOne` holds. */
export const HOLDING_FS: WriteCalls = {
  mkdir: (dir) => nodeFs.mkdirSync(dir, { recursive: true }),
  open: (path) => nodeFs.openSync(path, "w"),
  write: (fd, data, offset) => nodeFs.writeSync(fd, data, offset),
  sync: nodeFs.fsyncSync,
  close: nodeFs.closeSync,
  rename(from, to) {
    if (heldOnes.has(to)) throw Object.assign(new Error(`EPERM: ${to} is held`), { code: "EPERM" });
    nodeFs.renameSync(from, to);
  },
  remove: (path) => nodeFs.rmSync(path, { force: true }),
};

/**
 * Opens every new `.tmp` file in the folder `dir` once for `ms` milliseconds, as a virus scanner
 * does. While it has one open, the file can't be renamed. Windows only.
 */
export async function scanNewFiles(dir: string, ms: number): Promise<Pick<HeldFiles, "release">> {
  const script = `
    $ErrorActionPreference = 'Stop'
    Add-Type -TypeDefinition @'
      using System.Collections.Concurrent;
      using System.Collections.Generic;
      using System.IO;
      using System.Threading;
      public static class Scanner {
        public static void Run(string dir, int ms) {
          var found = new BlockingCollection<string>();
          var seen = new Dictionary<string, long>();
          var watcher = new FileSystemWatcher(dir, "*.tmp");
          watcher.NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite;
          watcher.Created += (sender, e) => found.Add(e.FullPath);
          watcher.Changed += (sender, e) => found.Add(e.FullPath);
          watcher.EnableRaisingEvents = true;
          System.Console.Out.WriteLine("scanning");
          foreach (var file in found.GetConsumingEnumerable()) {
            try {
              long last;
              // The same writing is reported a few times over.
              if (seen.TryGetValue(file, out last) && last == File.GetLastWriteTimeUtc(file).Ticks) continue;
              using (File.Open(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) Thread.Sleep(ms);
              seen[file] = File.GetLastWriteTimeUtc(file).Ticks;
            } catch (IOException) {
              // Renamed already.
            }
          }
        }
      }
'@
    [Scanner]::Run('${dir.replaceAll("'", "''")}', ${ms})`;
  const { child, ended } = await powershellThatSays("scanning", script);
  return {
    async release() {
      child.kill();
      await ended();
    },
  };
}

/** A program the tests started. */
interface Helper {
  readonly child: ChildProcess;
  /** Waits until it is gone, and with it whatever it held. */
  ended(): Promise<void>;
}

/** Starts a PowerShell script, and waits until it has written `word`. */
async function powershellThatSays(word: string, script: string): Promise<Helper> {
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const exit = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  const said = new Promise<void>((resolve, reject) => {
    let errors = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      errors += chunk;
    });
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (chunk.includes(word)) resolve();
    });
    child.once("exit", () => reject(new Error(`couldn't hold the files: ${errors}`)));
  });
  try {
    await within(HOLD_LIMIT_MS, `the program that holds the files didn't say "${word}"`, said);
  } catch (error) {
    // Nobody else could let go of what it holds.
    child.kill();
    throw error;
  }
  return {
    child,
    ended: () => within(LET_GO_LIMIT_MS, "the program that held the files didn't end", exit),
  };
}
