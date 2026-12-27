import { bindingsRevision, isKey } from "../../platform/bindings";
import { OPPONENT_PACES, type OpponentPace } from "../../platform/settings";
import type { CareerGame, WalkOnNow } from "../../render/career-game";
import type { CalloutView } from "../../render/juice";
import { hintOf, promptsOf, skipHintOf } from "../controls-model";
import { createFocusSystem } from "../focus";
import type { Hud, HudOptions } from "../hud";
import type { HudModel } from "../hud-model";
import { button, el, overlay, text } from "../menu-parts";
import { choice, settingNote } from "../setting-rows";
import { createSettingsPanel, whyNotKept } from "../settings-panel";
import { type BoardCard, type BoardModel, type BoardRow, boardModel } from "./board-model";
import { box } from "./parts";
import "./board-hud.css";

/**
 * What stands round the board in a career's match, like the graphics of a broadcast and as small: the score
 * in the bottom left corner, the visit over it, and one line under the board for whatever is going on. The
 * middle stays free. A break between sets and the end have a card, and Escape the menu.
 */
export function createBoardHud(root: HTMLElement, options: HudOptions, game: CareerGame): Hud {
  const { settings } = options;
  const hud = el("div", "hud career-board", "hud");
  const pulse = el("div", "career-board-pulse", "heartbeat");
  pulse.hidden = true;

  // The score
  const corner = el("div", "career-board-corner");
  const visit = el("div", "hud-chalkboard career-board-visit", "visit");
  const slots = el("span", "career-board-slots");
  const total = el("span", "career-board-total", "visit-total");
  const route = el("div", "career-board-route", "checkout");
  const seconds = el("span", "career-board-seconds", "timer");
  visit.append(slots, total, seconds);
  const score = el("div", "hud-chalkboard career-board-score", "scoreboard");
  const event = el("div", "career-board-event", "career-board-event");
  const table = el("div", "career-board-rows");
  const rows = [createRow("you"), createRow("them")] as const;
  const head = box(
    "career-board-row career-board-head",
    el("span"),
    text(el("span"), "Sets"),
    text(el("span"), "Legs"),
  );
  table.append(head, ...rows.map((r) => r.element));
  const round = el("div", "career-board-round", "career-board-round");
  score.append(event, table, round);
  // The way out stands right beside what is left.
  corner.append(visit, box("career-board-foot", score, route));

  // Under the board
  const call = el("div", "career-board-call", "callout");
  call.hidden = true;
  call.setAttribute("role", "status");
  const line = el("div", "career-board-line", "career-board-line");
  line.hidden = true;
  line.setAttribute("role", "status");
  const help = el("div", "hud-help", "help");

  // The player walking on
  const walkOn = el("div", "career-board-walk-on", "walk-on");
  walkOn.hidden = true;
  const walkOnNickname = el("div", "career-board-walk-on-nickname", "walk-on-nickname");
  const walkOnName = el("div", "career-board-walk-on-name", "walk-on-name");
  walkOn.append(walkOnNickname, walkOnName);

  // A break, and the end
  const cardBox = el("div", "hud-screen hud-menu career-board-break", "career-board-card");
  cardBox.hidden = true;
  cardBox.addEventListener("pointerdown", (e) => e.stopPropagation());
  // Its button has the focus as it comes up. A key still held from the last dart, for a calm breath, doesn't
  // press it as it is let go.
  cardBox.addEventListener("keydown", (e) => {
    if (e.repeat) e.preventDefault();
  });

  // The menu
  const menu = overlay("pause-menu", "Match paused");
  const problem = text(el("p", "hud-result-line", "career-board-problem"), "");
  const pace = choice<OpponentPace>("Opponent throws", "opponent-pace", [
    ["normal", "At their pace"],
    ["quick", "Quickly"],
    ["instant", "All at once"],
  ]);
  pace.input.addEventListener("change", () => {
    const picked = pace.picked();
    if (picked !== undefined) settings.update({ opponentPace: picked });
  });
  // It is a setting like those in the panel, so it says the same as the panel where it isn't kept.
  const notKept = settingNote("", "opponent-pace-not-kept");
  notKept.classList.add("hud-settings-not-kept");
  const resume = menuButton("resume", "Back to the board", () => options.onResume?.());
  const openSettings = menuButton("pause-settings", "Settings", () => panel.open(), true);
  const away = menuButton(
    "career-board-leave",
    "Leave the match for now",
    () => game.leave(),
    true,
  );
  const simulate = menuButton(
    "career-board-simulate",
    "Simulate the rest",
    () =>
      ask(
        simulate,
        "Simulate the rest?",
        "It goes on from this dart, thrown for you.",
        "Simulate",
        () => game.simulate(),
      ),
    true,
  );
  const giveUp = menuButton(
    "career-board-give-up",
    "Give the match up",
    () =>
      ask(giveUp, "Give the match up?", "Every leg still to play goes to them.", "Give it up", () =>
        game.giveUp(),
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
    simulate,
    giveUp,
  );

  const question = overlay("career-board-question", "Are you sure?");
  const veil = el("div", "hud-veil", "settings-veil");
  veil.hidden = true;
  const prompts = el("div", "hud-prompts", "pad-prompts");
  prompts.hidden = true;
  hud.append(
    pulse,
    corner,
    walkOn,
    call,
    line,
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

  /** The button that asked the question. It has the focus again after a no. */
  let asker: HTMLElement | null = null;

  function ask(
    from: HTMLElement,
    title: string,
    says: string,
    yes: string,
    onYes: () => void,
  ): void {
    asker = from;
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
    if (question.box.hidden) return;
    question.box.hidden = true;
    question.card.replaceChildren();
    if (!menu.box.hidden) asker?.focus();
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
      if (cardBox.hidden) game.goOn();
      else options.onResultAction();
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
    const why = whyNotKept(settings);
    notKept.hidden = why === null;
    text(notKept, why ?? "");
  };
  showLooks();
  const unsubscribe = settings.subscribe(showLooks);

  let shown: BoardModel | null = null;
  let last = "";
  let lastCall = "";
  let lastControls = "";
  let lastPulse = "";

  const focusCard = (): void => cardBox.querySelector("button")?.focus();
  const showCard = (card: BoardCard | null): void => {
    cardBox.hidden = card === null;
    cardBox.dataset.kind = card?.kind ?? "";
    cardBox.dataset.won = String(card?.won ?? false);
    if (card === null) {
      cardBox.replaceChildren();
      return;
    }
    const stats = el("table", "hud-stats career-board-stats");
    const cell = (tag: "td" | "th", words: string): HTMLElement => text(el(tag), words);
    const head = el("tr");
    head.append(cell("th", card.names[0]), cell("th", ""), cell("th", card.names[1]));
    stats.append(
      head,
      ...card.rows.map((r) => {
        const tr = el("tr");
        const label = cell("th", r.label);
        label.setAttribute("scope", "row");
        tr.append(cell("td", r.values[0]), label, cell("td", r.values[1]));
        return tr;
      }),
    );
    const panelCard = el("div", "hud-panel hud-card career-board-card");
    panelCard.setAttribute("role", "dialog");
    panelCard.setAttribute("aria-label", card.title);
    panelCard.append(
      text(el("h2", "hud-result-title", "career-board-title"), card.title),
      text(el("div", "career-board-final hud-chalk", "career-board-final"), card.score),
      stats,
      ...(card.problem === null
        ? []
        : [text(el("p", "hud-result-line", "career-board-card-problem"), card.problem)]),
      button("hud-action", "career-board-on", card.action, () => options.onResultAction()),
    );
    cardBox.replaceChildren(panelCard);
    if (menu.box.hidden) focusCard();
  };

  let lastWalkOn = "";
  const showWalkOn = (now: WalkOnNow | null): void => {
    const share = now?.share.toFixed(2) ?? "";
    if (share === lastWalkOn) return;
    lastWalkOn = share;
    walkOn.hidden = now === null;
    corner.hidden = now !== null;
    if (now === null) return;
    text(walkOnName, now.name);
    text(walkOnNickname, now.nickname === "" ? "" : `“${now.nickname}”`);
    walkOnNickname.hidden = now.nickname === "";
    walkOn.style.setProperty("--in", share);
    walkOn.style.setProperty("--colour", now.colour);
  };

  return {
    update(model: HudModel) {
      const now = game.now();
      const next = boardModel(now, model);
      const strength = settings.reducedMotion() ? 0 : next.pulse;
      const beat = strength.toFixed(2);
      if (beat !== lastPulse) {
        lastPulse = beat;
        pulse.hidden = strength === 0;
        pulse.style.setProperty("--pulse", beat);
      }
      showWalkOn(now.walkOn);
      const paused = now.paused && !now.held;
      const key = JSON.stringify([
        { ...next, pulse: 0 },
        now.walkOn !== null,
        paused,
        now.held,
        now.problem,
        now.lost,
      ]);
      if (key === last) return;
      last = key;
      if (JSON.stringify(next.card) !== JSON.stringify(shown?.card ?? null)) showCard(next.card);
      shown = next;
      hud.dataset.held = String(now.held);
      hud.dataset.sets = String(next.sets);
      head.hidden = !next.sets;
      text(event, next.event);
      score.style.setProperty("--event", emsOf(next.event));
      text(round, next.round);
      rows.forEach((r, i) => {
        const row = next.rows[i];
        if (row !== undefined) r.show(row);
      });
      visit.hidden = next.visit === null || next.card !== null;
      if (next.visit !== null) {
        visit.dataset.you = String(next.visit.you);
        slots.replaceChildren(
          ...next.visit.slots.map((s) => text(el("span", "career-board-slot"), s === "" ? "·" : s)),
        );
        text(total, next.visit.total);
      }
      route.hidden = next.checkout === null;
      text(route, next.checkout?.join("  ") ?? "");
      seconds.hidden = next.seconds === null;
      text(seconds, next.seconds === null ? "" : `${next.seconds} s left`);
      line.hidden = next.line === null || !call.hidden || now.walkOn !== null;
      if (line.textContent !== (next.line ?? "")) text(line, next.line ?? "");
      if (!paused) closeQuestion();
      const opened = paused && menu.box.hidden;
      const closed = !paused && !menu.box.hidden;
      menu.box.hidden = !paused;
      text(
        problem,
        now.lost
          ? "The picture is gone for a moment. You can go on once it is back."
          : (now.problem ?? "The match is kept. You can leave and come back to it."),
      );
      if (opened) (document.activeElement as HTMLElement | null)?.blur?.();
      if (closed && !cardBox.hidden) focusCard();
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
      line.hidden = shown?.line == null || !call.hidden;
      if (view === null) {
        // So that the same score again is said again.
        text(call, "");
        return;
      }
      if (call.textContent !== view.text) {
        // Read out: the player's own visits, and of the opponent's only what ends something.
        call.setAttribute("aria-live", view.you || view.tone !== "treble" ? "polite" : "off");
        text(call, view.text);
      }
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
      const skip = shown?.canSkip === true && hint.about === null;
      const says = skip ? skipHintOf(view) : waits ? "" : hint.text;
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
        if (cardBox.hidden) game.goOn();
        else options.onResultAction();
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

let pen: CanvasRenderingContext2D | null = null;

/** How wide a text is in the scoreboard's writing, in its own size, so that a long name can be written smaller. */
function emsOf(words: string): string {
  pen ??= document.createElement("canvas").getContext("2d");
  if (pen === null) return "0";
  const family = getComputedStyle(document.documentElement).getPropertyValue("--kit-font-ui");
  pen.font = `600 100px ${family || "sans-serif"}`;
  return (pen.measureText(words).width / 100).toFixed(2);
}

function createRow(who: "you" | "them"): { element: HTMLElement; show(row: BoardRow): void } {
  const element = el("div", "career-board-row", `score-${who}`);
  const name = el("span", "career-board-name");
  const [sets, legs, average, left] = ["sets", "legs", "average", "left"].map((what) =>
    el("span", `career-board-${what}`, `score-${who}-${what}`),
  ) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  element.append(name, sets, legs, average, left);
  return {
    element,
    show(row) {
      element.dataset.active = String(row.active);
      element.dataset.you = String(row.you);
      element.dataset.first = String(row.first);
      text(name, row.name);
      name.style.setProperty("--name", emsOf(row.name));
      text(sets, String(row.sets));
      text(legs, String(row.legs));
      text(left, String(row.left));
      text(average, row.average);
    },
  };
}
