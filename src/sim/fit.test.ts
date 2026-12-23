import { describe, expect, it } from "vitest";
import { NO_MODIFIERS } from "../core/board/geometry";
import { createRng } from "../core/rng";
import { fitThrows, formatFit, MIN_FIT_DARTS } from "./fit";
import { createHumanBot, type HumanThrow, humanThrow } from "./human";
import { skillPolicy } from "./policy";
import { practise, type ThrowRecord } from "./throw-log";

function throwsOf(human: HumanThrow, darts: number): readonly ThrowRecord[] {
  const bot = createHumanBot(human, skillPolicy(human.skill), createRng("someone"));
  const practice = { seed: "someone", darts, startScore: 501, board: NO_MODIFIERS };
  return practise(bot, practice).throws;
}

describe("the fit to a person's throws", { timeout: 120_000 }, () => {
  it("finds a thrower between two skills again from 1,500 of their darts", () => {
    const someone = { ...humanThrow(3), lookMs: 2300, aimErrorMm: 16, toleranceMm: 9 };
    const fit = fitThrows(throwsOf(someone, 1500), "fit-test");
    expect(fit.nearestSkill).toBeGreaterThanOrEqual(2);
    expect(fit.nearestSkill).toBeLessThanOrEqual(3);
    expect(Math.abs(fit.human.lookMs / someone.lookMs - 1)).toBeLessThan(0.1);
    expect(Math.abs(fit.human.aimErrorMm / someone.aimErrorMm - 1)).toBeLessThan(0.12);
    // What it was fitted to reads the same.
    expect(Math.abs(fit.fitted.stillMs / fit.log.stillMs - 1)).toBeLessThan(0.03);
    expect(Math.abs(fit.fitted.watchMs / fit.log.watchMs - 1)).toBeLessThan(0.08);
    expect(Math.abs(fit.fitted.missMm / fit.log.missMm - 1)).toBeLessThan(0.05);
    expect(formatFit(fit)).toContain('"aimErrorMm"');
  });

  it("refuses a log too short to say anything", () => {
    expect(() => fitThrows(throwsOf(humanThrow(3), 30), "short")).toThrow(String(MIN_FIT_DARTS));
  });
});
