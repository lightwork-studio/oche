import { beforeAll, describe, expect, it } from "vitest";
import { CAREER } from "../game";
import { newPlayer, practised } from "../testing/careers";
import { careerManager } from "../testing/manager";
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
  later = until(practised(due), (c) => c.world.season === 2 && c.matches.length > 0);
  // It plays more than a season, which takes a busy machine a while.
}, 60_000);

describe("a career's save", () => {
  it("reads back as it was, at any moment", () => {
    const training = CAREER.setSlot(begun, 0, { do: "train", drill: "clock" }, "week");
    const drill = CAREER.keepDrill(CAREER.startDrill(training, 0), [1, 2]);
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
});
