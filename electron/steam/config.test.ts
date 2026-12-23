import { expect, it } from "vitest";
import { STEAM_APP_ID, STEAM_APP_ID_VARIABLE, steamAppId, TEST_APP_ID } from "./config";

const asking = (id: string) => ({ [STEAM_APP_ID_VARIABLE]: id });

it("has no app ID yet, and never the test app's by itself", () => {
  expect(steamAppId({}, true)).toBe(STEAM_APP_ID);
  expect(STEAM_APP_ID).toBeNull();
  expect(STEAM_APP_ID).not.toBe(TEST_APP_ID);
});

it("takes the game's own ID in a packaged game only", () => {
  expect(steamAppId({}, true, 1234)).toBe(1234);
  expect(steamAppId(asking(""), true, 1234)).toBe(1234);
  expect(steamAppId({}, false, 1234)).toBeNull();
  expect(steamAppId(asking(""), false, 1234)).toBeNull();
});

it("takes another one for a start that asks for it", () => {
  for (const isPackaged of [true, false]) {
    expect(steamAppId(asking("480"), isPackaged)).toBe(TEST_APP_ID);
    expect(steamAppId(asking("480"), isPackaged, 1234)).toBe(TEST_APP_ID);
  }
});

it("leaves Steam alone for anything that isn't an app ID", () => {
  for (const id of ["off", "0", "-480", "480.5", "4294967296", " 480", "0x1e0"]) {
    expect(steamAppId(asking(id), true, 1234), id).toBeNull();
  }
});
