import type { Page } from "@playwright/test";
import { expect, scenarioUrl, stableScreenshot, test, waitForReady } from "./support";

/**
 * Measures ring widths on screen, in board millimetres. For each segment it walks out along the
 * segment's centre line, asks the test hook where each board point lands on screen, and reads the
 * pixel there from a screenshot. A ring's width is the run of pixels around the ring's middle
 * that match the ring's colour rather than the single bed's.
 */
async function measureRings(page: Page): Promise<{ treble: Ring[]; double: Ring[] }> {
  const png = await stableScreenshot(page);
  return page.evaluate(async (base64) => {
    const hook = window.__oche;
    if (!hook) {
      throw new Error("no test hook on this page");
    }
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      throw new Error("no 2D context");
    }
    ctx.drawImage(image, 0, 0);

    type Rgb = [number, number, number];
    const pixelAt = (r: number, deg: number): Rgb => {
      const rad = (deg * Math.PI) / 180;
      const at = hook.boardToViewport({ x: r * Math.sin(rad), y: r * Math.cos(rad) });
      const x = Math.round(at.x * image.width - 0.5);
      const y = Math.round(at.y * image.height - 0.5);
      const [red = 0, green = 0, blue = 0] = ctx.getImageData(x, y, 1, 1).data;
      return [red, green, blue];
    };
    const distance = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

    // Walks out from `middle` both ways while the pixel is closer to the ring's colour than
    // halfway to the single bed's colour. Wires and single beds both end the run.
    const measure = (deg: number, middle: number, singleAt: number) => {
      const ring = pixelAt(middle, deg);
      const single = pixelAt(singleAt, deg);
      const limit = distance(ring, single) / 2;
      const step = 0.1;
      const isRing = (r: number): boolean => distance(pixelAt(r, deg), ring) < limit;
      let inner = middle;
      while (inner > middle - 20 && isRing(inner - step)) inner -= step;
      let outer = middle;
      while (outer < middle + 20 && isRing(outer + step)) outer += step;
      return { deg, inner, outer, width: outer - inner, contrast: limit * 2 };
    };

    const treble = [];
    const double = [];
    for (let i = 0; i < 20; i++) {
      const deg = i * 18;
      // The inner single at 80 mm and the outer single at 140 mm lie outside every ring here.
      treble.push(measure(deg, 103, 80));
      double.push(measure(deg, 166, 140));
    }
    return { treble, double };
  }, png.toString("base64"));
}

interface Ring {
  deg: number;
  inner: number;
  outer: number;
  width: number;
  contrast: number;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
}

test.describe("rendered board", () => {
  // The wire (WIRE_DIAMETER in src/render/board/board-mesh.ts) sits centred on each ring edge,
  // so a ring shows its own colour over its width minus one wire. A pixel is about 1.4 mm here,
  // and the tolerance is well under the 2 mm each edge of a 1.5× treble moves.
  const WIRE_MM = 1.4;
  const TOLERANCE_MM = 1;
  const expectBand = (rings: Ring[], inner: number, outer: number): void => {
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
  const expectContrast = (rings: Ring[]): void => {
    for (const ring of rings) {
      expect(ring.contrast, `ring and single bed differ at ${ring.deg}°`).toBeGreaterThan(60);
    }
  };

  test("draws the regulation treble and double where the geometry puts them", async ({ page }) => {
    await page.goto(scenarioUrl("board-default", "1"));
    await waitForReady(page);
    const { treble, double } = await measureRings(page);

    expectContrast([...treble, ...double]);
    expectBand(treble, 99, 107);
    expectBand(double, 162, 170);
  });

  test("draws a 1.5× treble from 97 to 109 mm and leaves the double alone", async ({ page }) => {
    await page.goto(scenarioUrl("board-treble-1-5x", "1"));
    await waitForReady(page);
    const { treble, double } = await measureRings(page);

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
