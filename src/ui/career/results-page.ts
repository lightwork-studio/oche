import { button, el, text } from "../menu-parts";
import type { PageMaker } from "./page";
import { box, createTabs, figures, heading, label, line, table } from "./parts";
import { eventResultOf, lastEvents, matchResultOf } from "./results-model";
import { planIn } from "./source";

/** After a match: the score on the slate, both players' figures, and what it means. */
export const matchResultPage: PageMaker<"match-result"> = (hands) => {
  const element = el("div", "career-result-page hud-scrolls", "career-match-result");
  const onward = button("hud-action", "career-result-on", "Go on", () => hands.back());
  return {
    element,
    title: "Result",
    draw() {
      const view = matchResultOf(hands.source());
      if (view === null) {
        element.replaceChildren(line("Nothing thrown yet.", "career-empty"), onward);
        return;
      }
      const season = view.rows.some((r) => r.season !== "");
      const score = box(
        "career-final",
        text(el("span", "career-final-name"), view.names[0]),
        text(
          el("span", "career-final-score hud-chalk", "career-final-score"),
          `${view.score[0]}–${view.score[1]}`,
        ),
        text(el("span", "career-final-name"), view.names[1]),
      );
      const mark = (words: string, better: boolean): HTMLElement => {
        const span = text(el("span", "career-compared"), words === "" ? "–" : words);
        span.dataset.better = String(better);
        return span;
      };
      element.replaceChildren(
        box(
          "hud-chalkboard career-slate career-result-slate",
          text(el("h2", "career-result-title", "career-result-title"), view.title),
          line(view.where),
          score,
          table(
            ["", "You", "Them", ...(season ? ["Your season"] : [])],
            view.rows.map((r) => ({
              cells: [
                r.label,
                mark(r.you, r.better === "you"),
                mark(r.them, r.better === "them"),
                ...(season ? [r.season === "" ? "–" : r.season] : []),
              ],
            })),
            "career-compared",
            "career-compare",
          ),
        ),
        box(
          "career-result-notes",
          ...view.notes.map((n) => line(n, "career-note")),
          onward,
          button("career-link", "career-result-draw", "See the draw", () =>
            hands.go({ kind: "draw", event: view.event }),
          ),
          button("career-link", "career-result-opponent", `About ${view.names[1]}`, () =>
            hands.go({ kind: "player", person: view.opponent }),
          ),
        ),
      );
    },
    first: () => onward,
  };
};

/** After a week with events: how far it went, what it paid, and what it did to the ranking. */
export const eventResultPage: PageMaker<"event-result"> = (hands, page) => {
  const element = el("div", "career-result-page hud-scrolls", "career-event-result");
  const onward = button("hud-action", "career-result-on", "To the office", () =>
    hands.go({ kind: "office" }),
  );
  let event = page.event ?? null;
  let turn: ReturnType<typeof createTabs>["turn"] = () => false;
  const draw = (): void => {
    const source = hands.source();
    const events = lastEvents(source);
    event ??= events[0] ?? null;
    const view = event === null ? null : eventResultOf(source, event);
    if (view === null) {
      element.replaceChildren(line("No event has ended for you yet.", "career-empty"), onward);
      return;
    }
    const tabs = createTabs(
      "Events of the week",
      "career-ended",
      events.map((id) => ({ id, name: planIn(source, id)?.name ?? id })),
      (id) => {
        event = id;
        draw();
      },
    );
    tabs.show(view.event);
    tabs.element.hidden = events.length < 2;
    turn = events.length < 2 ? () => false : tabs.turn;
    const { ranking } = view;
    const move = text(el("span", "career-move"), ranking.move?.text ?? "");
    move.dataset.tone = ranking.move?.tone ?? "same";
    element.replaceChildren(
      box(
        "hud-chalkboard career-slate career-result-slate",
        tabs.element,
        line(view.name),
        text(el("h2", "career-result-title", "career-result-title"), view.title),
        table(
          ["Round", "Against", "Score", "Your average"],
          view.path.map((m) => ({ cells: [m.round, m.name, m.score, m.average] })),
          "career-path",
          "career-path",
        ),
      ),
      box(
        "career-result-notes",
        label("Prize money"),
        text(el("div", "career-big", "career-prize"), view.money),
        line(view.kept),
        label(ranking.name),
        box("career-big", text(el("span"), `${ranking.before} → ${ranking.after}`), move),
        line(ranking.text),
        figures(view.figures, "career-event-figures"),
        onward,
        heading("", "career-spacer"),
      ),
    );
    element.querySelector("[data-testid=career-spacer]")?.remove();
  };
  return {
    element,
    title: "How it went",
    draw,
    pages: true,
    first: () => onward,
    press: (press) => turn(press),
  };
};
