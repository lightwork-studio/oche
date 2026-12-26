import { lineIcon, type Shape } from "./hazard-icons";

/** The rule twists' icons, by content ID, drawn as the hazards' are (`hazard-icons.ts`). */
const ICONS: Readonly<Record<string, readonly Shape[]>> = {
  // A pint with a head on it.
  "happy-hour": [
    { path: "M6 9v10.5c0 .8.7 1.5 1.5 1.5h7c.8 0 1.5-.7 1.5-1.5V9" },
    { path: "M16 11h2.2a1.8 1.8 0 0 1 1.8 1.8v2.4a1.8 1.8 0 0 1-1.8 1.8H16" },
    { path: "M5.5 9a2.6 2.6 0 0 1 2-4.3 4 4 0 0 1 7 0 2.6 2.6 0 0 1 2 4.3z" },
  ],
  // Two arrows closing in on each other.
  "short-leg": [
    { path: "M4 5v14M20 5v14" },
    { path: "M6 12h4M8.2 9.8 10.4 12l-2.2 2.2" },
    { path: "M18 12h-4M15.8 9.8 13.6 12l2.2 2.2" },
  ],
  // A moon and a star.
  "long-night": [
    { path: "M19 14.5A8 8 0 1 1 10.5 4a6.4 6.4 0 0 0 8.5 10.5z" },
    { path: "M17.5 3.5v5M15 6h5" },
  ],
  // A stack of coins.
  "bounty-segment": [
    { path: "M5.5 7.5c0-1.7 2.9-3 6.5-3s6.5 1.3 6.5 3-2.9 3-6.5 3-6.5-1.3-6.5-3z" },
    { path: "M5.5 7.5v9c0 1.7 2.9 3 6.5 3s6.5-1.3 6.5-3v-9" },
    { path: "M5.5 12c0 1.7 2.9 3 6.5 3s6.5-1.3 6.5-3" },
  ],
  // The landlord's bell.
  "closing-time": [
    { path: "M5 17.5c1.6-1.7 1.9-3.5 1.9-6.5a5.1 5.1 0 0 1 10.2 0c0 3 .3 4.8 1.9 6.5z" },
    { path: "M12 5.9V3.2M10.2 20.2a2 2 0 0 0 3.6 0" },
  ],
  // A rival's arrow already past the line.
  "head-start": [
    { path: "M5 3.5v17" },
    { path: "M9 8h11M16.5 4.5 20 8l-3.5 3.5" },
    { path: "M2.5 17H12M9.5 14.5 12 17l-2.5 2.5" },
  ],
  // An arrow that comes back round to the same foot of the oche.
  "stay-on": [
    { path: "M4 20.5h16" },
    { path: "M8 16.5V10a4.5 4.5 0 0 1 9 0v3.5" },
    { path: "M14 11.5l3 3 3-3" },
  ],
  // An empty stool.
  "quiet-night": [
    { path: "M6 6.5c0-1.2 2.7-2 6-2s6 .8 6 2-2.7 2-6 2-6-.8-6-2z" },
    { path: "M7.8 8.3 5.5 20.5M16.2 8.3l2.3 12.2M12 8.5v12M6.7 14.5h10.6" },
  ],
  // An open door with the way out.
  "any-way-home": [
    { path: "M13 20.5H5.5v-17H13" },
    { path: "M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5" },
    { circle: [8.6, 12, 0.7], fill: true },
  ],
  // A shouting mouth, and the noise.
  "rowdy-house": [
    { path: "M4 9.5h3.5L13 5v14l-5.5-4.5H4z" },
    { path: "M16 9.2a4 4 0 0 1 0 5.6M18.5 6.5a8 8 0 0 1 0 11" },
  ],
  // A door with its knocker.
  "knock-first": [
    { path: "M6 20.5v-17h12v17M3.5 20.5h17" },
    { circle: [12, 11, 2.6] },
    { path: "M12 6.8v1.6" },
  ],
  // A potato with the heat coming off it.
  "hot-potato": [
    { path: "M5 15.5c0-3 2.6-4.6 5.4-4.6 3.4 0 8.6.6 8.6 4.9 0 3.1-3 4.7-7 4.7s-7-1.6-7-5z" },
    {
      path: "M8 8c-1.4-1.6 1.2-2.6 0-4.5M12.2 7.6c-1.4-1.6 1.2-2.6 0-4.5M16.4 8c-1.4-1.6 1.2-2.6 0-4.5",
    },
  ],
  // An eye wide open.
  "eye-opener": [
    { path: "M2.5 13C5 9 8.2 7 12 7s7 2 9.5 6c-2.5 4-5.7 6-9.5 6s-7-2-9.5-6z" },
    { circle: [12, 13, 2.8] },
    { path: "M12 4.2V2.8M6.4 5.6l-.8-1.2M17.6 5.6l.8-1.2" },
  ],
  // An arrow going back to the one behind.
  "after-you": [
    { circle: [17.5, 6, 2.5] },
    { circle: [6.5, 6, 2.5], fill: true },
    { path: "M17.5 12.5c0 4-2.5 6-5.5 6-2.6 0-4.6-1.4-5.4-3.8" },
    { path: "M3.6 17.2l3-2.8 3 2.6" },
  ],
  // An elbow in somebody's side.
  "elbow-room": [
    { path: "M4 4v8.5l8.5 4.5" },
    { path: "M12.5 17 17 8.5" },
    { path: "M18.5 14.5l2.5 1M18 18l2 2M14.5 19.8l.4 2" },
  ],
  // Two arrows trading up for down.
  "topsy-turvy": [
    { path: "M8 20V4.5M4.5 8 8 4.5 11.5 8" },
    { path: "M16 4v15.5M12.5 16l3.5 3.5 3.5-3.5" },
  ],
  // The bull with sights on it.
  "dead-centre": [
    { circle: [12, 12, 8] },
    { circle: [12, 12, 2], fill: true },
    { path: "M12 2v4.5M12 17.5V22M2 12h4.5M17.5 12H22" },
  ],
};

/** For a twist without its own icon: a turned-over card. */
const FALLBACK: readonly Shape[] = [
  { path: "M7 3.5h10v17H7z" },
  { path: "M9.8 9.2a2.2 2.2 0 1 1 3.1 2c-.6.3-.9.7-.9 1.3v.6" },
  { circle: [12, 16, 0.9], fill: true },
];

/** Whether the twist `id` has an icon of its own. */
export function hasTwistIcon(id: string): boolean {
  return Object.hasOwn(ICONS, id);
}

/** The icon of the twist `id`, or the turned-over card for one without its own. */
export function twistIcon(id: string): SVGSVGElement {
  const svg = lineIcon(ICONS[id] ?? FALLBACK);
  svg.dataset.icon = hasTwistIcon(id) ? id : "fallback";
  return svg;
}
