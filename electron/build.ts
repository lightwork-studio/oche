import { build, type InlineConfig } from "vite";

/** `node electron/build.ts`: bundles the shell's two scripts into `dist-electron/`. */
function bundle(entry: string, format: "es" | "cjs", file: string): InlineConfig {
  return {
    configFile: false,
    logLevel: "warn",
    publicDir: false,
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
// Sandboxed preload scripts can only be CommonJS in one file.
await build({ ...bundle("electron/preload.ts", "cjs", "preload.cjs") });
