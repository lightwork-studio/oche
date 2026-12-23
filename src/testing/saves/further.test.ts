import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Ladder, PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { decodeRunSave, SAVE_VERSION } from "../../core/run/save";
import { type RunSession, resumeRunSession } from "../../core/run/session";
import { createHand } from "./hand";
import { EASY_LADDER } from "./legs";
import { endToday, readNotes, readSet, setVersions } from "./sets";
import { nothingSeen, playLeg, playRun, playTwins } from "./twins";

/**
 * Old saves go on as the player would: saved and loaded all the way, to the end of their leg and
 * through some more of the run. `old-saves.test.ts` checks what they hold.
 */

const TIMEOUT = { timeout: 120_000 };
/** The legs that a save is played on for, so that it comes past the shop and the cards. */
const MORE_LEGS = 3;
const load = (text: string, ladder: Ladder): RunSession =>
  resumeRunSession(decodeRunSave(text, ladder), { ladder });

describe("saves of older versions", () => {
  it.each(setVersions())(
    "of version %i go on through the shop, the cards and more legs",
    TIMEOUT,
    (version) => {
      const ends = readNotes(version)?.ends ?? {};
      // Legs that the hand wins, as the recorded ends say, so that few saves have to be tried.
      const winning = readSet(version).filter(({ name }) =>
        endToday(ends[name] ?? "").startsWith("won, "),
      );
      // One from the middle of a leg, and one from the shop. A run that loses early leaves it to the next.
      for (const inShop of [false, true]) {
        const saves = winning.filter(({ text }) => {
          const { run, leg } = JSON.parse(text).data;
          return inShop ? run.shop !== null : leg !== null;
        });
        const far = saves.some((save) => {
          const seed = `on from ${save.name}`;
          const session = load(save.text, EASY_LADDER);
          return playRun(session, seed, EASY_LADDER, { legs: MORE_LEGS }).legs === MORE_LEGS;
        });
        expect(far, inShop ? "none from the shop got far" : "none from a leg got far").toBe(true);
      }
    },
  );

  it.each(Array.from({ length: SAVE_VERSION }, (_, i) => i + 1))(
    "of version %i go on being saved and loaded to the end of their leg",
    TIMEOUT,
    (version) => {
      const file = new URL(`../../core/run/fixtures/run-v${version}.save`, import.meta.url);
      const session = load(readFileSync(file, "utf8"), PLACEHOLDER_LADDER);
      const seed = `fixture-v${version}`;
      const seen = nothingSeen();
      if (session.between) {
        if (session.run.shop !== null) session.leaveShop();
        if (session.run.choice !== null) session.choose("riskier");
        session.nextLeg();
      }
      playLeg(playTwins(session, seed, seen), createHand(seed, "plain"), seen);
      expect(seen.saves).toBeGreaterThan(1);
    },
  );
});
