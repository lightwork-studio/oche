import { readList, readNullable, readNumber, readObject, readString } from "../../src/core/plain";
import { decodeSaveFile, encodeSaveFile, type SaveFormat } from "../../src/core/save-file";
import { type History, readHistory } from "./history";
import { type Finished, MAX_FINISHED } from "./pair";

/** The two save files' texts, each null when there is none. */
export interface SaveTexts {
  readonly run: string | null;
  readonly profile: string | null;
}

export function sameTexts(a: SaveTexts | null, b: SaveTexts | null): boolean {
  return a !== null && b !== null && a.run === b.run && a.profile === b.profile;
}

/** What a copy of the saves says about itself, so that two PCs can tell what to do with it. */
interface Lineage {
  /** The uploads it goes on from. */
  readonly history: History;
  /** How many times the player had reset their progress. */
  readonly resets: number;
  /** The runs known to be over. */
  readonly finished: Finished;
}

/**
 * The one file in Steam Cloud. It holds the run and the profile as their files are, so that the two
 * always belong together, whichever copy Steam keeps.
 */
export interface CloudSaves extends SaveTexts, Lineage {}

const CLOUD_FORMAT: SaveFormat = { format: "oche-cloud", version: 1, migrations: {} };

export function encodeCloudSaves(saves: CloudSaves): string {
  const { history, resets, finished, run, profile } = saves;
  return encodeSaveFile(CLOUD_FORMAT, { history, resets, finished, run, profile });
}

/** Throws a `SaveError` for a damaged file, and a `NewerSaveError` for one from a newer game. */
export function decodeCloudSaves(text: string): CloudSaves {
  return decodeSaveFile(text, CLOUD_FORMAT, (data) => {
    const d = readObject(data, "save.data", [...LINEAGE, "run", "profile"]);
    return { ...readLineage(d), ...readTexts(d, "save.data") };
  });
}

/**
 * What this PC knows of the cloud, in a file of its own beside the saves (`steam/sync.json`). It
 * isn't progress: without it, the next sync takes the cloud's copy for that of an unknown PC.
 */
export interface SyncState extends Lineage {
  /** The Steam account the saves on this PC are synced with. */
  readonly account: string;
  /** The saves as they were at the last upload in `history`, or null before the first sync. */
  readonly saves: SaveTexts | null;
  /** The number of the last conflict copy, 0 before the first. */
  readonly copies: number;
  /**
   * The files that `saves` is taking the place of, by name, with what was in them. They may not all be
   * replaced yet (`replacement.ts`). Null while nothing is under way.
   */
  readonly replacing: Replacing | null;
}

export type Replacing = Readonly<Record<string, string | null>>;

const SYNC_FORMAT: SaveFormat = { format: "oche-steam-sync", version: 1, migrations: {} };

export function encodeSyncState(state: SyncState): string {
  return encodeSaveFile(SYNC_FORMAT, state);
}

export function decodeSyncState(text: string): SyncState {
  return decodeSaveFile(text, SYNC_FORMAT, (data) => {
    const d = readObject(data, "save.data", [
      "account",
      ...LINEAGE,
      "saves",
      "copies",
      "replacing",
    ]);
    return {
      account: readString(d.account, "save.data.account"),
      ...readLineage(d),
      saves: readNullable(d.saves, "save.data.saves", (value, path) =>
        readTexts(readObject(value, path, ["run", "profile"]), path),
      ),
      copies: readNumber(d.copies, "save.data.copies", { min: 0, integer: true }),
      replacing: readNullable(d.replacing, "save.data.replacing", (value, path) => {
        const files = readObject(value, path, Object.keys(Object(value)));
        return Object.fromEntries(
          Object.entries(files).map(([name, was]) => [
            name,
            readNullable(was, `${path}.${name}`, readText),
          ]),
        );
      }),
    };
  });
}

const LINEAGE = ["history", "resets", "finished"] as const;

function readLineage(d: Readonly<Record<string, unknown>>): Lineage {
  return {
    history: readHistory(d.history, "save.data.history"),
    resets: readNumber(d.resets, "save.data.resets", { min: 0, integer: true }),
    finished: readList(d.finished, "save.data.finished", readText, MAX_FINISHED),
  };
}

function readTexts(d: Readonly<Record<string, unknown>>, path: string): SaveTexts {
  return {
    run: readNullable(d.run, `${path}.run`, readText),
    profile: readNullable(d.profile, `${path}.profile`, readText),
  };
}

const readText = (value: unknown, path: string): string => readString(value, path);
