import { readList, readNullable, readObject, readString } from "../../src/core/plain";
import { decodeSaveFile, encodeSaveFile, type SaveFormat } from "../../src/core/save-file";
import { type History, readHistory } from "./history";

/** The two save files' texts, each null when there is none. */
export interface SaveTexts {
  readonly run: string | null;
  readonly profile: string | null;
}

/**
 * The one file in Steam Cloud. It holds the run and the profile as their files are, so that the two
 * always belong together, whichever copy Steam keeps.
 */
export interface CloudSaves extends SaveTexts {
  readonly history: History;
}

const CLOUD_FORMAT: SaveFormat = { format: "oche-cloud", version: 1, migrations: {} };

export function encodeCloudSaves({ history, run, profile }: CloudSaves): string {
  return encodeSaveFile(CLOUD_FORMAT, { history, run, profile });
}

/** Throws a `SaveError` for a damaged file, and a `NewerSaveError` for one from a newer game. */
export function decodeCloudSaves(text: string): CloudSaves {
  return decodeSaveFile(text, CLOUD_FORMAT, (data) => {
    const d = readObject(data, "save.data", ["history", "run", "profile"]);
    return {
      history: readHistory(d.history, "save.data.history"),
      run: readNullable(d.run, "save.data.run", readText),
      profile: readNullable(d.profile, "save.data.profile", readText),
    };
  });
}

/**
 * What this PC knows of the cloud, in a file of its own beside the saves (`steam/sync.json`). It
 * isn't progress: without it, the next sync joins the two copies the careful way.
 */
export interface SyncState {
  /** The Steam account the saves on this PC are synced with. */
  readonly account: string;
  /** Everything the saves on this PC go on from. */
  readonly history: History;
  /** The last copies that were in the cloud, or were sent there, oldest first. */
  readonly points: readonly SyncPoint[];
  /**
   * The saves about to be replaced by what came from the cloud. If the game stops in the middle of
   * that, the next start sees by them how far it came. Null while nothing is under way.
   */
  readonly pending: PendingSaves | null;
}

/** A copy both this PC and the cloud had. */
export type SyncPoint = CloudSaves;

export interface PendingSaves {
  readonly before: SaveTexts;
  readonly after: SaveTexts;
  /** What the state says once `after` is in place. */
  readonly history: History;
  readonly point: SyncPoint;
}

const SYNC_FORMAT: SaveFormat = { format: "oche-steam-sync", version: 1, migrations: {} };

/** The most points kept. */
export const MAX_POINTS = 12;

export function encodeSyncState(state: SyncState): string {
  return encodeSaveFile(SYNC_FORMAT, state);
}

export function decodeSyncState(text: string): SyncState {
  return decodeSaveFile(text, SYNC_FORMAT, (data) => {
    const d = readObject(data, "save.data", ["account", "history", "points", "pending"]);
    return {
      account: readString(d.account, "save.data.account"),
      history: readHistory(d.history, "save.data.history"),
      points: readList(d.points, "save.data.points", readPoint, MAX_POINTS),
      pending: readNullable(d.pending, "save.data.pending", (value, path) => {
        const p = readObject(value, path, ["before", "after", "history", "point"]);
        return {
          before: readTexts(p.before, `${path}.before`),
          after: readTexts(p.after, `${path}.after`),
          history: readHistory(p.history, `${path}.history`),
          point: readPoint(p.point, `${path}.point`),
        };
      }),
    };
  });
}

function readPoint(value: unknown, path: string): SyncPoint {
  const p = readObject(value, path, ["history", "run", "profile"]);
  return {
    history: readHistory(p.history, `${path}.history`),
    run: readNullable(p.run, `${path}.run`, readText),
    profile: readNullable(p.profile, `${path}.profile`, readText),
  };
}

function readTexts(value: unknown, path: string): SaveTexts {
  const t = readObject(value, path, ["run", "profile"]);
  return {
    run: readNullable(t.run, `${path}.run`, readText),
    profile: readNullable(t.profile, `${path}.profile`, readText),
  };
}

const readText = (value: unknown, path: string): string => readString(value, path);
