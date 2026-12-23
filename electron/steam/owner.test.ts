import { expect, it } from "vitest";
import { encodeSaveFile } from "../../src/core/save-file";
import { memorySaveStorage } from "../../src/platform/save-slot";
import { encodeSyncState } from "./cloud-files";
import { newSyncState, SYNC_FILE } from "./cloud-sync";
import { claimSaves, isAccount, OWNER_FILE } from "./owner";

const [MINE, OTHER] = ["76561198000000001", "76561198000000002"];

it("takes only the ID of a person's account", () => {
  for (const id of [MINE, OTHER, "76561197960265729"]) expect(isAccount(id), id).toBe(true);
  for (const id of [
    "",
    "0",
    "undefined",
    "null",
    "1",
    "76561197960265728",
    "90071992547409920",
    "103582791429521409",
    `${MINE} `,
    `${MINE}0`,
    "-6561198000000001",
  ]) {
    expect(isAccount(id), id).toBe(false);
    const states = memorySaveStorage();
    expect(() => claimSaves(states, id)).toThrow("nobody is signed in");
    expect(states.files.size).toBe(0);
  }
});

it("remembers the first account, and refuses every other", () => {
  const states = memorySaveStorage();
  claimSaves(states, MINE);
  const before = [...states.files];
  claimSaves(states, MINE);
  expect([...states.files]).toEqual(before);
  expect(() => claimSaves(states, OTHER)).toThrow("belong to another Steam account");
});

it("still knows it when one of the two records is damaged or gone", () => {
  const sync = encodeSyncState(newSyncState(MINE));
  for (const damaged of ["damaged", ""]) {
    const states = memorySaveStorage({ [SYNC_FILE]: damaged });
    states.files.delete(OWNER_FILE);
    expect(() => claimSaves(states, MINE)).toThrow("nobody can say");
    const whole = memorySaveStorage();
    claimSaves(whole, MINE);
    whole.files.set(SYNC_FILE, damaged);
    claimSaves(whole, MINE);
    expect(() => claimSaves(whole, OTHER)).toThrow("belong to another");
    // And the other way round, with the record made anew.
    const other = memorySaveStorage({ [SYNC_FILE]: sync, [OWNER_FILE]: damaged });
    expect(() => claimSaves(other, OTHER)).toThrow("belong to another");
    claimSaves(other, MINE);
    other.files.delete(SYNC_FILE);
    expect(() => claimSaves(other, OTHER)).toThrow("belong to another");
  }
});

it("leaves the records of a newer game alone", () => {
  const { data } = JSON.parse(encodeSyncState(newSyncState(MINE)));
  const newer = encodeSaveFile({ format: "oche-steam-sync", version: 2 }, data);
  const states = memorySaveStorage({ [SYNC_FILE]: newer });
  expect(() => claimSaves(states, MINE)).toThrow("newer");
  expect([...states.files]).toEqual([[SYNC_FILE, newer]]);
});
