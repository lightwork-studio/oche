import { readFileSync } from "node:fs";
import { build } from "electron-builder";

/**
 * `node electron/package.ts`: packs `dist/` and `dist-electron/` with Electron into
 * `dist-desktop/`, as a folder to run (`win-unpacked/`) and the Windows zip.
 */
const read = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
/** The SHA-256 of every Electron download, from the npm package that the lockfile pins. */
const checksums = read("../node_modules/electron/checksums.json") as Record<string, string>;
const { version } = read("../package.json") as { version: string };

// The builder's own level, 7, takes more than twice as long for a zip half a percent smaller.
process.env.ELECTRON_BUILDER_COMPRESSION_LEVEL ??= "5";

await build({
  win: ["zip"],
  x64: true,
  publish: "never",
  config: {
    appId: "studio.lightwork.oche",
    productName: "Oche",
    copyright: "Copyright © Lightwork Studio",
    directories: { output: "dist-desktop" },
    // The web build bundles everything it needs, so no package from `node_modules` goes in.
    files: ["dist/**", "!dist/**/*.map", "dist-electron/**", "package.json", "!node_modules/**"],
    // Beside the game, where a player can read them. Electron's own two are there already
    // (`LICENSE.electron.txt` and `LICENSES.chromium.html`).
    extraFiles: [
      { from: "public/licenses", to: "licenses" },
      { from: "node_modules/three/LICENSE", to: "licenses/three.txt" },
      { from: "node_modules/steamworks.js/LICENSE", to: "licenses/steamworks.js.txt" },
      { from: "electron/licenses/steamworks.js-rust.txt", to: "licenses/steamworks.js-rust.txt" },
    ],
    // Windows can only load a native library from a real file, so it isn't in the archive. Without a
    // Steam app ID it is never loaded (`steam/config.ts`).
    extraResources: [
      { from: "node_modules/steamworks.js/dist/win64", to: "steam", filter: ["*.node", "*.dll"] },
    ],
    electronDownload: { checksums },
    electronLanguages: ["en-US"],
    npmRebuild: false,
    win: { icon: "electron/icon.png" },
    artifactName: `Oche-${version}-win-x64.zip`,
    // What the packaged program refuses: running as plain Node.js, a debugger on the main
    // process, and any script but the packed and checked `app.asar`. Steam's native library is the one
    // thing it loads from outside.
    electronFuses: {
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
      grantFileProtocolExtraPrivileges: false,
    },
  },
});
