import * as THREE from "three";
import type { Rng } from "../../core/rng";
import type { HallId } from "../venue";

/**
 * How each kind of event dresses the big stage (`big-stage.ts`): the colours, the ornament behind the
 * board, and the picture on the wall of screens. Everything else is the same build.
 */
export interface StageLook {
  /** The rim round the board, the studs and the trims. */
  readonly metal: number;
  readonly enamel: number;
  readonly deck: number;
  /** The ring of light, and the line along the edge of the stage. */
  readonly ring: number;
  readonly studs: number;
  /** The lamps on the towers, from the top down. */
  readonly lamps: readonly number[];
  /** The small lamps on the tables. */
  readonly table: number;
  /** The light in the hall, and the second light from the side. */
  readonly air: number;
  readonly side: number;
  /** How far in front of the board the lamp over it hangs, in metres. */
  readonly lampZ: number;
  readonly ornament: readonly Ornament[];
  readonly screenGain: number;
  /** Draws the picture. The board's centre is in the middle, at `BOARD_AT` of the height. */
  picture(ctx: CanvasRenderingContext2D, w: number, h: number, rng: Rng): void;
}

export interface Ornament {
  readonly shapes: readonly THREE.Shape[];
  readonly colour: number | "metal";
  /** How far it stands out from the one behind it, in metres. */
  readonly out: number;
}

/** Where the board's centre is on the screens' picture, from its top edge, as a share of its height. */
export const BOARD_AT = 0.62 / 1.04;

type Ctx = CanvasRenderingContext2D;
type Point = readonly [x: number, y: number];

const polar = (deg: number, r: number): Point => {
  const a = (deg * Math.PI) / 180;
  return [Math.sin(a) * r, Math.cos(a) * r];
};

function shapeOf(points: readonly Point[]): THREE.Shape {
  return new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
}

/** A star of `points` rays, every other one shorter. */
function burst(points: number, long: number, short: number, inner: number): THREE.Shape {
  const step = 360 / points;
  return shapeOf(
    Array.from({ length: points }, (_, i) => [
      polar(i * step, i % 2 === 0 ? long : short),
      polar((i + 0.5) * step, inner),
    ]).flat(),
  );
}

/** Rays from the board out to the picture's edge, in turn in the colours given. */
function rays(ctx: Ctx, w: number, h: number, count: number, colours: readonly string[]): void {
  const [cx, cy, r] = [w / 2, h * BOARD_AT, w];
  for (let i = 0; i < count; i++) {
    const a = ((i - 0.5) / count) * Math.PI * 2;
    const b = ((i + 0.5) / count) * Math.PI * 2;
    ctx.fillStyle = colours[i % colours.length] ?? "#000";
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.sin(a) * r, cy - Math.cos(a) * r);
    ctx.lineTo(cx + Math.sin(b) * r, cy - Math.cos(b) * r);
    ctx.fill();
  }
}

/** Darkens the picture towards the board, so nothing bright is behind it, and towards the edges. */
function calm(ctx: Ctx, w: number, h: number, colour: string, edge = 0.5): void {
  const [cx, cy] = [w / 2, h * BOARD_AT];
  const shade = ctx.createRadialGradient(cx, cy, h * 0.3, cx, cy, h * 1.7);
  shade.addColorStop(0, `rgba(${colour}, 0.72)`);
  shade.addColorStop(0.32, `rgba(${colour}, 0.12)`);
  shade.addColorStop(0.55, `rgba(${colour}, 0)`);
  shade.addColorStop(1, `rgba(${colour}, ${edge})`);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
}

const TOUR: StageLook = {
  metal: 0xd9a441,
  enamel: 0x1b3f7a,
  deck: 0x16243c,
  ring: 0xffe2a4,
  studs: 24,
  lamps: [0xfff0cc, 0x7db4ff],
  table: 0xffb45a,
  air: 0x6f92cc,
  side: 0x3f7dff,
  lampZ: 1.22,
  ornament: [
    { shapes: [burst(24, 0.485, 0.44, 0.38)], colour: 0x2a5aa6, out: 0 },
    { shapes: [burst(12, 0.45, 0.405, 0.36)], colour: "metal", out: 0.008 },
  ],
  screenGain: 0.62,
  picture(ctx, w, h) {
    rays(ctx, w, h, 32, ["#14386e", "#1d4c92"]);
    ctx.strokeStyle = "rgba(232, 174, 71, 0.55)";
    ctx.lineWidth = 3;
    for (const r of [0.86, 0.9, 1.25]) {
      ctx.beginPath();
      ctx.arc(w / 2, h * BOARD_AT, h * r, 0, Math.PI * 2);
      ctx.stroke();
    }
    calm(ctx, w, h, "8, 18, 40");
  },
};

/** One half of an angle bracket pointing away from the board. */
function chevron(side: number, x: number, reach: number, width: number): THREE.Shape {
  const points: Point[] = [
    [x + 0.09, 0],
    [x - 0.03, reach],
    [x - 0.03 + width * 1.2, reach],
    [x + 0.09 + width * 1.2, 0],
    [x - 0.03 + width * 1.2, -reach],
    [x - 0.03, -reach],
  ];
  const placed = points.map(([px, py]) => [px * side, py] as Point);
  return shapeOf(side > 0 ? placed : placed.reverse());
}

const THURSDAY: StageLook = {
  metal: 0xc9ced8,
  enamel: 0x3a1c66,
  deck: 0x1a1030,
  ring: 0xff7ad9,
  studs: 16,
  lamps: [0x5fe4ff, 0xff6ad0],
  table: 0xff8ad0,
  air: 0x8a6cd0,
  side: 0xff4fc0,
  lampZ: 1.24,
  ornament: [
    {
      shapes: [-1, 1].flatMap((s) => [0.36, 0.44].map((x) => chevron(s, x, 0.3, 0.045))),
      colour: 0xc43a90,
      out: 0,
    },
    { shapes: [-1, 1].map((s) => chevron(s, 0.4, 0.3, 0.02)), colour: 0x39c6e8, out: 0.004 },
  ],
  screenGain: 0.62,
  picture(ctx, w, h) {
    ctx.fillStyle = "#1c1040";
    ctx.fillRect(0, 0, w, h);
    const [cx, cy] = [w / 2, h * BOARD_AT];
    for (let i = 0; i < 9; i++) {
      const x = h * (0.42 + i * 0.17);
      ctx.strokeStyle = ["#7a2f9c", "#2f55b4", "#c2388f"][i % 3] ?? "#fff";
      ctx.lineWidth = h * 0.055;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + s * (x - h * 0.5), cy - h);
        ctx.lineTo(cx + s * (x + h * 0.12), cy);
        ctx.lineTo(cx + s * (x - h * 0.5), cy + h);
        ctx.stroke();
      }
    }
    calm(ctx, w, h, "14, 6, 34");
  },
};

/** The ribs of a scallop shell, fanned out over the board. */
function shell(): readonly THREE.Shape[] {
  const ribs = 9;
  const half = 10;
  return Array.from({ length: ribs }, (_, i) => {
    const off = i - (ribs - 1) / 2;
    const deg = off * 21;
    const long = 0.475 - Math.abs(off) * 0.006;
    const a = polar(deg - half, long - 0.022);
    const b = polar(deg + half, long - 0.022);
    const c = polar(deg - half, 0.3);
    const d = polar(deg + half, 0.3);
    const m = polar(deg, long + 0.028);
    const shape = new THREE.Shape();
    shape.moveTo(c[0], c[1]);
    shape.lineTo(a[0], a[1]);
    shape.quadraticCurveTo(m[0], m[1], b[0], b[1]);
    shape.lineTo(d[0], d[1]);
    return shape;
  });
}

const SEASIDE: StageLook = {
  metal: 0xe6c27a,
  enamel: 0x127a80,
  deck: 0xb98a52,
  ring: 0xfff0c4,
  studs: 20,
  lamps: [0xffd48a, 0xff8a66],
  table: 0xffb060,
  air: 0x9fd4d6,
  side: 0xff9a5a,
  lampZ: 1.26,
  ornament: [{ shapes: shell(), colour: 0xf08a68, out: 0 }],
  screenGain: 0.72,
  picture(ctx, w, h) {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#1f7f94");
    sky.addColorStop(0.5, "#6fbcae");
    sky.addColorStop(0.72, "#f5cf8e");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    drawPier(ctx, w, h);
    drawWaves(ctx, w, h);
    calm(ctx, w, h, "6, 46, 56", 0.4);
  },
};

/** The sea, one wave behind the other. */
function drawWaves(ctx: Ctx, w: number, h: number): void {
  ["#2f9aa0", "#1f858e", "#176f7c", "#0f5a69", "#0b4757"].forEach((colour, i) => {
    ctx.fillStyle = colour;
    const y = h * (0.71 + i * 0.062);
    const wave = 120 + i * 26;
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, y);
    for (let x = -wave * 0.3 * i; x < w; x += wave) {
      ctx.quadraticCurveTo(x + wave * 0.5, y - 26, x + wave * 0.86, y + 4);
      ctx.quadraticCurveTo(x + wave, y + 12, x + wave, y);
    }
    ctx.lineTo(w, h);
    ctx.fill();
  });
}

/** The pier with its wheel, a pavilion, and gulls over it. */
function drawPier(ctx: Ctx, w: number, h: number): void {
  const y = h * 0.66;
  const steel = "#1c5563";
  ctx.fillStyle = steel;
  ctx.strokeStyle = steel;
  for (const side of [-1, 1]) {
    const at = (v: number): number => w / 2 + side * v * h;
    ctx.fillRect(Math.min(at(0.55), at(2.4)), y, h * 1.85, h * 0.026);
    for (let i = 0; i < 12; i++) ctx.fillRect(at(0.66 + i * 0.14), y, 7, h * 0.2);
  }
  const [wx, wy, r] = [w / 2 + h * 0.575, y - h * 0.125, h * 0.082];
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(wx, wy, r, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const [x, yy] = [wx + Math.cos(a) * r, wy + Math.sin(a) * r];
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(wx, wy);
    ctx.lineTo(x, yy);
    ctx.stroke();
    ctx.fillStyle = i % 2 ? "#f08a68" : "#f7e3b4";
    ctx.beginPath();
    ctx.arc(x, yy, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(wx - h * 0.05, y);
  ctx.lineTo(wx, wy);
  ctx.lineTo(wx + h * 0.05, y);
  ctx.stroke();

  const px = w / 2 - h * 0.58;
  ctx.fillStyle = "#f7e3b4";
  ctx.fillRect(px - h * 0.07, y - h * 0.06, h * 0.14, h * 0.06);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? "#f7efdc" : "#e8674a";
    ctx.beginPath();
    ctx.moveTo(px, y - h * 0.15);
    ctx.lineTo(px + (i / 4 - 1) * h * 0.09, y - h * 0.055);
    ctx.lineTo(px + ((i + 1) / 4 - 1) * h * 0.09, y - h * 0.055);
    ctx.fill();
  }
  ctx.strokeStyle = "#f7efdc";
  ctx.lineWidth = 5;
  for (const [gx, gy, s] of [
    [-1.32, 0.2, 1],
    [-0.58, 0.2, 0.7],
    [0.6, 0.26, 0.8],
    [1.36, 0.26, 1],
  ] as const) {
    const x = w / 2 + gx * h;
    const size = 26 * s;
    ctx.beginPath();
    ctx.moveTo(x - size, gy * h);
    ctx.quadraticCurveTo(x - size * 0.4, gy * h - size * 0.7, x, gy * h);
    ctx.quadraticCurveTo(x + size * 0.4, gy * h - size * 0.7, x + size, gy * h);
    ctx.stroke();
  }
}

/** One leaf of the laurel, at an angle round the board. */
function leaf(deg: number, r: number, lean: number, long: number): THREE.Shape {
  const [x, y] = polar(deg, r);
  const a = ((deg + lean) * Math.PI) / 180;
  const [ux, uy] = [Math.sin(a), Math.cos(a)];
  const [nx, ny] = [uy * long * 0.34, -ux * long * 0.34];
  const [mx, my] = [x + ux * long * 0.5, y + uy * long * 0.5];
  const shape = new THREE.Shape();
  shape.moveTo(x, y);
  shape.quadraticCurveTo(mx + nx, my + ny, x + ux * long, y + uy * long);
  shape.quadraticCurveTo(mx - nx, my - ny, x, y);
  return shape;
}

const WORLD: StageLook = {
  metal: 0xf0b83e,
  enamel: 0x0f5a41,
  deck: 0x0d2a22,
  ring: 0xffedbe,
  studs: 32,
  lamps: [0xffe9b0, 0xf0b050],
  table: 0xffc060,
  air: 0x86b89c,
  side: 0x3fd08c,
  lampZ: 1.28,
  ornament: [
    {
      shapes: [-1, 1].flatMap((s) =>
        Array.from({ length: 11 }, (_, i) => {
          const deg = s * (172 - i * 14.5);
          return [leaf(deg, 0.36, -s * 38, 0.105), leaf(deg, 0.345, -s * 72, 0.08)];
        }).flat(),
      ),
      colour: "metal",
      out: 0,
    },
  ],
  screenGain: 0.7,
  picture(ctx, w, h, rng) {
    rays(ctx, w, h, 40, ["#0b3b2e", "#0f4d3a"]);
    const [cx, cy] = [w / 2, h * BOARD_AT];
    // Fans of gold lines, one row over the other.
    ctx.strokeStyle = "rgba(240, 184, 62, 0.62)";
    const size = h * 0.2;
    for (let row = 0; row < 5; row++) {
      for (let col = -8; col <= 8; col++) {
        const x = cx + (col + (row % 2) / 2) * size * 2;
        const y = h * 1.02 - row * size * 0.98;
        for (const r of [1, 0.78, 0.56, 0.34]) {
          ctx.lineWidth = r === 1 ? 4 : 2;
          ctx.beginPath();
          ctx.arc(x, y, size * r, Math.PI, 0);
          ctx.stroke();
        }
      }
    }
    ctx.fillStyle = "rgba(255, 236, 180, 0.85)";
    for (let i = 0; i < 60; i++) {
      const [x, y, s] = [rng.next() * w, rng.next() * h, 2 + rng.next() * 6];
      if (Math.hypot(x - cx, y - cy) > h * 0.5) star(ctx, x, y, s);
    }
    calm(ctx, w, h, "4, 24, 18");
  },
};

/** A spark with four points. */
function star(ctx: Ctx, x: number, y: number, s: number): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? s * 2 : s * 0.7;
    const a = (i * Math.PI) / 4;
    ctx.lineTo(x + Math.sin(a) * r, y - Math.cos(a) * r);
  }
  ctx.fill();
}

export const STAGE_LOOKS: Readonly<Record<Exclude<HallId, "sports-hall">, StageLook>> = {
  "stage-tour": TOUR,
  "stage-thursday": THURSDAY,
  "stage-seaside": SEASIDE,
  "stage-world": WORLD,
};
