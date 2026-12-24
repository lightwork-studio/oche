import { parseSeedInput } from "../core/run/seed";
import { isKey } from "../platform/bindings";
import { desktopBridge } from "../platform/desktop";
import type { FocusLayer } from "./focus";
import { GAME_NAME } from "./game-name";
import type { HudPause, HudScreen, HudTitle } from "./hud-model";

/**
 * The menus over the board, in the HUD's style (`hud.css`):
 *
 * - **The title**: the game's name, Continue when there is a saved run to go on with (with where
 *   it stands), New run with a field for a seed (left empty, the game picks one), the Record book
 *   (`progress-panel.ts`) and Settings.
 *   While runs aren't saved, because the save is from a newer version, it says so. The desktop
 *   build adds Quit game, since a fullscreen window has no close button. Somebody new is offered the
 *   lesson first, with New run right under it. Later the lesson is a quiet button further down.
 * - **The question** before a new run replaces the saved one: start the new run, or keep the
 *   saved one. The focus starts on keeping it.
 * - **The pause menu**, over the leg or the shop: where the run stands, its seed with a copy
 *   button, Resume, Settings and Quit to menu.
 *
 * **Mouse and keyboard.** Every control is a button or a field, so Tab, Enter and Space work as
 * anywhere, and the arrow keys and the gamepad move the focus (`focus.ts`). When a menu opens, the focus goes to its first button, so Enter picks it. Enter in the
 * seed field starts the run. A seed that isn't valid shows why under the field, and New run does
 * nothing until it is fixed. Each menu covers the board and takes the mouse, and a press on it
 * never reaches the game, so a click never throws a dart. Closing a menu takes the focus off its
 * buttons, so Space steadies the breath again rather than pressing one. Escape is the HUD's
 * (`hud.ts`).
 */
export interface MenuPanel {
  update(screen: HudScreen | null, pause: HudPause | null): void;
  /** The menus, for the focus: the title and the question, and the pause menu, which lies over it all. */
  readonly layers: { readonly under: readonly FocusLayer[]; readonly over: FocusLayer };
  dispose(): void;
}

export interface MenuPanelOptions {
  readonly onContinue: () => void;
  /** New run, with the seed field's text. */
  readonly onNewRun: (seed: string) => void;
  readonly onConfirmNewRun: () => void;
  readonly onBack: () => void;
  readonly onResume: () => void;
  readonly onQuitToMenu: () => void;
  readonly onSettings: () => void;
  readonly onOpenBook: () => void;
  readonly onStartLesson: () => void;
}

export function createMenuPanel(
  parent: HTMLElement,
  options: MenuPanelOptions,
  win: Window = window,
): MenuPanel {
  // The title.
  const title = overlay("title", GAME_NAME);
  const name = el("div", "hud-menu-name", "title-name");
  const tagline = el("div", "hud-result-line", "title-line");
  const resume = el("div", "hud-menu-resume", "title-resume");
  const continueRun = button("hud-action hud-menu-button", "continue-run", "Continue", () =>
    options.onContinue(),
  );
  const uncounted = el("div", "hud-menu-hint", "title-uncounted");
  uncounted.id = "hud-menu-uncounted";
  continueRun.setAttribute("aria-describedby", uncounted.id);
  const seedLabel = el("label", "hud-menu-seed");
  const seedName = text(el("span", "hud-menu-seed-name"), "Seed");
  const seedField = el("input", "hud-menu-seed-input", "seed-input");
  seedField.type = "text";
  seedField.placeholder = "Random";
  seedField.spellcheck = false;
  seedField.autocomplete = "off";
  seedLabel.append(seedName, seedField);
  const seedError = el("div", "hud-menu-error", "seed-error");
  seedError.setAttribute("role", "alert");
  const seedHint = el("div", "hud-menu-hint", "seed-hint");
  seedHint.id = "hud-menu-seed-hint";
  seedHint.textContent =
    "A seed brings everyone the same opponents. The shop also depends on what you've unlocked.";
  seedField.setAttribute("aria-describedby", seedHint.id);
  const newRun = button("hud-action hud-menu-button", "new-run", "New run", () => startNewRun());
  const titleSettings = button(
    "hud-action hud-action-quiet hud-menu-button",
    "title-settings",
    "Settings",
    () => options.onSettings(),
  );
  const openBook = button(
    "hud-action hud-action-quiet hud-menu-button",
    "open-book",
    "Record book",
    () => options.onOpenBook(),
  );
  const learn = button("hud-action hud-menu-button", "start-lesson", "How to play", () =>
    options.onStartLesson(),
  );
  const titlePair = el("div", "hud-menu-pair");
  titlePair.append(openBook, titleSettings);
  const titleNote = el("div", "hud-menu-note", "title-note");
  title.card.append(
    name,
    tagline,
    resume,
    continueRun,
    uncounted,
    learn,
    newRun,
    seedLabel,
    seedHint,
    seedError,
    titlePair,
    titleNote,
  );
  const desktop = desktopBridge(win);
  if (desktop !== null) {
    titlePair.after(
      button("hud-action hud-action-quiet hud-menu-button", "quit-game", "Quit game", () =>
        desktop.quit(),
      ),
    );
  }

  // The question before a new run replaces the saved one.
  const confirm = overlay("confirm", "Start a new run?");
  const confirmTitle = el("div", "hud-result-title", "confirm-title");
  const confirmLine = el("div", "hud-result-line", "confirm-line");
  const confirmButtons = el("div", "hud-screen-buttons");
  const confirmNew = button(
    "hud-action hud-action-danger hud-menu-choice",
    "confirm-new-run",
    "Start new run",
    () => options.onConfirmNewRun(),
  );
  const keep = button(
    "hud-action hud-action-quiet hud-menu-choice",
    "confirm-back",
    "Keep my run",
    () => options.onBack(),
  );
  confirmButtons.append(confirmNew, keep);
  confirm.card.append(confirmTitle, confirmLine, confirmButtons);

  // The pause menu.
  const pause = overlay("pause", "Paused");
  const pauseTitle = el("div", "hud-result-title", "pause-title");
  const pauseLine = el("div", "hud-result-line", "pause-line");
  const pauseSeed = createSeedBox("pause-seed", win);
  const pauseNote = el("div", "hud-menu-note", "pause-note");
  const resumeButton = button("hud-action hud-menu-button", "resume", "Resume", () =>
    options.onResume(),
  );
  const pauseSettings = button(
    "hud-action hud-action-quiet hud-menu-button",
    "pause-settings",
    "Settings",
    () => options.onSettings(),
  );
  const quit = button(
    "hud-action hud-action-quiet hud-menu-button",
    "quit-to-menu",
    "Quit to menu",
    () => options.onQuitToMenu(),
  );
  pause.card.append(
    pauseTitle,
    pauseLine,
    pauseSeed.element,
    pauseNote,
    resumeButton,
    pauseSettings,
    quit,
  );

  parent.append(title.box, confirm.box, pause.box);

  /** The seed field read, with the reason under it when it isn't valid. */
  const checkSeed = (): boolean => {
    const input = parseSeedInput(seedField.value);
    const invalid = input.kind === "invalid";
    // The reason takes the hint's place.
    seedHint.hidden = invalid;
    seedError.hidden = !invalid;
    seedError.textContent = invalid ? input.reason : "";
    seedField.setAttribute("aria-invalid", String(invalid));
    newRun.disabled = invalid;
    return !invalid;
  };
  checkSeed();
  seedField.addEventListener("input", () => checkSeed());
  seedField.addEventListener("keydown", (e) => {
    if (isKey(e, "confirm")) {
      e.preventDefault();
      startNewRun();
    }
  });
  const startNewRun = (): void => {
    if (!checkSeed()) return;
    options.onNewRun(seedField.value);
  };

  /** Whether the title leads with the lesson, for somebody new. */
  let learnFirst = false;
  const titleFirst = (): HTMLElement =>
    !continueRun.hidden ? continueRun : learnFirst ? learn : newRun;

  /** Which menu is on show, so the focus moves only when that changes. */
  let shown: "title" | "confirm" | "pause" | null = null;
  /** Whether the record book was on show, which the title opened. */
  let inBook = false;
  /** Whether the starting styles are on show for the seed that is typed in. */
  let inStyles = false;
  let last = "";

  return {
    update(screen, paused) {
      const next =
        paused !== null
          ? "pause"
          : screen?.kind === "title" || screen?.kind === "confirm"
            ? screen.kind
            : null;
      title.box.hidden = next !== "title";
      confirm.box.hidden = next !== "confirm";
      pause.box.hidden = next !== "pause";
      const key = JSON.stringify([next, screen, paused]);
      if (key !== last) {
        last = key;
        if (next === "title" && screen?.kind === "title") drawTitle(screen);
        if (next === "confirm" && screen?.kind === "confirm") {
          confirmTitle.textContent = screen.title;
          confirmLine.textContent = screen.line;
        }
        if (next === "pause" && paused !== null) {
          pauseTitle.textContent = paused.title;
          pauseLine.textContent = paused.line;
          pauseSeed.element.hidden = paused.seed === null;
          if (paused.seed !== null) pauseSeed.set(paused.seed);
          quit.textContent = paused.quit;
          pauseNote.hidden = paused.note === null;
          pauseNote.textContent = paused.note ?? "";
        }
      }
      const fromStyles = inStyles;
      inStyles = screen?.kind === "style";
      if (next === shown && !fromStyles) return;
      const from = shown;
      const fromBook = inBook;
      shown = next;
      inBook = screen?.kind === "book";
      // A run started from the title clears the seed typed for it.
      const left = from === "title" || from === "confirm" || fromStyles;
      if (left && next === null && !inBook && !inStyles) {
        seedField.value = "";
        checkSeed();
      }
      blurInside();
      // Back from the book or the styles, the focus is where it was.
      if (next === "title") {
        const usual = titleFirst();
        (fromBook ? openBook : fromStyles ? newRun : usual).focus();
      }
      if (next === "confirm") keep.focus();
      if (next === "pause") resumeButton.focus();
    },
    layers: {
      under: [
        {
          element: title.box,
          shown: () => shown === "title",
          first: () => titleFirst(),
        },
        { element: confirm.box, shown: () => shown === "confirm", first: () => keep },
      ],
      over: { element: pause.box, shown: () => shown === "pause", first: () => resumeButton },
    },
    dispose() {
      title.box.remove();
      confirm.box.remove();
      pause.box.remove();
    },
  };

  function drawTitle(model: HudTitle): void {
    name.textContent = model.title;
    tagline.textContent = model.line;
    resume.hidden = model.resume === null;
    resume.textContent = model.resume === null ? "" : `Saved run: ${model.resume}`;
    continueRun.hidden = model.resume === null;
    uncounted.hidden = model.uncounted === null;
    uncounted.textContent = model.uncounted ?? "";
    // With a run to continue, that is the way on; otherwise a new run is.
    newRun.classList.toggle(
      "hud-action-quiet",
      model.resume !== null || model.lesson?.first === true,
    );
    drawLesson(model);
    titleNote.hidden = model.note === null;
    titleNote.textContent = model.note ?? "";
  }

  /** The lesson's button: first of all for somebody new, and a quiet one below the others after that. */
  function drawLesson({ lesson }: HudTitle): void {
    learn.hidden = lesson === null;
    learnFirst = lesson?.first === true;
    learn.classList.toggle("hud-action-quiet", !learnFirst);
    learn.textContent = lesson?.label ?? "";
    // Moved only when its place changes, since moving it takes the focus off it.
    const next = learnFirst ? newRun : titlePair;
    if (learn.nextElementSibling !== next) next.before(learn);
  }

  function blurInside(): void {
    const focused = win.document.activeElement;
    if (!(focused instanceof HTMLElement)) return;
    if ([title.box, confirm.box, pause.box].some((box) => box.contains(focused))) focused.blur();
  }
}

/**
 * A run's seed, shown so the player can copy it: the seed in a field that selects as a whole, and
 * a Copy button that puts it on the clipboard. Where the clipboard is out of reach, the button
 * selects the seed instead, for Ctrl+C.
 */
export interface SeedBox {
  readonly element: HTMLElement;
  set(seed: string): void;
}

export function createSeedBox(testId: string, win: Window = window): SeedBox {
  const box = el("div", "hud-seed", testId);
  const label = text(el("span", "hud-seed-label"), "Seed");
  const value = el("input", "hud-seed-value", `${testId}-value`);
  value.type = "text";
  value.readOnly = true;
  value.spellcheck = false;
  value.setAttribute("aria-label", "Seed");
  value.addEventListener("focus", () => value.select());
  const copy = button("hud-action hud-action-quiet hud-seed-copy", `${testId}-copy`, "Copy", () => {
    const seed = value.value;
    const select = (): void => {
      value.focus();
      value.select();
    };
    const clipboard = win.navigator.clipboard;
    if (clipboard === undefined) {
      select();
      return;
    }
    clipboard.writeText(seed).then(
      () => {
        copy.textContent = "Copied";
      },
      () => select(),
    );
  });
  box.append(label, value, copy);
  return {
    element: box,
    set(seed) {
      if (value.value === seed) return;
      value.value = seed;
      copy.textContent = "Copy";
    },
  };
}

/** A full-screen layer over the board with a card in the middle. It takes the mouse. */
function overlay(testId: string, label: string): { box: HTMLElement; card: HTMLElement } {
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
function button(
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
