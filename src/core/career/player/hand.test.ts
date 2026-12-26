import { describe, expect, it } from "vitest";
import { DEFAULT_THROW_PARAMS, type ThrowParams } from "../../throw/thrower";
import {
  ATTRIBUTES,
  evenAttributes,
  OVERALL_WEIGHTS,
  overallOf,
  readAttributes,
  STARTING_ATTRIBUTES,
} from "./attributes";
import { strengthOf } from "./form";
import {
  DIFFICULTIES,
  DIFFICULTY_TABLE,
  FRESH,
  type Hand,
  handOf,
  inShape,
  tiredness,
} from "./hand";

/** Every number of a hand that is better the lower it is, or the higher, turned so that lower is. */
const badness = (h: Hand) => ({
  sway: h.throw.sway.amplitudeMm,
  pace: h.throw.sway.frequencyHz,
  scatter: h.throw.scatterMm,
  breath: -h.throw.breathe.budgetMs,
  damping: -h.throw.breathe.damping,
  slowing: -h.throw.breathe.slowing,
  gather: -h.gather,
  closing: h.closing,
  feels: h.feels,
});

describe("the balance a career begins with", () => {
  // Measured on whole careers (`pnpm sim:careers first`), so these are held exactly: whoever changes one
  // has to measure again. With 38.6 on semi-pro, as before, an average player wins half of the first ten.
  it("starts an average player at 34.9 on semi-pro, by the career's own reckoning", () => {
    expect(strengthOf(STARTING_ATTRIBUTES, [], "semi-pro").average).toBeCloseTo(34.95, 1);
  });

  it("makes the opponents 15 % weaker on amateur, and 3 % stronger on world class", () => {
    expect(DIFFICULTIES.map((d) => DIFFICULTY_TABLE[d].opponents)).toEqual([0.85, 0.96, 1, 1.03]);
  });
});

describe("the hand", () => {
  it("gets better or stays as it is with every point of every attribute", () => {
    for (const difficulty of DIFFICULTIES) {
      const shape = { ...FRESH, difficulty };
      for (const a of ATTRIBUTES) {
        for (let v = 0; v < 99; v++) {
          const now = badness(handOf({ ...evenAttributes(50), [a]: v }, shape));
          const next = badness(handOf({ ...evenAttributes(50), [a]: v + 1 }, shape));
          for (const key of Object.keys(now) as (keyof typeof now)[]) {
            expect(next[key], `${a} ${v} ${key}`).toBeLessThanOrEqual(now[key]);
          }
          expect(next, `${a} ${v} does something`).not.toEqual(now);
        }
      }
    }
  });

  it("starts clearly shakier than the league run's, and ends steadier", () => {
    const league = DEFAULT_THROW_PARAMS.sway;
    const start = handOf(STARTING_ATTRIBUTES).throw.sway;
    // A beginner is bad where they can see it.
    expect(start.amplitudeMm / league.amplitudeMm).toBeGreaterThan(1.4);
    expect(start.amplitudeMm / league.amplitudeMm).toBeLessThan(1.7);
    expect(handOf(evenAttributes(0)).throw.sway.amplitudeMm).toBeGreaterThan(
      1.5 * start.amplitudeMm,
    );
    expect(handOf(STARTING_ATTRIBUTES).throw.scatterMm).toBeGreaterThan(
      2 * DEFAULT_THROW_PARAMS.scatterMm,
    );
    const top = handOf(evenAttributes(99)).throw.sway;
    expect(top.amplitudeMm).toBeLessThan(0.5 * league.amplitudeMm);
    expect(top.frequencyHz).toBeLessThan(league.frequencyHz);
    // How fast the reticle moves with the breath held, which is when most darts are thrown.
    const held = ({ sway, breathe }: ThrowParams): number =>
      sway.amplitudeMm * sway.frequencyHz * (1 - breathe.damping) * (1 - breathe.slowing);
    const usual = held(DEFAULT_THROW_PARAMS);
    expect(held(handOf(STARTING_ATTRIBUTES).throw)).toBeGreaterThan(1.8 * usual);
    expect(held(handOf(evenAttributes(99)).throw)).toBeLessThan(0.4 * usual);
  });

  it("helps near misses less the harder the game", () => {
    const at = DIFFICULTIES.map((d) => handOf(evenAttributes(99), { ...FRESH, difficulty: d }));
    expect(at.map((h) => h.gather)).toEqual([0.5, 0.35, 0.3, 0.25]);
    expect(handOf(evenAttributes(0), { ...FRESH, difficulty: "amateur" }).gather).toBe(0);
    const sways = at.map((h) => h.throw.sway.amplitudeMm);
    expect(sways).toEqual([...sways].sort((a, b) => a - b));
  });

  it("moves with form, and gives way when tired or old", () => {
    const sway = (shape: Partial<typeof FRESH>) =>
      handOf(evenAttributes(60), { ...FRESH, ...shape }).throw.sway.amplitudeMm;
    expect(sway({ form: 5 })).toBeLessThan(sway({}));
    expect(sway({ form: -5 })).toBeGreaterThan(sway({}));
    expect(sway({ freshness: 50 })).toBe(sway({}));
    expect(sway({ freshness: 25 })).toBeGreaterThan(1.05 * sway({}));
    expect(sway({ freshness: 0 })).toBeGreaterThan(sway({ freshness: 25 }));
    expect(tiredness(49)).toBeLessThan(1.001);
    expect(sway({ age: 45 })).toBe(sway({}));
    const old = inShape(evenAttributes(60), { ...FRESH, age: 55 });
    expect(old.steadiness).toBeLessThan(60);
    expect(old.breath).toBeLessThan(60);
    expect(old.nerve).toBe(60);
  });

  it("refuses a shape nobody can be in", () => {
    for (const bad of [{ form: 6 }, { freshness: -1 }, { age: Number.NaN }]) {
      expect(() => handOf(STARTING_ATTRIBUTES, { ...FRESH, ...bad })).toThrow(RangeError);
    }
  });
});

describe("the attributes", () => {
  it("make an overall from 0 to 99", () => {
    expect(Object.values(OVERALL_WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(overallOf(evenAttributes(0))).toBe(0);
    expect(overallOf(evenAttributes(99))).toBeCloseTo(99);
  });

  it("read back from a save, and nothing else does", () => {
    expect(readAttributes({ ...STARTING_ATTRIBUTES }, "a")).toEqual(STARTING_ATTRIBUTES);
    expect(() => readAttributes({ ...STARTING_ATTRIBUTES, nerve: 100 }, "a")).toThrow("a.nerve");
    expect(() => readAttributes({ steadiness: 1 }, "a")).toThrow(RangeError);
  });
});
