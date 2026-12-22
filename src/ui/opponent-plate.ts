import { characterOf } from "../core/content/cast";
import type { BanterView } from "../render/banter";
import type { HudOpponent } from "./hud-model";
import { portrait } from "./portrait";

/**
 * The opponent beside the leg: a plate at the bottom left with their portrait, name and role, and
 * over it a strip of card with what they just said. Both sit in the free corner under the economy,
 * clear of the board, the scores and the timer. The look is in `cast.css`.
 */
export interface OpponentPlate {
  readonly element: HTMLElement;
  /** Shows `opponent`, or hides the plate and the line with it. */
  update(opponent: HudOpponent | null): void;
  /** Shows the line as it is at this moment, or hides it. */
  say(view: BanterView | null): void;
}

export function createOpponentPlate(): OpponentPlate {
  const element = div("hud-rival", "rival");
  const line = div("hud-cardstock hud-banter", "banter");
  line.hidden = true;
  const plate = div("hud-panel hud-rival-plate");
  const face = createPortraitFrame("rival-portrait");
  const who = div("hud-rival-who");
  const name = div("hud-rival-name", "rival-name");
  const role = div("hud-rival-role", "rival-role");
  who.append(name, role);
  plate.append(face.element, who);
  element.append(line, plate);
  let last = "";
  return {
    element,
    update(opponent) {
      element.hidden = opponent === null;
      if (opponent === null) return;
      face.show(opponent.id);
      name.textContent = opponent.name;
      role.textContent = opponent.role;
    },
    say(view) {
      // Only what changed is written, so a line that holds still costs nothing per frame.
      const key =
        view === null ? "" : `${view.id}|${view.enter.toFixed(3)}|${view.leave.toFixed(3)}`;
      if (key === last) return;
      last = key;
      line.hidden = view === null;
      if (view === null) return;
      line.dataset.event = view.event;
      if (line.textContent !== view.text) line.textContent = view.text;
      line.style.setProperty("--enter", view.enter.toFixed(3));
      line.style.setProperty("--leave", view.leave.toFixed(3));
    },
  };
}

/** A framed portrait that can change its sitter. It is only drawn again for somebody else. */
export function createPortraitFrame(testId: string): {
  readonly element: HTMLElement;
  show(id: string | null): void;
} {
  const element = div("hud-portrait", testId);
  let shown: string | null = null;
  return {
    element,
    show(id) {
      element.hidden = id === null;
      if (id === null || id === shown) return;
      shown = id;
      element.replaceChildren(portrait(id, characterOf(id).look));
    },
  };
}

function div(className: string, testId?: string): HTMLElement {
  const element = document.createElement("div");
  element.className = className;
  if (testId !== undefined) element.dataset.testid = testId;
  return element;
}
