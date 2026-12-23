import { describe, expect, it } from "vitest";
import { NO_MODIFIERS } from "../core/board/geometry";
import { createRng } from "../core/rng";
import type { ThrowBot } from "./bot";
import { fitThrows, formatFit, MATCHED, MIN_FIT_DARTS } from "./fit";
import { createHumanBot, type HumanThrow, humanThrow } from "./human";
import { skillPolicy } from "./policy";
import { practise, type ThrowRecord } from "./throw-log";

function throwsOf(
  human: HumanThrow,
  darts: number,
  change: (bot: ThrowBot) => ThrowBot = (bot) => bot,
): readonly ThrowRecord[] {
  const bot = createHumanBot(human, skillPolicy(human.skill), createRng("someone"));
  const practice = { seed: "someone", darts, startScore: 501, board: NO_MODIFIERS };
  return practise(change(bot), practice).throws;
}

/** A fit with fewer darts a round than the tool's own, which would take minutes here. */
const fitTo = (throws: readonly ThrowRecord[], seed: string) => fitThrows(throws, seed, 1600);

const share = (a: number, b: number): number => Math.abs(a / b - 1);

describe("the fit to a person's throws", { timeout: 240_000 }, () => {
  it("finds a thrower between two skills again from 1,500 of their darts", () => {
    // From someone who waits for the perfect moment to someone who hardly waits.
    for (const toleranceMm of [2, 5]) {
      const someone = { ...humanThrow(3), lookMs: 2000, aimErrorMm: 16, toleranceMm };
      const fit = fitTo(throwsOf(someone, 1500), "fit-test");
      const what = `tolerance ${toleranceMm}`;
      expect(fit.problems, what).toEqual([]);
      expect(fit.toleranceTold, what).toBe(true);
      expect(share(fit.human.lookMs, someone.lookMs), what).toBeLessThan(0.1);
      expect(share(fit.human.aimErrorMm, someone.aimErrorMm), what).toBeLessThan(0.12);
      expect(share(fit.human.toleranceMm, toleranceMm), what).toBeLessThan(0.2);
      // And what it was fitted to reads the same.
      expect(share(fit.fitted.stillMs, fit.log.stillMs), what).toBeLessThan(0.03);
      expect(share(fit.fitted.watchMs, fit.log.watchMs), what).toBeLessThan(0.03);
      expect(share(fit.fitted.missMm, fit.log.missMm), what).toBeLessThan(0.03);
      expect(formatFit(fit)).not.toMatch(/DON'T|CAN'T/);
    }
  });

  it.each([4, 5])("finds a narrow tolerance again at skill %i", (skill) => {
    const fit = fitTo(throwsOf({ ...humanThrow(skill), toleranceMm: 3 }, 1500), "fit-steady");
    expect(fit.problems).toEqual([]);
    expect(fit.toleranceTold).toBe(true);
    expect(share(fit.human.toleranceMm, 3)).toBeLessThan(0.2);
  });

  // A steady hand is inside a wide tolerance the first time it looks, so its pace can't tell how wide.
  it.each([
    [4, 5],
    [4, 9],
    [5, 5],
    [5, 9],
  ])(
    "says it can't tell the tolerance of skill %i at %i mm, and takes the skill's own",
    (skill, toleranceMm) => {
      const someone = { ...humanThrow(skill), toleranceMm };
      const fit = fitTo(throwsOf(someone, 1500), "fit-steady");
      expect(fit.problems).toEqual([]);
      expect(fit.nearestSkill).toBe(skill);
      expect(fit.toleranceTold).toBe(false);
      const [from, to] = fit.tolerances ?? [0, 0];
      expect(from).toBeLessThan(toleranceMm);
      expect(to).toBeGreaterThan(2 * toleranceMm);
      // Its own, or the narrowest that matches when its own is narrower still.
      expect(fit.human.toleranceMm).toBe(Math.max(from, humanThrow(skill).toleranceMm));
      expect(share(fit.human.aimErrorMm, someone.aimErrorMm)).toBeLessThan(0.12);
      expect(formatFit(fit)).toMatch(/CAN'T TELL THE TOLERANCE.*own/);
    },
  );

  it("matches the pace of someone who settles slowly, by a narrower tolerance", () => {
    const slow = { ...humanThrow(3), settleMs: 1200 };
    const fit = fitTo(throwsOf(slow, 1500), "fit-slow");
    expect(fit.problems).toEqual([]);
    expect(share(fit.fitted.watchMs, fit.log.watchMs)).toBeLessThan(0.03);
    expect(fit.human.toleranceMm).toBeLessThan(slow.toleranceMm);
  });

  /** `bot` with a mouse that trembles by up to `mm` on each axis all the time. */
  const trembling = (mm: number) => {
    let step = 0;
    return (bot: ThrowBot): ThrowBot => ({
      input: (state, config) => {
        const { forMs: _, ...input } = bot.input(state, config);
        step++;
        if (input.aim === null) return input;
        const { x, y } = input.aim;
        return { ...input, aim: { x: x + mm * Math.sin(step * 0.7), y: y + mm * Math.cos(step) } };
      },
    });
  };

  it("isn't misled by a mouse that trembles a little", () => {
    const someone = humanThrow(3);
    const fit = fitTo(throwsOf(someone, 1500, trembling(1)), "fit-trembling");
    expect(fit.problems).toEqual([]);
    expect(share(fit.human.lookMs, someone.lookMs)).toBeLessThan(0.1);
    expect(share(fit.human.toleranceMm, someone.toleranceMm)).toBeLessThan(0.2);
  });

  it("says so when a mouse is never still, or no bot takes that long", () => {
    const shaky = fitTo(throwsOf(humanThrow(3), 800, trembling(4)), "fit-restless");
    expect(shaky.problems[0]).toContain("never still");
    expect(formatFit(shaky)).toMatch(/^DON'T USE THIS FIT/);

    const slow = throwsOf(humanThrow(3), 800).map((t) => ({ ...t, aimMs: t.aimMs + 9000 }));
    const patient = fitTo(slow, "fit-patient");
    expect(patient.problems.join()).toContain("No bot matches the time from there to the click");
  });

  // Someone who clicks a little sooner than any bot, so that the pace is only just off.
  it("never takes a tolerance as found when the pace is only just off", () => {
    const steady = throwsOf({ ...humanThrow(5), toleranceMm: 20 }, 1500);
    const sooner = steady.map((t) => ({ ...t, aimMs: t.stillMs + (t.aimMs - t.stillMs) * 0.94 }));
    const fit = fitTo(sooner, "fit-quick");
    const off = share(fit.fitted.watchMs, fit.log.watchMs);
    expect(off).toBeGreaterThan(MATCHED);
    expect(off).toBeLessThan(MATCHED + 0.005);
    expect(fit.toleranceTold).toBe(false);
    expect(formatFit(fit)).toMatch(/^DON'T USE THIS FIT/);
  });

  it("refuses a log too short to say anything", () => {
    expect(() => fitThrows(throwsOf(humanThrow(3), 30), "short")).toThrow(String(MIN_FIT_DARTS));
  });
});
