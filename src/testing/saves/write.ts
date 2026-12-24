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
import type * as Today from "./today";

/**
 * The script behind the sets of old saves in `sets/` (docs/plan.md, "Old saves in the tests"):
 *
 * - `pnpm saves:add` records a set with today's code, for today's save version.
 * - `pnpm saves:add <commit>` records one with the code of that commit, for its version.
 *   Either stops if the version has a set. `--replace` records it again. A save that is the same as
 *   before keeps what `ends.json` says of how it ends today, and why.
 * - `pnpm saves:ends` plays every set with today's code and shows the saves whose leg ends otherwise
 *   than `ends.json` says, with what they are played with. It changes nothing.
 * - `pnpm saves:ends "<why>" [words of a name]...` writes down how they end now, and why, for all of them
 *   or those with one of these in the name, such as `v6-1` or `"v6-1 leg 5"`. How they ended when they
 *   were written stays beside it. The reason takes the place of the one before, also where a save that
 *   is named hasn't moved again, so it has to say all that moved the leg since it was written.
 *
 *   It does nothing while a save isn't what `expected.ts` says: that is a bug, and not another end.
 *
 * It bundles `record.ts` with the game's code and runs it, as `pnpm sim` does with the simulator.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const SETS = join(HERE, "sets");
const ENDS = join(SETS, "ends.json");
/** Where this folder is from the root. */
const FOLDER = "src/testing/saves";

type Notes = { [version: string]: SetNotes };

const [mode, ...args] = process.argv.slice(2);
const words = args.filter((arg) => arg !== "--replace");
if (mode === "add") await add(words[0], args.includes("--replace"));
else if (mode === "ends") await replay(words[0], words.slice(1));
else throw new Error("say `add [commit] [--replace]` or `ends [why] [words of a name]...`");

async function add(commit: string | undefined, replace: boolean): Promise<void> {
  const { recordSet, SAVE_VERSION: version } = await bundle<typeof Recorder>("record", commit);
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
  const notes = readNotes();
  const known = notes[version]?.ends ?? {};
  const kept = Object.entries(ends).map(([name, then]): [string, End] => {
    const end = known[name];
    return [name, typeof end === "object" && end.then === then ? end : then];
  });
  writeNotes({ ...notes, [version]: { ...by, ends: Object.fromEntries(kept) } });
  console.log(`version ${version}: ${saves.length} saves, ${packed.length} bytes`);
  if (missing.length > 0) {
    console.warn(`nothing in it shows: ${missing.join(", ")}`);
    console.warn("that is fine only for what a leg of this version never has");
  }
}

async function replay(why: string | undefined, names: readonly string[]): Promise<void> {
  const today = await bundle<typeof Today>("today");
  const reason = why?.trim();
  if (reason !== undefined && reason.length < today.SHORTEST_REASON) {
    return stop(`"${reason}" doesn't say why: name the change and what it did to the legs`);
  }
  const notes = readNotes();
  const sets = Object.keys(notes).map((version) => ({ version, saves: readSaves(version) }));
  const all = sets.flatMap(({ saves }) => saves.map((save) => save.name));
  const unknown = names.filter((words) => !all.some((name) => hasWords(name, words)));
  if (unknown.length > 0) return stop(`no save is named ${unknown.join(" or ")}`);

  const wrong = sets.flatMap(({ version, saves }) =>
    today.problemsIn(saves, (save) => today.changesIn(save, Number(version))),
  );
  if (wrong.length > 0) {
    for (const problem of wrong.slice(0, 20)) console.error(problem);
    return stop(
      `${wrong.length} things in old saves aren't what \`expected.ts\` says. That is a bug in the game or a step that \`expected.ts\` still needs, and no other end, so nothing is compared or written`,
    );
  }

  let moved = 0;
  const written: string[] = [];
  for (const { version, saves } of sets) {
    const set = notes[version];
    if (set === undefined) continue;
    const ends: { [save: string]: End } = { ...set.ends };
    for (const save of saves) {
      const end = set.ends[save.name];
      if (end === undefined) throw new Error(`ends.json has no end for ${save.name}`);
      const [then, known, before] =
        typeof end === "string" ? [end, end, null] : [end.then, end.now, end.why];
      let now: string;
      try {
        now = today.endOf(save);
      } catch (error) {
        throw new Error(`${save.name} can't be played to its end, so nothing is written`, {
          cause: error,
        });
      }
      const isNamed = names.some((words) => hasWords(save.name, words));
      if (now !== known) {
        moved++;
        console.log(`${save.name}\n  ${today.playedWith(save)}\n  then ${then}`);
        if (before !== null) console.log(`  was  ${known}\n       ${before}`);
        console.log(`  now  ${now}`);
      }
      // A save that is named takes the reason even if it has moved before and stays as it is now.
      const takesReason =
        names.length === 0 ? now !== known : isNamed && (now !== known || now !== then);
      if (reason === undefined || !takesReason) continue;
      ends[save.name] = now === then ? then : { then, now, why: reason };
      written.push(save.name);
      if (now !== known) moved--;
    }
    notes[version] = { ...set, ends };
  }
  if (written.length > 0) {
    writeNotes(notes);
    console.log(`written down, with the reason: ${written.join(", ")}`);
  }
  if (moved > 0) {
    stop(
      `${moved} saves end differently now. If the change means that, write them down: pnpm saves:ends "<why>" [words of a name]`,
    );
  } else {
    console.log("every save ends as ends.json says");
  }
}

/** Whether the words are in the name as whole words: `v6-1` isn't in `v6-13 leg 6 start`. */
function hasWords(name: string, words: string): boolean {
  return words.trim() !== "" && ` ${name} `.includes(` ${words.trim()} `);
}

function stop(message: string): void {
  console.error(message);
  process.exitCode = 1;
}

function readSaves(version: string): Recorder.OldSave[] {
  const text = brotliDecompressSync(readFileSync(join(SETS, `run-v${version}.br`))).toString();
  return text.split("\n").map((line) => JSON.parse(line) as Recorder.OldSave);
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

/** `<name>.ts` of this folder with the game's code of today, or `record.ts` with that of `commit`. */
async function bundle<T>(name: "record" | "today", commit?: string): Promise<T> {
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
        cpSync(join(HERE, file), join(root, FOLDER, file));
      }
    }
    const outDir = join(work, "out");
    await build({
      root,
      configFile: false,
      logLevel: "warn",
      build: { ssr: join(root, FOLDER, `${name}.ts`), outDir, emptyOutDir: true },
    });
    const out = [`${name}.js`, `${name}.mjs`].map((f) => join(outDir, f)).find(existsSync) ?? "";
    return (await import(pathToFileURL(out).href)) as T;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
