import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import { checksumOf, type Migration, NewerSaveError, SaveError } from "../save-file";
import { legWon, runWith } from "./fixtures";
import { NEW_PROFILE } from "./profile";
import {
  decodeProfile,
  encodeProfile,
  PROFILE_FORMAT,
  PROFILE_MIGRATIONS,
  PROFILE_VERSION,
} from "./profile-save";
import { track } from "./track";
import { openUpgrades } from "./unlocks";

/**
 * A profile file from each version of the format, as a player who updates has it. They are never
 * written again: whatever version comes, each of them keeps loading with everything in it.
 *
 * - `profile-v1.save` was written by version 1. Its player has finished four runs, one of them won,
 *   and is four legs into the fifth: 26 legs won and 3 lost, 416 darts, 14 unlocks and 11
 *   achievements. A simple bot played the runs, the dart game and all.
 */
const FIXTURES = import.meta.glob<string>("./fixtures/*.save", {
  query: "?raw",
  import: "default",
  eager: true,
});

function fixture(version: number): string {
  const text = FIXTURES[`./fixtures/profile-v${version}.save`];
  if (text === undefined) throw new Error(`there is no profile fixture for version ${version}`);
  return text;
}

/** The text of a profile file of any version and data, with a checksum that is right for it. */
function file(version: number, data: unknown, format = PROFILE_FORMAT): string {
  const checksum = checksumOf(format, version, JSON.stringify(data));
  return JSON.stringify({ format, version, checksum, data });
}

describe("the profile's file", () => {
  it("reads back what it wrote, to the letter", () => {
    const played = track(NEW_PROFILE, runWith([legWon()]), null, GAME_CONTENT).profile;
    for (const profile of [NEW_PROFILE, played]) {
      const text = encodeProfile(profile);
      expect(decodeProfile(text)).toEqual(profile);
      expect(encodeProfile(decodeProfile(text))).toBe(text);
    }
  });

  it("keeps loading a profile from every version, with all of its progress", () => {
    expect(Object.keys(FIXTURES)).toHaveLength(PROFILE_VERSION);
    const v1 = decodeProfile(fixture(1));
    expect(v1).toMatchObject({
      counted: {
        floor: 0,
        runs: [
          { run: 1, legs: 6, over: "lost", left: { darts: 18, busts: 1 } },
          { run: 2, legs: 5, over: "lost", left: { darts: 13, busts: 4 } },
          { run: 3, legs: 9, over: "won", left: null },
          { run: 4, legs: 5, over: "lost", left: { darts: 21, busts: 3 } },
          { run: 5, legs: 4, over: null, left: null },
        ],
      },
      totals: { runs: 5, runsWon: 1, runsLost: 3, legsWon: 26, legsLost: 3, darts: 416 },
      bests: { visit: 180, checkout: 161, leg: 11, run: 9, score: 9830 },
      opponents: { "ferry-captain": { won: 0, lost: 2 }, "avalanche-warden": { won: 1, lost: 0 } },
    });
    expect(v1.finishes).toMatchObject({ D8: 7, BULL: 1 });
    expect(v1.unlocks).toHaveLength(14);
    expect(v1.unlocks[0]).toEqual({ id: "encore", run: 1 });
    expect(v1.achievements).toHaveLength(11);
    expect(v1.achievements.at(-1)).toEqual({ id: "run-won", run: 3 });
    // All but the two it hasn't earned.
    const open = openUpgrades(v1, GAME_CONTENT);
    expect(GAME_CONTENT.ofKind("upgrade").filter((d) => !open.includes(d.id))).toMatchObject([
      { id: expect.stringMatching(/^(crowd-pleaser|cannonballs)$/) },
      { id: expect.stringMatching(/^(crowd-pleaser|cannonballs)$/) },
    ]);
  });

  it("has a step from every version before its own to the next", () => {
    const from = Object.keys(PROFILE_MIGRATIONS).map(Number);
    expect(from).toEqual(Array.from({ length: PROFILE_VERSION - 1 }, (_, i) => i + 1));
  });

  it("is brought up to date one version at a time, when there are more", () => {
    // Two versions that never were, each filling in a field the one before lacked.
    const { totals, bests, ...early } = JSON.parse(fixture(1)).data;
    const migrations: Record<number, Migration> = {
      1: (data) => ({ ...(data as object), bests }),
      2: (data) => {
        expect(data).toHaveProperty("bests", bests);
        return { ...(data as object), totals };
      },
    };
    const three = { version: 3, migrations };
    expect(decodeProfile(file(1, early), three)).toEqual(decodeProfile(fixture(1)));
    expect(decodeProfile(file(2, { ...early, bests }), three)).toEqual(decodeProfile(fixture(1)));
    // Without a step it says so, and doesn't guess.
    expect(() => decodeProfile(file(0, early))).toThrow(/no way to read a version 0 save/);
  });

  it("tells a newer game's file from a damaged one", () => {
    const newer = file(PROFILE_VERSION + 1, { bank: 500 });
    expect(() => decodeProfile(newer)).toThrow(NewerSaveError);
    // A damaged version number isn't a newer game.
    const damaged = fixture(1).replace('"version":1', '"version":7');
    expect(() => decodeProfile(damaged)).toThrow(/checksum/);
    expect(() => decodeProfile(damaged)).not.toThrow(NewerSaveError);
  });

  it("refuses what isn't a whole profile, with a reason", () => {
    const text = fixture(1);
    const cases: [string, string, RegExp][] = [
      ["nothing", "", /valid JSON/],
      ["half a file", text.slice(0, text.length / 2), /valid JSON/],
      ["another number of darts", text.replace('"darts":416', '"darts":999'), /checksum/],
      ["a run's save", file(1, {}, "oche-run"), /format/],
      ["another shape", file(1, { counted: null }), /save\.data/],
    ];
    for (const [what, broken, message] of cases) {
      expect(() => decodeProfile(broken), what).toThrow(SaveError);
      expect(() => decodeProfile(broken), what).toThrow(message);
    }
  });
});
