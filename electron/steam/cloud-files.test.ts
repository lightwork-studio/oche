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
  run: '{"a run": "ü"}',
  profile: null,
};
const state: SyncState = {
  account: "76561190000000001",
  history: saves.history,
  points: [saves],
  pending: {
    before: { run: null, profile: "p" },
    after: { run: "r", profile: "q" },
    history: [{ session: "b", n: 1 }],
    point: saves,
  },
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
    const idle = { ...state, points: [], pending: null };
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
