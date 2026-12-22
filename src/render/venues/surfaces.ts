import type { Rng } from "../../core/rng";

/**
 * The materials the venues are made of, drawn on canvases: brick, planks, wood grain, slate and
 * smoke. Every drawing takes its randomness from a generator the venue seeds by its own ID, so a
 * room looks the same in every run and takes no numbers from the run's own streams.
 */

type Ctx = CanvasRenderingContext2D;
type Rgb = readonly [number, number, number];

export function rgb([r, g, b]: Rgb, shade = 1, alpha = 1): string {
  const part = (v: number): number => Math.round(Math.min(255, Math.max(0, v * shade)));
  return `rgba(${part(r)}, ${part(g)}, ${part(b)}, ${alpha})`;
}

/**
 * Old brick in running bond, 8 courses of 5 bricks a tile. Without a `brick` colour it draws the
 * bump map instead, with the mortar sunk. The two match when both get a generator of the same seed.
 */
export function drawBricks(
  ctx: Ctx,
  width: number,
  height: number,
  rng: Rng,
  brick: Rgb | null,
): void {
  const courses = 8;
  const perCourse = 5;
  const brickW = width / perCourse;
  const brickH = height / courses;
  const mortar = Math.round(width / 110);
  ctx.fillStyle = brick === null ? "#000" : "#2b2420";
  ctx.fillRect(0, 0, width, height);
  for (let row = 0; row < courses; row++) {
    const offset = row % 2 === 0 ? 0 : brickW / 2;
    const tones = Array.from({ length: perCourse }, () => 0.72 + rng.next() * 0.5);
    // One extra brick per course, so the half bricks wrap across the tile's edge in one tone.
    for (let i = -1; i < perCourse; i++) {
      const x = offset + i * brickW + mortar / 2;
      const y = row * brickH + mortar / 2;
      const w = brickW - mortar;
      const h = brickH - mortar;
      const tone = tones[(i + perCourse) % perCourse] ?? 1;
      ctx.fillStyle = brick === null ? rgb([200, 200, 200], tone) : rgb(brick, tone);
      ctx.fillRect(x, y, w, h);
      for (let k = 0; k < 34; k++) {
        const px = x + rng.next() * w;
        const py = y + rng.next() * h;
        const size = 1 + rng.next() * 3;
        const pit = rng.next() < 0.6;
        ctx.fillStyle =
          brick === null
            ? pit
              ? "rgba(0, 0, 0, 0.5)"
              : "rgba(255, 255, 255, 0.3)"
            : pit
              ? "rgba(20, 12, 10, 0.35)"
              : "rgba(190, 140, 110, 0.22)";
        ctx.fillRect(px, py, size, size);
      }
    }
  }
}

/** Wood with its grain running along x. */
export function drawGrain(
  ctx: Ctx,
  width: number,
  height: number,
  rng: Rng,
  wood: Rgb,
  lines = 90,
): void {
  ctx.fillStyle = rgb(wood);
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < lines; i++) {
    const y = rng.next() * height;
    ctx.strokeStyle = rng.next() < 0.5 ? rgb(wood, 1.7, 0.2) : rgb(wood, 0.35, 0.32);
    ctx.lineWidth = 1 + rng.next() * 4;
    const wobble = 1 + rng.next() * 4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= width; x += 32) ctx.lineTo(x, y + Math.sin(x / 140 + i) * wobble);
    ctx.stroke();
  }
}

/** Upright boards side by side, each with its own tone, a groove between them and worn paint. */
export function drawBoards(
  ctx: Ctx,
  width: number,
  height: number,
  rng: Rng,
  options: {
    readonly boards: number;
    readonly paint: Rgb;
    /** What shows where the paint has worn off, and how much of it does, from 0 to 1. */
    readonly under: Rgb;
    readonly wear: number;
  },
): void {
  const { boards, paint, under, wear } = options;
  const w = width / boards;
  for (let i = 0; i < boards; i++) {
    const x = i * w;
    ctx.fillStyle = rgb(paint, 0.86 + rng.next() * 0.26);
    ctx.fillRect(x, 0, w, height);
    for (let k = 0; k < 16; k++) {
      const gx = x + rng.next() * w;
      ctx.fillStyle = rng.next() < 0.6 ? "rgba(0, 0, 0, 0.12)" : "rgba(255, 255, 255, 0.05)";
      ctx.fillRect(gx, 0, 1 + rng.next() * 2, height);
    }
    for (let k = 0; k < 26 * wear; k++) {
      const wearH = 6 + rng.next() * 46;
      const edge = rng.next() < 0.5 ? x + 2 : x + w - 5;
      ctx.fillStyle = rgb(under, 0.8 + rng.next() * 0.4, 0.55);
      ctx.fillRect(edge, rng.next() * height, 1 + rng.next() * 3, wearH);
    }
    // The groove, with the light catching the edge beside it.
    ctx.fillStyle = "rgba(0, 0, 0, 0.72)";
    ctx.fillRect(x - w * 0.025, 0, w * 0.05, height);
    ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
    ctx.fillRect(x + w * 0.03, 0, Math.max(1, w * 0.015), height);
  }
  ctx.fillStyle = "rgba(0, 0, 0, 0.72)";
  ctx.fillRect(width - w * 0.025, 0, w * 0.05, height);
}

/**
 * Smoke in white on black, for a mask: wisps with clear air between them. It tiles in both
 * directions. The wisps are the ridges of a noise, bent by a second noise so they curl.
 */
export function drawSmoke(ctx: Ctx, width: number, height: number, rng: Rng): void {
  const image = ctx.createImageData(width, height);
  const bend = tileableNoise(rng, 3);
  const wisps = [4, 8, 16, 32].map((cells) => tileableNoise(rng, cells));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const v = y / height;
      const du = 0.16 * (bend(u, v) - 0.5);
      const dv = 0.3 * (bend(v + 0.37, u) - 0.5);
      let sum = 0;
      let weight = 1;
      for (const noise of wisps) {
        sum += weight * (1 - Math.abs(2 * noise(u + du, v + dv) - 1));
        weight /= 2;
      }
      // Most of the range is clear air, and the ridges rise out of it softly.
      const thick = Math.min(1, Math.max(0, (sum / 1.875 - 0.42) / 0.45));
      const grey = Math.round(255 * thick * thick * (3 - 2 * thick));
      const i = (y * width + x) * 4;
      image.data[i] = grey;
      image.data[i + 1] = grey;
      image.data[i + 2] = grey;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

/** Smooth noise from 0 to 1 that repeats every 1 in both directions, with `cells` bumps across. */
function tileableNoise(rng: Rng, cells: number): (u: number, v: number) => number {
  const lattice = Array.from({ length: cells * cells }, () => rng.next());
  const at = (x: number, y: number): number =>
    lattice[(((y % cells) + cells) % cells) * cells + (((x % cells) + cells) % cells)] ?? 0;
  const ease = (t: number): number => t * t * (3 - 2 * t);
  return (u, v) => {
    const x = u * cells;
    const y = v * cells;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = ease(x - x0);
    const fy = ease(y - y0);
    const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
    const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
    return top * (1 - fy) + bottom * fy;
  };
}

/** A round glow, white in the middle and clear at the edge. */
export function drawHalo(ctx: Ctx, width: number, height: number): void {
  const r = Math.min(width, height) / 2;
  const halo = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, r);
  halo.addColorStop(0, "rgba(255, 255, 255, 1)");
  halo.addColorStop(0.18, "rgba(255, 255, 255, 0.5)");
  halo.addColorStop(0.5, "rgba(255, 255, 255, 0.12)");
  halo.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, height);
}
