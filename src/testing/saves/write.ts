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
import type { End, SetNotes } from "./sets";

/**
 * The script behind the sets of old saves in `sets/` (docs/plan.md, "Old saves in the tests"):
 *
 * - `pnpm saves:add` records a set with today's code, for today's save version.
 * - `pnpm saves:add <commit>` records one with the code of that commit, for its version.
 *   Either stops if the version has a set. `--replace` records it again.
 * - `pnpm saves:ends` plays every set with today's code and shows the saves whose leg ends otherwise
 *   than `ends.json` says, with what they are played with. It changes nothing.
 * - `pnpm saves:ends "<why>" [part of a name]...` writes down how they end now, and why, for all of them
 *   or those with such a name. How they ended when they were written stays beside it.
 *
 * It bundles `record.ts` with the game's code and runs it, as `pnpm sim` does with the simulator.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const SETS = join(HERE, "sets");
const ENDS = join(SETS, "ends.json");
/** Where `record.ts` is from the root. */
const RECORD = "src/testing/saves/record.ts";

type Notes = { [version: string]: SetNotes };

const [mode, ...args] = process.argv.slice(2);
const words = args.filter((arg) => arg !== "--replace");
if (mode === "add") await add(words[0], args.includes("--replace"));
else if (mode === "ends") await replay(words[0], words.slice(1));
else throw new Error("say `add [commit] [--replace]` or `ends [why] [part of a name]...`");

async function add(commit: string | undefined, replace: boolean): Promise<void> {
  const { recordSet, SAVE_VERSION: version } = await bundle(commit);
  const file = join(SETS, `run-v${version}.br`);
  if (existsSync(file) && !replace) {
    console.error(
      `version ${version} has a set. It stands for the files players have, so it stays once the version is released. Before that, \`--replace\` records it again.`,
    );
    process.exitCode = 1;
    return;
  }
  const { saves, ends, missing } = recordSet();
  mkdirSync(SETS, { recursive: true });
  const text = saves.map((save) => JSON.stringify(save)).join("\n");
  const packed = brotliCompressSync(text, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_LGWIN]: 24,
      [constants.BROTLI_PARAM_SIZE_HINT]: Buffer.byteLength(text),
    },
  });
  writeFileSync(file, packed);
  const by = { commit: commit === undefined ? null : hashOf(commit), core: coreOf(commit) };
  writeNotes({ ...readNotes(), [version]: { ...by, ends } });
  console.log(`version ${version}: ${saves.length} saves, ${packed.length} bytes`);
  if (missing.length > 0) {
    console.warn(`no leg of it is played with: ${missing.join(", ")}`);
    console.warn("that is fine only for what this version never deals or sells");
  }
}

async function replay(why: string | undefined, names: readonly string[]): Promise<void> {
  const { endOf, playedWith } = await bundle();
  const notes = readNotes();
  let moved = 0;
  let written = 0;
  let refused = 0;
  for (const [version, set] of Object.entries(notes)) {
    const text = brotliDecompressSync(readFileSync(join(SETS, `run-v${version}.br`))).toString();
    const ends: { [save: string]: End } = {};
    for (const line of text.split("\n")) {
      const save = JSON.parse(line) as Recorder.OldSave;
      const end = set.ends[save.name];
      if (end === undefined) throw new Error(`ends.json has no end for ${save.name}`);
      ends[save.name] = end;
      let now: string;
      try {
        now = endOf(save);
      } catch (error) {
        refused++;
        console.error(
          `${save.name}\n  is refused: ${error instanceof Error ? error.message : error}`,
        );
        continue;
      }
      const known = typeof end === "string" ? end : end.now;
      if (now === known) continue;
      moved++;
      const then = typeof end === "string" ? end : end.then;
      console.log(`${save.name}\n  ${playedWith(save)}\n  then ${then}`);
      if (known !== then) console.log(`  was  ${known}`);
      console.log(`  now  ${now}`);
      if (why === undefined || !(names.length === 0 || names.some((n) => save.name.includes(n)))) {
        continue;
      }
      written++;
      const reasons = typeof end === "string" ? why : `${end.why} ${why}`;
      ends[save.name] = now === then ? then : { then, now, why: reasons };
    }
    notes[version] = { ...set, ends };
  }
  console.log(`${moved} saves end differently now, ${written} of them to write down`);
  if (refused > 0) {
    console.error(`${refused} saves are refused: the game has to load them, so nothing is written`);
    process.exitCode = 1;
    return;
  }
  if (written > 0) writeNotes(notes);
  if (moved > written) {
    console.log(
      'if the change means that, write them down: pnpm saves:ends "<why>" [part of a name]',
    );
    process.exitCode = 1;
  }
}

function readNotes(): Notes {
  return existsSync(ENDS) ? JSON.parse(readFileSync(ENDS, "utf8")) : {};
}

function writeNotes(notes: Notes): void {
  writeFileSync(ENDS, `${JSON.stringify(notes, null, 2)}\n`);
}

function git(args: readonly string[], env: Readonly<Record<string, string>> = {}): string {
  const options = { cwd: ROOT, encoding: "utf8", env: { ...process.env, ...env } } as const;
  return execFileSync("git", args, options).trim();
}

function hashOf(commit: string): string {
  return git(["rev-parse", "--short=10", `${commit}^{commit}`]);
}

/** Git's hash of `src/core` in `commit`, or as it is in the working tree. */
function coreOf(commit: string | undefined): string {
  if (commit !== undefined) return git(["rev-parse", `${commit}:src/core`]);
  // Through an index of its own, so that nothing gets staged.
  const work = mkdtempSync(join(tmpdir(), "oche-index-"));
  try {
    const env = { GIT_INDEX_FILE: join(work, "index") };
    git(["read-tree", "HEAD"], env);
    git(["add", "--all", "src/core"], env);
    return git(["write-tree", "--prefix=src/core/"], env);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** `record.ts` with the game's code of today, or of `commit`. */
async function bundle(commit?: string): Promise<typeof Recorder> {
  const work = mkdtempSync(join(tmpdir(), "oche-saves-"));
  try {
    let root = ROOT;
    if (commit !== undefined) {
      root = join(work, "game");
      const tar = join(work, "game.tar");
      git(["archive", "--output", tar, commit, "src/core"]);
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
