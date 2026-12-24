import { GAME_CONTENT } from "../../src/core/content/game";
import { PLACEHOLDER_LADDER } from "../../src/core/content/ladder";
import { STYLES } from "../../src/core/content/styles";
import { legLost, legWon, runWith } from "../../src/core/meta/fixtures";
import { NEW_PROFILE, type Profile } from "../../src/core/meta/profile";
import { decodeProfile } from "../../src/core/meta/profile-save";
import type { RunState } from "../../src/core/run/run";
import { decodeRunSave, encodeRunSave } from "../../src/core/run/save";
import { createPatience } from "../../src/platform/patience";
import { createProfileKeeper } from "../../src/platform/profile-save";
import { RUN_SLOT } from "../../src/platform/run-save";
import { createSaveSlot, memorySaveStorage } from "../../src/platform/save-slot";
import type { TextStorage } from "../../src/platform/storage";
import { createRunGame, type RunGame } from "../../src/render/run-scene";
import type { FileStore } from "../file-store";
import type { SaveTexts } from "../steam/cloud-files";
import { type CloudSync, createCloudSync, finishReplacing, SYNC_FILE } from "../steam/cloud-sync";
import { createReplacement } from "../steam/replacement";

/** The game stopped in the middle of what it did. */
export class Stopped extends Error {}

export type FakePc = ReturnType<typeof createPc>;

/** Steam's side of the cloud, which all PCs share. */
export interface CloudServer {
  text: string | null;
}

/** What can go wrong while the game does something. Writes are counted from 0. */
export interface Trouble {
  /** The game stops at this write, before or after it is done. */
  readonly stopAt?: number;
  /** Another program holds a file: this write fails, and so do the ones after it. */
  readonly failFrom?: number;
  /** Until this one. */
  readonly failUntil?: number;
}

/** One frame. */
const STEP_MS = 1000 / 60;
/** The run's saves are made as it goes on, so they never take the time of a whole run. */
const MAX_STEPS = 60 * 600;

/**
 * One of the player's PCs: its saves, Steam's copy of the cloud, and the game on it. What the player
 * does goes through the page's own game and its own code for the saves (`createRunGame`).
 */
export function createPc(server: CloudServer, name: string) {
  const files = memorySaveStorage();
  const states = memorySaveStorage();
  const log: string[] = [];
  /** Steam's copy on this PC, and the server's text it last knew. */
  const steam = { text: null as string | null, known: null as string | null, isFull: false };
  let starts = 0;
  let pages = 0;
  let write = 0;
  let trouble: Trouble = {};
  let hasStopped = false;
  const written = (act: () => void): void => {
    const n = write++;
    if (hasStopped) throw new Stopped();
    const { stopAt, failFrom, failUntil } = trouble;
    if (failFrom !== undefined && n >= failFrom && n < (failUntil ?? Infinity)) {
      throw new Error("EBUSY");
    }
    if (n === stopAt) hasStopped = true;
    // Stopping at every other write, the write itself is still done.
    if (n !== stopAt || n % 2 === 1) act();
    if (hasStopped) throw new Stopped();
  };
  const troubled = (storage: ReturnType<typeof memorySaveStorage>): FileStore => ({
    read: storage.read,
    write: (file, text) => written(() => storage.write(file, text)),
    remove: (file) => written(() => storage.files.delete(file)),
  });
  /** Does `work` with `next` going wrong. What it makes of being stopped doesn't matter. */
  const during = async (next: Trouble, work: () => void | Promise<void>): Promise<void> => {
    [write, trouble, hasStopped] = [0, next, false];
    let failure: unknown = null;
    try {
      await work();
    } catch (error) {
      failure = error;
    }
    trouble = {};
    if (hasStopped) {
      game = null;
      hasStopped = false;
      throw new Stopped();
    }
    if (failure !== null) throw failure;
  };
  let game: { readonly sync: CloudSync | null; readonly saves: TextStorage } | null = null;
  const playing = () => {
    if (game === null) throw new Error("the game isn't running");
    return game;
  };
  /** The page from its load to its end, with `use` in between. */
  const page = (use: (game: RunGame) => void): void => {
    const events = new EventTarget();
    const { saves } = playing();
    const run = createRunGame(`${name}-page-${++pages}`, {
      storage: saves,
      start: "title",
      page: { events, hidden: () => false },
    });
    use(run);
    events.dispatchEvent(new Event("pagehide"));
  };
  /** The saves with their backups, as the page has them. */
  const shownFiles = (): [string, string][] =>
    ["run", "run.backup", "profile", "profile.backup"].flatMap((file) => {
      const text = (game?.saves ?? files).read(file);
      return text === null ? [] : [[file, text]];
    });

  const pc = {
    name,
    files: files.files,
    states: states.files,
    steam,
    log,
    /**
     * Before it starts the game, Steam brings its copy up to date. If both have changed, it asks the
     * player which one to use, on all PCs.
     */
    download(choice: "cloud" | "this PC" = "cloud"): void {
      if (server.text === steam.known) return;
      if (steam.text === steam.known || choice === "cloud") steam.text = server.text;
      else server.text = steam.text;
      steam.known = server.text;
    },
    /** After the game has ended, Steam sends its copy, unless another PC was faster. */
    upload(): void {
      if (server.text !== steam.known) return;
      server.text = steam.text;
      steam.known = steam.text;
    },
    /**
     * Starts the game: the sync, and then the page, up to its title. A sync that fails is in the log,
     * and the page opens all the same. `sync: false` is a start without Steam.
     */
    async start(options: Trouble & { readonly sync?: boolean } = {}): Promise<void> {
      starts++;
      const replacement = createReplacement(troubled(files));
      const { saves } = replacement;
      const sync = createCloudSync({
        files: replacement,
        states: troubled(states),
        account: "me",
        session: `${name}-${starts}`,
        log: (message) => log.push(message),
        upload: async (text) => {
          if (steam.isFull) throw new Error("the cloud is full");
          written(() => {
            steam.text = text;
          });
        },
      });
      const syncs = options.sync !== false;
      game = { sync: syncs ? sync : null, saves };
      await during(options, async () => {
        try {
          finishReplacing(replacement, troubled(states));
          if (syncs) sync.start(steam.text);
        } catch (error) {
          log.push(`failed: ${(error as Error).message}`);
        }
      });
      page(() => {});
      await pc.send();
    },
    /** Steam gets what is saved. */
    async send(next: Trouble = {}): Promise<void> {
      await during(next, async () => {
        try {
          await playing().sync?.send();
        } catch (error) {
          log.push(`not sent: ${(error as Error).message}`);
        }
      });
    },
    /**
     * Finishes a leg of the run, or of a new one on `seed` when there is none to go on with, without
     * throwing its darts one by one. A new one has `style`, or any of them, going by `darts`. It is on
     * `tier`, or without one its first lost leg ends it.
     */
    playLeg(
      seed: string,
      darts: number,
      won = true,
      style = STYLES[darts % STYLES.length]?.id,
      tier?: string,
    ): void {
      const { saves } = playing();
      const slot = createSaveSlot(saves, RUN_SLOT, {
        decode: (text) => decodeRunSave(text, PLACEHOLDER_LADDER),
      });
      slot.load();
      const keeper = createProfileKeeper(saves, GAME_CONTENT, createPatience());
      const saved = pc.run();
      const goesOn = saved?.status === "playing";
      const start = goesOn
        ? saved
        : { ...keeper.newRun(saved?.number ?? 0), ...(style && { style }) };
      const night = !goesOn ? tier : saved.terms.spares > 0 ? saved.terms.tier : undefined;
      const leg = won ? legWon({ darts }) : { ...legLost(), darts };
      const dealt = runWith(
        [...(goesOn ? saved.results : []), leg],
        { ...start, unlocked: [], ...(night === undefined ? {} : { tier: night }) },
        goesOn ? saved.seed : seed,
      );
      // A leg that was played had its opponent picked.
      const played = dealt.results.some((r) => r.leg === dealt.leg);
      const run =
        played && dealt.choice !== null
          ? { ...dealt, choice: { ...dealt.choice, picked: "safer" as const } }
          : dealt;
      const result = slot.save(encodeRunSave({ run, leg: null }));
      if (!result.ok) throw new Error(result.message);
      keeper.track(run, null);
    },
    /**
     * Throws `darts` darts in the page's own game, in the run or in a new one, and leaves the game in
     * the middle of the leg. Says how many landed. A new run has any of the styles that are open.
     */
    throwDarts(darts: number, isNew = false): number {
      let landed = 0;
      page((run) => {
        const wait = (): void => {
          for (let i = 0; i < 90; i++) run.idle?.(STEP_MS);
        };
        wait();
        if (!isNew) run.continueRun?.();
        for (const press of ["leaveShop", "chooseOpponent"] as const) {
          wait();
          if (run.waiting) run[press]?.("safer");
        }
        // With no run to go on with, that is still the title.
        run.newRun?.();
        wait();
        run.confirmNewRun?.();
        wait();
        const open = run.hudRun()?.styles?.open ?? [];
        if (open.length > 0) run.chooseStyle?.(open[(darts + pages) % open.length] ?? "");
        const screen = run.run()?.screen ?? null;
        if (screen === "title" || screen === "confirm" || screen === "style") {
          throw new Error(`no run was started or gone on with: the game is at its ${screen}`);
        }
        for (let i = 0; i < MAX_STEPS && landed < darts; i++) {
          if (run.waiting || run.state.phase === "leg-over") break;
          const throws = run.state.phase === "aiming" && run.state.phaseMs > 300;
          const input = { aim: { x: 0, y: 103 }, breathe: false, throw: throws };
          for (const event of run.step(input, STEP_MS)) {
            if (event.type === "released" && event.player === 0) landed++;
          }
        }
        // The last one still flies.
        for (let i = 0; i < 60; i++) {
          run.step({ aim: null, breathe: false, throw: false }, STEP_MS);
        }
      });
      return landed;
    },
    reset(): void {
      page((run) => {
        if (!run.resetProgress?.()) throw new Error("the progress wasn't reset");
      });
    },
    run(): RunState | null {
      const slot = createSaveSlot(memorySaveStorage(Object.fromEntries(shownFiles())), "run", {
        decode: (text) => decodeRunSave(text, PLACEHOLDER_LADDER).run,
      });
      const loaded = slot.load();
      return loaded.status === "loaded" ? loaded.value : null;
    },
    profile(): Profile {
      const slot = createSaveSlot(memorySaveStorage(Object.fromEntries(shownFiles())), "profile", {
        decode: decodeProfile,
      });
      const loaded = slot.load();
      return loaded.status === "loaded" ? loaded.value : NEW_PROFILE;
    },
    darts: (): number => pc.profile().totals.darts,
    /** The saves as the page has them. */
    texts(): SaveTexts {
      const { read } = game?.saves ?? files;
      return { run: read("run"), profile: read("profile") };
    },
    /** Whether the game that runs has a cloud. */
    isSyncing: (): boolean => game?.sync != null,
    /** The copies that conflicts kept of `file`. */
    kept: (file: "run" | "profile"): string[] =>
      [...files.files].filter(([key]) => key.startsWith(`${file}.conflict.`)).map(([, t]) => t),
    /** The state of the sync is gone. */
    forget: () => states.files.delete(SYNC_FILE),
  };
  return pc;
}
