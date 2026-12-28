import type { Career, MatchMode } from "../../core/career/types";
import { bindingsRevision, type Control, isKey, keyLabel, padLabel } from "../../platform/bindings";
import type { ControlsView, MenuPress } from "../../platform/controls";
import { onLeave } from "../../platform/leaving";
import type { SettingsStore } from "../../platform/settings";
import { FIXED_STEP_MS } from "../../render/loop";
import { SCREEN_GUARD_MS } from "../../render/run-scene";
import type { ListenPad } from "../binding-rows";
import { promptsOf } from "../controls-model";
import { createFocusSystem } from "../focus";
import { button, el, text } from "../menu-parts";
import { createSettingsPanel } from "../settings-panel";
import { calendarPage } from "./calendar-page";
import { nextSeed } from "./create-model";
import { createPage } from "./create-page";
import { drawPage } from "./draw-page";
import { drillPage } from "./drill-page";
import { createFades } from "./fades";
import { isSameCareer, type Kept, leftBehind, type Trouble } from "./keeper";
import { showCursor } from "./long-list";
import { matchPage } from "./match-page";
import { messagesPage } from "./messages-page";
import { moneyPage } from "./money-page";
import { stripOf } from "./office-model";
import { askOpen, officePage } from "./office-page";
import type { Hands, Page, PageView, Question } from "./page";
import { box, face, keepScrolled, line, rememberScrolled } from "./parts";
import { historyPage, playerPage } from "./player-page";
import { rankingsPage } from "./rankings-page";
import { endedSince } from "./results-model";
import { eventResultPage, matchResultPage } from "./results-page";
import type { CareerSource } from "./source";
import { lookIn } from "./source-look";
import { trainingPage } from "./training-page";
import "./career.css";

/**
 * The career's screens: one page at a time between a bar that says who the player is and where they stand,
 * and one that leads everywhere. It knows no scene and no save. What changes the career goes out through
 * `keep`, and a match at the board through `onMatch`.
 *
 * Escape and the gamepad's button for it go back page by page to the office, and from there out of the
 * career. The pages stay as they were left, so back is where the player was.
 *
 * The second of two quick presses was meant for what the first one was for, and must not play on, pay or drop
 * something the player hasn't seen there yet. So nothing on the page or in a question takes a press for
 * `SCREEN_GUARD_MS` once
 *
 * - another page has come up (`showPage`),
 * - time has gone by in the career (`arrive`),
 * - the focus has gone to another control without the player moving it (`moveFocus`), as with every question,
 * - what was pressed isn't under the press any more, now that the page is drawn anew (`change`), or
 * - the settings over the page have closed.
 *
 * Where a button is still there and only means something else after its press, such as "Enter" that is now
 * "Withdraw", or "Withdraw" that is for the next event now, it alone waits. Whoever presses a switch several
 * times, or one thing after another, loses no press. The bars at the top and the bottom stay where they are,
 * and always take one. The way back takes one press after another as far as the office.
 */
export interface Desk {
  /** Shows the controls of the device the player used last. Call it on every frame. */
  controls(view: ControlsView): void;
  press(press: MenuPress): void;
  /** A new frame: the player has seen what the last one had. Call it before the frame's presses. */
  seen(): void;
  /** Time goes by. */
  pass(dtMs: number): void;
  settingsOpen(): boolean;
  /** Goes to a page, as a press on the way there does. */
  go(page: Page): void;
  career(): Career | null;
  dispose(): void;
}

/** What there is to open: a career, none yet, or one that can't be opened now. */
export interface Opening {
  readonly career: Career | null;
  readonly note: string | null;
  readonly trouble: Trouble | null;
}

export interface DeskOptions extends Pick<CareerSource, "api" | "tour"> {
  readonly settings: SettingsStore;
  /** The career to go on with, or null to make a player first. */
  readonly career: Career | null;
  /** The seed of a new career. */
  readonly seed: string;
  /** Where it opens. The office by default. */
  readonly page?: Page;
  /**
   * Keeps the career, after every change. `fresh` is a new one, in the place of the one that was there. As the
   * page is left, `leftMs` says how long it may still wait for held files.
   */
  readonly keep?: (career: Career, fresh: boolean, leftMs?: () => number) => Kept;
  /** Said over the page from the start: what is wrong with the save. */
  readonly note?: string | null;
  /** What is saved instead of `career`, where that couldn't be saved before the player came here. */
  readonly saved?: Career | null;
  /** A career that found another one in its place, which `career` is: the player says which one goes on. */
  readonly refused?: Career | null;
  /** Whether it comes after the board or the title, which a second press may still be meant for. */
  readonly after?: boolean;
  /** Why the career that is there can't be opened. Then nobody new is made before the player says so. */
  readonly trouble?: Trouble | null;
  /** Tries again to open it. */
  readonly reopen?: () => Opening;
  /** Goes to the board with the career's match. Left out, matches can only be simulated. */
  readonly onMatch?: (career: Career) => void;
  /** Goes to the board with the career's drill. */
  readonly onDrill?: (career: Career) => void;
  /** Leaves the career for the title. */
  readonly onQuit?: () => void;
  readonly listenPad?: ListenPad;
  readonly onFocusMove?: () => void;
}

const NAV: readonly { readonly page: Page; readonly name: string }[] = [
  { page: { kind: "office" }, name: "Office" },
  { page: { kind: "calendar" }, name: "Calendar" },
  { page: { kind: "rankings" }, name: "Rankings" },
  { page: { kind: "draw" }, name: "Draws" },
  { page: { kind: "training" }, name: "Training" },
  { page: { kind: "money" }, name: "Money" },
  { page: { kind: "history" }, name: "You" },
];

/** For what has come up since the last frame. Its time only counts from the next one on (`seen`). */
const UNSEEN = Number.NEGATIVE_INFINITY;
/** What can have the focus on a page. */
const CONTROLS = 'button, input, select, [tabindex="0"]';
/** How far a press scrolls a page, as a share of what is in view. */
const PAGE_SCROLL = 0.4;

export function createDesk(root: HTMLElement, options: DeskOptions): Desk {
  const { api, tour, settings } = options;
  let career = options.career;
  let trouble = options.trouble ?? null;
  let seed = options.seed;
  /** What couldn't be saved, whether it is a new career, what is saved instead, and whether that is a newer game's. */
  let unsaved: {
    readonly career: Career;
    readonly fresh: boolean;
    readonly from: Career | null;
    readonly ahead?: boolean;
  } | null =
    options.saved === undefined || options.career === null
      ? null
      : { career: options.career, fresh: false, from: options.saved };
  let saved = options.saved === undefined ? options.career : options.saved;
  const hud = el("div", "hud career", "hud");
  const top = el("header", "career-top", "career-top");
  const stage = el("main", "career-stage");
  const nav = el("nav", "career-nav", "career-nav");
  nav.setAttribute("aria-label", "Career");
  const note = el("p", "career-note", "career-note");
  note.setAttribute("role", "status");
  const desk = box("career-desk", box("career-head", top, note), stage, nav);
  const ask = el("div", "hud-screen career-ask", "career-question");
  ask.hidden = true;
  const prompts = el("div", "hud-prompts", "pad-prompts");
  prompts.hidden = true;
  hud.append(desk, ask, prompts);
  const fades = createFades(desk);
  root.append(hud);

  /** The pages from the office to the one on show, as they were left. */
  let trail: { readonly page: Page; readonly view: PageView; step: number }[] = [];
  const here = (): PageView | undefined => trail.at(-1)?.view;

  const source = (): CareerSource => {
    if (career === null) throw new Error("there is no career yet");
    return { career, api, tour };
  };
  const make = (page: Page): PageView => {
    switch (page.kind) {
      case "office":
        return officePage(hands, page);
      case "messages":
        return messagesPage(hands, page);
      case "calendar":
        return calendarPage(hands, page);
      case "rankings":
        return rankingsPage(hands, page);
      case "draw":
        return drawPage(hands, page);
      case "match":
        return matchPage(hands, page);
      case "drill":
        return drillPage(hands, page);
      case "match-result":
        return matchResultPage(hands, page);
      case "event-result":
        return eventResultPage(hands, page);
      case "player":
        return playerPage(hands, page);
      case "history":
        return historyPage(hands, page);
      case "training":
        return trainingPage(hands, page);
      case "money":
        return moneyPage(hands, page);
    }
  };
  /** How long what came up to be read has been on show, or `UNSEEN`. */
  let upMs = SCREEN_GUARD_MS;
  /** The test ID of the one button that is new, or null for all that is on show. */
  let only: string | null = null;
  /** Whether what is new is a page on the way back, which the player has seen before. */
  let onWayBack = false;
  const isUnread = (): boolean => only === null && upMs < SCREEN_GUARD_MS;
  /**
   * The buttons look off for as long as they take no press, and come on in the second half of that. A slow
   * computer's frames can make it longer. It is only a look: they keep the focus, and nothing is read out again.
   */
  const setUp = (ms: number, button: string | null = null): void => {
    upMs = ms;
    only = ms < SCREEN_GUARD_MS ? button : null;
    if (ms === UNSEEN) onWayBack = false;
    hud.dataset.unread = String(isUnread());
    for (const b of stage.querySelectorAll<HTMLElement>("[data-unread]")) delete b.dataset.unread;
    if (only !== null) onStage(only)?.setAttribute("data-unread", "true");
    hud.style.setProperty("--come-on", String(Math.max(0, (2 * ms) / SCREEN_GUARD_MS - 1)));
  };
  const onStage = (id: string): HTMLElement | null =>
    stage.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  /** What a button says it does, and to what. */
  const wordsOf = (b: HTMLElement): string => b.getAttribute("aria-label") ?? b.textContent ?? "";
  /** The button of a page or a question whose press is being handled now, as it was before. */
  let underPress: {
    readonly id: string;
    readonly words: string;
    readonly onPage: boolean;
    /** Where the mouse pressed it, or else its middle. */
    readonly x: number;
    readonly y: number;
  } | null = null;
  /** Whether the press under way would press `b`, too. */
  const isUnderPress = (b: HTMLElement): boolean => {
    if (underPress === null) return false;
    const { x, y } = underPress;
    const { left, right, top, bottom } = b.getBoundingClientRect();
    return x >= left && x <= right && y >= top && y <= bottom;
  };
  /**
   * Puts the focus where the player didn't move it. The next press may not be meant for what is there, unless
   * that is what was just pressed, drawn anew.
   */
  const moveFocus = (to: HTMLElement | null | undefined): void => {
    const { activeElement } = document;
    if (to != null && to === activeElement) return;
    const from =
      underPress?.id ?? (activeElement instanceof HTMLElement ? activeElement.dataset.testid : "");
    to?.focus();
    if (to == null || to.dataset.testid !== from) setUp(UNSEEN);
  };
  // A press of the mouse, of a key or of the gamepad: they all end in a click. The bars stand where they
  // were, so a press on them is meant.
  const onClick = (e: MouseEvent): void => {
    if (!(e.target instanceof Element)) return;
    const onPage = stage.contains(e.target);
    if (!onPage && !ask.contains(e.target)) return;
    const b = e.target.closest("button");
    const id = b?.dataset.testid ?? "";
    if (isUnread() || (only !== null && id === only)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (b === null) {
      underPress = null;
      return;
    }
    const box = b.getBoundingClientRect();
    // A key or the gamepad has no place of its own.
    const [x, y] =
      e.detail > 0
        ? [e.clientX, e.clientY]
        : [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
    underPress = { id, words: wordsOf(b), onPage, x, y };
  };
  hud.addEventListener("click", onClick, { capture: true });
  // The long lists take these keys themselves, without a click. Whoever writes or picks something goes on.
  desk.addEventListener(
    "keydown",
    (e) => {
      if (!isUnread() || (e.key !== "Enter" && e.key !== " ")) return;
      if (!(e.target instanceof Element) || !stage.contains(e.target)) return;
      if (e.target.matches("input, select")) return;
      e.preventDefault();
      e.stopPropagation();
    },
    { capture: true },
  );
  hud.addEventListener("click", () => {
    underPress = null;
  });
  const say = (words: string | null): void => {
    note.hidden = words === null;
    text(note, words ?? "");
  };
  say(options.note ?? null);
  /** Takes over a career that has changed, and keeps it. Says whether it still is the one to go on with. */
  const take = (next: Career, fresh: boolean, leftMs?: () => number): boolean => {
    const over = fresh || unsaved?.fresh === true;
    const kept = options.keep?.(next, over, leftMs);
    career = kept?.career ?? next;
    if (kept === undefined) return true;
    say(kept.note);
    if (kept.saved) [unsaved, saved] = [null, career];
    else {
      const from = leftBehind(career, over, saved);
      unsaved = { career, fresh: over, from, ahead: kept.ahead === true };
    }
    if (kept.career === undefined) return true;
    // Another window has the career. The player sees where it stands, and may have to choose.
    enter();
    if (kept.asks === true) askWhich(next);
    return false;
  };
  /** Another window's career is there, and `mine` is new or has more to it that is saved nowhere. */
  const askWhich = (mine: Career): void => {
    const you = (of: Career): string => stripOf({ career: of, api, tour }).name;
    if (career === null) return;
    const when = ({ world }: Career): string => `season ${world.season}, week ${world.week}`;
    if (isSameCareer(career, mine)) {
      openQuestion({
        title: "Which one goes on?",
        text: `Your career went on in another window, to ${when(career)}. Here it is ${when(mine)}, and not all of that is saved. Only one of them can stay.`,
        close: "Go on with the other window's",
        answers: [
          {
            id: "replace",
            name: "Go on with this window's",
            text: "What was played in the other one is gone then.",
            pick() {
              if (take(mine, true)) enter();
            },
          },
        ],
      });
      return;
    }
    openQuestion({
      title: "There is a career already",
      text: `Another window has one: ${you(career)}, ${when(career)}. It stays unless ${you(mine)} takes its place.`,
      close: `Go on with ${you(career)}`,
      answers: [
        {
          id: "replace",
          name: `Go on with ${you(mine)}`,
          text: "The other career is gone then.",
          pick() {
            if (take(mine, true)) enter();
          },
        },
      ],
    });
  };
  /** Leaves for the title. What isn't saved is tried once more, and nothing is dropped without asking. */
  const quit = (): void => {
    if (options.onQuit === undefined) return;
    if (unsaved !== null) {
      // If another window has the career, the player sees that before they go.
      if (!take(unsaved.career, false)) return;
      // From the page that makes somebody new, back to who is still there.
      if (nav.hidden) enter();
      else showPage(false);
    }
    if (unsaved === null) {
      options.onQuit();
      return;
    }
    const { from, ahead = false } = unsaved;
    const saves =
      from === null
        ? "Nothing of it is. If you go now, it's gone."
        : `What is saved is at season ${from.world.season}, week ${from.world.week}. If you go now, you come back to that, and the rest is gone.`;
    openQuestion({
      title: "Your career isn't saved",
      text: ahead
        ? "A newer version of the game has a career here now, and only that version can open it. If you go now, you can't come back to this one."
        : saves,
      close: "Stay here",
      answers: [
        { id: "again", name: "Try to save it again", pick: quit },
        { id: "drop", name: "Go to the title without it", pick: () => options.onQuit?.() },
      ],
    });
  };
  /** Puts what scrolls on a page back to where it was as the page left the stage: the browser forgets it. */
  const scrolled = new WeakMap<HTMLElement, () => void>();
  const showPage = (focus: boolean): void => {
    const now = trail.at(-1);
    if (now === undefined) return;
    const { view, page } = now;
    const comesUp = view.element.parentElement !== stage;
    if (comesUp) {
      const old = stage.firstElementChild;
      if (old instanceof HTMLElement) scrolled.set(old, rememberScrolled(old));
      stage.replaceChildren(view.element);
      scrolled.get(view.element)?.();
      setUp(UNSEEN);
    }
    const step = career?.step ?? 0;
    if (now.step !== step) {
      now.step = step;
      keepScrolled(view.element, view.draw);
      // It may have changed the career, and found another window's: then that one is on show already.
      if (trail.at(-1) !== now) return;
    }
    if (comesUp) showCursor(view.element);
    hud.dataset.page = page.kind;
    drawTop(view.title);
    for (const [i, b] of tabs.entries()) {
      b.setAttribute("aria-current", NAV[i]?.page.kind === page.kind ? "page" : "false");
    }
    if (focus) moveFocus(view.first());
  };

  /** Says whether it still is the career it was, which another window may have gone on with. */
  const change = (to: (career: Career) => Career): boolean => {
    if (career === null) return false;
    const next = to(career);
    if (next === career) return true;
    if (!take(next, false)) return false;
    // Every page of the trail is drawn anew as it is shown again (`step`).
    showPage(false);
    if (underPress?.onPage === true && !isUnread()) {
      const { id, words } = underPress;
      const now = onStage(id);
      if (now === null || !isUnderPress(now)) setUp(UNSEEN);
      else if (wordsOf(now) !== words) setUp(UNSEEN, id);
    }
    return true;
  };
  const go = (page: Page): void => {
    if (page.kind === "office") trail = trail.slice(0, 1);
    // From the bar the way back is to the office, however far the player has gone.
    else trail = [...trail, { page, view: make(page), step: -1 }];
    showPage(true);
  };
  const back = (): void => {
    if (trail.length <= 1) {
      quit();
      return;
    }
    trail = trail.slice(0, -1);
    showPage(true);
    onWayBack = true;
  };
  /** Where the career has got to after a match or a step of the week: its result, or the office. */
  const arrive = (before: Career, match = false): void => {
    if (career === null) return;
    trail = trail.slice(0, 1);
    if (match) {
      go({ kind: "match-result" });
      return;
    }
    // All that ended since, however many weeks that was.
    const events = endedSince(source(), before.world);
    if (events.length > 0) go({ kind: "event-result", events });
    else showPage(true);
    setUp(UNSEEN);
  };
  /** On to the next tournament. A stop in the pub league's break says why, and what there is to do. */
  const playOn = (): void => {
    if (career === null) return;
    const before = career;
    if (!change((c) => api.goToNextEvent(c))) return;
    arrive(before);
    if (trail.length === 1 && api.waiting(career).kind === "week") askOpen(hands, playOn);
  };
  const hands: Hands = {
    source,
    change,
    go,
    back,
    board: options.onMatch !== undefined,
    goOn() {
      if (career === null) return;
      const before = career;
      const waiting = api.waiting(career);
      if (waiting.kind === "match") go({ kind: "match" });
      else if (waiting.kind === "drill") go({ kind: "drill" });
      else if (waiting.kind === "message") {
        go({ kind: "messages", message: waiting.message.id });
      } else if (waiting.kind === "week") {
        if (change((c) => api.goOn(c))) arrive(before);
      }
    },
    skip() {
      if (career === null) return;
      if (!askOpen(hands, playOn)) playOn();
    },
    takeOn(mode: MatchMode) {
      if (career === null) return;
      const before = career;
      // A match at the board already goes on there. It isn't taken on again, but another window may have
      // played it since, which only a save finds out.
      const taken = mode !== "simulate" && career.match !== null;
      if (taken ? !take(career, false) : !change((c) => api.takeOn(c, mode))) return;
      if (career.match !== null) options.onMatch?.(career);
      else arrive(before, true);
    },
    practise(slot, partner) {
      if (career === null) return;
      // As with a match: one that is at the board already may be over in another window.
      const begun = career.drill !== null;
      if (begun ? !take(career, false) : !change((c) => api.startDrill(c, slot, partner))) return;
      if (career.drill !== null) options.onDrill?.(career);
    },
    startAnew() {
      seed = nextSeed(options.seed, career?.world.seed ?? null);
      career = null;
      enter();
      moveFocus(here()?.first());
    },
    ask: (question) => openQuestion(question),
    focus: moveFocus,
  };

  const drawTop = (title: string): void => {
    if (career === null) {
      top.replaceChildren(
        ...(options.onQuit === undefined ? [] : [backButton()]),
        text(el("h1", "career-title"), title),
      );
      return;
    }
    const strip = stripOf(source());
    const office = trail.length === 1;
    const you = career.world.playerId ?? 0;
    const who = box(
      "career-you",
      face("you", lookIn(source(), you), "career-you-face"),
      box(
        "career-you-text",
        text(el("h1", "career-title", "career-you-name"), strip.name),
        line(strip.nickname === "" ? strip.about : `“${strip.nickname}”, ${strip.about}`),
      ),
    );
    const place = el("div", "career-stand", "career-place");
    place.append(
      line(strip.placeLabel, "career-label"),
      box("career-stand-value", text(el("span"), strip.place)),
    );
    if (strip.move !== null) {
      const move = text(el("span", "career-move", "career-move"), strip.move.text);
      move.dataset.tone = strip.move.tone;
      place.lastElementChild?.append(move);
    }
    const money = el("div", "career-stand", "career-balance");
    money.append(
      line(strip.balanceLabel, "career-label"),
      box("career-stand-value", text(el("span"), strip.balance)),
    );
    top.replaceChildren(
      ...(office ? [who] : [backButton(), text(el("h1", "career-title", "career-title"), title)]),
      box("career-stands", place, money),
    );
  };
  const backButton = (): HTMLElement =>
    button("hud-action hud-action-quiet career-back", "career-back", "Back", back);

  const tabs = NAV.map(({ page, name }) => {
    const b = button("career-nav-button", `career-nav-${page.kind}`, name, () => {
      trail = trail.slice(0, 1);
      go(page);
    });
    nav.append(b);
    return b;
  });
  if (options.onQuit !== undefined) {
    nav.append(button("career-nav-button career-leave", "career-leave", "To the title", quit));
  }

  /** What was pressed last on the page: a question that it opened gives the focus back to it. */
  let pressed: HTMLElement | null = null;
  desk.addEventListener(
    "click",
    (e) => {
      pressed = e.target instanceof Element ? e.target.closest<HTMLElement>("button") : null;
    },
    { capture: true },
  );
  /** Gives the focus back after a question, to what opened it, also when it has been drawn anew. */
  const focusBack = (): void => {
    const id = pressed?.dataset.testid ?? "";
    const again =
      pressed?.isConnected === true
        ? pressed
        : desk.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    moveFocus(again ?? here()?.first());
  };

  const openQuestion = (question: Question): void => {
    const card = el("div", "hud-panel career-ask-card");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", question.title);
    const list = el("div", "career-answers hud-scrolls career-fades");
    for (const answer of question.answers) {
      const b = button("career-answer", `career-answer-${answer.id}`, "", () => {
        const page = here();
        ask.hidden = true;
        ask.replaceChildren();
        answer.pick();
        // It may have led somewhere else, or to the next question.
        if (ask.hidden && here() === page) focusBack();
      });
      b.disabled = answer.off === true;
      b.dataset.picked = String(answer.picked === true);
      if (answer.on !== undefined) {
        b.setAttribute("role", "switch");
        b.setAttribute("aria-checked", String(answer.on));
      }
      b.append(
        text(el("span", "career-answer-name"), answer.name),
        text(el("span", "career-answer-text"), answer.text ?? ""),
        text(el("span", "career-answer-also"), answer.also ?? ""),
      );
      list.append(b);
    }
    const close = button(
      "hud-action hud-action-quiet",
      "career-ask-close",
      question.close ?? "Leave it",
      () => closeQuestion(),
    );
    card.append(text(el("h2", "career-heading"), question.title), line(question.text), list, close);
    ask.replaceChildren(card);
    ask.hidden = false;
    const first = list.querySelector<HTMLElement>("[data-picked=true]:not(:disabled)") ?? close;
    moveFocus(first);
    // It may be the same question again, after a switch in it.
    if (underPress !== null && !isUnderPress(first)) setUp(UNSEEN);
  };
  const closeQuestion = (): void => {
    ask.hidden = true;
    ask.replaceChildren();
    focusBack();
  };
  // A press beside the card puts the question away.
  ask.addEventListener("click", (e) => {
    if (e.target === ask) closeQuestion();
  });

  /**
   * Scrolls the page where up or down would leave it, or go round to its other end, with more of it that
   * way: there is something to read above its first button and under its last one, too. One without any
   * scrolls from wherever the focus is.
   */
  const scrollPage = (press: MenuPress): boolean => {
    const page = here()?.element;
    if ((press !== "up" && press !== "down") || page?.matches(".hud-scrolls") !== true)
      return false;
    const own = [...page.querySelectorAll<HTMLElement>(CONTROLS)].filter(
      (e) => !e.hasAttribute("disabled") && e.getClientRects().length > 0,
    );
    const from = document.activeElement;
    if (own.length > 0 && (from === null || !page.contains(from))) return false;
    const at = from?.getBoundingClientRect();
    const further = own.some((e) => {
      const box = e.getBoundingClientRect();
      if (at === undefined || box.left >= at.right || box.right <= at.left) return false;
      return press === "down" ? box.top >= at.bottom - 1 : box.bottom <= at.top + 1;
    });
    if (further) return false;
    const before = page.scrollTop;
    page.scrollTop += (press === "down" ? PAGE_SCROLL : -PAGE_SCROLL) * page.clientHeight;
    return Math.abs(page.scrollTop - before) >= 1;
  };

  const panel = createSettingsPanel(hud, settings, window, {
    listenPad: options.listenPad,
    // What stood under it is there again.
    onToggle(open) {
      if (!open) setUp(UNSEEN);
    },
  });
  const focus = createFocusSystem(
    options.onFocusMove === undefined ? {} : { onMove: options.onFocusMove },
  );
  focus.add({
    // With the gear of the settings, which stands beside the desk.
    element: hud,
    shown: () => true,
    first: () => here()?.first() ?? null,
    press: (press) => here()?.press?.(press) === true || scrollPage(press),
  });
  focus.add({ element: ask, shown: () => !ask.hidden });
  focus.add(panel.layer);

  const goBack = (): void => {
    if (panel.isOpen()) panel.back();
    else if (isUnread() && !(onWayBack && trail.length > 1)) return;
    else if (!ask.hidden) closeQuestion();
    else back();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.repeat || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
    if (panel.isOpen()) return;
    const { activeElement } = document;
    const typing = activeElement instanceof HTMLInputElement && activeElement.type === "text";
    if (isKey(e, "back")) goBack();
    else if (!ask.hidden || typing) return;
    else if (isKey(e, "onward") && !(activeElement instanceof HTMLButtonElement)) {
      if (!onward()) return;
    } else if (isKey(e, "reroll")) {
      if (here()?.press?.("reroll") !== true) return;
    } else return;
    e.preventDefault();
  };
  /** The key for the way on, in the office only: elsewhere it belongs to the page. */
  const onward = (): boolean => {
    if (trail.length !== 1 || career === null || isUnread()) return false;
    hands.goOn();
    return true;
  };
  window.addEventListener("keydown", onKey);

  const showLooks = (): void => {
    hud.dataset.reducedMotion = String(settings.reducedMotion());
    const { colours, textSize } = settings.get();
    root.dataset.colours = colours;
    root.dataset.textSize = textSize;
    fades.mark();
  };
  showLooks();
  const unsubscribe = settings.subscribe(showLooks);

  /** Shows the career as it stands now, or who makes one. */
  const enter = (): void => {
    nav.hidden = career === null;
    if (career === null && trouble !== null) {
      trail = [{ page: { kind: "office" }, view: troublePage(trouble), step: -1 }];
    } else if (career === null) {
      const view = createPage(seed, {
        onStart(player) {
          if (take(api.create(player), true)) enter();
        },
      });
      trail = [{ page: { kind: "office" }, view, step: -1 }];
    } else
      trail = [{ page: { kind: "office" }, view: officePage(hands, { kind: "office" }), step: -1 }];
    showPage(false);
    if (career === null) hud.dataset.page = "create";
  };
  const troublePage = (now: Trouble): PageView => {
    const again = button("hud-action", "career-again", "Try again", () => {
      const opening = options.reopen?.();
      if (opening === undefined) return;
      ({ career, trouble } = opening);
      saved = career;
      enter();
      say(trouble === null ? opening.note : "Still no luck.");
      moveFocus(here()?.first());
    });
    const anew = button("career-link", "career-trouble-anew", "Start a new career", () =>
      openQuestion({
        title: "Somebody new?",
        text: "The career that can't be read makes room for them as soon as they begin.",
        answers: [
          {
            id: "anew",
            name: "Start a new career",
            pick() {
              trouble = null;
              hands.startAnew();
            },
          },
        ],
      }),
    );
    return {
      element: box(
        "career-trouble",
        text(el("h2", "career-heading", "career-trouble"), now.title),
        line(now.text),
        box("career-actions", again, ...(now.anew ? [anew] : [])),
      ),
      title: "Career",
      draw() {},
      first: () => again,
    };
  };
  enter();
  if (career !== null && options.page !== undefined && options.page.kind !== "office") {
    go(options.page);
    (document.activeElement as HTMLElement | null)?.blur();
  }
  setUp(options.after === true ? UNSEEN : SCREEN_GUARD_MS);

  if (options.refused != null) askWhich(options.refused);
  // What isn't saved yet gets its last chance as the page is left.
  const stayed = onLeave(window, "run", (leftMs) => {
    if (unsaved !== null) take(unsaved.career, false, leftMs);
  });

  let lastControls = "";
  return {
    controls(view) {
      const gamepad = view.device === "gamepad";
      focus.keep(gamepad);
      const pages = panel.isOpen() || (ask.hidden && here()?.pages === true);
      const buttons = gamepad ? promptsOf(view.pad, { back: true, pages }) : [];
      const key = JSON.stringify([view.device, view.pad, buttons, bindingsRevision(), hud.dataset]);
      if (key === lastControls) return;
      lastControls = key;
      hud.dataset.device = view.device;
      panel.showControls(view.pad);
      for (const cap of hud.querySelectorAll<HTMLElement>(".hud-key[data-control]")) {
        cap.textContent = keyLabel(cap.dataset.control as Control);
      }
      for (const control of ["onward", "reroll"] as const) {
        hud.style.setProperty(`--pad-${control}`, JSON.stringify(padLabel(control, view.pad)));
      }
      prompts.hidden = !gamepad;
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
    seen() {
      // The step under way may have begun before.
      if (upMs === UNSEEN) setUp(-FIXED_STEP_MS, only);
    },
    pass(dtMs) {
      if (upMs < SCREEN_GUARD_MS) setUp(upMs + dtMs, only);
    },
    settingsOpen: () => panel.isOpen(),
    press(press) {
      if (focus.press(press)) return;
      if (press === "back") goBack();
      else if (press === "onward" && ask.hidden && !panel.isOpen()) onward();
    },
    go,
    career: () => career,
    dispose() {
      window.removeEventListener("keydown", onKey);
      stayed();
      unsubscribe();
      fades.dispose();
      focus.dispose();
      panel.dispose();
      hud.remove();
      delete root.dataset.colours;
      delete root.dataset.textSize;
    },
  };
}
