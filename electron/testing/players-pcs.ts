import { GAME_CONTENT } from "../../src/core/content/game";
import { PLACEHOLDER_LADDER } from "../../src/core/content/ladder";
import { legLost, legWon, runWith } from "../../src/core/meta/fixtures";
import type { Profile } from "../../src/core/meta/profile";
import { decodeProfile } from "../../src/core/meta/profile-save";
import type { RunState } from "../../src/core/run/run";
import { decodeRunSave, encodeRunSave } from "../../src/core/run/save";
import { createPatience } from "../../src/platform/patience";
import { createProfileKeeper, type ProfileKeeper } from "../../src/platform/profile-save";
import { RUN_SLOT } from "../../src/platform/run-save";
import { createSaveSlot, memorySaveStorage, type SaveSlot } from "../../src/platform/save-slot";
import { type CloudSync, createCloudSync, SYNC_FILE } from "../steam/cloud-sync";
import { CLOUD_FILE } from "../steam/config";

/** The game stopped in the middle of what it did. */
export class Stopped extends Error {}

export type FakePc = ReturnType<typeof createPc>;

/**
 * One of the player's PCs: its saves, Steam's copy of the cloud, and the parts of the game that write
 * the saves. `server` is Steam's side of the cloud, which all PCs share.
 */
export function createPc(server: { text: string | null }, name: string) {
  const saves = memorySaveStorage();
  const states = memorySaveStorage();
  const log: string[] = [];
  /** Steam's copy on this PC, and the server's text it last knew. */
  const steam = { text: null as string | null, known: null as string | null };
  let writesLeft = Number.POSITIVE_INFINITY;
  let starts = 0;
  /** The game stops at a write, before or after it is done. */
  const written = (write: () => void): void => {
    if (writesLeft === 0) throw new Stopped();
    write();
    writesLeft--;
    if (writesLeft === 0) throw new Stopped();
  };
  /** What the code under test makes of the failed write doesn't matter: the game has stopped. */
  const stopping = (work: () => void): void => {
    try {
      work();
    } catch (error) {
      if (writesLeft > 0) throw error;
    }
    if (writesLeft === 0) throw new Stopped();
    writesLeft = Number.POSITIVE_INFINITY;
  };
  let game: { sync: CloudSync; keeper: ProfileKeeper; slot: SaveSlot<unknown> } | null = null;
  const playing = () => {
    if (game === null) throw new Error("the game isn't running");
    return game;
  };

  const pc = {
    saves,
    states,
    steam,
    log,
    /** Before it starts the game, Steam brings its copy up to date. If both changed, it asks. */
    download(choice: "cloud" | "this PC" = "cloud"): void {
      if (server.text === steam.known) return;
      if (steam.text === steam.known || choice === "cloud") steam.text = server.text;
      steam.known = server.text;
    },
    /** After the game has ended, Steam sends its copy, unless another PC was faster. */
    upload(): void {
      if (server.text !== steam.known) return;
      server.text = steam.text;
      steam.known = steam.text;
    },
    /**
     * Starts the game. With `stopAt` it stops at that write, counted from 0, by a `Stopped`. With
     * `late` Steam takes too long.
     */
    start({ stopAt = Number.POSITIVE_INFINITY, late = false } = {}): void {
      game = null;
      writesLeft = stopAt;
      starts++;
      const sync = createCloudSync({
        cloud: {
          read: (file) => (file === CLOUD_FILE ? steam.text : null),
          write: (_file, text) =>
            written(() => {
              steam.text = text;
            }),
        },
        saves: {
          read: (file) => saves.read(file),
          write: (file, text) => written(() => saves.write(file, text)),
        },
        states: {
          read: states.read,
          write: (file, text) => written(() => states.write(file, text)),
        },
        account: "me",
        session: `${name}-${starts}`,
        log: (message) => log.push(message),
      });
      stopping(() => sync.start(() => late));
      pc.startWithoutSteam();
      game = { ...playing(), sync };
    },
    /** Starts the game as the page does, with nothing between it and its files. */
    startWithoutSteam(): void {
      const slot = createSaveSlot(saves, RUN_SLOT, {
        decode: (text) => decodeRunSave(text, PLACEHOLDER_LADDER),
      });
      slot.load();
      const keeper = createProfileKeeper(saves, GAME_CONTENT, createPatience());
      game = { sync: { start() {}, send() {} }, keeper, slot };
    },
    /** Steam gets what is saved, with the game stopping at write `stopAt`. */
    send(stopAt = Number.POSITIVE_INFINITY): void {
      writesLeft = stopAt;
      stopping(() => playing().sync.send());
    },
    /** Finishes a leg of the run, or of a new one when there is none to go on with. */
    playLeg(seed: string, darts: number, won = true): void {
      const { keeper, slot } = playing();
      const saved = pc.run();
      const goesOn = saved?.status === "playing";
      const start = goesOn ? saved : keeper.newRun(saved?.number ?? 0);
      const leg = won ? legWon({ darts }) : { ...legLost(), darts };
      const dealt = runWith(
        [...(goesOn ? saved.results : []), leg],
        { ...start, unlocked: [] },
        goesOn ? saved.seed : seed,
      );
      // A leg that was played had its opponent picked.
      const over = dealt.status !== "playing" && dealt.choice !== null;
      const run = over
        ? { ...dealt, choice: { ...dealt.choice, picked: "safer" as const } }
        : dealt;
      const result = slot.save(encodeRunSave({ run, leg: null }));
      if (!result.ok) throw new Error(result.message);
      keeper.track(run, null);
    },
    reset(): void {
      playing().keeper.reset(pc.run()?.number ?? 0);
    },
    run(): RunState | null {
      const text = saves.files.get("run");
      return text === undefined ? null : decodeRunSave(text, PLACEHOLDER_LADDER).run;
    },
    profile(): Profile {
      return decodeProfile(saves.files.get("profile") ?? "");
    },
    darts: (): number => pc.profile().totals.darts,
    /** The copies that conflicts kept of `file`. */
    kept: (file: "run" | "profile"): string[] =>
      [...saves.files].filter(([key]) => key.startsWith(`${file}.conflict.`)).map(([, t]) => t),
    forget: () => states.files.delete(SYNC_FILE),
  };
  return pc;
}
