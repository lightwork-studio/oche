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
  // An arched jukebox with a record in its window.
  jukebox: [
    { path: "M5 21V10a7 7 0 0 1 14 0v11z" },
    { circle: [12, 10, 3.2] },
    { circle: [12, 10, 0.7], fill: true },
    { path: "M8.5 16.5h7M8.5 18.7h7" },
  ],
  // A cigarette with its smoke curling up.
  "smoke-bank": [
    { path: "M3 17.5h14v3H3zM13.5 17.5v3" },
    { path: "M19.8 20.5v-3c0-2.4-3.6-2.2-3.6-4.6 0-2 2.6-2.2 2.6-4.4" },
    { path: "M15.6 9.2c0-2.3-3.6-2.3-3.6-4.6 0-.7.3-1.2.7-1.6" },
  ],
  // Three waves, one over the other.
  "heavy-swell": [
    { path: "M2.5 8c2.4 0 2.4-2.6 4.8-2.6S9.6 8 12 8s2.4-2.6 4.7-2.6S19.1 8 21.5 8" },
    { path: "M2.5 13.3c2.4 0 2.4-2.6 4.8-2.6s2.3 2.6 4.7 2.6 2.4-2.6 4.7-2.6 2.4 2.6 4.8 2.6" },
    { path: "M2.5 18.6c2.4 0 2.4-2.6 4.8-2.6s2.3 2.6 4.7 2.6 2.4-2.6 4.7-2.6 2.4 2.6 4.8 2.6" },
  ],
  // A snowflake.
  "iced-rings": [
    { path: "M12 2.5v19M3.8 7.25l16.4 9.5M3.8 16.75l16.4-9.5" },
    { path: "M9.5 4 12 6.5 14.5 4M9.5 20l2.5-2.5 2.5 2.5" },
    { path: "M3.7 10.6l3.4-.9-.9-3.4M20.3 13.4l-3.4.9.9 3.4" },
    { path: "M6.2 17.7l.9-3.4-3.4-.9M17.8 6.3l-.9 3.4 3.4.9" },
  ],
  // A peak with thin breath over it.
  "thin-air": [
    { path: "M2.5 20.5 9.5 9l3.4 5.6 2-3.1 6.6 9z" },
    { path: "M3.5 6.5h8.2a1.9 1.9 0 1 0-1.9-1.9" },
    { path: "M14 8h5.5" },
  ],
  // A lamp throwing its cone down.
  spotlight: [
    { path: "M8.5 3h7l1 4.5h-9z" },
    { path: "M8 9.5 4 19M16 9.5 20 19" },
    { path: "M4 19c0 1.3 3.6 2.3 8 2.3s8-1 8-2.3-3.6-2.3-8-2.3-8 1-8 2.3z" },
  ],
  // A board hanging askew from one nail.
  "one-nail": [
    { circle: [13, 3.6, 1.1], fill: true },
    { path: "M13 3.6 6.2 9.4M13 3.6l5.6 7.2" },
    { circle: [11.4, 14.4, 6.6] },
    { path: "M11.4 14.4 14 8.4M11.4 14.4l5.6 3.4M11.4 14.4l-6.2 2.2" },
  ],
  // A sign swinging out from its bar.
  "pub-sign": [
    { path: "M3 3.5h18" },
    { path: "M9 3.5 7 8.6M17.5 3.5l-2 7.9" },
    { path: "M5 8l12.6 4.4-3 8.6L2 16.6z" },
  ],
  // An arrow going down under a wave.
  "high-tide": [
    { path: "M12 2.5v5" },
    { path: "M2.5 11c2.4 0 2.4-2.4 4.8-2.4S9.6 11 12 11s2.4-2.4 4.7-2.4S19.1 11 21.5 11" },
    { path: "M12 14.5V21M9 18.2l3 2.8 3-2.8" },
    { path: "M3 16h3.5M17.5 16H21" },
  ],
  // A little house with a clock face and its weights.
  "cuckoo-clock": [
    { path: "M3 10 12 3l9 7" },
    { path: "M5.5 8.6V17h13V8.6" },
    { circle: [12, 11.8, 2.9] },
    { path: "M12 10.4v1.4l1 .8M9 17v4M15 17v2.5" },
  ],
  // A microphone on its arm.
  "boom-mic": [
    { path: "M21 2.5 11.5 8" },
    { path: "M7.5 11.5a3.6 3.6 0 0 1 7.2 0v5a3.6 3.6 0 0 1-7.2 0z" },
    { path: "M7.5 13.8h7.2" },
    { path: "M4 11v6M18.2 11v6" },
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
