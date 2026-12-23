import { readObject, readString } from "../../src/core/plain";
import { decodeSaveFile, encodeSaveFile, type SaveFormat } from "../../src/core/save-file";
import type { TextStorage } from "../../src/platform/storage";
import { readSyncState, SYNC_FILE } from "./cloud-sync";

/**
 * Whose saves these are: the Steam account they were first synced with, in a file of its own beside
 * the state of the sync. Two players' saves must never mix.
 */
export const OWNER_FILE = "account";

const FORMAT: SaveFormat = { format: "oche-steam-account", version: 1, migrations: {} };

/**
 * Whether `value` is the ID of a person's account: Steam's public universe (1), a person (1), on a
 * desktop (1), and a number that isn't 0. Steam gives other IDs while nobody is signed in.
 */
export function isAccount(value: string): boolean {
  if (!/^\d{17}$/.test(value)) return false;
  const id = BigInt(value);
  return id >> 32n === 0x01100001n && (id & 0xffff_ffffn) !== 0n;
}

/**
 * Makes `account` the owner of the saves on this PC, unless they have one. Throws when that is another
 * one, or can't be told any more.
 */
export function claimSaves(states: TextStorage, account: string): void {
  if (!isAccount(account)) throw new Error("nobody is signed in to Steam");
  const state = readSyncState(states)?.account ?? null;
  const owner = readOwner(states) ?? state;
  if (owner === null && [OWNER_FILE, SYNC_FILE].some((name) => states.read(name) !== null)) {
    throw new Error("nobody can say which account the saves on this PC belong to");
  }
  if (owner !== null && owner !== account) {
    throw new Error("the saves on this PC belong to another Steam account");
  }
  if (readOwner(states) === null) states.write(OWNER_FILE, encodeSaveFile(FORMAT, { account }));
}

function readOwner(states: TextStorage): string | null {
  const text = states.read(OWNER_FILE);
  if (text === null) return null;
  try {
    return decodeSaveFile(text, FORMAT, (data) => {
      const { account } = readObject(data, "save.data", ["account"]);
      return readString(account, "save.data.account");
    });
  } catch {
    return null;
  }
}
