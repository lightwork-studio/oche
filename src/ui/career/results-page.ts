import type { EventId } from "../../core/career/tour/types";
import { button, el, text } from "../menu-parts";
import type { PageMaker } from "./page";
import { box, createTabs, face, figures, label, line, table } from "./parts";
import {
  type EventResultView,
  eventResultOf,
  lastEvents,
  matchResultOf,
  type PathRow,
} from "./results-model";
import { planIn } from "./source";
import { lookIn } from "./source-look";

/** After a match: the score on the slate, both players' figures, the way there, and what it means. */
export const matchResultPage: PageMaker<"match-result"> = (hands) => {
  const element = el("div", "career-result-page hud-scrolls career-fades", "career-match-result");
  const onward = button("hud-action", "career-result-on", "Go on", () => hands.back());
  return {
    element,
    title: "Result",
    draw() {
      const source = hands.source();
      const view = matchResultOf(source);
      if (view === null) {
        element.replaceChildren(
          line("Nothing thrown yet.", "career-empty"),
          box("career-actions", onward),
        );
        return;
      }
      const you = source.career.world.playerId ?? 0;
      const [mine, theirs] = view.names;
      const side = (person: number, name: string): HTMLElement =>
        box(
          "career-final-side",
          face(String(person), lookIn(source, person)),
          text(el("span", "career-final-name"), name),
        );
      const mark = (words: string, better: boolean): HTMLElement => {
        const span = text(el("span", "career-compared"), words);
        span.dataset.better = String(better);
        return span;
      };
      const slate = box(
        "hud-chalkboard career-slate career-result-slate",
        line(view.where, "career-quiet career-result-where"),
        text(el("h2", "career-result-title", "career-result-title"), view.title),
        box(
          "career-final",
          side(you, mine),
          text(
            el("span", "career-final-score hud-chalk", "career-final-score"),
            `${view.score[0]}–${view.score[1]}`,
          ),
          side(view.opponent, theirs),
        ),
        box(
          "career-result-halves",
          table(
            ["", mine, theirs],
            view.rows.map((r) => ({
              cells: [r.label, mark(r.you, r.better === "you"), mark(r.them, r.better === "them")],
            })),
            "career-compared",
            "career-compare",
          ),
          way(view.path),
        ),
      );
      slate.dataset.won = String(view.won);
      element.replaceChildren(
        slate,
        box("career-result-notes", ...view.notes.map((n) => line(n, "career-note"))),
        box(
          "career-actions",
          onward,
          button("career-link", "career-result-draw", "See the draw", () =>
            hands.go({ kind: "draw", event: view.event }),
          ),
          button("career-link", "career-result-opponent", `About ${theirs}`, () =>
            hands.go({ kind: "player", person: view.opponent }),
          ),
        ),
      );
    },
    first: () => onward,
  };
};

/** Every round the player played. The one they lost is marked in words, too. */
function way(path: readonly PathRow[]): HTMLElement {
  return table(
    ["Round", "Against", "Score", "Average"],
    path.map((m) => {
      const score = text(el("span", "career-path-score"), `${m.won ? "Won" : "Lost"} ${m.score}`);
      score.dataset.won = String(m.won);
      return { cells: [m.round, m.name, score, m.average] };
    }),
    "career-path",
    "career-path",
  );
}

/** After a week with events: how far it went, what it paid, and what it did to the ranking. */
export const eventResultPage: PageMaker<"event-result"> = (hands, page) => {
  const element = el("div", "career-result-page hud-scrolls career-fades", "career-event-result");
  const onward = button("hud-action", "career-result-on", "To the office", () =>
    hands.go({ kind: "office" }),
  );
  let event: EventId | null = null;
  let turn: ReturnType<typeof createTabs>["turn"] = () => false;
  const draw = (): void => {
    const source = hands.source();
    const events = page.events ?? lastEvents(source);
    // The last one is what the bar at the top says, too.
    event ??= events.at(-1) ?? null;
    const view = event === null ? null : eventResultOf(source, event);
    if (view === null) {
      element.replaceChildren(
        line("No event has ended for you yet.", "career-empty"),
        box("career-actions", onward),
      );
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
    const slate = box(
      "hud-chalkboard career-slate career-result-slate",
      tabs.element,
      line(view.name, "career-quiet career-result-where"),
      text(el("h2", "career-result-title career-result-far", "career-result-title"), view.title),
      box("career-result-halves", way(view.path), figures(view.figures, "career-event-figures")),
    );
    slate.dataset.won = String(view.won);
    element.replaceChildren(
      slate,
      box(
        "career-result-sums",
        box(
          "career-result-sum",
          label("Prize money"),
          text(el("div", "career-big", "career-prize"), view.money),
          line(view.kept),
        ),
        ...(ranking === null ? [] : [rankingSum(ranking)]),
      ),
      box("career-actions", onward),
    );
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

function rankingSum(ranking: NonNullable<EventResultView["ranking"]>): HTMLElement {
  const { name, before, after, move: by } = ranking;
  const move = text(el("span", "career-move", "career-result-move"), by?.text ?? "");
  move.dataset.tone = by?.tone ?? "same";
  return box(
    "career-result-sum",
    label(name),
    box(
      "career-big",
      text(
        el("span", "career-result-place", "career-result-place"),
        before === after ? after : `${before} → ${after}`,
      ),
      move,
    ),
    line(ranking.text),
  );
}
