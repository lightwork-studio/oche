import { bindingsRevision, isKey, keyLabel, padLabel } from "../../platform/bindings";
import { OPPONENT_PACES, type OpponentPace } from "../../platform/settings";
import type { DrillGame } from "../../render/drill-game";
import type { CalloutView } from "../../render/juice";
import { doingOf, hintOf, promptsOf } from "../controls-model";
import { createFocusSystem } from "../focus";
import type { Hud, HudOptions } from "../hud";
import type { HudModel } from "../hud-model";
import { button, el, overlay, text } from "../menu-parts";
import { choice, settingNote } from "../setting-rows";
import { createSettingsPanel, whyNotKept } from "../settings-panel";
import { type DrillCard, type DrillModel, drillModel } from "./drill-model";
import { box } from "./parts";
import "./board-hud.css";
import "./drill.css";

/**
 * What stands round the board in a training drill, on the model of a match's (`board-hud.ts`) and as small:
 * the score and the best in the bottom left corner, the visit over it, and one line under the board with what
 * to throw at. The end has a card, and Escape the menu.
 */
export function createDrillHud(root: HTMLElement, options: HudOptions, game: DrillGame): Hud {
  const { settings } = options;
  const hud = el("div", "hud career-board", "hud");
  const pulse = el("div", "career-board-pulse", "heartbeat");
  pulse.hidden = true;

  // The score
  const corner = el("div", "career-board-corner");
  const visit = el("div", "hud-chalkboard career-board-visit", "visit");
  const slots = el("span", "career-board-slots");
  const route = el("div", "career-board-route", "checkout");
  const seconds = el("span", "career-board-seconds", "timer");
  visit.append(slots, seconds);
  const score = el("div", "hud-chalkboard career-board-score", "scoreboard");
  const name = el("div", "career-board-event", "career-drill-title");
  const rows = el("div", "career-drill-rows");
  const progress = el("div", "career-board-round", "career-drill-progress");
  score.append(name, rows, progress);
  // The way out stands right beside what is left.
  corner.append(visit, box("career-board-foot", score, route));

  // Under the board
  const call = el("div", "career-board-call", "callout");
  call.hidden = true;
  const asked = el("div", "career-board-line career-drill-asked", "career-drill-asked");
  asked.hidden = true;
  const says = el("div", "career-drill-says", "career-drill-says");
  says.setAttribute("role", "status");
  const help = el("div", "hud-help", "help");

  // A break, and the end
  const cardBox = el("div", "hud-screen hud-menu career-board-break", "career-drill-card");
  cardBox.hidden = true;
  cardBox.addEventListener("pointerdown", (e) => e.stopPropagation());

  // The menu
  const menu = overlay("pause-menu", "Practice paused");
  const problem = text(el("p", "hud-result-line", "career-board-problem"), "");
  const pace = choice<OpponentPace>("They throw", "opponent-pace", [
    ["normal", "At their pace"],
    ["quick", "Quickly"],
    ["instant", "All at once"],
  ]);
  pace.input.addEventListener("change", () => {
    const picked = pace.picked();
    if (picked !== undefined) settings.update({ opponentPace: picked });
  });
  const notKept = settingNote("", "opponent-pace-not-kept");
  notKept.classList.add("hud-settings-not-kept");
  const resume = menuButton("resume", "Back to the oche", () => options.onResume?.());
  const openSettings = menuButton("pause-settings", "Settings", () => panel.open(), true);
  const away = menuButton("career-board-leave", "Leave it for later", () => game.leave(), true);
  const stop = menuButton(
    "career-drill-stop",
    "Stop the drill",
    () =>
      ask(
        "Stop the drill?",
        "It then brings what it brings by itself, and its score doesn't count.",
        "Stop it",
        () => game.stop(),
      ),
    true,
  );
  menu.card.append(
    text(el("h2", "hud-result-title"), "Time out"),
    problem,
    resume,
    pace.row,
    notKept,
    openSettings,
    away,
    stop,
  );

  const question = overlay("career-board-question", "Are you sure?");
  const veil = el("div", "hud-veil", "settings-veil");
  veil.hidden = true;
  const prompts = el("div", "hud-prompts", "pad-prompts");
  prompts.hidden = true;
  hud.append(
    pulse,
    corner,
    call,
    asked,
    says,
    help,
    cardBox,
    menu.box,
    question.box,
    veil,
    prompts,
  );
  root.append(hud);

  const panel = createSettingsPanel(hud, settings, window, {
    listenPad: options.listenPad,
    onToggle: (open) => options.onSettings?.(open),
  });
  const focus = createFocusSystem(
    options.onFocusMove === undefined ? {} : { onMove: options.onFocusMove },
  );
  focus.add({ element: cardBox, shown: () => !cardBox.hidden });
  focus.add({ element: menu.box, shown: () => !menu.box.hidden, first: () => resume });
  focus.add({ element: question.box, shown: () => !question.box.hidden });
  focus.add(panel.layer);

  function ask(title: string, says: string, yes: string, onYes: () => void): void {
    const stay = menuButton("career-board-no", "No", closeQuestion, true);
    question.card.replaceChildren(
      text(el("h2", "hud-result-title"), title),
      text(el("p", "hud-result-line"), says),
      menuButton("career-board-yes", yes, () => {
        closeQuestion();
        onYes();
      }),
      stay,
    );
    question.box.hidden = false;
    stay.focus();
  }
  function closeQuestion(): void {
    question.box.hidden = true;
    question.card.replaceChildren();
  }

  /** One step back, and whether there was one. */
  const goBack = (): boolean => {
    if (panel.isOpen()) panel.back();
    else if (!question.box.hidden) closeQuestion();
    else if (!menu.box.hidden) options.onResume?.();
    else return false;
    return true;
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.repeat || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
    if (panel.isOpen()) return;
    if (isKey(e, "back") && goBack()) e.preventDefault();
    else if (isKey(e, "pause")) {
      if (menu.box.hidden) options.onPause?.();
      else options.onResume?.();
    } else if (isKey(e, "onward") && !(document.activeElement instanceof HTMLButtonElement)) {
      if (!menu.box.hidden) return;
      game.goOn();
    } else return;
    e.preventDefault();
  };
  window.addEventListener("keydown", onKey);

  const showLooks = (): void => {
    hud.dataset.reducedMotion = String(settings.reducedMotion());
    const { colours, textSize, opponentPace } = settings.get();
    root.dataset.colours = colours;
    root.dataset.textSize = textSize;
    pace.pick(opponentPace ?? OPPONENT_PACES[0]);
    // Only a partner has a pace.
    const why = game.now().drill.kind === "practice-match" ? whyNotKept(settings) : null;
    notKept.hidden = why === null;
    text(notKept, why ?? "");
  };
  showLooks();
  const unsubscribe = settings.subscribe(showLooks);

  let shown: DrillModel | null = null;
  let last = "";
  let lastCall = "";
  let lastControls = "";
  let lastPulse = "";

  const showCard = (card: DrillCard | null): void => {
    cardBox.hidden = card === null;
    if (card === null) {
      cardBox.replaceChildren();
      return;
    }
    const panelCard = el("div", "hud-panel hud-card career-drill-card");
    panelCard.setAttribute("role", "dialog");
    panelCard.setAttribute("aria-label", card.title);
    const on = button("hud-action", "career-drill-on", "Back to the week", () => game.goOn());
    panelCard.append(
      text(el("h2", "hud-result-title", "career-drill-result"), card.title),
      text(el("div", "career-board-final hud-chalk", "career-drill-score"), card.score),
      ...(card.how === null
        ? []
        : [text(el("p", "hud-result-line", "career-drill-how"), card.how)]),
      text(el("p", "hud-result-line", "career-drill-best"), card.best),
      text(el("p", "career-drill-trained", "career-drill-trained"), card.trained),
      text(el("p", "hud-result-line", "career-drill-factor"), card.text),
      ...(card.open === null
        ? []
        : [text(el("p", "hud-result-line", "career-drill-open"), card.open)]),
      on,
    );
    cardBox.replaceChildren(panelCard);
    const how = card.how === null ? "" : ` ${card.how}.`;
    const open = card.open === null ? "" : ` ${card.open}`;
    text(
      says,
      `${card.title}. ${card.score}.${how} ${card.best}. ${card.trained}, ${card.text}.${open}`,
    );
  };

  return {
    update(model: HudModel) {
      const now = game.now();
      const next = drillModel(now, model);
      const strength = settings.reducedMotion() ? 0 : next.pulse;
      const beat = strength.toFixed(2);
      if (beat !== lastPulse) {
        lastPulse = beat;
        pulse.hidden = strength === 0;
        pulse.style.setProperty("--pulse", beat);
      }
      const paused = now.paused && !now.held;
      const { held, problem: wrong, lost, unread } = now;
      const key = JSON.stringify([{ ...next, pulse: 0 }, paused, held, wrong, lost, unread]);
      if (key === last) return;
      last = key;
      cardBox.dataset.unread = String(unread);
      if (JSON.stringify(next.card) !== JSON.stringify(shown?.card ?? null)) showCard(next.card);
      shown = next;
      hud.dataset.held = String(now.held);
      text(name, next.name);
      text(progress, next.progress);
      rows.replaceChildren(
        ...next.rows.flatMap((r) => {
          const value = text(el("span", "career-drill-value", `career-drill-row-${r.id}`), r.value);
          value.dataset.big = String(r.big);
          return [text(el("span", "career-drill-label"), r.label), value];
        }),
      );
      visit.hidden = next.visit === null || next.card !== null;
      slots.replaceChildren(
        ...(next.visit ?? []).map((s) => {
          const slot = el("span", "career-board-slot");
          slot.dataset.good = String(s.good);
          return text(slot, s.text === "" ? "·" : s.good ? `${s.text} ✓` : s.text);
        }),
      );
      // Written again, the same words would be read out again.
      if (next.says !== null && next.card === null && next.says !== says.textContent) {
        text(says, next.says);
      }
      route.hidden = next.checkout === null;
      text(route, next.checkout?.join("  ") ?? "");
      seconds.hidden = next.seconds === null;
      text(seconds, next.seconds === null ? "" : `${next.seconds} s left`);
      asked.hidden = next.asked === null || next.card !== null || !call.hidden;
      text(asked, next.asked ?? "");
      pace.row.hidden = now.drill.kind !== "practice-match";
      if (!paused) closeQuestion();
      const opened = paused && menu.box.hidden;
      menu.box.hidden = !paused;
      text(
        problem,
        now.lost
          ? "The picture is gone for a moment. You can go on once it is back."
          : (now.problem ?? "The drill is kept. You can leave and come back to it."),
      );
      if (opened) (document.activeElement as HTMLElement | null)?.blur?.();
      veil.hidden = !now.held;
    },
    callout(view: CalloutView | null) {
      const key =
        view === null
          ? ""
          : `${view.text}|${view.enter.toFixed(2)}|${view.leave.toFixed(2)}|${view.tone}|${view.you}`;
      if (key === lastCall) return;
      lastCall = key;
      const card = shown?.card ?? null;
      call.hidden = view === null || card !== null;
      asked.hidden = shown?.asked == null || card !== null || !call.hidden;
      if (view === null) return;
      text(call, view.text);
      call.dataset.tone = view.tone;
      call.dataset.you = String(view.you);
      call.style.setProperty("--in", (view.enter * (1 - view.leave)).toFixed(2));
    },
    // Nobody here sells a word or pays for a dart.
    banter() {},
    gold() {},
    controls(view) {
      const gamepad = view.device === "gamepad";
      focus.keep(gamepad);
      const waits = !menu.box.hidden || !cardBox.hidden;
      const back = panel.isOpen() || !menu.box.hidden;
      const buttons =
        gamepad && (waits || panel.isOpen())
          ? promptsOf(view.pad, { back, pages: panel.isOpen() })
          : [];
      const hint = hintOf(view);
      const press = gamepad
        ? padLabel("throw", view.pad)
        : view.scheme === "click"
          ? "Click"
          : keyLabel("throw");
      const skip = shown?.canSkip === true && hint.about === null;
      const alone = shown?.goesAlone === true && hint.about === null;
      const says = skip
        ? `${press} to skip`
        : waits
          ? ""
          : alone
            ? `${doingOf(view).breathe} on the bull  ·  The dart goes by itself`
            : hint.text;
      const key = JSON.stringify([
        view.device,
        view.pad,
        says,
        hint.about,
        buttons,
        bindingsRevision(),
      ]);
      if (key === lastControls) return;
      lastControls = key;
      hud.dataset.device = view.device;
      panel.showControls(view.pad);
      help.textContent = says;
      help.dataset.about = hint.about ?? "";
      prompts.hidden = buttons.length === 0;
      prompts.replaceChildren(
        ...buttons.map((b) =>
          box(
            "hud-prompt",
            text(el("kbd", "hud-key hud-pad-key"), b.button),
            text(el("span"), b.text),
          ),
        ),
      );
    },
    settingsOpen: () => panel.isOpen(),
    press(press) {
      if (focus.press(press)) return;
      if (press === "back") goBack();
      else if (press === "pause" && !panel.isOpen()) {
        if (menu.box.hidden) options.onPause?.();
        else options.onResume?.();
      } else if (press === "onward" && menu.box.hidden && !panel.isOpen()) {
        game.goOn();
      }
    },
    dispose() {
      window.removeEventListener("keydown", onKey);
      unsubscribe();
      focus.dispose();
      panel.dispose();
      hud.remove();
      delete root.dataset.colours;
      delete root.dataset.textSize;
    },
  };
}

function menuButton(
  testId: string,
  label: string,
  onClick: () => void,
  quiet = false,
): HTMLButtonElement {
  const className = `hud-action${quiet ? " hud-action-quiet" : ""} hud-menu-button`;
  return button(className, testId, label, onClick);
}
