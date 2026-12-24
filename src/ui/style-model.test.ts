import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { STYLES } from "../core/content/styles";
import { runWith } from "../core/meta/fixtures";
import { NEW_PROFILE, type Profile, resetProfile } from "../core/meta/profile";
import { track } from "../core/meta/track";
import { stylesOf } from "./style-model";

/** The night and the hints picked so far. */
const NIGHT = { tier: "tuesday", hints: true };

describe("the starting styles on screen", () => {
  it("show a new player one to start with, and how to get each of the others", () => {
    const { cards } = stylesOf({
      ...NIGHT,
      last: "house-darts",
      open: ["house-darts"],
      profile: NEW_PROFILE,
    });
    expect(cards.map((c) => c.id)).toEqual(STYLES.map((s) => s.id));
    expect(cards.map((c) => c.key)).toEqual(["1", "2", "3", "4"]);
    expect(cards.map((c) => c.tag)).toEqual(["Yours", "Locked", "Locked", "Locked"]);
    expect(cards.filter((c) => c.first).map((c) => c.id)).toEqual(["house-darts"]);
    expect(cards.map((c) => c.lock)).toEqual([
      null,
      { how: "Win legs on 3 different doubles", progress: "0 of 3", fraction: 0 },
      { how: "Throw 300 darts", progress: "0 of 300", fraction: 0 },
      { how: "Finish 3 runs, won or lost", progress: "0 of 3", fraction: 0 },
    ]);
    // What they do shows while they are locked, too.
    for (const card of cards) expect(card.lines.length, card.id).toBeGreaterThan(1);
  });

  it("say how far the player is, how they did with each, and which one they had last", () => {
    const profile = {
      ...NEW_PROFILE,
      totals: { ...NEW_PROFILE.totals, darts: 120, runs: 9, runsWon: 1, runsLost: 8 },
      styles: { "old-pair": { won: 1, lost: 3 }, "house-darts": { won: 0, lost: 5 } },
      style: "old-pair",
    };
    const open = ["house-darts", "old-pair", "all-weathers"];
    const { cards } = stylesOf({ ...NIGHT, last: "old-pair", open, profile });
    expect(cards.map((c) => c.tag)).toEqual(["Yours", "Last used", "Locked", "Yours"]);
    expect(cards.map((c) => c.record)).toEqual(["0 of 5 runs won", "1 of 4 runs won", null, null]);
    expect(cards.map((c) => c.first)).toEqual([false, true, false, false]);
    expect(cards[2]?.lock).toEqual({
      how: "Throw 300 darts",
      progress: "120 of 300",
      fraction: 0.4,
    });
    expect(cards[2]?.label).toMatch(
      /^The Handful, locked\. 4 darts a visit\. .*To unlock: Throw 300 darts, 120 of 300\.$/,
    );
  });

  it("say which one the player had last once a run was started with it, finished or not", () => {
    const start = (profile: Profile, number: number, style: string) =>
      track(profile, { ...runWith([], { number }), style }, null, GAME_CONTENT).profile;
    const tags = (profile: Profile, last = profile.style) =>
      stylesOf({ ...NIGHT, last, open: STYLES.map((s) => s.id), profile }).cards.map((c) => c.tag);
    expect(tags(NEW_PROFILE)).toEqual(["Yours", "Yours", "Yours", "Yours"]);
    const first = start(NEW_PROFILE, 1, "house-darts");
    expect(first.styles).toEqual({});
    expect(tags(first)).toEqual(["Last used", "Yours", "Yours", "Yours"]);
    const second = start(first, 2, "handful");
    expect(tags(second)).toEqual(["Yours", "Yours", "Last used", "Yours"]);
    // Offered first in place of one that is gone, and not since a reset.
    expect(tags({ ...second, style: "from-another-game" }, "house-darts")).not.toContain(
      "Last used",
    );
    expect(tags(resetProfile(second, 2))).not.toContain("Last used");
  });

  it("have every one open without a profile", () => {
    const open = STYLES.map((s) => s.id);
    const { cards } = stylesOf({ ...NIGHT, last: "house-darts", open, profile: null });
    expect(cards.every((c) => c.lock === null && c.record === null)).toBe(true);
  });
});
