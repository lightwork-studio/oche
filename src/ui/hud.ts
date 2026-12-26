import "./kit.css";
import "./hud.css";
import "./cast.css";
import "./focus.css";
import "./palette.css";
import "./text-size.css";
import { RISKS, type Risk } from "../core/run/choice";
import type { ShopAction } from "../core/run/shop";
import {
  bindingsRevision,
  type Control,
  isKey,
  keyLabel,
  padLabel,
  pickOf,
} from "../platform/bindings";
import type { ControlsView, MenuPress } from "../platform/controls";
import type { SettingsStore } from "../platform/settings";
import type { BanterView } from "../render/banter";
import type { CalloutView, GoldView } from "../render/juice";
import type { ListenPad } from "./binding-rows";
import { hintOf, promptsOf } from "./controls-model";
import { count } from "./count";
import { createDailyQuestion } from "./daily-panel";
import { createFocusSystem } from "./focus";
import { hazardIcon } from "./hazard-icons";
import { type HudCard, type HudModel, type HudTwist, lowerFirst, RISK_KEYS } from "./hud-model";
import { createLessonPanel } from "./lesson-panel";
import { createMenuPanel, createSeedBox, type MenuPanelOptions } from "./menu-panel";
import { createOpponentPlate, createPortraitFrame } from "./opponent-plate";
import type { ResetRuns } from "./progress-model";
import { createEarnedNotes, createRecordBook } from "./progress-panel";
import { createBossCard, createHabitLine, createQuirkPanel } from "./quirk-panel";
import { createSettingsPanel } from "./settings-panel";
import { createShopPanel } from "./shop-panel";
import { createStylePanel } from "./style-panel";
import { twistIcon } from "./twist-icons";

/**
 * The HUD: plain HTML over the canvas, drawn from a `HudModel`. Its look lives in `hud.css`.
 *
 * - Top left, the scoreboard: each player's name and remaining score, in a run who starts and outside one
 *   the legs won, with a marker by the player whose visit it is. Under it, the visit: a slot per dart, the visit's total, the
 *   darts left in the hand, how the visit ended, and on the player's own visit the checkout route.
 *   Under that, the economy: the player's gold and points, the hot streak with its multiplier,
 *   and the crowd meter with its multiplier.
 * - Top centre, whose throw it is, and on the player's visit the visit timer.
 * - Bottom centre, the controls, for the device the player used last (`controls-model.ts`), or for a
 *   moment how their last flick went. On a screen, with a gamepad, its buttons, bottom right.
 * - Bottom left, the opponent: their portrait, name and role, and over them what they just said
 *   (`opponent-plate.ts`).
 * - Once the leg is over, the result card with each player's darts and average and a button:
 *   a rematch for a single leg, or in a run the next leg, or the run's summary. A won leg played
 *   against a picked opponent card names the gold the card paid, and a lost leg that a spare leg covers
 *   says so. The opponent has the last word.
 * - Top right in a run, the leg, the venue and the night with the spare legs left. Under it, the leg's rule twist, from the opponent
 *   card the player picked, and its detail ("701 to start"). Under that, the leg's hazards, each
 *   with its icon, its name and how far it has built up (pips filling up to its cap), dim until
 *   it acts. Under those, for a moment, what the player just unlocked or achieved
 *   (`progress-panel.ts`).
 * - In a run, the screens that wait for the player: the title and the question before a new run
 *   replaces the saved one (`menu-panel.ts`), the record book (`progress-panel.ts`), the shop between
 *   legs (`shop-panel.ts`), the next
 *   leg's two opponent cards, and the run's summary at its end, with its seed and its buttons.
 *   They hide the rest of the HUD, and the cards all of it but the leg and venue. Over all of
 *   them, the pause menu while the game is paused (`menu-panel.ts`).
 * - The opponent cards side by side, the riskier first: the opponent, their portrait and stats, the twist
 *   and its detail, and the reward. A click on a card picks it, and so do its key (1 or 2) and,
 *   once a card has the focus, Enter.
 * - Bottom centre over the controls in a run, a notice about the save when it couldn't be read or
 *   is from a newer version, until the player dismisses it.
 * - Below the board, the callout for a big moment ("TREBLE 20", "BUST"), which pops in and fades.
 * - Over a dart that paid gold, a small "+N gold" that floats up and fades.
 * - In the lesson, its strip at the bottom centre in place of the controls, and in a first run's leg the
 *   hints under the right column (`lesson-panel.ts`).
 * - Bottom right, the settings gear and its panel (`settings-panel.ts`). At the oche the game stands still
 *   while they are open, and they lie over the dimmed board as the pause menu does.
 *
 * Nothing but the buttons, the menus and the settings take the mouse, so clicks reach the game's
 * canvas. A press on them stops there, so the game never counts it as a throw.
 *
 * **The focus** goes through one system on every screen (`focus.ts`), for the arrow keys and the gamepad.
 *
 * **Escape** pauses the game in a leg or a shop, and backs out of what is open: it closes the
 * settings (and does nothing else), resumes from the pause menu, keeps the saved run at the
 * question before a new run, goes back from the starting styles to where they were opened, and goes
 * from the record book and the summary to the title.
 */
export interface Hud {
  update(model: HudModel): void;
  /** Shows the callout as it is at this moment, or hides it. */
  callout(view: CalloutView | null): void;
  /**
   * Shows what the opponent is saying as it is at this moment, or hides it: over their portrait, and
   * the leg's last word on the result card.
   */
  banter(view: BanterView | null): void;
  /**
   * Shows the gold float as it is at this moment, at `x`, `y` (0 to 1 across and down the view,
   * where its dart landed), or hides it.
   */
  gold(view: (GoldView & { readonly x: number; readonly y: number }) | null): void;
  /**
   * Shows the controls of the device the player used last: the line under the board, the key caps and the
   * focus. Call it after `update`, on every frame.
   */
  controls(view: ControlsView): void;
  /** Takes a press of the gamepad, wherever the player is. */
  press(press: MenuPress): void;
  /** Whether the settings are open: then a press is for them. */
  settingsOpen(): boolean;
  dispose(): void;
}

export interface HudOptions {
  /** Called when the player presses the result card's button (`HudResult.action`). */
  readonly onResultAction: () => void;
  /** Called when the player chooses to continue the saved run, on the title. */
  readonly onContinueRun?: () => void;
  /** Called when the player picks one of the opponent cards. */
  readonly onChooseOpponent?: (risk: Risk) => void;
  /**
   * Called when the player starts a new run, from the title (with the seed they typed in) or the
   * summary (with none).
   */
  readonly onNewRun?: (seed: string) => void;
  /** Called when the player says yes, the new run may replace the saved one. */
  readonly onConfirmNewRun?: () => void;
  /** Called when the player picks the starting style for a new run, by ID. */
  readonly onChooseStyle?: (style: string) => void;
  /** Called when the player picks the night for a new run, by the tier's ID. */
  readonly onChooseTier?: (tier: string) => void;
  /** Called when the player turns the hints of a new run on or off. */
  readonly onChooseHints?: (on: boolean) => void;
  /**
   * Called when the player keeps the saved run rather than start a new one, goes back from the starting
   * styles, or closes the book.
   */
  readonly onBack?: () => void;
  /** Called when the player opens the record book, on the title. */
  readonly onOpenBook?: () => void;
  /** Called when the player goes to the career, on the title. The title only offers it when it is given. */
  readonly onCareer?: () => void;
  /** What the way there says of the career (`career/title-entry.ts`). */
  readonly careerTile?: MenuPanelOptions["careerTile"];
  /** Called when the player starts the lesson, on the title. */
  readonly onStartLesson?: () => void;
  /**
   * Called when the player starts the daily run, on the title or the summary of one, with the day the
   * button said.
   */
  readonly onStartDaily?: (day: string) => void;
  /** Called when the player goes on with the unfinished daily run, on the question about it. */
  readonly onContinueDaily?: () => void;
  /**
   * Called when the player clears their stats, unlocks and achievements in the settings, and says
   * whether it was done. The settings only offer it when it is given.
   */
  readonly onResetProgress?: () => boolean;
  /** The player's unfinished runs, for the question before that. */
  readonly resetRuns?: () => ResetRuns;
  /** Called when the player pauses the game. */
  readonly onPause?: () => void;
  /** Called when the player resumes from the pause menu. */
  readonly onResume?: () => void;
  /** Called as the settings open and close, wherever they were opened. */
  readonly onSettings?: (open: boolean) => void;
  /** Called when the player quits to the title, from the pause menu or the summary. */
  readonly onQuitToMenu?: () => void;
  /** Called when the player steps up to the oche from a boss's announcement. */
  readonly onStepUp?: () => void;
  /** Called when the player dismisses the notice about the save. */
  readonly onDismissNotice?: () => void;
  /** Called when the player buys, sells or rerolls in the shop. Says whether the shop heard it. */
  readonly onShop?: (action: ShopAction) => boolean;
  /** Called when the player leaves the shop for the next leg. */
  readonly onLeaveShop?: () => void;
  /** Hands the gamepad's next button to the settings, when they ask for one. */
  readonly listenPad?: ListenPad;
  /** Called when an arrow key or the gamepad moves the focus. */
  readonly onFocusMove?: () => void;
  readonly settings: SettingsStore;
}

export function createHud(root: HTMLElement, options: HudOptions): Hud {
  const hud = el("div", "hud", "hud");

  const side = el("div", "hud-side");
  const board = el("div", "hud-chalkboard hud-board", "scoreboard");
  const rows: { row: HTMLElement; name: HTMLElement; legs: HTMLElement; score: HTMLElement }[] = [];

  const visit = el("div", "hud-chalkboard hud-visit", "visit");
  const head = el("div", "hud-visit-head");
  const visitName = el("span", "", "visit-name");
  const pips = el("span", "hud-pips", "darts-left");
  head.append(visitName, pips);
  const visitRow = el("div", "hud-visit-row");
  const slotBox = el("div", "hud-slots", "visit-slots");
  const total = el("div", "hud-total hud-chalk", "visit-total");
  visitRow.append(slotBox, total);
  const status = el("div", "hud-status", "visit-status");
  const checkout = el("div", "hud-checkout", "checkout-hint");
  visit.append(head, visitRow, status, checkout);

  const economy = el("div", "hud-panel hud-economy", "economy");
  const goldValue = el("span", "hud-econ-value hud-gold", "gold");
  const scoreValue = el("span", "hud-econ-value", "run-score");
  const streakPips = el("span", "hud-streak-pips", "streak-pips");
  const streakMult = el("span", "hud-econ-mult", "streak-multiplier");
  const streak = row("streak", "Streak", streakPips, streakMult);
  const crowdBar = el("span", "hud-crowd-bar");
  const crowdFill = el("span", "hud-crowd-fill", "crowd-fill");
  crowdBar.append(crowdFill);
  const crowdMult = el("span", "hud-econ-mult", "crowd-multiplier");
  const crowd = row("crowd", "Crowd", crowdBar, crowdMult);
  economy.append(row("gold-row", "Gold", goldValue), row("score-row", "Points", scoreValue));
  economy.append(streak, crowd);
  side.append(board, visit, economy);

  const turn = el("div", "hud-panel hud-turn", "turn");
  const turnName = el("div", "hud-turn-name", "turn-name");
  const turnFoot = el("div", "hud-turn-foot");
  const turnBoard = el("span", "hud-turn-board", "turn-board");
  const timer = el("div", "hud-timer", "visit-timer");
  const timerBar = el("div", "hud-timer-bar");
  const timerFill = el("div", "hud-timer-fill");
  timerBar.append(timerFill);
  const timerSecs = el("div", "hud-timer-secs", "timer-seconds");
  timer.append(timerBar, timerSecs);
  turnFoot.append(turnBoard, timer);
  const turnFirst = el("div", "hud-turn-first", "turn-first");
  turn.append(turnName, turnFirst, turnFoot);

  const help = el("div", "hud-help", "controls-hint");
  const prompts = el("div", "hud-prompts", "pad-prompts");
  prompts.hidden = true;

  const result = el("div", "hud-result", "result");
  const card = el("div", "hud-panel hud-card");
  const title = el("div", "hud-result-title", "result-title");
  const line = el("div", "hud-result-line", "result-line");
  const purse = el("div", "hud-result-purse", "result-purse");
  const spare = el("div", "hud-result-spare", "result-spare");
  const lastWord = el("div", "hud-last-word", "last-word");
  const lastFace = createPortraitFrame("last-word-portrait");
  const lastText = el("div", "hud-last-word-text", "last-word-text");
  lastWord.append(lastFace.element, lastText);
  lastWord.hidden = true;
  const stats = el("table", "hud-stats", "result-stats");
  const legs = el("div", "hud-result-legs", "result-legs");
  const action = button("hud-action", "result-action", "", options.onResultAction);
  card.append(title, line, purse, spare, lastWord, stats, legs, action);
  result.append(card);

  const right = el("div", "hud-right");
  const runBar = el("div", "hud-panel hud-run", "run-bar");
  const runLeg = el("div", "hud-run-leg", "run-leg");
  const runVenue = el("div", "hud-run-venue", "run-venue");
  const runNight = el("div", "hud-run-night", "run-night");
  const runRules = el("div", "hud-run-night", "run-rules");
  runBar.append(runNight, runLeg, runRules, runVenue);
  const twist = el("div", "hud-panel hud-twist", "twist");
  const twistHead = text(el("div", "hud-hazards-head"), "Twist");
  const twistTitle = twistTitleOf("hud-twist-name", "twist-name");
  const twistDetail = el("div", "hud-twist-detail", "twist-detail");
  twist.append(twistHead, twistTitle.element, twistDetail);
  const hazards = el("div", "hud-panel hud-hazards", "hazards");
  const hazardsHead = el("div", "hud-hazards-head");
  hazardsHead.textContent = "Hazards";
  const hazardList = el("ul", "hud-hazard-list", "hazard-list");
  hazards.append(hazardsHead, hazardList);
  const quirk = createQuirkPanel();
  const earned = createEarnedNotes();
  const hazardNotes = el("div", "hud-hazard-notes", "hazard-notes");
  right.append(runBar, twist, quirk.element, hazards, hazardNotes, earned.element);

  const screen = el("div", "hud-screen", "run-screen");
  const screenCard = el("div", "hud-panel hud-card hud-screen-card");
  const screenTitle = el("div", "hud-result-title", "screen-title");
  const screenLine = el("div", "hud-result-line", "screen-line");
  const screenFirst = el("div", "hud-screen-first", "screen-first");
  const summary = el("table", "hud-stats hud-summary", "run-summary");
  const pickCard = (risk: Risk): void => {
    // The card's button keeps the focus once it is hidden, where Space would press it again.
    if (document.activeElement instanceof HTMLElement && hud.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    options.onChooseOpponent?.(risk);
  };
  const choice = el("div", "hud-choice", "opponent-cards");
  const cards = (["riskier", "safer"] as const).map((risk) => opponentCard(risk, pickCard));
  choice.append(...cards.map((c) => c.button));
  const boss = createBossCard();
  const stepUp = button("hud-action", "step-up", "Step up to the oche", () => {
    // Once hidden it would keep the focus, where Space would press it again.
    stepUp.blur();
    options.onStepUp?.();
  });
  const summaryUncounted = el("div", "hud-menu-hint hud-daily-uncounted", "summary-uncounted");
  const summaryEarned = el("div", "hud-summary-earned", "summary-earned");
  /** The day the summary's button plays, after a daily run. */
  let dailyAgain: string | null = null;
  const summarySeed = createSeedBox("summary-seed");
  const screenButtons = el("div", "hud-screen-buttons");
  const newRun = button("hud-action", "summary-new-run", "New run", () => {
    if (dailyAgain === null) options.onNewRun?.("");
    else options.onStartDaily?.(dailyAgain);
  });
  const mainMenu = button("hud-action hud-action-quiet", "main-menu", "Main menu", () =>
    options.onQuitToMenu?.(),
  );
  screenButtons.append(newRun, mainMenu);
  screenCard.append(
    screenTitle,
    screenLine,
    screenFirst,
    choice,
    boss.element,
    stepUp,
    summary,
    summaryUncounted,
    summaryEarned,
    summarySeed.element,
    screenButtons,
  );
  screen.append(screenCard);

  const notice = el("div", "hud-panel hud-notice", "save-notice");
  const noticeText = el("div", "hud-notice-text", "save-notice-text");
  const noticeDismiss = button("hud-action hud-action-quiet", "save-notice-dismiss", "OK", () =>
    options.onDismissNotice?.(),
  );
  notice.append(noticeText, noticeDismiss);

  const callout = el("div", "hud-callout", "callout");
  callout.hidden = true;
  const calloutText = el("div", "hud-callout-text", "callout-text");
  callout.append(calloutText);

  const goldPop = el("div", "hud-gold-pop", "gold-pop");
  goldPop.hidden = true;

  const rival = createOpponentPlate();

  hud.append(side, turn, right, help, rival.element, goldPop, callout, result, screen);
  root.append(hud);
  /** The model on show, for Escape. */
  let current: HudModel | null = null;
  const shop = createShopPanel(hud, {
    onShop: (action) => options.onShop?.(action) ?? false,
    onLeave: () => options.onLeaveShop?.(),
    // The settings or the pause menu, open over the shop, take the keys.
    blocked: () => panel.isOpen() || current?.pause != null,
    onSkipLesson: () => options.onQuitToMenu?.(),
  });
  const lesson = createLessonPanel(hud, {
    onSkip: () => options.onQuitToMenu?.(),
    onNewRun: () => options.onNewRun?.(""),
    onBack: () => options.onBack?.(),
  });
  right.append(lesson.tip);
  const menus = createMenuPanel(hud, {
    onContinue: () => options.onContinueRun?.(),
    onNewRun: (seed) => options.onNewRun?.(seed),
    onConfirmNewRun: () => options.onConfirmNewRun?.(),
    onBack: () => options.onBack?.(),
    onResume: () => options.onResume?.(),
    onQuitToMenu: () => options.onQuitToMenu?.(),
    onSettings: () => panel.open(),
    onOpenBook: () => options.onOpenBook?.(),
    onCareer: options.onCareer,
    careerTile: options.careerTile,
    onStartLesson: () => options.onStartLesson?.(),
    onStartDaily: (day) => options.onStartDaily?.(day),
  });
  const daily = createDailyQuestion(hud, {
    onGoOn: () => options.onContinueDaily?.(),
    onStart: () => options.onConfirmNewRun?.(),
    onBack: () => options.onBack?.(),
  });
  const book = createRecordBook(hud, {
    onBack: () => options.onBack?.(),
    blocked: () => panel.isOpen(),
  });
  const styles = createStylePanel(hud, {
    onChoose: (style) => options.onChooseStyle?.(style),
    onTier: (tier) => options.onChooseTier?.(tier),
    onHints: (on) => options.onChooseHints?.(on),
    onBack: () => options.onBack?.(),
    blocked: () => panel.isOpen(),
  });
  const veil = el("div", "hud-veil", "settings-veil");
  veil.hidden = true;
  // The notice about the save shows over the screens, the menus and the veil behind the settings.
  hud.append(veil, notice, prompts);
  // The settings come after the shop and the menus, so their gear stays on top of them.
  const panel = createSettingsPanel(hud, options.settings, window, {
    onResetProgress: options.onResetProgress,
    resetRuns: options.resetRuns,
    onToggle: (open) => {
      if (open) menus.leaveCareer();
      options.onSettings?.(open);
    },
    listenPad: options.listenPad,
  });
  const focus = createFocusSystem({
    floating: notice,
    ...(options.onFocusMove === undefined ? {} : { onMove: options.onFocusMove }),
  });
  for (const layer of [
    // The notice itself, in a leg. Everywhere else its button is one of the screen's.
    { element: notice, shown: () => !notice.hidden },
    { element: result, shown: () => !result.hidden, first: () => action },
    {
      element: screen,
      shown: () => !screen.hidden,
      first: (to: MenuPress | null) => {
        const kind = current?.screen?.kind;
        if (kind === "boss") return stepUp;
        return kind === "summary" ? newRun : cards[to === "right" ? 1 : 0]?.button;
      },
    },
    shop.layer,
    lesson.layer,
    ...menus.layers.under,
    daily.layer,
    book.layer,
    styles.layer,
    menus.layers.over,
    panel.layer,
  ]) {
    focus.add(layer);
  }
  /** One step back from what is on show, short of pausing the leg, and whether there was one. */
  const goBack = (): boolean => {
    if (current === null) return false;
    if (panel.isOpen()) panel.back();
    else if (menus.leaveCareer()) return true;
    else if (current.pause !== null) options.onResume?.();
    else if (BACKED.has(current.screen?.kind)) options.onBack?.();
    else if (current.screen?.kind === "summary") options.onQuitToMenu?.();
    else return false;
    return true;
  };
  // Escape, and the keys the player put beside it, after the settings had their say: one that closed them
  // is spent.
  const onEscape = (e: KeyboardEvent): void => {
    if (e.repeat || e.defaultPrevented || panel.isOpen()) return;
    const pauses = isKey(e, "pause");
    if (isKey(e, "back") && goBack()) e.preventDefault();
    else if (pauses && current?.pause != null) options.onResume?.();
    else if (pauses && current?.pausable === true) options.onPause?.();
    else return;
    e.preventDefault();
  };
  window.addEventListener("keydown", onEscape);
  // The colours and the size of the writing are the root's, for what is drawn over the scene beside the HUD.
  const showLooks = (): void => {
    hud.dataset.reducedMotion = String(options.settings.reducedMotion());
    const { colours, textSize } = options.settings.get();
    root.dataset.colours = colours;
    root.dataset.textSize = textSize;
  };
  showLooks();
  const unsubscribe = options.settings.subscribe(showLooks);
  /**
   * The keys of the opponent cards: 1 and 2 pick. The settings, open over the cards, take the keys. On
   * a boss's announcement Enter steps up, and on a leg's result it goes on. Neither gives its button the
   * focus, which a click with the mouse must not leave there.
   */
  let choosing = false;
  let announcing = false;
  let finished = false;
  const onKey = (e: KeyboardEvent): void => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || panel.isOpen()) return;
    if ((announcing || finished) && isKey(e, "onward")) {
      // A focused button takes Enter as its own click.
      if (document.activeElement instanceof HTMLButtonElement) return;
      e.preventDefault();
      if (announcing) options.onStepUp?.();
      else options.onResultAction();
      return;
    }
    if (!choosing) return;
    const key = pickOf(e.code);
    const at = RISKS.find((risk) => RISK_KEYS[risk] === key);
    if (at === undefined) return;
    e.preventDefault();
    pickCard(at);
  };
  window.addEventListener("keydown", onKey);

  let last = "";
  let lastTimer = "";
  let lastCallout = "";
  let lastGold = "";
  let lastControls = "";
  return {
    controls(view) {
      const gamepad = view.device === "gamepad";
      focus.keep(gamepad);
      lesson.controls(view);
      const hint = hintOf(view);
      const waits = current !== null && (current.screen !== null || current.pause !== null);
      const back =
        panel.isOpen() ||
        menus.careerFailed() ||
        (waits && !NO_WAY_BACK.has(current?.screen?.kind));
      const book = current?.screen?.kind === "book" && current.pause === null;
      const pages = book || panel.isOpen();
      const shown = gamepad && (waits || panel.isOpen() || current?.result != null);
      const buttons = shown ? promptsOf(view.pad, { back, pages }) : [];
      const key = JSON.stringify([view.device, view.pad, hint, buttons, bindingsRevision()]);
      if (key === lastControls) return;
      lastControls = key;
      hud.dataset.device = view.device;
      panel.showControls(view.pad);
      for (const cap of hud.querySelectorAll<HTMLElement>(".hud-key[data-control]")) {
        cap.textContent = keyLabel(cap.dataset.control as Control);
      }
      for (const control of CAPPED) {
        hud.style.setProperty(`--pad-${control}`, JSON.stringify(padLabel(control, view.pad)));
      }
      help.textContent = hint.text;
      help.dataset.about = hint.about ?? "";
      prompts.hidden = !shown;
      prompts.replaceChildren(
        ...buttons.map((b) => {
          const prompt = el("span", "hud-prompt");
          prompt.append(text(el("kbd", "hud-key hud-pad-key"), b.button), text(el("span"), b.text));
          return prompt;
        }),
      );
    },
    settingsOpen: () => panel.isOpen(),
    press(press) {
      if (focus.press(press)) return;
      if (press === "back") goBack();
      if (press !== "pause" || panel.isOpen()) return;
      if (current?.pause != null) options.onResume?.();
      else if (current?.pausable === true) options.onPause?.();
    },
    gold(view) {
      const key =
        view === null
          ? ""
          : `${view.id}|${view.x.toFixed(4)}|${view.y.toFixed(4)}|${view.rise.toFixed(3)}|${view.opacity.toFixed(3)}`;
      if (key === lastGold) return;
      lastGold = key;
      goldPop.hidden = view === null;
      if (view === null) return;
      goldPop.textContent = view.text;
      goldPop.style.left = `${(view.x * 100).toFixed(3)}%`;
      goldPop.style.top = `${(view.y * 100).toFixed(3)}%`;
      goldPop.style.setProperty("--rise", view.rise.toFixed(3));
      goldPop.style.setProperty("--opacity", view.opacity.toFixed(3));
    },
    banter(view) {
      rival.say(view);
      // The result card's own words, if the opponent has any: it opens on the last of them.
      const last = view?.last === true ? view : null;
      lastWord.hidden = last === null;
      if (last === null || lastText.textContent === last.text) return;
      lastText.textContent = last.text;
      lastFace.show(last.speaker);
    },
    callout(view) {
      // Only what changed is written, so a callout that holds still costs nothing per frame.
      const key =
        view === null
          ? ""
          : `${view.id}|${view.enter.toFixed(3)}|${view.pop.toFixed(3)}|${view.leave.toFixed(3)}`;
      if (key === lastCallout) return;
      lastCallout = key;
      callout.hidden = view === null;
      if (view === null) return;
      callout.dataset.tone = view.tone;
      callout.dataset.you = String(view.you);
      calloutText.textContent = view.text;
      callout.style.setProperty("--enter", view.enter.toFixed(3));
      callout.style.setProperty("--pop", view.pop.toFixed(3));
      callout.style.setProperty("--leave", view.leave.toFixed(3));
    },
    update(model) {
      // The timer changes on most frames while the player aims, so it is drawn on its own, and the
      // rest is only rebuilt when something else changes.
      const timerKey = JSON.stringify(model.timer);
      if (timerKey !== lastTimer) {
        lastTimer = timerKey;
        drawTimer(model.timer);
      }
      current = model;
      const key = JSON.stringify({ ...model, timer: model.timer !== null });
      if (key === last) return;
      last = key;

      while (rows.length < model.players.length) {
        const row = el("div", "hud-player", `player-${rows.length}`);
        const who = el("div");
        const name = el("div", "hud-name");
        const legsWon = el("div", "hud-legs");
        who.append(name, legsWon);
        const score = el("div", "hud-score hud-chalk", `score-${rows.length}`);
        row.append(who, score);
        board.append(row);
        rows.push({ row, name, legs: legsWon, score });
      }
      rows.forEach((r, i) => {
        const p = model.players[i];
        r.row.hidden = p === undefined;
        if (p === undefined) return;
        r.row.dataset.active = String(p.active);
        r.row.dataset.you = String(p.you);
        r.name.textContent = p.name;
        // A run has one leg against each opponent, so it says who starts and counts none.
        const starts = p.first ? "Starts" : "";
        r.legs.textContent = p.legs === null ? starts : `Legs ${p.legs}`;
        r.legs.hidden = r.legs.textContent === "";
        r.score.textContent = count(p.score);
      });

      const v = model.visit;
      visit.hidden = model.result !== null;
      visitName.textContent = v.you ? "Your visit" : `${v.name}'s visit`;
      pips.replaceChildren(
        ...v.slots.map((_, i) => {
          const pip = el("span", "hud-pip");
          pip.dataset.full = String(i >= v.slots.length - v.dartsLeft);
          return pip;
        }),
      );
      pips.dataset.left = String(v.dartsLeft);
      slotBox.replaceChildren(
        ...v.slots.map((label) => {
          const slot = el("div", "hud-slot");
          slot.textContent = label;
          return slot;
        }),
      );
      total.textContent = count(v.total);
      status.hidden = v.status === null;
      status.dataset.status = v.status ?? "";
      status.textContent = STATUS[v.status ?? "none"];
      checkout.hidden = model.checkout === null;
      checkout.replaceChildren(
        ...(model.checkout === null
          ? []
          : [
              text(el("span", "hud-checkout-tag hud-badge hud-badge-brass"), "OUT"),
              ...model.checkout.map((label) => text(el("span", "hud-route"), label)),
            ]),
      );

      economy.hidden = model.economy === null;
      if (model.economy !== null) {
        const e = model.economy;
        goldValue.textContent = count(e.gold);
        scoreValue.textContent = count(e.score);
        streak.dataset.level = String(e.streak.level);
        streakPips.replaceChildren(
          ...Array.from({ length: e.streak.cap }, (_, i) => {
            const pip = el("span", "hud-pip hud-streak-pip");
            pip.dataset.full = String(i < e.streak.level);
            return pip;
          }),
        );
        streakMult.textContent = e.streak.multiplier;
        crowdFill.style.transform = `scaleX(${e.crowd.fraction.toFixed(4)})`;
        crowd.dataset.fraction = e.crowd.fraction.toFixed(2);
        crowdMult.textContent = e.crowd.multiplier;
      }

      turn.hidden = model.turn === null;
      turn.dataset.you = String(model.turn?.you ?? false);
      turnName.textContent =
        model.turn === null ? "" : model.turn.you ? "Your throw" : `${model.turn.name}'s throw`;
      turnFirst.hidden = (model.turn?.first ?? null) === null;
      turnFirst.textContent = model.turn?.first ?? "";
      turnBoard.hidden = (model.turn?.board ?? null) === null;
      turnBoard.textContent = model.turn?.board ?? "";

      // The screens each fill the screen: the title, the summary, the shop and the cards.
      const bossShown = model.screen?.kind === "boss";
      const choiceShown = model.screen?.kind === "choice" || bossShown;
      const summaryShown = model.screen !== null && !choiceShown;
      choosing = choiceShown && !bossShown && model.pause === null;
      announcing = bossShown && model.pause === null;
      // In the lesson the scoreboard comes up once there is something to count.
      side.hidden = summaryShown || choiceShown || model.lesson?.shows.score === false;
      economy.dataset.only = model.lesson === null ? "" : "gold";
      lesson.update(model.lesson, model.tip, model.screen);
      runBar.hidden = model.run === null || summaryShown;
      if (model.run !== null) {
        runLeg.textContent = model.run.leg;
        runVenue.textContent = model.run.venue;
        runNight.textContent = model.run.night;
        runRules.textContent = model.run.rules;
      }
      if (summaryShown || choiceShown) turn.hidden = true;

      twist.hidden = model.twist === null;
      twistTitle.show(model.twist);
      twistDetail.textContent = model.twist?.detail ?? "";

      quirk.update(model.quirk);

      hazards.hidden = model.hazards.length === 0 || summaryShown || choiceShown;
      const met = model.hazards.filter((h) => h.introduced);
      hazardNotes.hidden = hazards.hidden || met.length === 0;
      // They make way for a callout where it would reach them, which is up to the window's shape.
      if (model.called === null) delete hazardNotes.dataset.called;
      else hazardNotes.dataset.called = model.called;
      hazardNotes.replaceChildren(
        ...met.map((h) => {
          const note = el("p", "hud-panel hud-hazard-about", `hazard-about-${h.id}`);
          note.append(text(el("strong"), h.name), text(el("span"), h.description));
          return note;
        }),
      );
      hazardList.replaceChildren(
        ...model.hazards.map((h) => {
          const item = el("li", "hud-hazard", `hazard-${h.id}`);
          item.dataset.active = String(h.active);
          item.dataset.level = String(h.level);
          if (h.introduced) item.dataset.noted = "true";
          item.title = `${h.label}. ${h.description}`;
          const icon = el("span", "hud-hazard-icon");
          icon.append(hazardIcon(h.id));
          const name = text(el("span", "hud-hazard-name"), h.name);
          const level = el("span", "hud-hazard-level");
          level.setAttribute("aria-label", h.label);
          level.append(
            ...Array.from({ length: h.cap }, (_, i) => {
              const pip = el("span", "hud-hazard-pip");
              pip.dataset.full = String(i < h.level);
              return pip;
            }),
          );
          item.append(icon, name, level);
          return item;
        }),
      );

      shop.update(model.screen?.kind === "shop" ? model.screen : null);
      menus.update(model.screen, model.pause);
      veil.hidden = !model.held;
      hud.dataset.held = String(model.held);
      book.update(model.screen?.kind === "book" ? model.screen : null);
      styles.update(model.screen?.kind === "style" ? model.screen : null);
      daily.update(model.screen?.kind === "daily" ? model.screen : null);
      earned.update(model.earned);
      // Not over the pause menu or the settings, which can come up over the result.
      const over = model.result !== null && model.pause === null && !model.held;
      earned.element.dataset.over = String(over);
      const s = model.screen;
      screen.hidden = s?.kind !== "summary" && s?.kind !== "choice" && s?.kind !== "boss";
      if (s?.kind === "summary" || s?.kind === "choice" || s?.kind === "boss") {
        screen.dataset.kind = s.kind;
        screen.dataset.won = String(s.kind === "summary" && s.won);
        screenTitle.textContent = s.title;
        screenLine.textContent = s.line;
        summary.replaceChildren(
          ...(s.kind === "summary"
            ? s.rows.map((row) => {
                const tr = el("tr");
                tr.append(text(el("td"), row.label), text(el("td"), row.value));
                return tr;
              })
            : []),
        );
        screenFirst.hidden = s.kind === "summary";
        screenFirst.textContent = s.kind === "summary" ? "" : s.first;
        boss.element.hidden = s.kind !== "boss";
        stepUp.hidden = s.kind !== "boss";
        if (s.kind === "boss") boss.draw(s);
        choice.hidden = s.kind !== "choice";
        if (s.kind === "choice") {
          s.cards.forEach((c, i) => {
            cards[i]?.draw(c);
          });
        }
        const summaryOn = s.kind === "summary";
        summary.hidden = !summaryOn;
        const uncounted = summaryOn ? s.uncounted : null;
        summaryUncounted.hidden = uncounted === null;
        summaryUncounted.textContent = uncounted ?? "";
        summaryEarned.hidden = !summaryOn || s.earned.length === 0;
        summaryEarned.replaceChildren(
          ...(summaryOn ? s.earned : []).map((row) => {
            const line = el("div");
            line.append(text(el("b"), `${row.label}: `), row.value);
            return line;
          }),
        );
        const seed = summaryOn ? s.seed : null;
        summarySeed.element.hidden = seed === null;
        if (seed !== null) summarySeed.set(seed);
        screenButtons.hidden = !summaryOn;
        if (summaryOn) {
          newRun.textContent = s.again.label;
          dailyAgain = s.again.day;
        }
      }

      notice.hidden = model.notice === null;
      if (model.notice !== null) {
        notice.dataset.kind = model.notice.kind;
        noticeText.textContent = model.notice.text;
      }

      rival.update(model.opponent);

      help.hidden = model.result !== null || model.screen !== null || model.lesson !== null;
      result.hidden = model.result === null || model.screen !== null;
      finished = !result.hidden && model.pause === null;
      if (model.result !== null) {
        const r = model.result;
        result.dataset.won = String(r.won);
        title.textContent = r.title;
        line.textContent = r.line;
        purse.hidden = r.purse === null;
        purse.textContent = r.purse ?? "";
        spare.hidden = r.spare === null;
        spare.textContent = r.spare ?? "";
        const header = el("tr");
        header.append(...["", "Darts", "Average"].map((h) => text(el("th"), h)));
        stats.replaceChildren(
          header,
          ...r.rows.map((row) => {
            const tr = el("tr");
            tr.append(
              text(el("td"), row.name),
              text(el("td"), count(row.darts)),
              text(el("td"), row.average),
            );
            return tr;
          }),
        );
        legs.hidden = r.legs === null;
        legs.textContent = `Legs  ${r.legs ?? ""}`;
        action.textContent = r.action;
      }
    },
    dispose() {
      window.removeEventListener("keydown", onKey);
      unsubscribe();
      focus.dispose();
      window.removeEventListener("keydown", onEscape);
      menus.dispose();
      daily.dispose();
      book.dispose();
      styles.dispose();
      shop.dispose();
      panel.dispose();
      hud.remove();
      delete root.dataset.colours;
      delete root.dataset.textSize;
    },
  };

  function drawTimer(model: HudModel["timer"]): void {
    timer.hidden = model === null;
    if (model === null) return;
    timer.dataset.urgent = String(model.urgent);
    timerFill.style.transform = `scaleX(${model.fraction.toFixed(4)})`;
    timerSecs.textContent = `${model.seconds}s`;
  }
}

/** The screens there is no way back from, short of pausing. */
const NO_WAY_BACK: ReadonlySet<string | undefined> = new Set(["title", "shop", "choice", "boss"]);

/** The screens Escape goes back from. */
const BACKED: ReadonlySet<string | undefined> = new Set([
  "confirm",
  "daily",
  "style",
  "book",
  "lesson-end",
]);

/** The controls whose key caps say the gamepad's button instead, while it is in use. */
const CAPPED = ["onward", "reroll"] as const satisfies readonly Control[];

/** One opponent card: a button that picks it, drawn from a `HudCard`. */
function opponentCard(
  risk: Risk,
  onPick: (risk: Risk) => void,
): { readonly button: HTMLButtonElement; draw(card: HudCard): void } {
  const b = button("hud-opponent hud-cardstock", `card-${risk}`, "", () => onPick(risk));
  b.dataset.risk = risk;
  const head = el("div", "hud-opponent-head");
  const tag = el("span", "hud-opponent-tag");
  const key = el("span", "hud-opponent-key hud-key");
  head.append(tag, key);
  const who = el("div", "hud-opponent-who");
  const face = createPortraitFrame(`card-${risk}-portrait`);
  const about = el("div");
  const name = el("div", "hud-opponent-name", `card-${risk}-opponent`);
  const role = el("div", "hud-opponent-role", `card-${risk}-role`);
  const line = el("div", "hud-opponent-about", `card-${risk}-about`);
  about.append(name, role, line);
  who.append(face.element, about);
  const stats = el("div", "hud-opponent-stats", `card-${risk}-stats`);
  const habit = createHabitLine(`card-${risk}-habit`);
  const twist = el("div", "hud-opponent-twist");
  const twistTitle = twistTitleOf("hud-opponent-twist-name", `card-${risk}-twist`);
  const twistDetail = el("div", "hud-opponent-twist-detail", `card-${risk}-twist-detail`);
  const twistText = el("div", "hud-opponent-twist-text");
  twist.append(twistTitle.element, twistDetail, twistText);
  const reward = el("div", "hud-opponent-reward", `card-${risk}-reward`);
  b.append(head, who, stats, habit.element, twist, reward);
  return {
    button: b,
    draw(card) {
      tag.textContent = card.tag;
      key.textContent = card.key;
      name.textContent = card.opponent;
      face.show(card.character?.id ?? null);
      role.textContent = card.character?.role ?? "";
      line.textContent = card.character?.about ?? "";
      stats.replaceChildren(
        ...card.stats.map((s) => {
          const stat = el("span", "hud-opponent-stat");
          stat.append(text(el("span", "hud-opponent-stat-label"), s.label), s.value);
          return stat;
        }),
      );
      habit.show(card.habit);
      twistTitle.show(card.twist);
      twistDetail.textContent = card.twist.detail;
      twistText.textContent = card.twist.description;
      reward.textContent = card.reward;
      b.setAttribute(
        "aria-label",
        `${card.tag}: ${card.opponent}, ${card.character === null ? "" : `${lowerFirst(card.character.role)}, `}${card.stats.map((s) => `${s.label} ${s.value}`).join(", ")}. ${card.habit === null ? "" : `${card.habit.label}: ${card.habit.name}. ${card.habit.description} `}${card.twist.name}: ${card.twist.detail}. ${card.reward}.`,
      );
    },
  };
}

/** A twist's title: its icon, then its name. */
function twistTitleOf(
  className: string,
  testId: string,
): { readonly element: HTMLElement; show(twist: HudTwist | null): void } {
  const element = el("div", className);
  const icon = el("span", "hud-twist-icon");
  const name = el("span", "", testId);
  element.append(icon, name);
  let shown: string | null = null;
  return {
    element,
    show(twist) {
      name.textContent = twist?.name ?? "";
      if (shown === (twist?.id ?? null)) return;
      shown = twist?.id ?? null;
      icon.replaceChildren(...(twist === null ? [] : [twistIcon(twist.id)]));
    },
  };
}

/** A row of the economy panel: its label, then `parts`. */
function row(testId: string, label: string, ...parts: HTMLElement[]): HTMLElement {
  const r = el("div", "hud-econ-row", testId);
  r.append(text(el("span", "hud-econ-label"), label), ...parts);
  return r;
}

/** A button that takes the mouse, without the press reaching the game. */
function button(
  className: string,
  testId: string,
  label: string,
  onClick: () => void,
): HTMLButtonElement {
  const b = el("button", className, testId);
  b.type = "button";
  b.textContent = label;
  b.addEventListener("click", () => onClick());
  b.addEventListener("pointerdown", (e) => e.stopPropagation());
  return b;
}

const STATUS = {
  bust: "Bust",
  checkout: "Checkout",
  time: "Out of time",
  again: "Throws again",
  none: "",
} as const;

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
