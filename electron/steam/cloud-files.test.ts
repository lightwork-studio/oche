import { describe, expect, it } from "vitest";
import { encodeSaveFile, NewerSaveError } from "../../src/core/save-file";
import {
  type CloudSaves,
  decodeCloudSaves,
  decodeSyncState,
  encodeCloudSaves,
  encodeSyncState,
  type SyncState,
} from "./cloud-files";

const saves: CloudSaves = {
  history: [{ session: "a", n: 2 }],
  resets: 1,
  finished: ["1 seed"],
  run: '{"a run": "ü"}',
  profile: null,
};
const state: SyncState = {
  account: "76561198000000001",
  history: saves.history,
  resets: 1,
  finished: ["1 seed"],
  saves: { run: "r", profile: "p" },
  copies: 3,
  replacing: { run: null, "run.backup": "old" },
};

/** `text` as a later version of the game would write it. */
const newer = (text: string): string => {
  const { format, data } = JSON.parse(text);
  return encodeSaveFile({ format, version: 2 }, data);
};

describe("the files of the sync", () => {
  it("come back as they were written", () => {
    expect(decodeCloudSaves(encodeCloudSaves(saves))).toEqual(saves);
    expect(decodeSyncState(encodeSyncState(state))).toEqual(state);
    const idle = { ...state, saves: null, replacing: null };
    expect(decodeSyncState(encodeSyncState(idle))).toEqual(idle);
  });

  it("are refused when they are damaged, from a newer game or another file", () => {
    const [cloud, sync] = [encodeCloudSaves(saves), encodeSyncState(state)];
    for (const [decode, text, other] of [
      [decodeCloudSaves, cloud, sync],
      [decodeSyncState, sync, cloud],
    ] as const) {
      for (const bad of ["", "{}", text.slice(0, -9), text.replace('"n":2', '"n":3'), other]) {
        expect(() => decode(bad)).toThrow();
      }
      expect(() => decode(newer(text))).toThrow(NewerSaveError);
    }
  });
});
