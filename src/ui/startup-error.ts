import { GAME_NAME } from "./game-name";

/** What the player can do when the page has no WebGL 2: in a browser, or in the desktop game. */
export function webGlAdvice(desktop: boolean): string {
  const needs = `${GAME_NAME} needs WebGL 2.`;
  return desktop
    ? `${needs} Update your graphics card's driver, then start the game again.`
    : `${needs} Switch on hardware acceleration in your browser, or try another one.`;
}

/** Whether the browser can draw the game at all. */
export function hasWebGl2(doc: Pick<Document, "createElement"> = document): boolean {
  return doc.createElement("canvas").getContext("webgl2") !== null;
}

/**
 * Replaces the page with a short note that the game couldn't start, and why. Used when the
 * renderer can't be created or the first scene fails to load. `advice` says what the player can do, if
 * the game knows, and goes before the error.
 */
export function showStartupError(
  root: HTMLElement,
  message: string,
  advice: string | null = null,
  doc: Pick<Document, "createElement"> = document,
): void {
  const box = doc.createElement("div");
  box.setAttribute("role", "alert");
  box.dataset.testid = "startup-error";
  box.style.cssText =
    "margin:20vh auto 0;padding:0 1.5rem;max-width:34rem;color:#f4ead6;font:1.125rem/1.5 'Segoe UI',system-ui,sans-serif;white-space:pre-wrap";
  const title = doc.createElement("div");
  title.style.cssText = "margin-bottom:1rem;color:#e8ae47;font-size:1.75rem;line-height:1.2";
  title.textContent = `${GAME_NAME} couldn't start.`;
  box.append(title);
  if (advice !== null) {
    const line = doc.createElement("div");
    line.textContent = advice;
    box.append(line);
  }
  const reason = doc.createElement("div");
  // Next to advice, the error is only for whoever the player asks for help.
  if (advice !== null) {
    reason.style.cssText = "margin-top:1rem;color:rgba(244,234,214,0.64);font-size:0.875rem";
  }
  reason.textContent = message;
  box.append(reason);
  root.replaceChildren(box);
}
