import { median, type Ring, readBoard } from "./board-pixels";
import { expect, scenarioUrl, test, waitForReady } from "./support";

test.describe("rendered board", () => {
  // The wire (WIRE_DIAMETER in src/render/board/board-mesh.ts) sits centred on each ring edge,
  // so a ring shows its own colour over its width minus one wire. A pixel is about 1.4 mm here,
  // and the tolerance is well under the 2 mm each edge of a 1.5× treble moves.
  const WIRE_MM = 1.4;
  const TOLERANCE_MM = 1;
  const expectBand = (rings: readonly Ring[], inner: number, outer: number): void => {
    expect(Math.abs(median(rings.map((r) => r.inner)) - (inner + WIRE_MM / 2))).toBeLessThan(
      TOLERANCE_MM,
    );
    expect(Math.abs(median(rings.map((r) => r.outer)) - (outer - WIRE_MM / 2))).toBeLessThan(
      TOLERANCE_MM,
    );
    expect(Math.abs(median(rings.map((r) => r.width)) - (outer - inner - WIRE_MM))).toBeLessThan(
      TOLERANCE_MM,
    );
  };
  const expectContrast = (rings: readonly Ring[]): void => {
    for (const ring of rings) {
      expect(ring.contrast, `ring and single bed differ at ${ring.deg}°`).toBeGreaterThan(60);
    }
  };

  test("draws the regulation treble and double where the geometry puts them", async ({ page }) => {
    await page.goto(scenarioUrl("board-default", "1"));
    await waitForReady(page);
    const { treble, double } = await readBoard(page);

    expectContrast([...treble, ...double]);
    expectBand(treble, 99, 107);
    expectBand(double, 162, 170);
  });

  test("draws a 1.5× treble from 97 to 109 mm and leaves the double alone", async ({ page }) => {
    await page.goto(scenarioUrl("board-treble-1-5x", "1"));
    await waitForReady(page);
    const { treble, double } = await readBoard(page);

    expectContrast([...treble, ...double]);
    expectBand(treble, 97, 109);
    expectBand(double, 162, 170);
  });

  test("projects the board centre to the middle of the screen", async ({ page }) => {
    await page.goto(scenarioUrl("board-default", "1"));
    await waitForReady(page);
    const centre = await page.evaluate(() => window.__oche?.boardToViewport({ x: 0, y: 0 }));
    expect(centre?.x).toBeCloseTo(0.5, 3);
    expect(centre?.y).toBeCloseTo(0.5, 3);
  });
});
