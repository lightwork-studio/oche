import type { Trait } from "../core/content/schema";
import { lineIcon, type Shape } from "./hazard-icons";

/** The set traits' icons, drawn as the hazards' are (`hazard-icons.ts`). */
const ICONS: Readonly<Record<Trait, readonly Shape[]>> = {
  // The Treble Club: three darts side by side.
  treble: [
    { path: "M6 3v11M12 6v11M18 3v11" },
    { path: "M6 14v4M12 17v4M18 14v4" },
    { path: "M4 3.5 6 6l2-2.5M10 6.5 12 9l2-2.5M16 3.5 18 6l2-2.5" },
  ],
  // The Double Act: the two wires of the outer ring.
  double: [{ circle: [12, 12, 9] }, { circle: [12, 12, 5.4] }],
  // The Bull Pen: a pair of horns round the bull.
  bull: [
    { circle: [12, 14.5, 3.4], fill: true },
    { path: "M3.5 4c-.8 5.5 2 8.5 5.5 8.7M20.5 4c.8 5.5-2 8.5-5.5 8.7" },
  ],
  // The Cool Heads: a snowflake.
  nerves: [
    { path: "M12 2.5v19M3.8 7.250l16.4 9.5M20.200 7.250 3.8 16.750" },
    { path: "M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5" },
  ],
  // The Kitty: a stack of coins.
  gold: [
    { path: "M4.5 7c0-1.7 3.4-3 7.5-3s7.5 1.3 7.5 3-3.4 3-7.5 3-7.5-1.3-7.5-3z" },
    { path: "M4.5 7v5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V7" },
    { path: "M4.5 12v5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-5" },
  ],
  // The House Band: a pair of quavers.
  band: [
    { path: "M8.5 17.5V5l11-2v12.500M8.5 9l11-2" },
    { circle: [6, 17.5, 2.7], fill: true },
    { circle: [17, 15.5, 2.7], fill: true },
  ],
};

/** The icon of the set trait `id`. */
export function traitIcon(id: Trait): SVGSVGElement {
  const svg = lineIcon(ICONS[id]);
  svg.dataset.icon = id;
  return svg;
}
