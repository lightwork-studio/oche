import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GAME_NAME } from "./game-name";

const ui = new URL("./", import.meta.url);

describe("the game's name", () => {
  it("is written out nowhere else in the UI or the page", () => {
    const files = readdirSync(ui, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.(ts|css)$/.test(file) && !/(\.test|^game-name)\.ts$/.test(file))
      .map((file) => new URL(file.replaceAll("\\", "/"), ui));
    expect(files.length).toBeGreaterThan(40);
    const page = new URL("../../index.html", import.meta.url);
    const left = [...files, page].flatMap((file) => {
      const lines = readFileSync(file, "utf8").split("\n");
      // The typefaces' names are the code's own. No player sees them.
      const named = lines.filter((line) =>
        line.replaceAll(/"Oche (Sign|Chalk|UI)"/g, "").match(new RegExp(`\\b${GAME_NAME}\\b`)),
      );
      return named.map((line) => `${file.pathname.split("/").at(-1)}: ${line.trim()}`);
    });
    expect(left).toEqual([]);
  });
});
