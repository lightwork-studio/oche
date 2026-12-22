/**
 * The hazards' icons: small line drawings of our own, on a 24 by 24 grid, drawn in the text colour
 * (`currentColor`) so the HUD's stylesheet colours them. Each is a list of SVG shapes.
 */

export type Shape =
  | { readonly path: string }
  | { readonly circle: readonly [cx: number, cy: number, r: number]; readonly fill?: boolean };

const ICONS: Readonly<Record<string, readonly Shape[]>> = {
  // The board with an arrow running round it.
  "spinning-board": [
    { circle: [12, 12, 3.2] },
    { path: "M20 12a8 8 0 1 1-2.35-5.65" },
    { path: "M18.2 2.8v3.9h-3.9" },
  ],
  // A small bull with the rings closing in on it.
  "shrinking-bull": [
    { circle: [12, 12, 2.2], fill: true },
    { path: "M12 2.5v4.2M12 17.3v4.2M2.5 12h4.2M17.3 12h4.2" },
    { path: "M10.2 4.9 12 6.7l1.8-1.8M10.2 19.1l1.8-1.8 1.8 1.8" },
    { path: "M4.9 10.2 6.7 12l-1.8 1.8M19.1 10.2 17.3 12l1.8 1.8" },
  ],
  // A bulb with a break through it.
  "power-cut": [
    { path: "M9 18h6M10 21h4" },
    { path: "M8.4 14.6A6 6 0 1 1 15.6 14.6c-.7.6-1 1.4-1 2.2V18H9.4v-1.2c0-.8-.3-1.6-1-2.2" },
    { path: "M12.8 6.5 10.6 10h3l-2.3 3.6" },
  ],
  // A drip over a spreading puddle.
  "sticky-floor": [
    { path: "M12 3.2c2.3 3 3.6 5 3.6 6.8a3.6 3.6 0 0 1-7.2 0c0-1.8 1.3-3.8 3.6-6.8z" },
    { path: "M3.5 19.5c1.6-1.3 4.6-2 8.5-2s6.9.7 8.5 2c-1.6 1-4.6 1.5-8.5 1.5s-6.9-.5-8.5-1.5z" },
  ],
  // Two arrows that cross and swap sides.
  "shuffled-numbers": [
    { path: "M3 7h3.5l11 10H21" },
    { path: "M3 17h3.5l11-10H21" },
    { path: "M18.5 4.5 21 7l-2.5 2.5M18.5 14.5 21 17l-2.5 2.5" },
  ],
  // An hourglass running low.
  "last-call": [
    { path: "M6.5 3h11M6.5 21h11" },
    { path: "M8 3c0 4.5 7.8 5.6 7.8 9S8 16.5 8 21M16 3c0 4.5-7.8 5.6-7.8 9S16 16.5 16 21" },
    { path: "M9.8 19.6h4.4L12 17.4z" },
  ],
};

/** For a hazard without its own icon: a warning sign. */
const FALLBACK: readonly Shape[] = [
  { path: "M12 3.5 21.5 20h-19z" },
  { path: "M12 9.5v5" },
  { circle: [12, 17.2, 0.9], fill: true },
];

const SVG = "http://www.w3.org/2000/svg";

/** Whether `id` has an icon of its own. */
export function hasHazardIcon(id: string): boolean {
  return Object.hasOwn(ICONS, id);
}

/** The icon of the hazard `id` as an SVG element, or the warning sign for one without its own. */
export function hazardIcon(id: string): SVGSVGElement {
  const svg = lineIcon(ICONS[id] ?? FALLBACK);
  svg.dataset.icon = hasHazardIcon(id) ? id : "fallback";
  return svg;
}

/** `shapes` as a line drawing on the 24 by 24 grid, in the text's colour. */
export function lineIcon(shapes: readonly Shape[]): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  for (const shape of shapes) {
    if ("path" in shape) {
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", shape.path);
      svg.append(path);
    } else {
      const [cx, cy, r] = shape.circle;
      const circle = document.createElementNS(SVG, "circle");
      circle.setAttribute("cx", String(cx));
      circle.setAttribute("cy", String(cy));
      circle.setAttribute("r", String(r));
      if (shape.fill === true) circle.setAttribute("fill", "currentColor");
      svg.append(circle);
    }
  }
  return svg;
}
