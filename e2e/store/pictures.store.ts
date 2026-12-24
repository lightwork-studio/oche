import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { DEFAULT_SEED, findScenario, shotAtMs, shotSeeds } from "../../src/scenarios/registry";
import { STORE_PICTURES } from "../../src/scenarios/store/pictures";
import { STORE_SCREENSHOTS } from "../../src/scenarios/store/screenshots";
import { GAME_NAME } from "../../src/ui/game-name";
import {
  advance,
  expect,
  readState,
  scenarioUrl,
  stableScreenshot,
  test,
  waitForReady,
} from "../support";
import { DOCS_DIR, STORE_DIR } from "./paths";

// The store page's pictures, each in a window of its own size: the capsules and the library's assets, the
// drafts that weren't chosen, the screenshots, and Steam's two icons from the game's own.

/** The most opaque pixel along the edge of `png`, from 0 to 255. A shadow that is cut off there shows as a line. */
function opaqueAtEdge(page: Page, png: Buffer): Promise<number> {
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const { width, height } = image;
    const canvas = document.createElement("canvas");
    Object.assign(canvas, { width, height });
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("no 2D canvas");
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, width, height).data;
    let most = 0;
    for (let i = 0; i < width * height; i++) {
      const x = i % width;
      const y = Math.floor(i / width);
      const edge = x === 0 || y === 0 || x === width - 1 || y === height - 1;
      if (edge) most = Math.max(most, pixels[i * 4 + 3] ?? 0);
    }
    return most;
  }, png.toString("base64"));
}

for (const { name, width, height, use, clear, committed } of STORE_PICTURES) {
  if (use === "trailer") continue;
  test(`${use} ${name} ${width}x${height}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height });
    await page.goto(scenarioUrl("store-art", name));
    await waitForReady(page);
    const folder = use === "draft" ? "drafts" : "capsules";
    const path = `${committed ? DOCS_DIR : STORE_DIR}${folder}/${name}.png`;
    if (!clear) {
      await stableScreenshot(page, path);
      return;
    }
    const png = await page.screenshot({ path, omitBackground: true });
    expect(await opaqueAtEdge(page, png), "how opaque the picture is at its edge").toBe(0);
  });
}

STORE_SCREENSHOTS.forEach(({ name, scenario: id, seed, atMs, press }, i) => {
  const file = `${String(i + 1).padStart(2, "0")}-${name}.png`;
  test(`screenshot ${file}`, async ({ page }) => {
    test.setTimeout(180_000);
    const scenario = findScenario(id);
    if (scenario === undefined) throw new Error(`no scenario ${id}`);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(scenarioUrl(id, seed ?? shotSeeds(scenario)[0] ?? DEFAULT_SEED));
    await waitForReady(page);
    // A leg outside a run is a scenario's alone. No player sees one.
    expect((await readState(page)).run, `${id} shows a run`).not.toBeNull();
    await advance(page, atMs ?? shotAtMs(scenario));
    if (press !== undefined) {
      await page.getByTestId(press).click();
      // Off the button, so it isn't drawn as pointed at.
      await page.mouse.move(0, 0);
      await advance(page, 300);
    }
    await stableScreenshot(page, `${STORE_DIR}screenshots/${file}`);
  });
});

for (const { name, size, type } of [
  { name: "shortcut-icon.png", size: 256, type: "png" },
  { name: "app-icon.jpg", size: 184, type: "jpeg" },
] as const) {
  test(`icon ${name}`, async ({ page }) => {
    const svg = readFileSync(new URL("../../electron/icon.svg", import.meta.url), "utf8");
    await page.setViewportSize({ width: size, height: size });
    // A JPEG has no see-through corners. They are the dark of the game's page.
    const ground = type === "jpeg" ? "#0d0907" : "transparent";
    await page.setContent(
      `<style>body{margin:0;background:${ground}}svg{display:block}</style>${svg}`,
    );
    await page.screenshot({
      path: `${STORE_DIR}capsules/${name}`,
      type,
      ...(type === "jpeg" ? { quality: 95 } : { omitBackground: true }),
    });
  });
}

test("the texts, with the game's name", () => {
  const text = readFileSync(`${DOCS_DIR}description.md`, "utf8");
  mkdirSync(STORE_DIR, { recursive: true });
  writeFileSync(`${STORE_DIR}description.md`, text.replaceAll("{name}", GAME_NAME));
});
