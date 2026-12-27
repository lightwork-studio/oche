import { button, el, text } from "../menu-parts";
import { drillPreviewOf } from "./drill-model";
import type { Hands, PageMaker } from "./page";
import { box, figures, line, picker } from "./parts";
import "./drill.css";

/** Before a drill: what it is in a sentence or two, what it is good for, and the way to the board. */
export const drillPage: PageMaker<"drill"> = (hands, { slot }) => {
  const element = el("div", "career-drill-page hud-scrolls career-fades", "career-drill");
  let partner: number | undefined;
  return {
    element,
    title: "Practice",
    draw() {
      const view = drillPreviewOf(hands.source(), slot);
      if (view === null) {
        const none = line("There is nothing to practise here.", "career-empty");
        none.tabIndex = 0;
        element.replaceChildren(none);
        return;
      }
      const play = button(
        "hud-action",
        "career-drill-play",
        view.begun ? "Back to the board" : "To the board",
        () => hands.practise(view.slot, partner),
      );
      play.disabled = !hands.board;
      const sheet = el("section", "hud-cardstock career-drill-sheet");
      const name = text(el("h2", "career-match-event", "career-drill-name"), view.name);
      // Where nothing can be played there is only this to be read.
      if (play.disabled) name.tabIndex = 0;
      sheet.append(
        name,
        line(view.text, "career-drill-text", "career-drill-text"),
        figures(view.figures, "career-drill-figures"),
        ...(view.open === null ? [] : [line(view.open, "career-quiet", "career-drill-open")]),
      );
      const { partners } = view;
      const middle = partners[1]?.id ?? "";
      element.replaceChildren(
        sheet,
        ...(partners.length === 0
          ? []
          : [
              picker(
                "Against",
                "career-drill-partner",
                partners,
                partner === undefined ? middle : String(partner),
                (id) => {
                  partner = Number(id);
                },
              ).row,
            ]),
        box(
          "career-drill-ways",
          play,
          line(
            view.begun
              ? "It waits where you left it, down to the dart."
              : "Once you begin, the drill is this day's training. However it goes, it never brings less than by itself.",
          ),
          ...(view.begun ? [stopButton(hands)] : []),
        ),
      );
    },
    first: () =>
      element.querySelector<HTMLElement>(
        "[data-testid=career-drill-play]:not(:disabled), [tabindex='0']",
      ),
  };
};

function stopButton(hands: Hands): HTMLElement {
  return button("career-link", "career-drill-stop", "Stop it here", () =>
    hands.ask({
      title: "Stop the drill?",
      text: "It then brings what it brings by itself, and its score doesn't count.",
      close: "Leave it waiting",
      answers: [
        {
          id: "stop",
          name: "Stop it",
          pick() {
            const still = hands.change((c) => hands.source().api.finishDrill(c, null));
            // With another window's career the office is on show already, and from there back is the title.
            if (still) hands.back();
          },
        },
      ],
    }),
  );
}
