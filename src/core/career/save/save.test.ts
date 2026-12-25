import { beforeAll, describe, expect, it } from "vitest";
import { CAREER } from "../game";
import { newPlayer } from "../testing/careers";
import { drillOn } from "../testing/drilling";
import { careerManager, quietly } from "../testing/manager";
import type { Career } from "../types";
import { packWorld } from "../world/save";
import { readCareer } from "./read";
import { decodeCareer, encodeCareer } from "./save";

const manager = careerManager(CAREER);

/** The career's data as in the file, free to be damaged. */
const dataOf = (career: Career) =>
  JSON.parse(JSON.stringify({ ...career, world: packWorld(career.world) }));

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
    const drill = drillOn(CAREER, CAREER.startDrill(training, 0), 300);
    for (const career of [begun, drill, due, CAREER.takeOn(due, "play"), later]) {
      expect(decodeCareer(encodeCareer(career))).toEqual(career);
    }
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
        expect(() => readCareer(rest), `without ${key}`).toThrow(RangeError);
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
          d.version = 2;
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

  it("refuses a drill whose slot is done, or that is played in a week that has begun", () => {
    const training = CAREER.setSlot(begun, 0, { do: "train", drill: "clock" }, "week");
    const drilling = dataOf(CAREER.startDrill(training, 0));
    expect(readCareer(drilling).drill?.slot).toBe(0);
    const { done } = dataOf(CAREER.finishDrill(CAREER.startDrill(training, 0), null)).week;
    const again = { ...drilling, week: { ...drilling.week, done } };
    expect(() => readCareer(again)).toThrow("the drill is over");
    const late = { ...drilling, week: { ...drilling.week, stage: "playing" } };
    expect(() => readCareer(late)).toThrow("the drill is over");
    // Neither one that can't have been thrown, or is another week's.
    const { drill } = drilling;
    for (const change of [{ notes: [1] }, { notes: Array(45).fill(1) }, { seed: "another" }]) {
      expect(() => readCareer({ ...drilling, drill: { ...drill, ...change } })).toThrow();
    }
    const other = CAREER.setSlot(training, 1, { do: "train", drill: "clock" }, "week");
    const second = { ...dataOf(CAREER.startDrill(other, 1)).drill, slot: 0 };
    expect(() => readCareer({ ...drilling, drill: second })).toThrow("another one's");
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
