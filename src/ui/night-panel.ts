import "./night.css";
import type { HudNight } from "./night-model";

/**
 * The night and the hints of a new run, over the styles on the screen before it (`style-panel.ts`): a
 * button for each night, the picked one lit, a switch for the hints, and what they do. A pick
 * applies at once and starts nothing.
 *
 * The controls stay the same elements while the picks change, so what has the focus keeps it.
 */
export interface NightPanel {
  readonly element: HTMLElement;
  draw(night: HudNight): void;
}

export interface NightPanelOptions {
  readonly onTier: (tier: string) => void;
  readonly onHints: (on: boolean) => void;
}

export function createNightPanel(options: NightPanelOptions): NightPanel {
  const element = make("div", "hud-night", "night");
  const row = make("div", "hud-night-row");
  const nights = make("div", "hud-night-tiers");
  nights.setAttribute("role", "group");
  nights.setAttribute("aria-label", "Night");
  const hints = make("label", "hud-setting hud-toggle hud-night-hints");
  const hintsName = make("span", "hud-setting-name", "hints-label");
  const hintsNote = make("span", "hud-night-note", "hints-note");
  const hintsSwitch = make("input", "hud-switch", "hints");
  hintsSwitch.type = "checkbox";
  let byMouse = false;
  hints.addEventListener("pointerdown", () => {
    byMouse = true;
  });
  hintsSwitch.addEventListener("keydown", () => {
    byMouse = false;
  });
  hintsSwitch.addEventListener("change", () => {
    // As for the nights: after a click with the mouse, Enter starts the run.
    if (byMouse) hintsSwitch.blur();
    options.onHints(hintsSwitch.checked);
  });
  hints.append(hintsName, hintsNote, hintsSwitch);
  row.append(nights, hints);
  const about = make("div", "hud-night-about", "night-about");
  const does = make("div", "hud-night-does", "night-does");
  const lines = make("span", "", "night-lines");
  const factor = make("span", "hud-night-factor", "night-factor");
  does.append(lines, factor);
  element.append(row, about, does);

  let buttons: readonly { readonly id: string; readonly button: HTMLButtonElement }[] = [];
  return {
    element,
    draw(night) {
      if (buttons.length === 0) {
        buttons = night.tiers.map(({ id }) => {
          const button = make("button", "hud-night-tier", `night-${id}`);
          button.type = "button";
          button.addEventListener("click", (e) => {
            // After a click with the mouse, Enter starts the run rather than pick the night again.
            if (e.detail > 0) button.blur();
            options.onTier(id);
          });
          return { id, button };
        });
        nights.append(...buttons.map((b) => b.button));
      }
      for (const { id, button } of buttons) {
        const tier = night.tiers.find((t) => t.id === id);
        button.textContent = tier?.name ?? "";
        button.setAttribute("aria-pressed", String(tier?.picked === true));
      }
      about.textContent = night.about;
      lines.textContent = night.lines.join("  ·  ");
      factor.textContent = night.factor;
      hintsName.textContent = night.hints.label;
      hintsNote.textContent = night.hints.note;
      hintsSwitch.checked = night.hints.on;
    },
  };
}

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  testId?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className !== "") element.className = className;
  if (testId !== undefined) element.dataset.testid = testId;
  return element;
}
