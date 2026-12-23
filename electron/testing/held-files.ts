import { type ChildProcess, spawn } from "node:child_process";
import * as nodeFs from "node:fs";
import { chmodSync } from "node:fs";
import { dirname } from "node:path";
import type { WriteCalls } from "../file-store";

/** Files another program holds, until the test lets go of them. */
export interface HeldFiles {
  /** Lets go at once, also while the game waits. More calls do nothing. */
  release(): void;
}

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
    return {
      release() {
        for (const path of paths) chmodSync(path, block === "all" ? 0o644 : 0o755);
      },
    };
  }
  const share = block === "all" ? "None" : "Read";
  const list = files.map((file) => `'${file.replaceAll("'", "''")}'`).join(",");
  const script = `
    $ErrorActionPreference = 'Stop'
    $held = foreach ($file in @(${list})) { [IO.File]::Open($file, 'Open', 'Read', '${share}') }
    [Console]::Out.WriteLine('held')
    Start-Sleep -Seconds 600`;
  const child = await powershellThatSays("held", script);
  return { release: () => child.kill() };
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
  return {
    release() {
      if (heldOnes.delete(file)) unread?.release();
    },
  };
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
export async function scanNewFiles(dir: string, ms: number): Promise<HeldFiles> {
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
  const child = await powershellThatSays("scanning", script);
  return { release: () => child.kill() };
}

/** Starts a PowerShell script, and waits until it has written `word`. */
async function powershellThatSays(word: string, script: string): Promise<ChildProcess> {
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  await new Promise<void>((resolve, reject) => {
    let errors = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      errors += chunk;
    });
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (chunk.includes(word)) resolve();
    });
    child.once("exit", () => reject(new Error(`couldn't hold the files: ${errors}`)));
  });
  return child;
}
