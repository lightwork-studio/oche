import "./progress.css";
import { RESET_GUARD_MS } from "./progress-model";
/**
 * The settings' way to start over: a button, then a question in its place, since there is no way back.
 * The focus starts on keeping the progress, and Escape keeps it too. Once it is done, or can't be, a
 * line says so.
 *
 * The question comes up under the pointer that asked for it. So "Keep it" comes first, on the left,
 * and for `RESET_GUARD_MS` neither answer does anything: the second click of a double click isn't one.
 */
export interface ResetProgress {
  readonly element: HTMLElement;
  /** The buttons on show, for the panel's Tab cycle. */
  stops(): readonly HTMLElement[];
  /** Goes back from the question to the button, and says whether the question was up. */
  back(): boolean;
  /** Goes back to how it starts, as the settings open or close. */
  close(): void;
}

export function createResetProgress(
  onReset: () => boolean,
  now: () => number = () => performance.now(),
): ResetProgress {
  const element = document.createElement("div");
  element.className = "hud-reset";
  element.dataset.testid = "reset-progress";
  const open = button("hud-action hud-action-quiet", "reset-open", "Reset progress", () => {
    ask(true);
    askedAt = now();
    keep.focus();
  });
  let askedAt = 0;
  const ready = (): boolean => now() - askedAt >= RESET_GUARD_MS;
  const question = document.createElement("div");
  question.setAttribute("role", "group");
  question.setAttribute("aria-label", "Reset progress?");
  question.dataset.testid = "reset-question";
  const text = document.createElement("div");
  text.className = "hud-reset-ask";
  text.textContent =
    "Clear your stats, unlocks and achievements for good? The run you're in goes on, but won't count.";
  const answers = document.createElement("div");
  answers.className = "hud-reset-answers";
  const yes = button("hud-action hud-action-danger", "reset-confirm", "Reset", () => {
    if (!ready()) return;
    const done = onReset();
    ask(false);
    element.append(said);
    said.textContent = done
      ? "Done. Your record book is empty."
      : "Your record book can't be opened right now, so nothing was cleared.";
    open.focus();
  });
  const keep = button("hud-action hud-action-quiet", "reset-keep", "Keep it", () => {
    if (!ready()) return;
    ask(false);
    open.focus();
  });
  answers.append(keep, yes);
  question.append(text, answers);
  const said = document.createElement("div");
  said.className = "hud-setting-note";
  said.dataset.testid = "reset-said";
  said.setAttribute("role", "status");

  /** Only what is on show is on the page. */
  function ask(asking: boolean): void {
    element.replaceChildren(asking ? question : open);
  }
  ask(false);

  return {
    element,
    stops: () => (question.isConnected ? [keep, yes] : [open]),
    back() {
      if (!question.isConnected) return false;
      ask(false);
      open.focus();
      return true;
    },
    close: () => ask(false),
  };
}

function button(
  className: string,
  testId: string,
  label: string,
  onClick: () => void,
): HTMLButtonElement {
  const b = document.createElement("button");
  b.className = className;
  b.dataset.testid = testId;
  b.type = "button";
  b.textContent = label;
  b.addEventListener("click", () => onClick());
  return b;
}
