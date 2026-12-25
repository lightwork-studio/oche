import { describe, expect, it } from "vitest";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { summarizePlay } from "../core/play/play";
import { autoplay } from "../core/run/autoplay";
import { PLAYER } from "../core/run/run";
import { decodeRunSave, encodeRunSave } from "../core/run/save";
import type { RunSession } from "../core/run/session";
import {
  type BossScenario,
  bossSession,
  habitAtWork,
  habitSession,
  newBusinessSession,
} from "./bosses";
import { scenarios } from "./registry";

describe("the boss scenarios", () => {
  const RULES: Readonly<Record<BossScenario, string>> = {
    landlady: "last-orders",
    harbourmaster: "closed-for-inspection",
    "lodge-keeper": "second-helpings",
    chairwoman: "any-other-business",
    "quiz-host": "quiz-night",
    "tide-caller": "tide-table",
    "avalanche-warden": "snowed-under",
    "rule-keeper": "seconded",
  };

  it("have one for every boss of the ladder, in play under their rule, from a save the game loads", () => {
    const bosses = PLACEHOLDER_LADDER.legs.flatMap((l) => l.waiting ?? []);
    expect([...bosses].sort()).toEqual(Object.keys(RULES).sort());
    for (const boss of bosses as BossScenario[]) {
      expect(scenarios.map((s) => s.name)).toContain(`rule-${RULES[boss]}`);
      const session = bossSession(boss);
      expect(session.quirk).toMatchObject({ id: RULES[boss], rule: true });
      const save = session.save();
      expect(decodeRunSave(encodeRunSave(save), PLACEHOLDER_LADDER)).toEqual(save);
      // The same moment every time.
      expect(bossSession(boss).save()).toEqual(save);
    }
    // Sixteen legs played, which a busy machine takes a while over.
  }, 60_000);

  it("show what each rule does", () => {
    const at = (boss: BossScenario) => {
      const session = bossSession(boss);
      return { session, play: summarizePlay(session.state, session.config) };
    };
    const peg = at("landlady");
    expect(peg.session.state.turn).toBe(PLAYER);
    expect(peg.play.timer?.totalMs).toBeLessThanOrEqual(13_000);
    expect(peg.session.quirkNow.join()).toMatch(/^\d seconds off your clock$/);
    const desmond = at("harbourmaster").session;
    expect(desmond.shut).toEqual([20, 1, 18, 4, 13]);
    expect(at("lodge-keeper").session.quirkNow).toEqual(["Well fed: throws far better"]);
    expect(at("chairwoman").session.quirkNow).toHaveLength(3);
    const dot = at("quiz-host").session;
    expect(dot.marks.asked).toBeGreaterThan(0);
    expect(dot.quirkNow).toEqual([`The question: ${dot.marks.asked}`]);
    const osric = at("tide-caller").session;
    expect(osric.quirkNow).toEqual(["Low water: wide doubles, thin trebles"]);
    const ring = (outer: number, inner: number) => outer - inner;
    const { treble, double } = osric.state.geometry.rings;
    expect(ring(double.outer, double.inner)).toBeGreaterThan(ring(treble.outer, treble.inner));
    expect(at("avalanche-warden").session.marks.buried).toHaveLength(2);
    const enid = at("rule-keeper").session;
    expect(enid.marks.noTreble).toHaveLength(19);
    expect(enid.quirkNow.join()).toMatch(/^Seconded: \d+$/);
  });

  it("show the last boss's rule as those of the three newer bosses, all at once", () => {
    const session = newBusinessSession();
    expect(session.quirk).toMatchObject({ id: "any-other-business", rule: true });
    expect(session.quirkNow).toHaveLength(3);
    expect(session.marks.buried).not.toContain(session.marks.asked);
    const save = session.save();
    expect(decodeRunSave(encodeRunSave(save), PLACEHOLDER_LADDER)).toEqual(save);
  });

  it("show a number a habit has shut, for the player's visit alone", () => {
    const session: RunSession = habitSession();
    expect(session.run.choice?.riskier.opponent).toBe("net-mender");
    expect(session.state.turn).toBe(PLAYER);
    expect(session.quirkNow).toEqual([`The ${session.shut[0]} is shut`]);
  });

  it("say nothing more of a gale once the leg is won", () => {
    const session = habitAtWork("ill-wind");
    for (let n = 0; n < 20_000 && session.state.match.winner === null; n++) {
      autoplay(session, 1, 1000 / 60);
    }
    expect(session.state.phase).toBe("visit-over");
    expect(session.quirkNow).toEqual([]);
  }, 60_000);

  it("show a double that is booked, and a gale, from saves the game loads", () => {
    const booked = habitAtWork("shuts-double");
    expect([booked.shut, booked.shutDoubles]).toEqual([[], [20]]);
    const windy = habitAtWork("ill-wind");
    expect(windy.quirkNow).toEqual(["Blowing a gale: your aim sways"]);
    expect(windy.shutDoubles).toEqual([]);
    for (const session of [booked, windy]) {
      const save = session.save();
      expect(decodeRunSave(encodeRunSave(save), PLACEHOLDER_LADDER)).toEqual(save);
    }
  }, 60_000);
});
