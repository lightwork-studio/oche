import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import { build } from "vite";
import type * as Recorder from "./record";

/**
 * The script behind the sets of old saves in `sets/` (docs/plan.md, "Old saves in the tests"):
 *
 * - `pnpm saves:add` records a set with today's code, for today's save version, in place of the one
 *   that version has.
 * - `pnpm saves:add <commit>` records one with the code of that commit, for its version.
 * - `pnpm saves:ends` plays every set again with today's code and writes down how its legs end now.
 *
 * It bundles `record.ts` with the game's code and runs it, as `pnpm sim` does with the simulator.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const SETS = join(HERE, "sets");
const ENDS = join(SETS, "ends.json");
/** Where `record.ts` is from the root. */
const RECORD = "src/testing/saves/record.ts";

type Ends = { [version: string]: { [save: string]: string } };

const [mode, ...rest] = process.argv.slice(2);
if (mode === "add") await add(rest[0]);
else if (mode === "ends") await replayAll();
else throw new Error("say `add`, `add <commit>` or `ends`");

async function add(commit: string | undefined): Promise<void> {
  const { recordSet } = await bundle(commit);
  const { version, saves, ends } = recordSet();
  mkdirSync(SETS, { recursive: true });
  const text = saves.map((save) => JSON.stringify(save)).join("\n");
  const packed = brotliCompressSync(text, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_LGWIN]: 24,
      [constants.BROTLI_PARAM_SIZE_HINT]: Buffer.byteLength(text),
    },
  });
  writeFileSync(join(SETS, `run-v${version}.br`), packed);
  writeEnds({ ...readEnds(), [version]: ends });
  console.log(`version ${version}: ${saves.length} saves, ${packed.length} bytes`);
}

async function replayAll(): Promise<void> {
  const { endsOf } = await bundle();
  const ends: Ends = {};
  for (const version of Object.keys(readEnds())) {
    const text = brotliDecompressSync(readFileSync(join(SETS, `run-v${version}.br`))).toString();
    const saves = text.split("\n").map((line) => JSON.parse(line) as Recorder.OldSave);
    ends[version] = endsOf(saves);
  }
  const before = readEnds();
  const moved = Object.entries(ends).flatMap(([version, set]) =>
    Object.keys(set).filter((name) => before[version]?.[name] !== set[name]),
  );
  writeEnds(ends);
  console.log([`${moved.length} saves end differently now`, ...moved].join("\n  "));
}

function readEnds(): Ends {
  return existsSync(ENDS) ? JSON.parse(readFileSync(ENDS, "utf8")) : {};
}

function writeEnds(ends: Ends): void {
  writeFileSync(ENDS, `${JSON.stringify(ends, null, 2)}\n`);
}

/** `record.ts` with the game's code of today, or of `commit`. */
async function bundle(commit?: string): Promise<typeof Recorder> {
  const work = mkdtempSync(join(tmpdir(), "oche-saves-"));
  try {
    let root = ROOT;
    if (commit !== undefined) {
      root = join(work, "game");
      const tar = join(work, "game.tar");
      execFileSync("git", ["archive", "--output", tar, commit, "src/core"], { cwd: ROOT });
      mkdirSync(root);
      execFileSync("tar", ["-xf", "../game.tar"], { cwd: root });
      for (const file of ["record.ts", "hand.ts"]) {
        cpSync(join(HERE, file), join(root, dirname(RECORD), file));
      }
    }
    const outDir = join(work, "out");
    await build({
      root,
      configFile: false,
      logLevel: "warn",
      build: { ssr: join(root, RECORD), outDir, emptyOutDir: true },
    });
    const out = ["record.js", "record.mjs"].map((f) => join(outDir, f)).find(existsSync) ?? "";
    return (await import(pathToFileURL(out).href)) as typeof Recorder;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
