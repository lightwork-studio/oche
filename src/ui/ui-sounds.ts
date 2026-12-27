/**
 * The sounds of the buttons: a tick as the pointer moves onto one and a click as it is pressed,
 * for every button and slider under `root`, those added later included.
 *
 * The shop's own buttons (buy, raise, sell, reroll) make no click here: what they did has a sound of its
 * own. Selling asks first, and that press clicks like any other. What the player can't buy, raise or reroll has
 * a button that is switched off, so a press on it is heard here and answered with the shop's dull no,
 * `no-money`. An upgrade at its top level has nothing to say no to.
 */
export type UiSound = "hover" | "press" | "no-money";

/** The controls that sound. */
const CONTROLS = "button, input";
/** The buttons whose effect has its own sound. */
const ANSWERED =
  '[data-testid^="shop-buy"], [data-testid^="shop-raise"], [data-testid^="shop-sell"][data-sure], [data-testid="shop-reroll"]';
/** An upgrade that has no level left to raise. */
const DONE = "[data-top]";

export function createUiSounds(root: HTMLElement, play: (sound: UiSound) => void): () => void {
  let over: Element | null = null;
  const controlAt = (event: Event): HTMLElement | null => {
    const { target } = event;
    return target instanceof Element ? target.closest<HTMLElement>(CONTROLS) : null;
  };
  const enabled = (control: HTMLElement): boolean =>
    !control.matches(':disabled, [data-testid^="shop-raise"][aria-disabled="true"]');

  const onOver = (event: PointerEvent): void => {
    const control = controlAt(event);
    if (control === over) return;
    over = control;
    if (control !== null && enabled(control) && event.pointerType === "mouse") play("hover");
  };
  const onClick = (event: Event): void => {
    const control = controlAt(event);
    if (control instanceof HTMLButtonElement && enabled(control) && !control.matches(ANSWERED)) {
      play("press");
    }
  };
  // A slider clicks when it is let go, at the volume it was left at. A switch does when it flips.
  const onChange = (event: Event): void => {
    if (controlAt(event) instanceof HTMLInputElement) play("press");
  };
  const onDown = (event: PointerEvent): void => {
    const { target } = event;
    if (!(target instanceof Element) || event.button !== 0) return;
    const button = target.closest("button");
    if (button === null || enabled(button) || button.matches(DONE)) return;
    if (button.matches(ANSWERED)) play("no-money");
  };

  // They listen on the way down, since the panels keep their presses to themselves.
  root.addEventListener("pointerover", onOver, { capture: true });
  root.addEventListener("click", onClick, { capture: true });
  root.addEventListener("change", onChange, { capture: true });
  root.addEventListener("pointerdown", onDown, { capture: true });
  return () => {
    root.removeEventListener("pointerover", onOver, { capture: true });
    root.removeEventListener("click", onClick, { capture: true });
    root.removeEventListener("change", onChange, { capture: true });
    root.removeEventListener("pointerdown", onDown, { capture: true });
  };
}
