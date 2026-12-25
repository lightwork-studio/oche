/** What the portraits' parts are drawn with (`portrait.ts`, `portrait-regulars.ts`). */

/** One path of a portrait. */
export interface PortraitShape {
  /** SVG path data. */
  readonly d: string;
  /** The fill, or null for a line. */
  readonly fill: string | null;
  /** The line round it, or null for none. */
  readonly stroke: string | null;
  readonly width: number;
  /** Which layer it belongs to. The silhouette is everything but the `backdrop`. */
  readonly layer: Layer;
}

export type Layer = "backdrop" | "body" | "face";

/** The outlines' ink: the dark print of the kit's card stock. */
export const INK = "#2b1d12";
export const WHITE = "#fbf6ea";
export const LIPS = "#8e3b33";
export const STEEL = "#c3ccd0";
export const BRASS = "#e8ae47";
export const WOOD = "#d9ae6c";
/** The outline's weight, and the thinner one of small parts. */
export const LINE = 2.6;
export const FINE = 2;

export type Part = Omit<PortraitShape, "layer">;

/** A filled shape with an ink outline. */
export const inked = (d: string, fill: string, width = LINE): Part => ({
  d,
  fill,
  stroke: INK,
  width,
});
/** A filled shape without an outline. */
export const flat = (d: string, fill: string): Part => ({ d, fill, stroke: null, width: 0 });
/** A line. */
export const line = (d: string, stroke = INK, width = LINE): Part => ({
  d,
  fill: null,
  stroke,
  width,
});

/** An ellipse as a path. */
export function oval(cx: number, cy: number, rx: number, ry = rx): string {
  return `M${n(cx - rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 0 ${n(cx + rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 0 ${n(cx - rx)} ${n(cy)}Z`;
}

/** `d` and its mirror image across the portrait's middle, given as a function of x. */
export function both(d: (x: (v: number) => number) => string): string {
  return `${d((v) => 60 - v)}${d((v) => 60 + v)}`;
}

export function n(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** A head: its outline, the shadow down its right side, and where the features sit on it. */
export interface Face {
  readonly outline: string;
  readonly shadow: string;
  /** From the middle to the side of the head, where the ears are. */
  readonly half: number;
  /** From the middle to each eye. */
  readonly eye: number;
  readonly chin: number;
}
