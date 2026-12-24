import "./lesson.css";
import type { ControlsView } from "../platform/controls";
import { doingOf, hintOf } from "./controls-model";
import type { FocusLayer } from "./focus";
import type { HudScreen } from "./hud-model";
import { type HudLesson, type HudTip, withControls } from "./lesson-model";

/**
 * The lesson on the HUD, and the hints of the first runs (`lesson.css`):
 *
 * - **The strip** under the board, in the place of the line about the controls: how far the lesson is, a
 *   sentence or two on what to do, with the player's own controls in it, and a button that skips the rest.
 *   The button is the mouse's. It never has the focus, so a key that throws or steadies the breath can't
 *   press it, and the pause menu has the same for everyone.
 * - **The last card**, with a new run and the title to go on to.
 * - **A hint** in the right column, where the notes of what was just earned stand, never over the board.
 */
export interface LessonPanel {
  /** The hint, for the right column. */
  readonly tip: HTMLElement;
  update(lesson: HudLesson | null, tip: HudTip | null, screen: HudScreen | null): void;
  /** Writes the controls the player used last into the strip. */
  controls(view: ControlsView): void;
  /** The last card, for the focus. */
  readonly layer: FocusLayer;
}

export interface LessonPanelOptions {
  readonly onSkip: () => void;
  readonly onNewRun: () => void;
  readonly onBack: () => void;
}

export function createLessonPanel(parent: HTMLElement, options: LessonPanelOptions): LessonPanel {
  const strip = el("div", "hud-panel hud-lesson", "lesson");
  const words = el("div", "hud-lesson-words");
  const label = el("div", "hud-lesson-label", "lesson-label");
  const says = el("div", "hud-lesson-text", "lesson-text");
  says.setAttribute("role", "status");
  words.append(label, says);
  const skip = createSkip("lesson-skip", options.onSkip);
  strip.append(words, skip);
  strip.hidden = true;

  const end = el("div", "hud-screen hud-menu", "lesson-end");
  end.hidden = true;
  const card = el("div", "hud-panel hud-card hud-menu-card");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "The lesson is over");
  const endTitle = el("div", "hud-result-title", "lesson-end-title");
  const endLine = el("div", "hud-result-line", "lesson-end-line");
  const buttons = el("div", "hud-screen-buttons");
  const newRun = button("hud-action hud-menu-choice", "lesson-new-run", "New run", () => {
    newRun.blur();
    options.onNewRun();
  });
  const back = button(
    "hud-action hud-action-quiet hud-menu-choice",
    "lesson-menu",
    "Main menu",
    () => {
      back.blur();
      options.onBack();
    },
  );
  buttons.append(newRun, back);
  card.append(endTitle, endLine, buttons);
  end.append(card);
  end.addEventListener("pointerdown", (e) => e.stopPropagation());
  parent.append(strip, end);

  const tip = el("div", "hud-earned hud-tips", "tip");
  tip.setAttribute("role", "status");

  let shown: HudLesson | null = null;
  let tipShown: string | null = null;
  let last = "";

  return {
    tip,
    update(lesson, about, screen) {
      shown = lesson;
      strip.hidden = lesson === null;
      end.hidden = screen?.kind !== "lesson-end";
      if (screen?.kind === "lesson-end") {
        endTitle.textContent = screen.title;
        endLine.textContent = screen.line;
      }
      if ((about?.id ?? null) === tipShown) return;
      tipShown = about?.id ?? null;
      tip.replaceChildren(...(about === null ? [] : [noteOf(about)]));
    },
    controls(view) {
      if (shown === null) {
        last = "";
        return;
      }
      const text = withControls(shown.text, doingOf(view));
      // How a flick went matters more for a moment than how far the lesson is.
      const flick = view.said === null ? null : hintOf(view);
      const key = JSON.stringify([text, shown.tone, shown.label, flick]);
      if (key === last) return;
      last = key;
      strip.dataset.tone = shown.tone;
      label.textContent = flick?.text ?? shown.label;
      label.dataset.about = flick?.about ?? "";
      if (says.textContent !== text) says.textContent = text;
    },
    layer: { element: end, shown: () => !end.hidden, first: () => newRun },
  };
}

/** The button that skips the rest of the lesson. */
export function createSkip(testId: string, onSkip: () => void): HTMLButtonElement {
  const skip = button("hud-action hud-action-quiet hud-lesson-skip", testId, "Skip lesson", () => {
    skip.blur();
    onSkip();
  });
  skip.tabIndex = -1;
  // A press would give it the focus, and with it the keys.
  skip.addEventListener("mousedown", (e) => e.preventDefault());
  return skip;
}

function noteOf(about: HudTip): HTMLElement {
  const note = el("div", "hud-panel hud-earned-note hud-tip", `tip-${about.id}`);
  const words = el("div", "hud-goal-words");
  words.append(
    text(el("div", "hud-earned-tag"), "First time"),
    text(el("div", "hud-goal-name"), about.name),
    text(el("div", "hud-tip-text"), about.text),
  );
  note.append(words);
  return note;
}

/** A button that takes the mouse, without the press reaching the game. */
function button(
  className: string,
  testId: string,
  label: string,
  onClick: () => void,
): HTMLButtonElement {
  const b = text(el("button", className, testId), label);
  b.type = "button";
  b.addEventListener("click", () => onClick());
  b.addEventListener("pointerdown", (e) => e.stopPropagation());
  return b;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  testId?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className !== "") element.className = className;
  if (testId !== undefined) element.dataset.testid = testId;
  return element;
}

function text<T extends HTMLElement>(element: T, content: string): T {
  element.textContent = content;
  return element;
}
