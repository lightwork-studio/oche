import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Reduced motion, where no single part's own test would see it missing. The list of everything that moves
 * is in docs/art-direction.md.
 */
const HERE = new URL("./", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, HERE), "utf8");
const SHEETS = readdirSync(HERE).filter((file) => file.endsWith(".css"));
/** A sheet without its comments. */
const sheet = (file: string): string => read(file).replace(/\/\*[\s\S]*?\*\//g, "");

describe("reduced motion", () => {
  it("stops every transition of the HUD, by its one length", () => {
    const kit = sheet("kit.css");
    expect(kit).toMatch(/\.hud\[data-reduced-motion="true"\] \{[^}]*--kit-fast: 0ms/);
    let found = 0;
    for (const file of SHEETS) {
      const css = sheet(file);
      for (const [, value = ""] of css.matchAll(/transition(?:-duration)?:([^;]+);/g)) {
        for (const part of value.split(/,(?![^(]*\))/)) {
          found++;
          expect(part, file).toContain("var(--kit-fast)");
          expect(part, file).not.toMatch(/\d(?:ms|s)\b/);
        }
      }
      // Nothing runs by itself: what does steps with the game's clock, where the setting reaches it.
      expect(css, file).not.toMatch(/@keyframes|animation|scroll-behavior/);
    }
    expect(found).toBeGreaterThan(10);
  });

  it("has a rule for each part of the HUD that floats", () => {
    const all = SHEETS.map(sheet).join("\n");
    for (const part of ["hud-callout", "hud-gold-pop", "hud-banter"]) {
      expect(all).toMatch(new RegExp(`\\[data-reduced-motion="true"\\] \\.${part}`));
    }
  });

  it("is unknown to the rules, so what the game needs moves the same for everybody", () => {
    const core = new URL("../core/", HERE);
    const files = readdirSync(core, { recursive: true, encoding: "utf8" }).filter(
      (file) => file.endsWith(".ts") && !file.endsWith(".test.ts"),
    );
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) {
      const code = readFileSync(new URL(file.replaceAll("\\", "/"), core), "utf8");
      expect(code, file).not.toMatch(/reducedMotion/);
    }
  });
});
