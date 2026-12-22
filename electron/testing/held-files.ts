import { spawn } from "node:child_process";
import { chmodSync } from "node:fs";
import { dirname } from "node:path";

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
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise<void>((resolve, reject) => {
    let errors = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      errors += chunk;
    });
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (chunk.includes("held")) resolve();
    });
    child.once("exit", () => reject(new Error(`couldn't hold the files: ${errors}`)));
  });
  return { release: () => child.kill() };
}
