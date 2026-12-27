import { describe, expect, it } from "vitest";
import {
  dateOf,
  dates,
  lengthText,
  money,
  moveOf,
  ordinal,
  percent,
  shortName,
  signed,
  signedMoney,
  weekDates,
} from "./format";

describe("how the career writes", () => {
  it("cuts a first name down to one whole letter", () => {
    const short = (first: string) => shortName({ first, last: "Example" });
    expect(short("Some")).toBe("S. Example");
    // One that takes two places in the text, and one with a mark that has no letter of its own.
    expect(short("\u{1d538}lex")).toBe("\u{1d538}. Example");
    expect(short("X\u0323y")).toBe("X\u0323. Example");
  });

  it("money, with a real minus and never a minus nothing", () => {
    expect([money(12_480), money(-40), money(0), money(-0.2)]).toEqual([
      "£12,480",
      "−£40",
      "£0",
      "£0",
    ]);
    expect([signedMoney(1250), signedMoney(-120), signedMoney(0)]).toEqual([
      "+£1,250",
      "−£120",
      "£0",
    ]);
    expect([signed(3), signed(-2), signed(0)]).toEqual(["+3", "−2", "0"]);
  });

  it("places, also the teens", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111, 113].map(ordinal)).toEqual(
      "1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 101st 111th 113th".split(" "),
    );
  });

  it("a move up for a smaller place, and none without two places", () => {
    expect(moveOf(120, 108)).toMatchObject({ tone: "up" });
    expect(moveOf(108, 120)).toMatchObject({ tone: "down" });
    expect(moveOf(null, 120)).toBeNull();
  });

  it("days of a year whose first is a Monday, over the ends of months and of the year", () => {
    expect(dateOf(1)).toEqual({ month: "January", day: 1 });
    expect(dateOf(52, 6)).toEqual({ month: "December", day: 30 });
    expect(dateOf(53, 0)).toEqual({ month: "January", day: 1 });
    expect(weekDates(11)).toBe("12–18 March");
    expect(weekDates(9)).toBe("26 February – 4 March");
    expect(dates(11, 3, 11, 3)).toBe("15 March");
    // The week after the last is the first of the next season, and named like it.
    expect(weekDates(53)).toBe(weekDates(1));
  });

  it("the length of a match, and a share of nothing as a dash", () => {
    expect(lengthText({ legs: 6 })).toBe("Best of 11 legs");
    expect(lengthText({ legs: 1 })).toBe("One leg");
    expect(lengthText({ legs: 5, sets: 3, doubleIn: true })).toBe("First to 3 sets, double in");
    expect(lengthText({ legs: 3, sets: 7, clear: 3 })).toBe("First to 7 sets, two clear legs");
    expect(percent(null)).toBe("–");
    expect(percent(0.347)).toBe("35%");
  });
});
