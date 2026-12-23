import type { Page } from "@playwright/test";
import type { Vec2 } from "../src/core/vec2";
import { stableScreenshot } from "./support";

/** A ring as it shows on screen along one segment's centre line, in board millimetres. */
export interface Ring {
  readonly deg: number;
  readonly inner: number;
  readonly outer: number;
  readonly width: number;
  /** How far the ring's colour is from the single bed's beside it, in RGB. */
  readonly contrast: number;
}

/** A number of the number ring as it shows on screen. */
export interface PrintedNumber {
  readonly deg: number;
  /** The WCAG contrast ratio of the number's ink against what is around it. */
  readonly contrast: number;
}

export interface BoardPixels {
  readonly treble: readonly Ring[];
  readonly double: readonly Ring[];
  readonly numbers: readonly PrintedNumber[];
}

/**
 * Reads the board off a screenshot. For each segment it walks out along the segment's centre line,
 * asks the test hook where each board point lands on screen, and reads the pixel there. A ring's
 * width is the run of pixels around the ring's middle that match the ring's colour rather than
 * the single bed's. A number's ink is the brightest few pixels where it is printed, and its
 * ground the darker half of them.
 *
 * It needs a regulation board with nothing in front of it but what the venue puts there. `shift` is
 * how far the board has swung from where it hangs, in millimetres.
 */
export async function readBoard(page: Page, shift: Vec2 = { x: 0, y: 0 }): Promise<BoardPixels> {
  const png = await stableScreenshot(page);
  return page.evaluate(
    async ({ base64, shift }) => {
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
      const pixelAtPoint = (x: number, y: number): Rgb => {
        const at = hook.boardToViewport({ x: x + shift.x, y: y + shift.y });
        const px = Math.round(at.x * image.width - 0.5);
        const py = Math.round(at.y * image.height - 0.5);
        const [red = 0, green = 0, blue = 0] = ctx.getImageData(px, py, 1, 1).data;
        return [red, green, blue];
      };
      const pixelAt = (r: number, deg: number): Rgb => {
        const rad = (deg * Math.PI) / 180;
        return pixelAtPoint(r * Math.sin(rad), r * Math.cos(rad));
      };
      const distance = (a: Rgb, b: Rgb): number =>
        Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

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

      const luminance = (rgb: Rgb): number => {
        const [r = 0, g = 0, b = 0] = rgb.map((v) => {
          const c = v / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const printed = (deg: number) => {
        const rad = (deg * Math.PI) / 180;
        const [x, y] = [194 * Math.sin(rad), 194 * Math.cos(rad)];
        const samples: number[] = [];
        for (let dx = -10; dx <= 10; dx += 1) {
          for (let dy = -9; dy <= 9; dy += 1) samples.push(luminance(pixelAtPoint(x + dx, y + dy)));
        }
        samples.sort((a, b) => b - a);
        const ink = samples[Math.floor(samples.length * 0.04)] ?? 0;
        const ground = samples[Math.floor(samples.length * 0.7)] ?? 0;
        return { deg, contrast: (ink + 0.05) / (ground + 0.05) };
      };

      const treble = [];
      const double = [];
      const numbers = [];
      for (let i = 0; i < 20; i++) {
        const deg = i * 18;
        // The inner single at 80 mm and the outer single at 140 mm lie outside every ring here.
        treble.push(measure(deg, 103, 80));
        double.push(measure(deg, 166, 140));
        numbers.push(printed(deg));
      }
      return { treble, double, numbers };
    },
    { base64: png.toString("base64"), shift },
  );
}

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
}
