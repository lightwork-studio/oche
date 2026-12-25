import { describe, expect, it } from "vitest";
import type { Hit } from "../board/hit-test";
import { GAME_CONTENT } from "../content/game";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { currentLeg, type ReplayDart, replay } from "../match/match";
import { plainVisit } from "../match/plain-score";
import type { DartRules } from "../match/rules";
import { startRun } from "./run";
import { recordLeg } from "./tally";

const LADDER = PLACEHOLDER_LADDER;
const MISS: Hit = { ring: "miss", segment: null, score: 0 };
const treble = (segment: number, score = 3 * segment): Hit => ({ ring: "treble", segment, score });
const single = (segment: number, score = segment): Hit => ({ ring: "single", segment, score });
/** A dart with the rules upgrades gave it. */
const bent = (hit: Hit, rules: Partial<DartRules>): ReplayDart => ({ type: "throw", hit, rules });

/** The player's record of a leg so far, of `visits` of theirs, the opponent missing in between. */
function record(...visits: readonly (readonly ReplayDart[])[]) {
  const darts = visits.flatMap((v) => [...v, MISS, MISS, MISS]);
  const { state } = replay({}, darts);
  const run = startRun("tally", LADDER, undefined, GAME_CONTENT);
  return { state, record: recordLeg(run, state, 0, LADDER, { gold: 25, basePay: 20 }) };
}

describe("a leg's tally", () => {
  it("counts a visit by the board's plain values, not by what upgrades made its darts worth", () => {
    // Three treble 5s, worth four times as much: the match takes off 180, the board says 45.
    const five = treble(5, 60);
    const { record: leg } = record([five, five, five]);
    expect(leg.bestVisit).toBe(180);
    expect(leg.tally).toMatchObject({ bestVisit: 45, tons: 0, maximums: 0, trebles: 3 });

    // Three treble 20s are a 180, whether they are worth more or less than that.
    for (const score of [80, 60, 10]) {
      const twenty = treble(20, score);
      const { record: high } = record([twenty, twenty, twenty], [single(1), MISS, MISS]);
      expect(high.bestVisit).toBe(3 * score);
      expect(high.tally).toMatchObject({ bestVisit: 180, tons: 1, maximums: 1 });
    }
  });

  it("knows what every bed is worth", () => {
    const beds: [Hit, number][] = [
      [single(20, 1), 20],
      [{ ring: "double", segment: 16, score: 1 }, 32],
      [treble(19, 1), 57],
      [{ ring: "outer-bull", segment: null, score: 1 }, 25],
      [{ ring: "bull", segment: null, score: 1 }, 50],
      [MISS, 0],
    ];
    for (const [hit, points] of beds) {
      expect(record([hit, MISS, MISS]).record.tally?.bestVisit, hit.ring).toBe(points);
    }
  });

  it("leaves out the darts upgrades added to a visit", () => {
    const t20 = treble(20);
    const { record: leg } = record([bent(single(20), { extraDarts: 1 }), t20, t20, t20]);
    expect(leg).toMatchObject({ darts: 4, bestVisit: 200 });
    expect(leg.tally).toMatchObject({ bestVisit: 140, tons: 1, maximums: 0, trebles: 3 });
  });

  it("counts a Shanghai for what its darts are worth, and as a 170 checkout", () => {
    const double: Hit = { ring: "double", segment: 20, score: 421 };
    const { state } = replay({}, [
      treble(20),
      single(20),
      bent(double, { canFinish: true, outright: true }),
    ]);
    const run = startRun("tally", LADDER, undefined, GAME_CONTENT);
    const leg = recordLeg(run, state, 0, LADDER, { gold: 25, basePay: 20 });
    expect(leg).toMatchObject({ won: true, darts: 3, scored: 501, bestVisit: 120, checkout: 170 });
    expect(leg.tally).toMatchObject({ bestVisit: 120, tons: 1, maximums: 0 });
    // Close to a finish as well, where what it takes off is less than 180 or little more.
    const from = (startScore: number, order: readonly Hit[]): unknown => {
      const last = order.at(-1) as Hit;
      const before = order.slice(0, -1);
      const left = startScore - before.reduce((sum, h) => sum + h.score, 0);
      const wins = bent({ ...last, score: left }, { canFinish: true, outright: true });
      const { state } = replay({ startScore }, [...before, wins]);
      const { bestVisit, checkout, tally } = recordLeg(run, state, 0, LADDER, {
        gold: 25,
        basePay: 20,
      });
      return { bestVisit, checkout, maximums: tally?.maximums };
    };
    const t20s = [single(20), { ring: "double", segment: 20, score: 40 }, treble(20)] as const;
    expect(from(180, t20s)).toEqual({ bestVisit: 120, checkout: 170, maximums: 0 });
    expect(from(171, t20s)).toEqual({ bestVisit: 120, checkout: 170, maximums: 0 });
    expect(from(150, t20s)).toEqual({ bestVisit: 120, checkout: 150, maximums: 0 });
    // The same three beds from 120 are a checkout like any other.
    const d20: Hit = { ring: "double", segment: 20, score: 40 };
    const plain = replay({ startScore: 120 }, [treble(20), single(20), d20]).state;
    expect(recordLeg(run, plain, 0, LADDER, { gold: 25, basePay: 20 })).toMatchObject({
      bestVisit: 120,
      checkout: 120,
    });
  });

  it("goes by a visit's first three darts for a style that throws four, and by both of two", () => {
    const t20 = treble(20);
    const withDarts = (own: number, darts: readonly ReplayDart[]) => {
      const { state } = replay({ visitDarts: [own] }, darts);
      const run = startRun("tally", LADDER, undefined, GAME_CONTENT);
      return recordLeg(run, state, 0, LADDER, { gold: 25, basePay: 20 });
    };
    // 20, 60, 60 and 60 is 200 off the score, and no 180. Three trebles and then a 20 is one.
    expect(withDarts(4, [single(20), t20, t20, t20])).toMatchObject({
      darts: 4,
      bestVisit: 200,
      tally: { bestVisit: 140, tons: 1, maximums: 0, trebles: 3 },
    });
    expect(withDarts(4, [t20, t20, t20, single(20)]).tally).toMatchObject({
      bestVisit: 180,
      tons: 1,
      maximums: 1,
    });
    // Four darts of 45 make 180 on the score alone.
    const t15 = treble(15);
    expect(withDarts(4, [t15, t15, t15, t15]).tally).toMatchObject({ bestVisit: 135, maximums: 0 });
    expect(withDarts(2, [t20, t20]).tally).toMatchObject({ bestVisit: 120, tons: 1, maximums: 0 });
  });

  it("gives nothing for a visit that bust, or for a dart whose bust was forgiven", () => {
    const t20 = treble(20);
    const nearly = [t20, t20, t20];
    const { state, record: leg } = record(nearly, nearly, [t20, t20, t20]);
    expect(currentLeg(state).visits.filter((v) => v.bust !== null)).toHaveLength(1);
    expect(leg.tally).toMatchObject({ bestVisit: 180, tons: 2, maximums: 2, busts: 1 });

    const { state: spared } = record(nearly, nearly, [
      t20,
      single(20),
      bent(t20, { forgiveBust: true }),
    ]);
    const last = currentLeg(spared)
      .visits.filter((v) => v.player === 0)
      .at(-1);
    if (last === undefined) throw new Error("no visit");
    expect(last).toMatchObject({ bust: null, scored: 80 });
    expect(plainVisit(last, 3)).toBe(80);
  });

  it("keeps the gold the leg paid so far, and its base pay", () => {
    expect(record([MISS, MISS, MISS]).record.tally).toMatchObject({ gold: 25, basePay: 20 });
  });
});
