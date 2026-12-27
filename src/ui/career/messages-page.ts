import { button, el, text } from "../menu-parts";
import { createLongList } from "./long-list";
import { type MessageRow, messagesOf } from "./office-model";
import type { Hands, PageMaker } from "./page";
import { box, fillCard, line } from "./parts";
import { drawIn } from "./source";

/** All messages, and the one the cursor is on, with the answers it asks for. */
export const messagesPage: PageMaker<"messages"> = (hands, page) => {
  const element = el("div", "career-split career-messages", "career-messages");
  let picked = page.message ?? null;
  let shown: readonly MessageRow[] = [];
  const side = el("aside", "career-side career-letter hud-cardstock hud-scrolls", "career-letter");
  const rows = createLongList({
    testId: "career-inbox-list",
    label: "Messages",
    kind: "career-inbox-list",
    columns: ["From", "About", "Week of"],
    onCursor: ({ id }) => {
      picked = Number(id);
      const message = shown.find((m) => m.id === picked);
      if (message === undefined) return;
      // The answers go once one is given, and what is nearest to them then leads somewhere else.
      fillCard(
        side,
        id,
        letter(hands, message, () => hands.focus(first())),
      );
      if (!message.read) hands.change((c) => hands.source().api.read(c, message.id));
    },
    onOpen: () => hands.focus(side.querySelector<HTMLElement>("button")),
  });
  const empty = line("Nobody has written. Enjoy it.", "career-empty");
  empty.tabIndex = 0;
  const first = (): HTMLElement =>
    side.querySelector<HTMLElement>("[data-testid^=career-choice]") ??
    (shown.length === 0 ? empty : rows.control);
  element.append(box("career-main career-plain", rows.element, empty), side);
  return {
    element,
    title: "Messages",
    draw() {
      const all = messagesOf(hands.source());
      // They keep their places while the player reads them.
      const order = new Map(shown.map((m, i) => [m.id, i]));
      shown = [...all].sort((a, b) => (order.get(a.id) ?? -1) - (order.get(b.id) ?? -1));
      empty.hidden = shown.length > 0;
      side.hidden = shown.length === 0;
      rows.element.hidden = shown.length === 0;
      rows.show(
        shown.map((m) => ({
          id: String(m.id),
          cells: [m.from, m.title, m.asks ? "Answer?" : m.when],
          quiet: m.read && !m.asks,
        })),
        Math.max(
          0,
          shown.findIndex((m) => m.id === picked),
        ),
      );
    },
    first,
    press: (press) => document.activeElement === rows.control && rows.press(press),
  };
};

function letter(hands: Hands, message: MessageRow, onAnswered: () => void): readonly HTMLElement[] {
  const actions = el("div", "career-actions");
  if (message.asks) {
    message.choices.forEach(({ id, label }, i) => {
      actions.append(
        button(
          i === 0 ? "hud-action" : "hud-action career-answer-quiet",
          `career-choice-${id}`,
          label,
          () => {
            hands.change((c) => hands.source().api.answer(c, message.id, id));
            onAnswered();
          },
        ),
      );
    });
  }
  const { event } = message;
  if (event !== null) {
    const drawn = drawIn(hands.source(), event) !== null;
    actions.append(
      button("career-link", "career-letter-event", drawn ? "See the draw" : "See the event", () =>
        hands.go(drawn ? { kind: "draw", event } : { kind: "calendar", event }),
      ),
    );
  }
  return [
    line(message.from, "career-letter-from"),
    text(el("h2", "career-heading", "career-letter-title"), message.title),
    line(message.text, "career-letter-text", "career-letter-text"),
    ...(message.answer === null ? [] : [line(`You said: ${message.answer}`)]),
    actions,
  ];
}
