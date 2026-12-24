import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findScenario } from "../registry";
import { STORE_PICTURES, storePicture } from "./pictures";
import { STORE_SCREENSHOTS } from "./screenshots";

const docs = new URL("../../../docs/store/", import.meta.url);
const readme = readFileSync(new URL("README.md", docs), "utf8");

/** The sizes Steam asks for, from the pages docs/store/README.md links to. */
const STEAM = {
  "header-capsule": [920, 430],
  "small-capsule": [462, 174],
  "main-capsule": [1232, 706],
  "vertical-capsule": [748, 896],
  "library-capsule": [600, 900],
  "library-header": [920, 430],
  "library-hero": [3840, 1240],
  "library-logo": [1280, 480],
  "page-background": [1438, 810],
} as const;

describe("the store's pictures", () => {
  it("are every one Steam asks for, at its size", () => {
    const ours = STORE_PICTURES.filter((p) => p.use === "store");
    expect(Object.fromEntries(ours.map((p) => [p.name, [p.width, p.height]]))).toEqual(STEAM);
  });

  it("have the game's name on each, but for the two Steam wants without words", () => {
    const bare = STORE_PICTURES.filter((p) => p.use === "store" && p.title === null);
    expect(bare.map((p) => p.name)).toEqual(["library-hero", "page-background"]);
  });

  it("are listed in the README", () => {
    for (const name of Object.keys(STEAM)) expect(readme).toContain(`\`${name}.png\``);
  });

  it("keep the title inside the picture", () => {
    for (const { name, title } of STORE_PICTURES) {
      if (title === null) continue;
      expect(title.x - title.width / 2, name).toBeGreaterThanOrEqual(0);
      expect(title.x + title.width / 2, name).toBeLessThanOrEqual(1);
    }
  });

  it("are committed as capsules, whole and at their size", () => {
    const committed = STORE_PICTURES.filter((p) => p.committed);
    expect(committed).toHaveLength(5);
    for (const { name, width, height } of committed) {
      const png = readFileSync(new URL(`capsules/${name}.png`, docs));
      expect(png.toString("latin1", 1, 4), name).toBe("PNG");
      // The header chunk has the size in its first eight bytes.
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], name).toEqual([width, height]);
    }
    for (const { name } of STORE_PICTURES.filter((p) => !p.committed)) {
      expect(existsSync(new URL(`capsules/${name}.png`, docs)), name).toBe(false);
    }
  });

  it("know their names", () => {
    expect(storePicture("main-capsule").width).toBe(1232);
    expect(() => storePicture("billboard")).toThrow(/no store picture "billboard".*main-capsule/);
  });
});

describe("the store's screenshots", () => {
  it("are eight to ten different scenes, in the README's order", () => {
    expect(STORE_SCREENSHOTS.length).toBeGreaterThanOrEqual(8);
    expect(STORE_SCREENSHOTS.length).toBeLessThanOrEqual(10);
    const scenes = new Set(STORE_SCREENSHOTS.map((s) => `${s.scenario} ${s.seed}`));
    expect(scenes.size).toBe(STORE_SCREENSHOTS.length);
    for (const { scenario } of STORE_SCREENSHOTS) expect(findScenario(scenario)).toBeDefined();
    const files = [...readme.matchAll(/^\| `(\d\d-[a-z0-9-]+)\.png` +\| (.+?) +\|$/gm)];
    expect(files.map((m) => [m[1], m[2]])).toEqual(
      STORE_SCREENSHOTS.map((s, i) => [`${String(i + 1).padStart(2, "0")}-${s.name}`, s.shows]),
    );
  });

  it("show every venue", () => {
    const shown = STORE_SCREENSHOTS.map((s) => s.shows).join();
    for (const venue of ["Back Room", "Harbour Bar", "Ski Lodge", "League Final"]) {
      expect(shown).toContain(venue);
    }
  });
});
