import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Ladder, PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { decodeRunSave, SAVE_VERSION } from "../../core/run/save";
import { type RunSession, resumeRunSession } from "../../core/run/session";
import { createHand } from "./hand";
import { EASY_LADDER } from "./legs";
import type { OldSave } from "./record";
import { endToday, readNotes, readSet, setVersions } from "./sets";
import { nothingSeen, playLeg, playRun, playTwins } from "./twins";

/**
 * Old saves go on as the player would: saved and loaded all the way, to the end of their leg and
 * through some more of the run. `old-saves.test.ts` checks what they hold.
 */

const TIMEOUT = { timeout: 120_000 };
const LONG = import.meta.env.MODE === "saves-long";
/**
 * The legs that a save is played on for. One from a leg finishes that, and comes past the shop and the
 * cards to the next. One from the shop starts there.
 */
const moreLegs = (inShop: boolean): number => (LONG ? 3 : inShop ? 1 : 2);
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
        const legs = moreLegs(inShop);
        const saves = winning.filter(({ text }) => {
          const { run, leg } = JSON.parse(text).data;
          return inShop ? run.shop !== null : leg !== null;
        });
        const playOn = ({ name, text }: OldSave, alone: boolean): number =>
          playRun(load(text, EASY_LADDER), `on from ${name}`, EASY_LADDER, {
            legs,
            alone,
          }).legs;
        // Found without saving on the way, and then played as twins.
        const far = saves.find((save) => playOn(save, true) === legs);
        if (far === undefined) {
          expect.fail(inShop ? "none from the shop got far" : "none from a leg got far");
        }
        expect(playOn(far, false)).toBe(legs);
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
