import { describe, expect, it } from "vitest";
import { createPipeline } from "../effects/pipeline";
import { FIXTURE_CONTENT, FIXTURE_FACTORIES, trebleWidth } from "./fixtures";
import { ContentError, loadContent } from "./registry";
import { type ContentDef, defineFactory } from "./schema";

const WIDE = FIXTURE_CONTENT[0] as ContentDef;

/** The problems `loadContent` reports for `content`, or an empty list when it loads. */
function problemsOf(content: unknown, factories = FIXTURE_FACTORIES): readonly string[] {
  try {
    loadContent(content, factories);
    return [];
  } catch (error) {
    if (error instanceof ContentError) return error.problems;
    throw error;
  }
}

/** The fixture's first entry with some fields replaced. */
function variant(changes: Record<string, unknown>): unknown {
  return { ...WIDE, ...changes };
}

describe("loading content", () => {
  it("loads the fixture set and finds each entry by ID and by kind", () => {
    const registry = loadContent(FIXTURE_CONTENT, FIXTURE_FACTORIES);
    expect(registry.all.map((d) => d.id)).toEqual(FIXTURE_CONTENT.map((d) => d.id));
    expect(registry.get("test-fog").kind).toBe("hazard");
    expect(registry.has("test-fog")).toBe(true);
    expect(registry.has("nothing")).toBe(false);
    expect(() => registry.get("nothing")).toThrow(/unknown content: nothing/);
    expect(registry.ofKind("upgrade").map((d) => d.id)).toEqual([
      "test-wide-treble",
      "test-treble-bonus",
      "test-second-chance",
    ]);
    expect(registry.ofKind("twist").map((d) => d.id)).toEqual(["test-cheap-twenty"]);
  });

  it("loads the same set from JSON", () => {
    const json: unknown = JSON.parse(JSON.stringify(FIXTURE_CONTENT));
    expect(loadContent(json, FIXTURE_FACTORIES).all).toEqual(FIXTURE_CONTENT);
  });

  it("builds effects from content, with the factory's priority unless the content sets one", () => {
    const registry = loadContent(
      [WIDE, { ...WIDE, id: "test-early", effect: { ...WIDE.effect, priority: 5 } }],
      FIXTURE_FACTORIES,
    );
    const wide = registry.createEffect("test-wide-treble");
    expect(wide).toMatchObject({ id: "test-wide-treble", priority: trebleWidth.priority });
    expect(registry.createEffect("test-early").priority).toBe(5);
    // The same content twice, as two effects with their own IDs.
    const second = registry.createEffect("test-wide-treble", "test-wide-treble#2");
    const pipeline = createPipeline([wide, second]);
    expect(pipeline.effects.map((e) => e.id)).toEqual(["test-wide-treble", "test-wide-treble#2"]);
  });

  it("keeps its own frozen copy of the content", () => {
    const content = structuredClone(FIXTURE_CONTENT) as unknown as { name: string }[];
    const registry = loadContent(content, FIXTURE_FACTORIES);
    (content[0] as { name: string }).name = "Changed";
    expect(registry.get("test-wide-treble").name).toBe("Test wide treble");
    expect(Object.isFrozen(registry.get("test-wide-treble").effect.numbers)).toBe(true);
  });
});

describe("content checks", () => {
  it("rejects an ID used twice", () => {
    expect(problemsOf([WIDE, WIDE])).toEqual([
      'content[1] "test-wide-treble": the ID "test-wide-treble" is used twice',
    ]);
  });

  it("rejects malformed IDs, kinds, rarities, text and tags", () => {
    expect(problemsOf([variant({ id: "Wide Treble" })])).toEqual([
      'content[0] "Wide Treble": id must be lower-case words joined by hyphens: "Wide Treble"',
    ]);
    expect(problemsOf([variant({ kind: "relic" })])).toEqual([
      'content[0] "test-wide-treble": kind must be one of upgrade, hazard, twist, bonus, habit, strength, rule: "relic"',
    ]);
    expect(problemsOf([variant({ rarity: "epic" })])).toEqual([
      'content[0] "test-wide-treble": rarity must be one of common, uncommon, rare, legendary: "epic"',
    ]);
    expect(problemsOf([variant({ name: " " })])).toEqual([
      'content[0] "test-wide-treble": name must be text',
    ]);
    expect(problemsOf([variant({ tags: ["board", "board"] })])).toEqual([
      'content[0] "test-wide-treble": the tag "board" is listed twice',
    ]);
    expect(problemsOf([variant({ tags: "board" })])).toEqual([
      'content[0] "test-wide-treble": tags must be a list',
    ]);
    expect(problemsOf(["wide"])).toEqual(["content[0]: must be an object"]);
    expect(problemsOf({ wide: WIDE })).toEqual(["content must be a list"]);
  });

  it("rejects unknown fields, so a typo isn't a silent default", () => {
    const { rarity: _, ...rest } = WIDE;
    expect(problemsOf([{ ...rest, rarty: "common" }])).toEqual([
      'content[0] "test-wide-treble": unknown field "rarty"',
      'content[0] "test-wide-treble": rarity must be one of common, uncommon, rare, legendary: undefined',
    ]);
    expect(problemsOf([variant({ effect: { ...WIDE.effect, prority: 3 } })])).toEqual([
      'content[0] "test-wide-treble": effect: unknown field "prority"',
    ]);
  });

  it("rejects references to effects and numbers that don't exist", () => {
    expect(
      problemsOf([variant({ effect: { type: "treble-wide", numbers: { factor: 1 } } })]),
    ).toEqual(['content[0] "test-wide-treble": effect.type names no known effect: "treble-wide"']);
    expect(
      problemsOf([variant({ effect: { type: "treble-width", numbers: { factor: 1, by: 2 } } })]),
    ).toEqual([
      'content[0] "test-wide-treble": effect.numbers.by isn\'t a number treble-width takes',
    ]);
    expect(problemsOf([variant({ effect: { type: "treble-width", numbers: {} } })])).toEqual([
      'content[0] "test-wide-treble": effect.numbers.factor is missing',
    ]);
  });

  it("rejects numbers that aren't finite, out of range or not whole where they must be", () => {
    const withNumbers = (type: string, numbers: Record<string, unknown>) =>
      problemsOf([variant({ effect: { type, numbers } })]);
    expect(withNumbers("treble-width", { factor: 9 })).toEqual([
      'content[0] "test-wide-treble": effect.numbers.factor must be from 0 to 4: 9',
    ]);
    expect(withNumbers("treble-width", { factor: -0.5 })).toEqual([
      'content[0] "test-wide-treble": effect.numbers.factor must be from 0 to 4: -0.5',
    ]);
    expect(withNumbers("treble-width", { factor: Number.NaN })).toEqual([
      'content[0] "test-wide-treble": effect.numbers.factor must be a finite number: NaN',
    ]);
    expect(withNumbers("treble-width", { factor: Number.POSITIVE_INFINITY })).toEqual([
      'content[0] "test-wide-treble": effect.numbers.factor must be a finite number: Infinity',
    ]);
    expect(withNumbers("treble-width", { factor: "2" })).toEqual([
      'content[0] "test-wide-treble": effect.numbers.factor must be a finite number: "2"',
    ]);
    expect(withNumbers("forgive-bust", { perLeg: 1.5 })).toEqual([
      'content[0] "test-wide-treble": effect.numbers.perLeg must be a whole number: 1.5',
    ]);
    expect(problemsOf([variant({ effect: { ...WIDE.effect, priority: Number.NaN } })])).toEqual([
      'content[0] "test-wide-treble": effect.priority must be a finite number: NaN',
    ]);
  });

  it("reports every problem at once, in one clear error", () => {
    const bad = [variant({ kind: "relic" }), WIDE, variant({ id: "other", rarity: "epic" }), WIDE];
    let error: unknown;
    try {
      loadContent(bad, FIXTURE_FACTORIES);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ContentError);
    const problems = (error as ContentError).problems;
    expect(problems).toHaveLength(3);
    expect((error as Error).message).toBe(
      [
        "content has 3 problem(s):",
        '- content[0] "test-wide-treble": kind must be one of upgrade, hazard, twist, bonus, habit, strength, rule: "relic"',
        '- content[2] "other": rarity must be one of common, uncommon, rare, legendary: "epic"',
        '- content[3] "test-wide-treble": the ID "test-wide-treble" is used twice',
      ].join("\n"),
    );
  });

  it("rejects factories that clash or declare impossible ranges", () => {
    const clash = defineFactory({ ...trebleWidth, numbers: { factor: { min: 2, max: 1 } } });
    expect(problemsOf([], [trebleWidth, clash])).toEqual([
      'factory "treble-width": the type is used twice',
      'factory "treble-width": the range of factor must be finite, min ≤ max',
    ]);
  });

  it("builds every effect at load, so a factory that fails says so then", () => {
    const fussy = defineFactory({
      type: "fussy",
      priority: 0,
      scope: "player",
      numbers: { n: { min: 0, max: 10 } },
      create: ({ id, priority, numbers }) => {
        if (numbers.n > 5) throw new RangeError("n above 5 isn't supported yet");
        return { id, priority, initialState: null };
      },
    });
    const entry = variant({ effect: { type: "fussy", numbers: { n: 6 } } });
    expect(problemsOf([entry], [fussy])).toEqual([
      "content[0] \"test-wide-treble\": the effect can't be built: n above 5 isn't supported yet",
    ]);
  });
});
