import { describe, expect, it } from "vitest";
import {
  FIRST_STYLE,
  GEAR_LIMITS,
  type Gear,
  gearLines,
  gearProblem,
  hasStyle,
  PLAIN_GEAR,
  STYLES,
  styleOf,
} from "./styles";

describe("the starting styles", () => {
  it("are four, each with a name and a line of its own, and the first bends nothing", () => {
    expect(STYLES).toHaveLength(4);
    expect(new Set(STYLES.map((s) => s.id)).size).toBe(4);
    expect(new Set(STYLES.map((s) => s.name)).size).toBe(4);
    expect(new Set(STYLES.map((s) => s.about)).size).toBe(4);
    expect(STYLES[0]).toMatchObject({ id: FIRST_STYLE, gear: PLAIN_GEAR });
    expect(PLAIN_GEAR).toEqual({
      darts: 3,
      slots: 4,
      sway: 1,
      treble: 1,
      double: 1,
      outerBull: 1,
      bull: 1,
      hazards: 1,
    });
  });

  it("each give something and take something, so none is simply better", () => {
    for (const { id, gear } of STYLES.filter((s) => s.id !== FIRST_STYLE)) {
      const tones = gearLines(gear).map((l) => l.tone);
      expect(tones, id).toContain("good");
      expect(tones, id).toContain("bad");
    }
    // Between them they change the dart count, the sway, the rings and the hazards.
    const changed = (field: keyof Gear): boolean =>
      STYLES.some((s) => s.gear[field] !== PLAIN_GEAR[field]);
    for (const field of ["darts", "sway", "treble", "double", "bull", "hazards"] as const) {
      expect(changed(field), field).toBe(true);
    }
  });

  it("say what they do, what helps first", () => {
    expect(gearLines(styleOf("old-pair").gear)).toEqual([
      { text: "Trebles 100% wider", tone: "good" },
      { text: "Doubles 110% wider", tone: "good" },
      { text: "Bulls 50% wider", tone: "good" },
      { text: "Aim sways 35% less", tone: "good" },
      { text: "Room for 4 upgrades", tone: "plain" },
      { text: "2 darts a visit", tone: "bad" },
    ]);
    expect(gearLines(styleOf("all-weathers").gear)).toEqual([
      { text: "Every ring 15% wider", tone: "good" },
      { text: "Hazards hit you 90% softer", tone: "good" },
      { text: "3 darts a visit", tone: "plain" },
      { text: "Room for 3 upgrades", tone: "bad" },
      { text: "No full sets of 4", tone: "bad" },
    ]);
    expect(
      gearLines({ ...PLAIN_GEAR, treble: 0.9, double: 0.9, outerBull: 0.9, bull: 0.9 }),
    ).toEqual([
      { text: "3 darts a visit", tone: "plain" },
      { text: "Room for 4 upgrades", tone: "plain" },
      { text: "Every ring 10% narrower", tone: "bad" },
    ]);
    expect(gearLines({ ...PLAIN_GEAR, hazards: 0 })[0]).toEqual({
      text: "Hazards don't touch you",
      tone: "good",
    });
  });

  it("are found by ID", () => {
    expect(hasStyle("handful")).toBe(true);
    expect(hasStyle("constructor")).toBe(false);
    expect(styleOf("handful").name).toBe("The Handful");
    expect(() => styleOf("borrowed")).toThrow(/no style borrowed/);
  });

  it("have limits for every number", () => {
    expect(gearProblem(PLAIN_GEAR)).toBeNull();
    for (const field of Object.keys(PLAIN_GEAR) as (keyof Gear)[]) {
      const { min, max } = GEAR_LIMITS[field];
      expect(gearProblem({ ...PLAIN_GEAR, [field]: min }), field).toBeNull();
      expect(gearProblem({ ...PLAIN_GEAR, [field]: max }), field).toBeNull();
      for (const wrong of [min - 0.01, max + 0.01, Number.NaN]) {
        expect(gearProblem({ ...PLAIN_GEAR, [field]: wrong }), field).toMatch(field);
      }
    }
    expect(gearProblem({ ...PLAIN_GEAR, darts: 2.5 })).toMatch(/darts must be a whole number/);
  });
});
