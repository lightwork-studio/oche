import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import { TRAITS, type Trait } from "../content/schema";
import { PLAIN_GEAR, STYLES } from "../content/styles";
import { bonusId, TRAIT_DEFS } from "../content/traits";
import { UPGRADE_CONTENT } from "../content/upgrades";
import { createPipeline } from "../effects/pipeline";
import { setEffects, setProgress } from "./sets";
import { ownedEffects } from "./shop";

/** `count` upgrades of `trait`, the first ones in the content. */
const members = (trait: Trait, count: number): string[] =>
  UPGRADE_CONTENT.filter((d) => d.traits?.includes(trait))
    .slice(0, count)
    .map((d) => d.id);

const bonusesOf = (upgrades: readonly string[]): string[] =>
  setEffects(upgrades, GAME_CONTENT).map((e) => e.id);

describe("the set traits", () => {
  it("each have a name and a bonus at 2 and at 4 upgrades, and a full set fits in the shop's slots", () => {
    expect(TRAIT_DEFS.map((t) => t.id)).toEqual(TRAITS);
    expect(new Set(TRAIT_DEFS.map((t) => t.name)).size).toBe(TRAITS.length);
    for (const def of TRAIT_DEFS) {
      expect(def.bonuses.map((b) => b.count)).toEqual([2, 4]);
      for (const b of def.bonuses) {
        expect(b.count).toBeLessThanOrEqual(PLAIN_GEAR.slots);
        expect(GAME_CONTENT.get(bonusId(def.id, b.count)).kind).toBe("bonus");
      }
    }
  });
});

describe("a run's set bonuses", () => {
  it("come at two upgrades of a trait, and the second one at four, on top of the first", () => {
    for (const trait of TRAITS) {
      const own = (count: number) =>
        bonusesOf(members(trait, count)).filter((id) => id.startsWith(trait));
      expect([own(0), own(1), own(2), own(3), own(4)], trait).toEqual([
        [],
        [],
        [bonusId(trait, 2)],
        [bonusId(trait, 2)],
        [bonusId(trait, 2), bonusId(trait, 4)],
      ]);
    }
  });

  it("count an upgrade once for each of its traits, and a staple for none", () => {
    // Old Faithful is of the Treble Club and the Double Act, Fat Wire and Wide Lane of one each.
    expect(bonusesOf(["old-faithful", "fat-wire", "wide-lane"])).toEqual([
      "treble-set-2",
      "double-set-2",
    ]);
    expect(bonusesOf(["fresh-flights", "fresh-flights", "bar-towel", "bar-towel"])).toEqual([]);
  });

  it("don't count a level: a raised upgrade is still one", () => {
    const run = { upgrades: ["fat-wire"], levels: { "fat-wire": 3 } };
    expect(ownedEffects(run, GAME_CONTENT).map((e) => e.id)).toEqual(["fat-wire"]);
  });

  it("go once an upgrade is sold", () => {
    expect(bonusesOf(["fat-wire", "brass-barrels"])).toEqual(["treble-set-2"]);
    expect(bonusesOf(["fat-wire"])).toEqual([]);
  });

  it("keep no state slot, so a leg's states name only the upgrades", () => {
    const run = { upgrades: members("treble", 4), levels: {} };
    const pipeline = createPipeline(ownedEffects(run, GAME_CONTENT));
    expect(pipeline.effects.map((e) => e.id)).toContain("treble-set-4");
    expect(Object.keys(pipeline.initialStates()).sort()).toEqual([...run.upgrades].sort());
  });

  it("show which bonuses take more slots than the player's style has", () => {
    for (const { id, gear } of STYLES) {
      for (const { bonuses } of setProgress([], GAME_CONTENT, gear.slots)) {
        expect(
          bonuses.map((b) => b.fits),
          id,
        ).toEqual([true, gear.slots >= 4]);
      }
    }
  });

  it("show how far each trait has come, and what its bonuses do", () => {
    const progress = setProgress(["old-faithful", "fat-wire", "wide-lane"], GAME_CONTENT);
    expect(progress.map((p) => [p.trait, p.owned, p.bonuses.map((b) => b.active)])).toEqual([
      ["treble", 2, [true, false]],
      ["double", 2, [true, false]],
      ["bull", 0, [false, false]],
      ["nerves", 0, [false, false]],
      ["gold", 0, [false, false]],
      ["band", 0, [false, false]],
    ]);
    expect(progress[0]).toMatchObject({
      name: "Treble Club",
      bonuses: [{ count: 2, description: TRAIT_DEFS[0]?.bonuses[0]?.description }, { count: 4 }],
    });
  });
});
