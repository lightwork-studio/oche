import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GAME_NAME } from "./game-name";

const ui = new URL("./", import.meta.url);
const ON_THE_PAGE = /<div id="loading-name">(.*)<\/div>/;

describe("the game's name", () => {
  it("is written out nowhere else in the UI or the page", () => {
    const files = readdirSync(ui, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.(ts|css)$/.test(file) && !/(\.test|^game-name)\.ts$/.test(file))
      .map((file) => new URL(file.replaceAll("\\", "/"), ui));
    expect(files.length).toBeGreaterThan(40);
    const page = new URL("../../index.html", import.meta.url);
    const left = [...files, page].flatMap((file) => {
      // What the page shows until the script is there, in the only place that can't take it from the script.
      const text = readFileSync(file, "utf8").replace(ON_THE_PAGE, "");
      const lines = text.split("\n");
      // The typefaces' names are the code's own. No player sees them.
      const named = lines.filter((line) =>
        line.replaceAll(/"Oche (Sign|Chalk|UI)"/g, "").match(new RegExp(`\\b${GAME_NAME}\\b`)),
      );
      return named.map((line) => `${file.pathname.split("/").at(-1)}: ${line.trim()}`);
    });
    expect(left).toEqual([]);
  });

  it("is watched on that page by a script that old browsers can read", () => {
    const script = readFileSync(new URL("../../public/loading.js", import.meta.url), "utf8");
    const code = script.replace(/^\/\/.*$/gm, "");
    expect(code).toContain("addEventListener");
    // Whatever came with the modules or since: arrows, blocks' own names, templates, a comma before a bracket.
    expect(code).not.toMatch(/=>|`|\b(?:let|const|class|async)\b|,\s*\)|\?\.|\?\?|\.\.\./);
  });

  it("is on the page while the game loads", () => {
    const page = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
    expect(ON_THE_PAGE.exec(page)?.[1]).toBe(GAME_NAME);
  });
});
