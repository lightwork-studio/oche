import { beforeAll, describe, expect, it } from "vitest";
import { checkoutSolver } from "../../ai/checkout";
import { createBoardGeometry } from "../../board/geometry";
import { currentLeg, replay } from "../../match/match";
import { encodeSaveFile, SaveError } from "../../save-file";
import { CAREER, TOUR } from "../game";
import { playOn } from "../match/fixtures";
import { restoreMatch, snapshotMatch } from "../match/save";
import { type LegTally, tallyOf } from "../match/tally";
import { COUNTED_LEGS, MOST_PLAYED_LEGS, type PlayedLeg, trimPlayedLegs } from "../player/form";
import { inWeek, newPlayer, practised } from "../testing/careers";
import { careerManager, quietly } from "../testing/manager";
import { calendar, planOf } from "../tour/calendar";
import type { Career, Message } from "../types";
import { GEAR } from "../week/shop";
import { settled } from "../week/week";
import { packWorld } from "../world/save";
import { assertWhole, readCareer } from "./read";
import { decodeCareer, encodeCareer } from "./save";

const manager = careerManager(CAREER);

/** The career's data as in the file, free to be damaged. */
const dataOf = (career: Career) =>
  JSON.parse(JSON.stringify({ ...career, world: packWorld(career.world) }));

const solver = checkoutSolver(createBoardGeometry());
/** What a player has thrown of a leg from 501 after these darts. */
function thrown(codes: string): LegTally {
  const darts = codes.split(" ").map((code) => {
    const target = solver.targets.find((t) => t.label === code);
    if (target === undefined) throw new Error(`no bed ${code}`);
    return target.hit;
  });
  const { state } = replay({ startScore: 501, players: 1 }, darts);
  return tallyOf(currentLeg(state), 0, { startScore: 501, doubleIn: false });
}

const rich = (career: Career): Career => ({
  ...career,
  money: { ...career.money, account: 1_000_000 },
});

function until(career: Career, done: (c: Career) => boolean): Career {
  let next = career;
  for (let steps = 0; !done(next); steps++) {
    if (steps > 5000) throw new Error("the career goes nowhere");
    next = manager.step(next);
  }
  return next;
}

let begun: Career;
let due: Career;
let later: Career;
beforeAll(() => {
  begun = CAREER.create(newPlayer("a save"));
  due = until(begun, (c) => c.world.due !== null);
  // A quiet season with the league alone, so that it is soon over.
  later = quietly(CAREER, begun, (c) => c.world.season === 2 && c.matches.length > 0);
});

describe("a career's save", () => {
  it("reads back as it was, at any moment", () => {
    const training = CAREER.setSlot(begun, 0, { do: "train", drill: "clock" }, "week");
    const drill = CAREER.keepDrill(CAREER.startDrill(training, 0), [1, 2]);
    for (const career of [begun, drill, due, CAREER.takeOn(due, "play"), later]) {
      expect(decodeCareer(encodeCareer(career))).toEqual(career);
    }
  });

  it("reads back with what was said in the pub league's break, and without it as before", () => {
    const { noOpensUntil = 0 } = CAREER.turnDownOpens(inWeek(begun, 12));
    expect(noOpensUntil).toBeGreaterThan(0);
    const no: Career = { ...begun, noOpensUntil };
    expect(decodeCareer(encodeCareer(no))).toEqual(no);
    expect("noOpensUntil" in decodeCareer(encodeCareer(begun))).toBe(false);
    expect(() => readCareer({ ...dataOf(no), noOpensUntil: "soon" })).toThrow(RangeError);
  });

  it("reads back an event's report with its money, and one from before it had any", () => {
    expect(later.events.length).toBeGreaterThan(0);
    for (const { money } of later.events) expect(money).toBeDefined();
    const old = dataOf(later);
    for (const report of old.events) delete report.money;
    const read = readCareer(old);
    expect(read.events.map((e) => e.event)).toEqual(later.events.map((e) => e.event));
    for (const report of read.events) expect("money" in report).toBe(false);
  });

  it("reads back with everything entered, left and paid back that there is", () => {
    // From the first week of a season on, this one's events can be entered and the next one's.
    const events = [...calendar(1), ...calendar(2)].map((p) => p.id);
    let full = rich(begun);
    for (const id of events) {
      if (CAREER.previewEvent(full, id).ok) full = CAREER.enter(full, id);
    }
    expect(full.week.booked.length).toBeGreaterThan(150);
    expect(
      full.week.booked.some((b) => b.event.startsWith("2:") && planOf(b.event).week > 40),
    ).toBe(true);
    expect(decodeCareer(encodeCareer(full))).toEqual(full);

    const { entries } = full.world;
    const lapsed = settled(TOUR, full, { ...full.world, entries: [], lapsed: entries });
    expect(lapsed.messages.at(-1)?.cause).toMatchObject({ type: "lapsed" });
    expect(decodeCareer(encodeCareer(lapsed))).toEqual(lapsed);

    let left = full;
    for (const { event } of full.week.booked) left = CAREER.leave(left, event);
    expect(left.declined).toHaveLength(full.week.booked.length);
    expect(decodeCareer(encodeCareer(left))).toEqual(left);
    // More than 150 bookings, one by one: seconds on a busy machine, and nothing here is about speed.
  }, 30_000);

  it("reads back with legs of 11 darts, and with as many played legs as are ever kept", () => {
    const [whole] = practised(begun).playedLegs;
    if (whole === undefined) throw new Error("nothing was played");
    const eleven = [
      "T20 T20 S20 T20 T20 S20 T20 T20 S1 T20 D20",
      "T20 T20 S20 T20 T20 S20 T19 T12 S18 T20 Bull",
    ].map((codes): PlayedLeg => ({ ...whole, tally: thrown(codes) }));
    expect(eleven.map((l) => [l.tally.darts, l.tally.checkout])).toEqual([
      [11, 100],
      [11, 110],
    ]);
    const left: PlayedLeg = { ...whole, tally: thrown("T20"), leftAt: 441 };
    const played = [
      ...eleven,
      ...Array.from({ length: COUNTED_LEGS - eleven.length }, () => whole),
      ...Array.from({ length: 2 * MOST_PLAYED_LEGS }, () => ({ ...left })),
    ];
    const full = { ...begun, playedLegs: trimPlayedLegs(played) };
    expect(full.playedLegs).toHaveLength(MOST_PLAYED_LEGS);
    expect(full.playedLegs.slice(0, 2)).toEqual(eleven);
    expect(decodeCareer(encodeCareer(full))).toEqual(full);
    const more = dataOf(full);
    more.playedLegs.push(left);
    expect(() => readCareer(more)).toThrow(RangeError);
  });

  it("has room for all a season can bring", () => {
    const winter = quietly(CAREER, later, (c) => c.world.week === 52);
    const events = calendar(2);
    const [line] = winter.matches;
    if (line === undefined) throw new Error("nothing was played");
    // Every round of every event, and every one of them won.
    const matches = events.flatMap(({ id, kind, week, rounds }) =>
      rounds.map((r) => ({
        ...line,
        event: id,
        kind,
        round: r.name,
        week: week + r.week,
        won: true,
      })),
    );
    const byWeek = new Map(matches.map((m) => [m.week, matches.filter((o) => o.week === m.week)]));
    const busiest = [...byWeek.values()].sort((a, b) => b.length - a.length)[0] ?? [];
    const titles = events.map((e) => e.id);
    const ids = [...calendar(2), ...calendar(3)].map((e) => e.id);
    const booking = { paid: 65, travel: 50, way: "cheap", shares: false } as const;
    const [first] = winter.history;
    if (first === undefined || winter.lastWeek === null) {
      throw new Error("something is missing");
    }
    const full: Career = {
      ...winter,
      matches,
      season: { ...winter.season, won: matches.length, lost: 0, titles },
      history: [{ ...first, titles }],
      declined: ids,
      week: { ...winter.week, booked: ids.map((event) => ({ ...booking, event })) },
      lastWeek: { ...winter.lastWeek, matches: busiest },
      messages: [
        {
          ...winter.messages[0],
          id: 1,
          cause: { type: "lapsed", events: ids, refund: 0 },
        } as Message,
      ],
      belongings: {
        ...winter.belongings,
        owned: [...GEAR.map((g) => g.id), "room-home", "room-own"],
      },
    };
    expect(readCareer(dataOf(full))).toEqual(full);
    // And no more than that.
    const more = dataOf(full);
    more.declined.push("2:open-01");
    expect(() => readCareer(more)).toThrow(RangeError);
  });

  it("refuses a file with one letter changed, or cut off", () => {
    const text = encodeCareer(begun);
    expect(() => decodeCareer(text.replace('"account":', '"accounT":'))).toThrow();
    expect(() => decodeCareer(text.replace('"freshness":100', '"freshness":101'))).toThrow();
    expect(() => decodeCareer(text.slice(0, -10))).toThrow();
  });

  it("refuses a career with any of its fields missing, unknown or of another kind", () => {
    for (const career of [due, later]) {
      const data = dataOf(career);
      expect(readCareer(data)).toEqual(career);
      for (const key of Object.keys(data)) {
        const { [key]: value, ...rest } = data;
        // Whoever never said no to the opens has nothing there.
        if (key === "noOpensUntil") expect(readCareer(rest)).not.toHaveProperty(key);
        else expect(() => readCareer(rest), `without ${key}`).toThrow(RangeError);
        const other = typeof value === "string" ? 5 : "something else";
        expect(() => readCareer({ ...data, [key]: other }), `another ${key}`).toThrow(RangeError);
      }
      expect(() => readCareer({ ...data, more: 1 })).toThrow(RangeError);
    }
  });

  it("refuses numbers nothing in the game can give", () => {
    const damage: readonly [string, (d: ReturnType<typeof dataOf>) => void][] = [
      [
        "money below nothing",
        (d) => {
          d.money.account = -1;
        },
      ],
      [
        "a kind of event twice in the plan",
        (d) => {
          d.plan.enter = ["pub", "open", "pub"];
        },
      ],
      [
        "a question about an open there isn't",
        (d) => {
          d.messages[0].cause = { type: "opens-ready", event: "1:open-02" };
        },
      ],
      [
        "a question about the opens in a week there isn't",
        (d) => {
          const cause = { type: "opens-ready", event: "1:open-05" };
          d.messages[0] = { ...d.messages[0], cause, week: 53 };
        },
      ],
      [
        "a question about the opens that names more than one",
        (d) => {
          const more = { also: "1:open-06" };
          d.messages[0].cause = { type: "opens-ready", event: "1:open-05", ...more };
        },
      ],
      [
        "part of a pound",
        (d) => {
          d.money.account = 1.5;
        },
      ],
      [
        "too fresh",
        (d) => {
          d.freshness = 101;
        },
      ],
      [
        "too good",
        (d) => {
          d.attributes.nerve = 100;
        },
      ],
      [
        "too much form",
        (d) => {
          d.form = 6;
        },
      ],
      [
        "a slot too many",
        (d) => {
          d.plan.standing.push({ do: "rest" });
        },
      ],
      [
        "an unknown drill",
        (d) => {
          d.plan.standing[0] = { do: "train", drill: "nothing" };
        },
      ],
      [
        "an unknown gear",
        (d) => {
          d.belongings.gear.weight = "weight-99";
        },
      ],
      [
        "an unknown cause",
        (d) => {
          d.messages[0].cause = { type: "nothing" };
        },
      ],
      [
        "an event no season has",
        (d) => {
          d.matches[0].event = "2:nothing-01";
        },
      ],
      [
        "another version",
        (d) => {
          d.version = 3;
        },
      ],
    ];
    for (const [name, change] of damage) {
      const data = dataOf(later);
      change(data);
      expect(() => readCareer(data), name).toThrow(RangeError);
    }
  });

  it("refuses parts that are fine and can't be the same career's", () => {
    const board = CAREER.takeOn(due, "play");
    const other = CAREER.takeOn(
      until(CAREER.create(newPlayer("another save")), (c) => c.world.due !== null),
      "play",
    );
    const mixed: readonly [string, unknown][] = [
      ["a match nobody waits for", { ...dataOf(begun), match: dataOf(board).match }],
      ["another career's match", { ...dataOf(board), match: dataOf(other).match }],
      ["a match before its week", { ...dataOf(due), week: dataOf(begun).week }],
      ["a season missing", { ...dataOf(later), history: [] }],
      ["a match not counted", { ...dataOf(later), matches: [] }],
      ["an older week", { ...dataOf(later), lastWeek: null, world: dataOf(begun).world }],
      ["a week that isn't the last", { ...dataOf(begun), lastWeek: dataOf(later).lastWeek }],
    ];
    for (const [name, data] of mixed) expect(() => readCareer(data), name).toThrow(RangeError);
    const slots = dataOf(due);
    slots.week.done = [slots.week.done[0], slots.week.done[0]];
    expect(() => readCareer(slots)).toThrow("done twice");
  });

  it("refuses a career whose parts belong to another week, event, match or player", () => {
    const board = dataOf(CAREER.takeOn(due, "play"));
    const { snapshot } = board.match;
    const { match, rng } = restoreMatch(snapshot);
    // Won, with its last leg still on show.
    const won = snapshotMatch(playOn(match, rng).match, rng);
    const { playerId, people } = begun.world;
    const stopped = people.map((p) => (p.id === playerId ? { ...p, retired: 1 } : p));
    const booking = { event: "3:world", paid: 0, travel: 0, way: "cheap", shares: false };
    const [report] = dataOf(later).events;
    const shortOf = (event: string) => ({ event, over: true, round: "Last 64", won: false });
    const messages = dataOf(later).messages;
    const wrong: readonly [string, () => unknown][] = [
      [
        "booked too far ahead",
        () => ({ ...dataOf(begun), week: { ...dataOf(begun).week, booked: [booking] } }),
      ],
      [
        "isn't of this season",
        () => ({
          ...dataOf(later),
          matches: dataOf(later).matches.map((m: object, i: number) =>
            i === 0 ? { ...m, season: 1 } : m,
          ),
        }),
      ],
      [
        "another event's report",
        () => ({ ...dataOf(later), events: [{ ...report, event: "2:open-03" }] }),
      ],
      [
        "another event's report",
        () => ({ ...dataOf(later), events: [{ ...report, matches: [] }] }),
      ],
      ["reported twice", () => ({ ...dataOf(later), past: [shortOf(report.event)] })],
      [
        "reported twice",
        () => ({ ...dataOf(later), past: [shortOf("1:open-03"), shortOf("1:open-03")] }),
      ],
      ["isn't kept", () => ({ ...dataOf(later), past: [shortOf("3:open-03")] })],
      ["out of order", () => ({ ...dataOf(later), messages: [...messages].reverse() })],
      ["out of order", () => ({ ...dataOf(later), nextMessage: messages.at(-1).id })],
      [
        "another one's",
        () => ({
          ...board,
          match: {
            ...board.match,
            snapshot: { ...snapshot, rng: { ...snapshot.rng, seed: "another" } },
          },
        }),
      ],
      ["at the board is over", () => ({ ...board, match: { ...board.match, snapshot: won } })],
    ];
    expect(messages.length).toBeGreaterThan(1);
    for (const [why, data] of wrong) expect(() => readCareer(data()), why).toThrow(why);
    const without = { ...begun, world: { ...begun.world, playerId: null } };
    expect(() => assertWhole(without)).toThrow("no player");
    const after = { ...begun, world: { ...begun.world, people: stopped } };
    expect(() => assertWhole(after)).toThrow("has stopped");
  });

  it("refuses a drill whose slot is done, or that is played in a week that has begun", () => {
    const training = CAREER.setSlot(begun, 0, { do: "train", drill: "clock" }, "week");
    const drilling = dataOf(CAREER.startDrill(training, 0));
    expect(readCareer(drilling).drill?.slot).toBe(0);
    const { done } = dataOf(CAREER.finishDrill(CAREER.startDrill(training, 0), null)).week;
    const again = { ...drilling, week: { ...drilling.week, done } };
    expect(() => readCareer(again)).toThrow("the drill is over");
    const late = { ...drilling, week: { ...drilling.week, stage: "playing" } };
    expect(() => readCareer(late)).toThrow("the drill is over");
  });

  it("refuses to name somebody who isn't in its world", () => {
    const nobody = 99_999;
    const named: readonly [string, (d: ReturnType<typeof dataOf>) => void][] = [
      [
        "a draw",
        (d) => {
          const cause = { type: "draw", event: "2:open-03", round: "Last 32", opponent: nobody };
          d.messages.push({ ...d.messages.at(-1), id: d.nextMessage++, cause });
        },
      ],
      [
        "a match",
        (d) => {
          d.matches[0].opponent = nobody;
        },
      ],
      [
        "a match of the last event",
        (d) => {
          d.events[0].matches[0].opponent = nobody;
        },
      ],
      [
        "a match of last week",
        (d) => {
          d.lastWeek.matches = [{ ...d.matches[0], opponent: nobody }];
        },
      ],
      [
        "a meeting",
        (d) => {
          d.meetings[0].person = nobody;
        },
      ],
    ];
    for (const [name, change] of named) {
      const data = dataOf(later);
      change(data);
      expect(() => readCareer(data), name).toThrow("somebody");
    }
  });

  it("refuses a debt beside money", () => {
    const data = dataOf(begun);
    const owing = (account: number) => ({ ...data, money: { ...data.money, account, debt: 5 } });
    expect(readCareer(owing(0)).money.debt).toBe(5);
    expect(() => readCareer(owing(1))).toThrow("owed");
  });
});

/**
 * Careers as the first game people tried out wrote them, of version 1. They stay as they are, and are brought
 * up to version 2 as they are read.
 *
 * - `career-v1-pub.save` and `career-v1-tour.save` are careers played by themselves: a few nights into the
 *   first pub league, and with a card in the third season.
 * - `career-v1-board.save` has the first match of a career at the board, in its second leg and with two
 *   darts thrown.
 * - `career-v1-groups.save` is a career played by itself up to the end of The Group of Four, with all of its
 *   groups in it.
 */
const FIXTURES = import.meta.glob<string>("./fixtures/*.save", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Of the events in a saved career's data, what the matches of its season say, but for the last few. */
function playedIn(data: Career): readonly object[] {
  const kept = new Set(data.events.map((e) => e.event));
  const events = [...new Set(data.matches.map((m) => m.event))].filter((id) => !kept.has(id));
  return events.map((event) => {
    const last = data.matches.filter((m) => m.event === event).at(-1);
    return { event, round: last?.round, won: last?.won };
  });
}

describe("a career of version 1", () => {
  const files = Object.entries(FIXTURES);

  // If it fails, the change needs a new version. If it passes, that proves nothing: a few careers only have a few
  // of the cases. The list in `format.ts` decides.
  it("loads with all that was in it, and is written again as it was", () => {
    expect(files).toHaveLength(4);
    for (const [name, text] of files) {
      expect(text.startsWith('{"format":"oche-career","version":1,'), name).toBe(true);
      const written = encodeCareer(decodeCareer(text));
      expect(written.startsWith('{"format":"oche-career","version":2,'), name).toBe(true);
      // The fields of an object may stand in another order, as the reader has its own. All else is the same.
      const { past, ...data } = JSON.parse(written).data;
      expect({ ...data, version: 1 }, name).toStrictEqual(JSON.parse(text).data);
      expect(past, name).toMatchObject(playedIn(data));
      expect(encodeCareer(decodeCareer(written)) === written, name).toBe(true);
    }
  });

  it("has this season's events in short, and leaves out what nobody wrote down", () => {
    const { past, world } = decodeCareer(FIXTURES["./fixtures/career-v1-groups.save"] ?? "");
    expect(past.length).toBeGreaterThan(10);
    const ended = new Set(world.results.map(({ id }) => id));
    for (const event of past) {
      expect(event.over, event.event).toBe(ended.has(event.event));
      expect(event).not.toHaveProperty("place");
      expect(event).not.toHaveProperty("money");
    }
  });

  it("is refused where it is damaged, and not brought up to date first", () => {
    const { data } = JSON.parse(FIXTURES["./fixtures/career-v1-tour.save"] ?? "");
    const reads = (damaged: object) =>
      decodeCareer(encodeSaveFile({ format: "oche-career", version: 1 }, damaged));
    expect(reads(data).past.length).toBeGreaterThan(0);
    for (const damage of [
      { matches: undefined },
      { matches: [null] },
      { matches: [{ ...data.matches[0], event: "3:nothing" }] },
      { events: "none" },
      { events: [null] },
      { world: null },
      { world: { ...data.world, results: 5 } },
    ]) {
      expect(() => reads({ ...data, ...damage }), JSON.stringify(damage)).toThrow(SaveError);
    }
  });
});
