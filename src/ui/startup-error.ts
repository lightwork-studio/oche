import { GAME_NAME } from "./game-name";

/**
 * Replaces the page with a short note that the game couldn't start, and why. Used when the
 * renderer can't be created or the first scene fails to load.
 */
export function showStartupError(
  root: HTMLElement,
  message: string,
  doc: Pick<Document, "createElement"> = document,
): void {
  const box = doc.createElement("div");
  box.setAttribute("role", "alert");
  box.dataset.testid = "startup-error";
  box.style.cssText =
    "margin:2rem;max-width:40rem;color:#f1e6d2;font:16px/1.5 system-ui,sans-serif;white-space:pre-wrap";
  box.textContent = `${GAME_NAME} couldn't start.\n\n${message}`;
  root.replaceChildren(box);
}
