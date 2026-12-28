import type { EventId } from "../../core/career/tour/types";
import { button, el, text } from "../menu-parts";
import {
  automaticOf,
  type EventLook,
  type EventView,
  eventOf,
  monthNow,
  monthOf,
  monthsOf,
  type SheetMonth,
  sheetOf,
} from "./calendar-model";
import { createMonthSheet } from "./month-sheet";
import type { Hands, PageMaker } from "./page";
import { box, createTabs, figures, fillCard, line, picker, table } from "./parts";
import { type PastView, seasonsIn } from "./past-event";
import { planIn } from "./source";

const LEGEND: readonly { readonly look: EventLook; readonly name: string }[] = [
  { look: "entered", name: "You're in" },
  { look: "open", name: "Open to you" },
  { look: "blocked", name: "Not right now" },
  { look: "major", name: "Major" },
  { look: "closed", name: "Not for you" },
  { look: "over", name: "Over" },
];

/** The season's calendar, a month to a sheet, and beside it the event the cursor is on, with the button that enters it. */
export const calendarPage: PageMaker<"calendar"> = (hands, page) => {
  const element = el("div", "career-split career-calendar", "career-calendar");
  const asked = page.event === undefined ? null : planIn(hands.source(), page.event);
  let picked: EventId | null = asked?.id ?? null;
  let onlyYours = false;
  let month: SheetMonth = asked === null ? monthNow(hands.source()) : monthOf(asked);
  /** The month on show, so that one that is only drawn anew stays where it is scrolled to. */
  let shown = "";
  const turnTo = (to: number): void => {
    // The tabs are this season's, or an earlier one's. Only a letter leads to a sheet of the next.
    month = { season: Math.min(month.season, hands.source().career.world.season), month: to };
    draw();
  };
  const months = monthsOf(hands.source());
  const tabs = createTabs(
    "Months",
    "career-month",
    months.map(({ name }, i) => ({ id: String(i), name: name.slice(0, 3) })),
    (id) => turnTo(Number(id)),
  );
  tabs.element.classList.add("career-months");
  for (const [i, tab] of [...tabs.element.querySelectorAll("button")].entries()) {
    const { name, major } = months[i] ?? { name: "", major: false };
    tab.setAttribute("aria-label", major ? `${name}, with a major` : name);
    tab.dataset.major = String(major);
  }
  const side = el("aside", "career-side hud-scrolls career-fades", "career-event");
  const sheet = createMonthSheet({
    testId: "career-events",
    label: "Calendar",
    onCursor: ({ event }) => {
      picked = event;
      const view = eventOf(hands.source(), event);
      fillCard(side, event, view === null ? [] : eventCard(hands, view));
    },
    // Enter on a bar leads to its button. So does the arrow to the right, from the last event of a week.
    onOpen: () => hands.focus(side.querySelector<HTMLElement>("button")),
    onTurn: (by) => tabs.turn(by === 1 ? "pageRight" : "pageLeft"),
  });
  const only = button("career-link career-only", "career-only-yours", "Only what's for you", () => {
    onlyYours = !onlyYours;
    draw();
  });
  only.setAttribute("role", "switch");
  const seasonsStand = el("div", "career-seasons-stand");
  /** The seasons to look back at. There is nothing to pick in the first one. */
  const drawSeasons = (): void => {
    const { season } = hands.source().career.world;
    const all = seasonsIn(hands.source());
    seasonsStand.hidden = all.length < 2;
    const now = Math.min(month.season, season);
    const stands = `${all.join(" ")}`;
    if (seasonsStand.dataset.seasons !== stands) {
      seasonsStand.dataset.seasons = stands;
      seasons = picker(
        "Season",
        "career-calendar-season",
        all.map((n) => ({ id: String(n), name: n === season ? `${n}, now` : String(n) })),
        String(now),
        (id) => {
          month = { season: Number(id), month: month.month };
          draw();
        },
      );
      seasonsStand.replaceChildren(seasons.row);
    }
    seasons?.pick(String(now));
  };
  let seasons: ReturnType<typeof picker<string>> | null = null;
  const automatic = button(
    "career-link career-automatic",
    "career-automatic",
    "Entered by itself",
    () => askAutomatic(hands),
  );
  const draw = (): void => {
    const view = sheetOf(hands.source(), month, onlyYours);
    const now = `${month.season} ${month.month}`;
    tabs.show(String(month.month));
    drawSeasons();
    only.setAttribute("aria-checked", String(onlyYours));
    const at = view.events.findIndex(({ event }) => event === picked);
    sheet.show(view, at >= 0 ? at : view.now, now === shown);
    shown = now;
    if (view.empty !== null) {
      fillCard(side, "", [line(view.empty, "career-empty", "career-calendar-empty")]);
    }
  };
  element.append(
    box(
      "career-main career-plain",
      box("career-month-sheet-stand", tabs.element, sheet.element),
      box("career-month-sheet-foot", legend(), seasonsStand, only, automatic),
    ),
    side,
  );
  return {
    element,
    title: "Calendar",
    draw,
    pages: true,
    first: () => sheet.control,
    press(press) {
      if (document.activeElement === sheet.control && sheet.press(press)) return true;
      return tabs.turn(press);
    },
  };
};

/** What the bars look like. Whoever only hears them is told with each. */
function legend(): HTMLElement {
  const list = el("div", "career-legend", "career-legend");
  list.setAttribute("aria-hidden", "true");
  for (const { look, name } of LEGEND) {
    const bar = el("span", "career-event-bar");
    bar.dataset.look = look;
    bar.dataset.major = String(look === "major");
    list.append(box("career-legend-entry", bar, text(el("span"), name)));
  }
  return list;
}

/** The kinds of events the player is entered for without doing anything, each to be switched. */
function askAutomatic(hands: Hands, at?: string): void {
  hands.ask({
    title: "Entered by itself",
    text: "Some weeks ahead, when there is money for it. What you're in already stays until you withdraw.",
    close: "Done",
    answers: automaticOf(hands.source()).map((row) => ({
      id: row.id,
      name: row.name,
      also: row.on ? "Yes" : "No",
      on: row.on,
      picked: row.id === at,
      pick() {
        const change = hands.change((c) => hands.source().api.setPlan(c, { enter: row.next }));
        // With another window's career there may be another question now.
        if (change) askAutomatic(hands, row.id);
      },
    })),
  });
}

function eventCard(hands: Hands, view: EventView): readonly HTMLElement[] {
  const actions = el("div", "career-actions");
  if (view.button !== null) {
    const leave = view.action === "leave";
    const b = button(
      leave ? "hud-action hud-action-quiet" : "hud-action",
      "career-enter",
      view.button,
      () =>
        hands.change((c) => {
          const { api } = hands.source();
          return leave ? api.leave(c, view.event) : api.enter(c, view.event);
        }),
    );
    b.disabled = !view.can;
    // The next event may stand here after it, with the same button.
    b.setAttribute("aria-label", view.label ?? view.button);
    actions.append(b);
  }
  const { draw, past } = view;
  if (draw !== null) {
    actions.append(
      button("hud-action hud-action-quiet", "career-event-draw", "The draw", () =>
        hands.go({ kind: "draw", event: draw }),
      ),
    );
  }
  if (past !== null && past.title !== null) return [...pastCard(view, past, actions)];
  return [
    text(el("h2", "career-heading", "career-event-title"), view.name),
    line(view.text, "career-note", "career-event-text"),
    ...(view.cost === null ? [] : [line(view.cost, "career-quiet", "career-event-cost")]),
    actions,
    figures(view.facts, "career-event-facts"),
    table(
      ["Round", "Day", "Length", "Loser gets"],
      [
        ...view.rounds.map((r) => ({ cells: [r.name, r.when, r.length, r.pays] })),
        { cells: ["Winner", "", "", view.winner] },
      ],
      "career-event-rounds",
      "career-event-rounds",
    ),
  ];
}

/** An event the player was in, once it is over: how far they got, what it brought, and every match. */
function pastCard(view: EventView, past: PastView, actions: HTMLElement): readonly HTMLElement[] {
  const [when] = view.facts;
  return [
    text(el("h2", "career-heading", "career-event-title"), view.name),
    line(view.text, "career-note", "career-event-text"),
    line(past.winner, "career-quiet", "career-event-winner"),
    ...past.notes.map((words) => line(words, "career-quiet", "career-event-unknown")),
    ...(actions.childElementCount === 0 ? [] : [actions]),
    figures([...(when === undefined ? [] : [when]), ...past.figures], "career-event-facts"),
    ...(past.matches.length === 0 ? [] : [matchTable(past)]),
  ];
}

function matchTable({ matches }: PastView): HTMLElement {
  const two = (first: string, second: string, won?: boolean): HTMLElement => {
    const top = text(el("div"), first);
    if (won !== undefined) {
      top.className = "career-path-score";
      top.dataset.won = String(won);
    }
    return box("career-past-pair", top, text(el("div", "career-past-under"), second));
  };
  return table(
    ["Match", "Average", "180s", "Finish"],
    matches.map((m) => ({
      cells: [
        two(`${m.round}: ${m.score}`, m.name, m.won),
        two(m.average, m.theirs),
        m.s180,
        m.finish,
      ],
    })),
    "career-event-matches",
    "career-event-matches",
  );
}
