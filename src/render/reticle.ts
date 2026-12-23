/**
 * The aim reticle, drawn as an SVG layer over the scene so its lines stay crisp at any distance.
 *
 * - A broken ring with a centre dot marks where the dart would go: the swaying reticle. The ring
 *   draws in as the breath settles and warms from bone to amber.
 * - An arc outside the ring shows the breath left in this visit.
 * - While the player holds a dart to flick it, the ring closes and an arrow over it says which way.
 * - A faint cross marks the aim point itself, where the mouse is, so the player can see the sway
 *   they are fighting.
 *
 * Sizes scale with the window height, so the reticle looks the same at any resolution.
 */

export interface ReticleView {
  /** Viewport position of the reticle, 0 to 1. */
  readonly reticle: { readonly x: number; readonly y: number };
  /** Viewport position of the aim point, 0 to 1. */
  readonly aim: { readonly x: number; readonly y: number };
  /** How settled the breath is, 0 to 1. */
  readonly steadiness: number;
  /** Share of the visit's breath left, 0 to 1. */
  readonly breathLeft: number;
  /** Whether the player holds the dart to push it: a flick is on its way. */
  readonly gripped: boolean;
  /** Dimmer while a dart is in the air or the visit is over. */
  readonly active: boolean;
  /** How much of it shows, 0 to 1: it fades while the darts come out for another visit of theirs. */
  readonly shown: number;
  /** Hidden while it isn't the player's visit. */
  readonly visible: boolean;
}

export interface ReticleOverlay {
  resize(width: number, height: number): void;
  draw(view: ReticleView): void;
  dispose(): void;
}

const SVG = "http://www.w3.org/2000/svg";
const BONE = [241, 230, 210] as const;
const AMBER = [240, 170, 70] as const;
const SHADOW = "rgb(10, 8, 6)";
/** The gap between the ring's four arcs, in radians at each end of an arc. */
const GAP = 0.32;

export function createReticleOverlay(root: HTMLElement): ReticleOverlay {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.dataset.testid = "reticle";
  svg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  const node = <K extends keyof SVGElementTagNameMap>(
    name: K,
    attributes: Record<string, string>,
  ): SVGElementTagNameMap[K] => {
    const element = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    svg.appendChild(element);
    return element;
  };
  const round = { fill: "none", "stroke-linecap": "round" };
  const aimCross = node("path", { ...round, stroke: "rgb(241, 230, 210)" });
  const breathTrack = node("circle", { fill: "none", stroke: SHADOW });
  const breathArc = node("path", { ...round, stroke: `rgb(${AMBER.join(", ")})` });
  const ringHalo = node("path", { ...round, stroke: SHADOW });
  const ring = node("path", round);
  const dotHalo = node("circle", { fill: SHADOW });
  const dot = node("circle", {});
  const arrowHalo = node("path", { ...round, stroke: SHADOW, "stroke-linejoin": "round" });
  const arrow = node("path", { ...round, "stroke-linejoin": "round" });
  root.appendChild(svg);
  let size = { width: 1, height: 1 };

  return {
    resize(width, height) {
      size = { width: Math.max(width, 1), height: Math.max(height, 1) };
      svg.setAttribute("viewBox", `0 0 ${size.width} ${size.height}`);
    },
    draw(view) {
      svg.style.display = view.visible ? "" : "none";
      if (!view.visible) return;
      svg.style.opacity = f(clamp01(view.shown));
      // One unit is a 720th of the window height.
      const u = size.height / 720;
      const alpha = view.active ? 1 : 0.4;
      const s = clamp01(view.steadiness);
      const tint = BONE.map((b, i) => Math.round(b + ((AMBER[i] ?? b) - b) * s)).join(", ");

      const ax = view.aim.x * size.width;
      const ay = view.aim.y * size.height;
      const arm = 6 * u;
      aimCross.setAttribute(
        "d",
        `M${f(ax - arm)} ${f(ay)}H${f(ax + arm)}M${f(ax)} ${f(ay - arm)}V${f(ay + arm)}`,
      );
      set(aimCross, { "stroke-width": f(1.6 * u), "stroke-opacity": f(0.6 * alpha) });

      const x = view.reticle.x * size.width;
      const y = view.reticle.y * size.height;
      // The ring draws in as the breath settles, but never inside the outer bull's size on screen,
      // so it stays readable over the bull.
      const radius = (16 - 3 * s) * u;
      const gap = view.gripped ? 0 : GAP;
      const arcs = [0, 1, 2, 3]
        .map((q) => arcPath(x, y, radius, (q * Math.PI) / 2 + gap, ((q + 1) * Math.PI) / 2 - gap))
        .join("");
      ringHalo.setAttribute("d", arcs);
      set(ringHalo, { "stroke-width": f(5 * u), "stroke-opacity": f(0.75 * alpha) });
      ring.setAttribute("d", arcs);
      set(ring, { stroke: `rgb(${tint})`, "stroke-width": f(2.4 * u), "stroke-opacity": f(alpha) });
      set(dotHalo, { cx: f(x), cy: f(y), r: f(3.4 * u), "fill-opacity": f(0.75 * alpha) });
      set(dot, {
        cx: f(x),
        cy: f(y),
        r: f(2 * u),
        fill: `rgb(${tint})`,
        "fill-opacity": f(alpha),
      });

      // The breath left: an arc clockwise from the top, over a dark track that keeps it readable
      // on any bed.
      const breathRadius = radius + 6 * u;
      set(breathTrack, {
        cx: f(x),
        cy: f(y),
        r: f(breathRadius),
        "stroke-width": f(4.5 * u),
        "stroke-opacity": f(0.5 * alpha),
      });
      const tip = y - breathRadius - 14 * u;
      const chevron = `M${f(x - 7 * u)} ${f(tip + 7 * u)}L${f(x)} ${f(tip)}L${f(x + 7 * u)} ${f(tip + 7 * u)}`;
      for (const [part, width] of [
        [arrowHalo, 6],
        [arrow, 3],
      ] as const) {
        part.setAttribute("d", view.gripped ? chevron : "");
        set(part, { "stroke-width": f(width * u), "stroke-opacity": f(alpha) });
      }
      arrow.setAttribute("stroke", `rgb(${tint})`);
      const left = clamp01(view.breathLeft);
      const top = -Math.PI / 2;
      // A full circle can't be one SVG arc, so a full breath stops just short of closing.
      const end = top + Math.min(left, 0.9999) * Math.PI * 2;
      breathArc.setAttribute("d", left > 0 ? arcPath(x, y, breathRadius, top, end) : "");
      set(breathArc, {
        "stroke-width": f(2.5 * u),
        "stroke-opacity": f((0.55 + 0.45 * s) * alpha),
      });
    },
    dispose() {
      svg.remove();
    },
  };
}

/** An SVG path for the clockwise arc from angle `a` to `b` (radians, 0 at +x, y down). */
function arcPath(x: number, y: number, r: number, a: number, b: number): string {
  const large = b - a > Math.PI ? 1 : 0;
  return (
    `M${f(x + r * Math.cos(a))} ${f(y + r * Math.sin(a))}` +
    `A${f(r)} ${f(r)} 0 ${large} 1 ${f(x + r * Math.cos(b))} ${f(y + r * Math.sin(b))}`
  );
}

function set(element: Element, attributes: Record<string, string>): void {
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
}

/** A number for an SVG attribute, rounded to a hundredth of a pixel. */
function f(n: number): string {
  return (Math.round(n * 100) / 100).toString();
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}
