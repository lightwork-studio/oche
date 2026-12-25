import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CAST } from "../../core/content/cast";
import { GAME_CONTENT } from "../../core/content/game";
import { HAZARD_CONTENT } from "../../core/content/hazards";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { SHOP } from "../../core/content/shop";
import { STYLES } from "../../core/content/styles";
import { TIERS } from "../../core/content/tiers";
import { TRAIT_DEFS } from "../../core/content/traits";
import { TWIST_CONTENT } from "../../core/content/twists";
import { UPGRADE_CONTENT } from "../../core/content/upgrades";
import { VENUE_HAZARD_CONTENT } from "../../core/content/venue-hazards";
import { ACHIEVEMENTS } from "../../core/meta/achievements";
import { NEW_PROFILE } from "../../core/meta/profile";
import { openStyles } from "../../core/meta/unlocks";
import { GAME_NAME } from "../../ui/game-name";

const text = readFileSync(new URL("../../../docs/store/description.md", import.meta.url), "utf8");

/** The text under a heading, up to the next one, in one line. */
function under(heading: string): string {
  const section = text.split(/^## /m).find((part) => part.startsWith(`${heading}\n`));
  if (section === undefined) throw new Error(`no "${heading}" in the store's texts`);
  return section.slice(heading.length).trim().replace(/\s+/g, " ");
}

describe("the store's texts", () => {
  it("have a short description Steam's field takes, and every other part", () => {
    expect(under("Short description").length).toBeLessThanOrEqual(300);
    for (const part of ["About this game", "Features", "Tags", "System requirements"]) {
      expect(under(part), part).not.toBe("");
    }
    expect(under("System requirements")).toContain("Guesses");
    expect(under("AI disclosure")).toContain("draft for the maintainer");
    expect(under("AI disclosure")).toMatch(/maintainer has to confirm this.*reviewed and tested/);
  });

  it("leave the name to the game", () => {
    expect(under("About this game")).toContain("{name} is a darts game");
    // Everything around the texts is there once the name is filled in too, and still has to make sense.
    expect(text.match(/\{name\}/g)).toHaveLength(1);
    expect(text).not.toMatch(new RegExp(`\\b${GAME_NAME}\\b`));
  });

  it("offer no more tags than Steam uses, each once", () => {
    const tags = [...text.matchAll(/^\d+\. (.+)$/gm)].map((m) => m[1]);
    expect(tags.length).toBeGreaterThanOrEqual(5);
    expect(tags.length).toBeLessThanOrEqual(20);
    expect(new Set(tags).size).toBe(tags.length);
  });

  it("count what the game has", () => {
    const { legs } = PLACEHOLDER_LADDER;
    const hazards = new Set([...HAZARD_CONTENT, ...VENUE_HAZARD_CONTENT].map((h) => h.id));
    const quirks = [...CAST.values()].flatMap(({ quirk }) =>
      quirk === undefined ? [] : [GAME_CONTENT.get(quirk).kind],
    );
    const start = openStyles(NEW_PROFILE);
    expect({
      legs: legs.length,
      venues: new Set(legs.map((l) => l.venue)).size,
      bosses: legs.filter((l) => l.opponent !== undefined).length,
      opponents: CAST.size,
      habits: quirks.filter((kind) => kind === "habit").length,
      strengths: quirks.filter((kind) => kind === "strength").length,
      rules: quirks.filter((kind) => kind === "rule").length,
      upgrades: UPGRADE_CONTENT.length,
      setsOfAnUpgrade: [...new Set(UPGRADE_CONTENT.map((u) => u.traits?.length))].sort(),
      extras: SHOP.staples.map(({ id }) => [id, GAME_CONTENT.get(id).traits?.length ?? 0]),
      sets: TRAIT_DEFS.length,
      hazards: hazards.size,
      twists: TWIST_CONTENT.length,
      startingStyles: start.length,
      stylesToUnlock: STYLES.length - start.length,
      nights: TIERS.length,
      achievements: ACHIEVEMENTS.length,
    }).toEqual({
      legs: 13,
      venues: 4,
      bosses: 4,
      opponents: 34,
      habits: 19,
      strengths: 10,
      rules: 4,
      upgrades: 40,
      setsOfAnUpgrade: [1, 2],
      extras: [
        ["fresh-flights", 0],
        ["bar-towel", 0],
      ],
      sets: 5,
      hazards: 12,
      twists: 10,
      startingStyles: 1,
      stylesToUnlock: 3,
      nights: 3,
      achievements: 25,
    });
    const features = under("Features");
    for (const said of [
      "13 legs through four venues",
      "34 opponents with their own faces and opinions",
      "19 have a habit that changes the leg, ten throw better or worse as it goes, and four are bosses with a house rule",
      "40 upgrades, five sets, 12 hazards and ten rule twists",
    ]) {
      expect(features).toContain(said);
    }
    const about = under("About this game");
    for (const said of [
      "Each belongs to one or two of five sets",
      "Every shop also sells fresh flights and a bar towel",
      "Three nights of rising difficulty, three more sets of darts to unlock",
      "25 achievements",
    ]) {
      expect(about).toContain(said);
    }
  });
});
