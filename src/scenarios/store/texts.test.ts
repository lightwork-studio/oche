import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CAST } from "../../core/content/cast";
import { HAZARD_CONTENT } from "../../core/content/hazards";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { STYLES } from "../../core/content/styles";
import { TIERS } from "../../core/content/tiers";
import { TRAIT_DEFS } from "../../core/content/traits";
import { TWIST_CONTENT } from "../../core/content/twists";
import { UPGRADE_CONTENT } from "../../core/content/upgrades";
import { VENUE_HAZARD_CONTENT } from "../../core/content/venue-hazards";
import { ACHIEVEMENTS } from "../../core/meta/achievements";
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
  });

  it("leave the name to the game", () => {
    expect(text).toContain("{name}");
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
    expect({
      legs: legs.length,
      venues: new Set(legs.map((l) => l.venue)).size,
      bosses: legs.filter((l) => l.opponent !== undefined).length,
      opponents: CAST.size,
      upgrades: UPGRADE_CONTENT.length,
      sets: TRAIT_DEFS.length,
      hazards: hazards.size,
      twists: TWIST_CONTENT.length,
      styles: STYLES.length,
      nights: TIERS.length,
      achievements: ACHIEVEMENTS.length,
    }).toEqual({
      legs: 13,
      venues: 4,
      bosses: 4,
      opponents: 24,
      upgrades: 40,
      sets: 5,
      hazards: 12,
      twists: 10,
      styles: 4,
      nights: 3,
      achievements: 25,
    });
    const features = under("Features");
    for (const said of [
      "13 legs through four venues",
      "24 opponents",
      "four of them bosses",
      "40 upgrades, five sets, 12 hazards and ten rule twists",
    ]) {
      expect(features).toContain(said);
    }
    expect(under("About this game")).toContain("Four sets of darts to start with, three nights");
    expect(under("About this game")).toContain("25 achievements");
  });
});
