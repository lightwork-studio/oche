/** What the menus are put together from (`menu-panel.ts`, `daily-panel.ts`). */

/** A full-screen layer over the board with a card in the middle. It takes the mouse. */
export function overlay(testId: string, label: string): { box: HTMLElement; card: HTMLElement } {
  const box = el("div", "hud-screen hud-menu", testId);
  box.hidden = true;
  const card = el("div", "hud-panel hud-card hud-menu-card");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", label);
  box.append(card);
  // A press on a menu is not a throw.
  box.addEventListener("pointerdown", (e) => e.stopPropagation());
  return { box, card };
}

/**
 * A button that takes the mouse, without the press reaching the game. A click with the mouse
 * (`detail` counts its clicks; a press from the keyboard has 0) gives the focus back.
 */
export function button(
  className: string,
  testId: string,
  label: string,
  onClick: () => void,
): HTMLButtonElement {
  const b = el("button", className, testId);
  b.type = "button";
  b.textContent = label;
  b.addEventListener("click", (e) => {
    if (e.detail > 0) b.blur();
    onClick();
  });
  b.addEventListener("pointerdown", (e) => e.stopPropagation());
  return b;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  testId?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className !== "") element.className = className;
  if (testId !== undefined) element.dataset.testid = testId;
  return element;
}

export function text<T extends HTMLElement>(element: T, content: string): T {
  element.textContent = content;
  return element;
}
