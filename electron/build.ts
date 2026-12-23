import { execFileSync } from "node:child_process";
import { build, type InlineConfig } from "vite";

/** The commit this builds, for the window's title, with a `+` when there are changes on top. */
function commit(): string {
  const git = (...args: string[]): string =>
    execFileSync("git", args, { encoding: "utf8", windowsHide: true }).trim();
  try {
    const changed = git("status", "--porcelain", "--untracked-files=no") !== "";
    return `${git("rev-parse", "--short=7", "HEAD")}${changed ? "+" : ""}`;
  } catch {
    return "unknown";
  }
}

/** `node electron/build.ts`: bundles the shell's scripts into `dist-electron/`. */
function bundle(entry: string, format: "es" | "cjs", file: string): InlineConfig {
  return {
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    define: { __OCHE_COMMIT__: JSON.stringify(commit()) },
    build: {
      ssr: entry,
      // The Node.js in Electron 45.
      target: "node24",
      outDir: "dist-electron",
      emptyOutDir: false,
      rollupOptions: {
        external: ["electron"],
        output: { format, entryFileNames: file },
      },
    },
  };
}

await build({ ...bundle("electron/main.ts", "es", "main.js") });
await build({ ...bundle("electron/steam/worker.ts", "es", "steam.js") });
// Sandboxed preload scripts can only be CommonJS in one file.
await build({ ...bundle("electron/preload.ts", "cjs", "preload.cjs") });
