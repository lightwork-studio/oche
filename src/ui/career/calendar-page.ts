import type { EventId } from "../../core/career/tour/types";
import { button, el, text } from "../menu-parts";
import {
  automaticOf,
  type CalendarFilter,
  calendarOf,
  type EventRow,
  type EventView,
  eventOf,
  FILTERS,
} from "./calendar-model";
import { createLongList } from "./long-list";
import type { Hands, PageMaker } from "./page";
import { box, createTabs, figures, fillCard, line, table } from "./parts";

/** The season's calendar, and beside it the event the cursor is on, with the button that enters it. */
export const calendarPage: PageMaker<"calendar"> = (hands, page) => {
  const element = el("div", "career-split career-calendar", "career-calendar");
  let filter: CalendarFilter = page.event === undefined ? "mine" : "all";
  let picked: EventId | null = page.event ?? null;
  const tabs = createTabs("Which events", "career-filter", FILTERS, (id) => {
    filter = id;
    draw();
  });
  const side = el("aside", "career-side hud-scrolls career-fades", "career-event");
  const rows = createLongList({
    testId: "career-events",
    label: "Calendar",
    kind: "career-events",
    columns: ["When", "Event", "Winner gets", "You"],
    onCursor: ({ id }) => {
      picked = id;
      const view = eventOf(hands.source(), id);
      fillCard(side, id, view === null ? [] : eventCard(hands, view));
    },
    // Enter on a row does what its button does: the way over to it is the arrow to the right.
    onOpen: () => hands.focus(side.querySelector<HTMLElement>("button")),
  });
  const empty = line("", "career-empty", "career-calendar-empty");
  const automatic = button(
    "career-link career-automatic",
    "career-automatic",
    "Entered by itself",
    () => askAutomatic(hands),
  );
  const draw = (): void => {
    const view = calendarOf(hands.source(), filter);
    tabs.show(filter);
    empty.hidden = view.empty === null;
    empty.textContent = view.empty ?? "";
    rows.element.hidden = view.empty !== null;
    if (view.rows.length === 0) side.replaceChildren();
    const at = view.rows.findIndex((r) => r.event === picked);
    rows.show(view.rows.map(listRow), at >= 0 ? at : view.now);
  };
  element.append(
    box(
      "career-main career-plain",
      box("career-bar", tabs.element, automatic),
      rows.element,
      empty,
    ),
    side,
  );
  return {
    element,
    title: "Calendar",
    draw,
    pages: true,
    first: () => (rows.element.hidden ? tabs.element.querySelector("button") : rows.control),
    press(press) {
      if (document.activeElement === rows.control && rows.press(press)) return true;
      return tabs.turn(press);
    },
  };
};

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

function listRow(row: EventRow): Parameters<ReturnType<typeof createLongList>["show"]>[0][number] {
  const name = text(el("span", "career-event-name"), row.name);
  name.dataset.major = String(row.major);
  const state = text(el("span", "career-state"), row.says);
  state.dataset.state = row.state;
  return {
    id: row.event,
    cells: [row.dates, name, row.winner, state],
    quiet: row.state === "over" || row.state === "closed",
    you: row.state === "entered",
    head: row.month,
  };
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
  if (view.hasDraw) {
    actions.append(
      button("hud-action hud-action-quiet", "career-event-draw", "The draw", () =>
        hands.go({ kind: "draw", event: view.event }),
      ),
    );
  }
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
