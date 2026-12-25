import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { SHOP } from "../content/shop";
import { STYLES } from "../content/styles";
import { legLost, legWon, runWith } from "../meta/fixtures";
import { checksumOf } from "../save-file";
import { autoplay, autoplayInput } from "./autoplay";
import {
  betterDaily,
  compareDaily,
  contentVersion,
  type DailyScore,
  dailyRun,
  dailyScore,
  dailySeed,
  dailyStyle,
  dayOf,
  isDay,
} from "./daily";
import { decodeDailySave, encodeDailySave } from "./daily-save";
import { ladderOf, startRun } from "./run";
import { decodeRunSave, encodeRunSave } from "./save";
import { resumeRunSession, startRunSession } from "./session";

const LADDER = PLACEHOLDER_LADDER;
const OPTIONS = { ladder: LADDER };
const DAY = "2026-12-24";
const TODAY = contentVersion(LADDER, GAME_CONTENT, SHOP);
const STEP = 1000 / 60;

/** Every day from the 1st of January 2026 on. */
const days = (count: number): string[] =>
  Array.from({ length: count }, (_, i) => dayOf(new Date(2026, 0, 1 + i)));

describe("the day of a daily run", () => {
  it("is the date on the player's own calendar", () => {
    expect(dayOf(new Date(2026, 11, 24, 0, 0))).toBe(DAY);
    expect(dayOf(new Date(2026, 11, 24, 23, 59, 59, 999))).toBe(DAY);
    expect(dayOf(new Date(2026, 11, 25, 0, 0))).toBe("2026-12-25");
    expect(dayOf(new Date(2027, 0, 1))).toBe("2027-01-01");
    // One moment, on the calendars of two time zones.
    const at = (day: number) => ({
      getFullYear: () => 2026,
      getMonth: () => 11,
      getDate: () => day,
    });
    expect([dayOf(at(24)), dayOf(at(25))]).toEqual([DAY, "2026-12-25"]);
  });

  it("is always one that can be read back, whatever the clock says", () => {
    const first = new Date(2026, 0, 1);
    first.setFullYear(-5);
    const leap = new Date(12_000, 1, 29);
    for (const date of [first, leap, new Date(Number.NaN), new Date(8.64e15), new Date(-8.64e15)]) {
      expect(isDay(dayOf(date)), dayOf(date)).toBe(true);
    }
  });

  it("is a day of the calendar", () => {
    for (const day of [DAY, "2028-02-29", "2000-02-29", "0001-01-01"])
      expect(isDay(day)).toBe(true);
    for (const day of [
      ...["2026-02-29", "1900-02-29", "2026-00-10", "2026-13-01", "2026-04-31", "2026-04-00"],
      ...["0000-01-01", "26-12-24", "2026-12-24 ", "2026-12-24\n", "2026-1-1", ""],
    ]) {
      expect(isDay(day), day).toBe(false);
    }
  });
});

describe("a daily run", () => {
  it("is the same for a new player and for one with everything, and another one the next day", () => {
    const start = (day: string, number: number) => {
      const { seed, start } = dailyRun(day, TODAY);
      return startRun(seed, LADDER, undefined, GAME_CONTENT, { ...start, number });
    };
    const { id: _, number: _1, ...first } = start(DAY, 1);
    const { id: __, number: _214, ...later } = start(DAY, 214);
    expect(later).toEqual(first);
    expect(first).toMatchObject({
      seed: "daily-2026-12-24",
      style: "all-weathers",
      terms: { tier: "thursday", hints: true, spares: 1 },
      daily: { day: DAY, content: TODAY, eased: false },
    });
    expect(first.unlocked).toEqual(GAME_CONTENT.ofKind("upgrade").map((d) => d.id));
    expect(start("2026-12-25", 1).seed).not.toBe(first.seed);
  });

  it("comes to every starting style, and to none much more than another", () => {
    const styles = days(400).map(dailyStyle);
    for (const { id } of STYLES) {
      const share = styles.filter((s) => s === id).length / styles.length;
      expect(share, id).toBeGreaterThan(0.18);
      expect(share, id).toBeLessThan(0.32);
    }
  });

  it("never has another day's seed, and is only ever what it was started as", () => {
    expect(new Set(days(400).map(dailySeed)).size).toBe(400);
    const { start } = dailyRun(DAY, TODAY);
    expect(() => startRun("one", LADDER, undefined, GAME_CONTENT, start)).toThrow(
      /doesn't have the seed one/,
    );
    expect(() => dailyRun("yesterday", TODAY)).toThrow(/isn't a day/);
    // Its seed typed in by a player starts a run like any other.
    expect(startRun(dailySeed(DAY), LADDER)).not.toHaveProperty("daily");
  });
});

describe("the content version", () => {
  const withContent = (change: (def: (typeof GAME_CONTENT.all)[number]) => object) =>
    contentVersion(
      LADDER,
      { ...GAME_CONTENT, all: GAME_CONTENT.all.map((def) => ({ ...def, ...change(def) })) },
      SHOP,
    );

  it("stays the same for the same rules, and for other words", () => {
    expect(TODAY).toMatch(/^[0-9a-f]{8}$/);
    expect(contentVersion({ ...LADDER }, GAME_CONTENT, { ...SHOP })).toBe(TODAY);
    expect(withContent(() => ({}))).toBe(TODAY);
    expect(withContent(({ name, description }) => ({ name: `${name}!`, description }))).toBe(TODAY);
    expect(
      withContent(({ levels }) =>
        levels === undefined
          ? {}
          : { levels: levels.map((l) => ({ ...l, description: `${l.description} Now.` })) },
      ),
    ).toBe(TODAY);
  });

  it("changes with a number of the ladder, the content or the shop", () => {
    const [first, ...legs] = LADDER.legs;
    if (first === undefined) throw new Error("the ladder has no leg");
    const strength = { ...first.strength, average: first.strength.average + 1 };
    const versions = [
      TODAY,
      contentVersion({ ...LADDER, legs: [{ ...first, strength }, ...legs] }, GAME_CONTENT, SHOP),
      contentVersion(LADDER, GAME_CONTENT, { ...SHOP, sellBack: SHOP.sellBack / 2 }),
      withContent(({ id, rarity }) => ({ rarity: id === "fat-wire" ? "legendary" : rarity })),
      withContent(({ id, levels }) =>
        id === "fat-wire" && levels !== undefined ? { levels: levels.slice(0, -1) } : {},
      ),
    ];
    expect(new Set(versions).size).toBe(versions.length);
  });
});

describe("the score of a daily run", () => {
  const start = { ...dailyRun(DAY, TODAY).start };
  const run = (...played: Parameters<typeof runWith>[0]) => runWith(played, start, dailySeed(DAY));
  const score = (change: Partial<DailyScore> = {}): DailyScore => ({
    ...{ won: false, legs: 5, points: 6000, eased: false },
    ...change,
  });

  it("is the legs won and the run score, once there is a leg to count", () => {
    expect(dailyScore(run())).toBeNull();
    expect(dailyScore(run(legLost()))).toBeNull();
    expect(dailyScore({ ...run(legWon(), legLost(), legWon()), score: 1000 })).toEqual({
      ...{ won: false, legs: 2, points: 1500, eased: false },
    });
    expect(dailyScore({ ...run(legLost(), legLost()), score: 100 })).toMatchObject({
      ...{ won: false, legs: 0, points: 150 },
    });
    const all = LADDER.legs.map(() => legWon());
    expect(dailyScore(run(...all))).toMatchObject({ won: true, legs: all.length });
    expect(dailyScore(runWith([legWon()], {}, dailySeed(DAY)))).toBeNull();
  });

  it("puts a won run before every other, then the legs, then the points", () => {
    const order = [
      score({ won: true, legs: 13, points: 9 }),
      score({ legs: 13, points: 99_999 }),
      score({ legs: 6, points: 1 }),
      score({ points: 6001 }),
      score({ points: 6000 }),
      score({ points: 6000, eased: true }),
      score({ points: 5999 }),
      score({ legs: 0, points: 0 }),
    ];
    order.forEach((a, i) => {
      order.forEach((b, j) => {
        expect(Math.sign(compareDaily(a, b)), `${i} against ${j}`).toBe(Math.sign(j - i));
        expect(betterDaily(a, b)).toEqual(order[Math.min(i, j)]);
      });
      expect(betterDaily(null, a)).toBe(a);
      expect(betterDaily(a, null)).toBe(a);
    });
    expect(betterDaily(null, null)).toBeNull();
  });

  it("says when the sway was eased, from the first dart thrown so and through a save", () => {
    const { seed, start } = dailyRun(DAY, TODAY);
    const session = startRunSession(seed, OPTIONS, start);
    const thrown = (swayLeft?: number): void => {
      for (let i = 0; i < 4000; i++) {
        const input = {
          ...autoplayInput(session),
          ...(swayLeft === undefined ? {} : { swayLeft }),
        };
        const { events } = session.step(input, STEP);
        if (events.some((e) => e.type === "released" && e.player === 0)) return;
      }
      throw new Error("no dart was thrown");
    };
    thrown();
    thrown(1);
    expect(session.run.daily?.eased).toBe(false);
    // Looking at the board with it on is no throw.
    session.step({ aim: null, breathe: false, throw: false, swayLeft: 0.5 }, STEP);
    expect(session.run.daily?.eased).toBe(false);
    thrown(0.5);
    expect(session.run.daily?.eased).toBe(true);
    const again = resumeRunSession(
      decodeDailySave(encodeDailySave(session.save()), LADDER),
      OPTIONS,
    );
    expect(again.run.daily).toEqual({ day: DAY, content: TODAY, eased: true });
    // Any other run says nothing of it.
    const other = startRunSession(seed, OPTIONS);
    for (let i = 0; i < 400; i++) other.step({ ...autoplayInput(other), swayLeft: 0.5 }, STEP);
    expect(other.run).not.toHaveProperty("daily");
  });
});

describe("the daily run's file", () => {
  const FIXTURES = import.meta.glob<string>("./fixtures/daily/*.save", {
    query: "?raw",
    import: "default",
    eager: true,
  });
  /**
   * Written by version 1, with a run of version 13 of the run's save: the second try at the daily run of
   * the 24th of December 2026, in its fourth leg with two darts of a visit thrown. The simulator's bot
   * played it.
   */
  const V1 = FIXTURES["./fixtures/daily/daily-v1.save"] ?? "";

  it("keeps loading from every version, and its leg goes on", () => {
    expect(Object.keys(FIXTURES)).toHaveLength(1);
    const save = decodeDailySave(V1, LADDER);
    expect(save.run).toMatchObject({
      ...{ number: 5, seed: dailySeed(DAY), style: "all-weathers", leg: 3, gold: 66, score: 3756 },
      upgrades: ["fat-wire", "old-faithful", "wide-lane"],
      levels: { "wide-lane": 2, "fat-wire": 2 },
      daily: { day: DAY, content: "5a04554b", eased: false },
    });
    const session = resumeRunSession(save, OPTIONS);
    expect(session.state.phase).toBe("aiming");
    expect(session.state.darts).toHaveLength(2);
    autoplay(session, 4000, STEP);
    expect(session.run.results.length).toBeGreaterThan(3);
    // It stays that day's, under the content it was started with.
    expect(session.run.daily).toEqual(save.run.daily);
    expect(dailyScore(session.run)?.legs).toBeGreaterThanOrEqual(3);
  });

  it("writes the run as its own file does, and plays on from it as if it had never stopped", () => {
    const { seed, start } = dailyRun(DAY, TODAY);
    const session = startRunSession(seed, OPTIONS, { ...start, number: 3 });
    autoplay(session, 1500, STEP);
    const text = encodeDailySave(session.save());
    const { run, leg } = session.save();
    const { daily: _, ...plain } = run;
    expect(JSON.parse(text).data.run).toBe(encodeRunSave({ run: plain, leg }));
    const read = decodeDailySave(text, LADDER);
    expect(encodeDailySave(read)).toBe(text);
    const again = resumeRunSession(read, OPTIONS);
    autoplay(again, 3000, STEP);
    autoplay(session, 3000, STEP);
    expect(again.save()).toEqual(session.save());
    expect(ladderOf(again.run, LADDER)).toBe(LADDER);
  });

  it("is never read as the other run's file, or the other way round", () => {
    const { seed, start } = dailyRun(DAY, TODAY);
    const daily = startRunSession(seed, OPTIONS, start).save();
    const other = startRunSession(seed, OPTIONS).save();
    expect(() => decodeRunSave(encodeDailySave(daily), LADDER)).toThrow(/save\.format/);
    expect(() => decodeDailySave(encodeRunSave(other), LADDER)).toThrow(/save\.format/);
    expect(() => encodeDailySave(other)).toThrow(/no daily run/);
    // A daily run written into the other's file by mistake doesn't pass its check.
    expect(() => decodeRunSave(encodeRunSave(daily), LADDER)).toThrow(/daily isn't a known field/);
  });

  it("refuses what isn't whole, and tells a newer game's from a damaged one", () => {
    const { data } = JSON.parse(V1);
    const inner = JSON.parse(data.run);
    const file = (change: object, version = 1) =>
      sealed("oche-daily", version, { ...data, ...change });
    const refuse = (text: string, message: RegExp) =>
      expect(() => decodeDailySave(text, LADDER)).toThrow(message);
    expect(() => decodeDailySave(file({}), LADDER)).not.toThrow();
    refuse(V1.replace("2026-12-24", "2026-12-25"), /checksum/);
    refuse(V1.slice(0, 900), /valid JSON/);
    refuse(file({ daily: { ...data.daily, day: "2026-12-25" } }), /doesn't have the seed/);
    refuse(file({ daily: { ...data.daily, day: "2026-12-32" } }), /isn't a day/);
    refuse(file({ daily: { ...data.daily, content: "x" } }), /content has the wrong form/);
    refuse(file({ daily: { ...data.daily, eased: 1 } }), /eased must be true or false/);
    refuse(file({ daily: null }), /daily must be an object/);
    refuse(file({ run: inner }), /run must be text/);
    refuse(file({ run: data.run.replace('"gold":66', '"gold":99') }), /checksum/);
    // Newer around the run, or the run in it.
    const newer = expect.objectContaining({ name: "NewerSaveError" });
    const thrownBy = (text: string): unknown => {
      try {
        decodeDailySave(text, LADDER);
      } catch (error) {
        return error;
      }
      return null;
    };
    expect(thrownBy(file({}, 2))).toEqual(newer);
    const run = sealed("oche-run", inner.version + 100, inner.data);
    expect(thrownBy(file({ run }))).toEqual(newer);
  });
});

/** The text of a file of any format, version and data, with a checksum that is right for it. */
function sealed(format: string, version: number, data: unknown): string {
  const sum = checksumOf(format, version, JSON.stringify(data));
  return JSON.stringify({ format, version, checksum: sum, data });
}
