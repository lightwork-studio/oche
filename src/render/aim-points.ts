import type { AimedPoints } from "../core/play/aimed-points";
import type { OcheConditions } from "../core/play/conditions";
import { smokeOver } from "../core/play/cover";
import type { PlayState } from "../core/play/play";
import type { TextSize } from "../platform/settings";
import { count } from "../ui/count";

/**
 * The number beside the aim: what a dart on the aimed field would score, when effects change the
 * player's scoring (`core/play/aimed-points.ts`). It is one of the hints, so a run without them never
 * draws it (`throw-scene.ts`).
 *
 * - It sits up and to the right of the aim point, clear of the reticle at rest and of the hand below,
 *   and goes to the other side where the window ends.
 * - A field worth more than its plain score is brass with a triangle up, one worth less is coral with
 *   a triangle down, and one worth its plain score is cream without a triangle. A bust is a word.
 * - It is small and a little see-through, so the board and the aim stay what the eye goes to.
 * - A dark outline, as the reticle has, keeps it readable on any field.
 * - Smoke over the aim point hides it as much as the field, so it never gives away what the smoke
 *   hides.
 *
 * Sizes are in 720ths of the window height, like the reticle's, but the text is never smaller than
 * `LEAST_TEXT_PX`. The colours and the type are the UI kit's, so the colour-blind safe palette reaches
 * them too, and the player's text size makes all of it larger (`GROWN`). It moves only with the aim, so
 * reduced motion changes nothing about it.
 */

export interface AimPointsOverlay {
  resize(width: number, height: number): void;
  /**
   * Shows `points` beside the viewport position `aim` (0 to 1), `shown` strong and in the player's text
   * size, or nothing for null.
   */
  draw(
    points: AimedPoints | null,
    aim: { x: number; y: number },
    shown: number,
    size: TextSize,
  ): void;
  dispose(): void;
}

const SVG = "http://www.w3.org/2000/svg";
const SHADOW = "rgb(10, 8, 6)";
/** How far the number's near corner is from the aim point, across and up. */
const AWAY = { x: 24, y: 13 };
const FONT = 13;
/** The smallest the text gets, in pixels. In a low window the whole number is scaled up to it. */
const LEAST_TEXT_PX = 12;
/** How much larger each text size makes it: as much as the kit's `--kit-text-xs`, which is as large. */
export const GROWN: Readonly<Record<TextSize, number>> = Object.freeze({
  normal: 1,
  large: 15 / FONT,
  largest: 17 / FONT,
});
/** How strong it is: a side note, and fainter still where the field is worth its plain score. */
const STRONG = "0.85";
const FAINT = "0.6";
/** The triangle's width, with the gap to the number. */
const MARK = 9;
/** The widest it gets: a mark with four digits, or "Bust". */
const WIDEST = 42;
/** The least space to the window's edge. */
const EDGE = 6;

/** The size of the number's unit in a window `height` pixels high, in pixels. */
export function aimPointsScale(height: number, size: TextSize = "normal"): number {
  return Math.max(height / 720, LEAST_TEXT_PX / FONT) * GROWN[size];
}

/**
 * How strong the number is, from 0 to 1, where the reticle is `shown` strong: as much of it is left as
 * the smoke leaves of the aimed field.
 */
export function aimPointsShown(
  { aim, timeMs }: Pick<PlayState, "aim" | "timeMs">,
  { smoke }: Pick<OcheConditions, "smoke">,
  shown: number,
): number {
  return shown * (1 - smokeOver(aim, smoke, timeMs));
}

/**
 * Where the number goes for an aim at (`x`, `y`) in a window of `width` by `height`, all in pixels:
 * its corner nearest the aim, on its baseline, and whether it runs to the left from there.
 */
export function placeAimPoints(
  x: number,
  y: number,
  width: number,
  height: number,
  size: TextSize = "normal",
): { x: number; y: number; left: boolean } {
  const u = aimPointsScale(height, size);
  const left = x + (AWAY.x + WIDEST + EDGE) * u > width;
  const above = y - (AWAY.y + FONT + EDGE) * u >= 0;
  const across = left ? x - AWAY.x * u : x + AWAY.x * u;
  const up = above ? y - AWAY.y * u : y + (AWAY.y + 0.7 * FONT) * u;
  const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(n, max));
  return {
    x: left
      ? clamp(across, (WIDEST + EDGE) * u, width - EDGE * u)
      : clamp(across, EDGE * u, width - (WIDEST + EDGE) * u),
    y: clamp(up, (FONT + EDGE) * u, height - EDGE * u),
    left,
  };
}

export function createAimPointsOverlay(root: HTMLElement): AimPointsOverlay {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("aria-hidden", "true");
  // The kit's tokens are the `.hud` class's.
  svg.setAttribute("class", "hud");
  svg.style.cssText = "width:100%;height:100%;display:none";
  const group = document.createElementNS(SVG, "g");
  const mark = document.createElementNS(SVG, "path");
  const text = document.createElementNS(SVG, "text");
  text.dataset.testid = "aim-points";
  text.style.cssText = `font:600 ${FONT}px var(--kit-font-ui)`;
  for (const part of [mark, text]) {
    part.setAttribute("paint-order", "stroke");
    part.setAttribute("stroke", SHADOW);
    part.setAttribute("stroke-width", "2.5");
    part.setAttribute("stroke-linejoin", "round");
    group.appendChild(part);
  }
  svg.appendChild(group);
  root.appendChild(svg);

  let width = 1;
  let height = 1;
  /** What is drawn now, so an unchanged number writes nothing to the page. */
  let drawn: AimedPoints | null = null;
  let atX = Number.NaN;
  let atY = Number.NaN;
  let opacity = Number.NaN;
  let left = false;
  let drawnSize: TextSize | null = null;

  const write = (points: AimedPoints): void => {
    const { bust, plain } = points;
    const change = bust ? 0 : Math.sign(points.points - plain);
    text.textContent = bust ? "Bust" : count(points.points);
    const ink = bust || change < 0 ? "--kit-alarm" : change > 0 ? "--kit-brass-light" : "--kit-ink";
    group.style.fill = `var(${ink})`;
    group.style.opacity = bust || change !== 0 ? STRONG : FAINT;
    group.dataset.change = bust ? "bust" : change > 0 ? "more" : change < 0 ? "less" : "none";
    mark.style.display = change === 0 ? "none" : "";
    mark.setAttribute("d", change > 0 ? "M0 -1.5H6.5L3.25 -7.5Z" : "M0 -7.5H6.5L3.25 -1.5Z");
    // The mark is always the number's left neighbour, on either side of the aim.
    const room = change === 0 ? 0 : MARK;
    text.setAttribute("text-anchor", left ? "end" : "start");
    text.setAttribute("x", String(left ? 0 : room));
    const wide = left && room > 0 ? text.getComputedTextLength() : 0;
    mark.setAttribute("transform", `translate(${left ? -wide - room : 0} 0)`);
  };

  return {
    resize(w, h) {
      width = Math.max(w, 1);
      height = Math.max(h, 1);
      atX = Number.NaN;
    },
    draw(points, aim, shown, size) {
      if (points === null) {
        if (drawn !== null) svg.style.display = "none";
        drawn = null;
        return;
      }
      const appears = drawn === null;
      if (appears) svg.style.display = "";
      if (shown !== opacity) {
        opacity = shown;
        svg.style.opacity = shown.toFixed(2);
      }
      let turned = false;
      if (aim.x !== atX || aim.y !== atY || size !== drawnSize) {
        drawnSize = size;
        atX = aim.x;
        atY = aim.y;
        const at = placeAimPoints(aim.x * width, aim.y * height, width, height, size);
        turned = at.left !== left;
        left = at.left;
        const u = aimPointsScale(height, size);
        group.setAttribute(
          "transform",
          `translate(${at.x.toFixed(2)} ${at.y.toFixed(2)}) scale(${u.toFixed(4)})`,
        );
      }
      if (points !== drawn || turned) write(points);
      drawn = points;
    },
    dispose() {
      svg.remove();
    },
  };
}
