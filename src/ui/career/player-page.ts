import { button, el, text } from "../menu-parts";
import { staying } from "./names-model";
import type { PageMaker } from "./page";
import { box, curve, face, figures, label, line, table } from "./parts";
import { historyOf, type PlayerView, playerOf } from "./player-model";
import { playerIn } from "./source";
import { lookIn } from "./source-look";

/** Anybody's page. */
export const playerPage: PageMaker<"player"> = (hands, page) => {
  const element = el("div", "career-person hud-scrolls career-fades", "career-player");
  return {
    element,
    title: "Player",
    draw() {
      const source = hands.source();
      const id = page.person ?? source.career.world.playerId ?? 0;
      const view = playerOf(source, id);
      const parts = partsOf(view);
      element.dataset.bare = String(parts.length === 0);
      element.replaceChildren(
        box(
          "career-person-who",
          face(String(id), lookIn(source, id)),
          text(el("h2", "career-person-name", "career-player-name"), view.name),
          ...(view.nickname === "" ? [] : [line(`“${view.nickname}”`, "career-nickname")]),
          line(view.about),
          line(view.card, "career-note"),
          ...view.style.map((words) => line(words)),
          ...(view.you
            ? [
                button("career-link", "career-to-history", "Your history", () =>
                  hands.go({ kind: "history" }),
                ),
              ]
            : [
                button("career-link", "career-rename", "Rename", () =>
                  hands.go({ kind: "names", person: id }),
                ),
              ]),
        ),
        box(
          "career-person-more",
          figures(
            [...view.figures, ...view.places.map((p) => ({ label: p.list, value: p.place }))],
            "career-player-figures",
          ),
          ...(parts.length === 0
            ? [line("Nothing on record yet.")]
            : [box("career-person-parts", ...parts)]),
        ),
      );
    },
  };
};

/** What the world has on them. A part with nothing in it is left out. */
function partsOf(view: PlayerView): readonly HTMLElement[] {
  const { against, events, titles, seasons } = view;
  const part = (name: string, ...children: HTMLElement[]): HTMLElement =>
    box("career-person-part", label(name), ...children);
  return [
    ...(against === null
      ? []
      : [
          part(
            `You against them: ${against.tally}`,
            against.matches.length === 0
              ? line("Not this season.")
              : table(
                  ["Event", "Round", "Score"],
                  against.matches.map((m) => ({
                    cells: [m.event, m.round, `${m.won ? "Won" : "Lost"} ${m.score}`],
                  })),
                  "career-player-against",
                ),
          ),
        ]),
    ...(events.length === 0
      ? []
      : [
          part(
            "Last events in the money",
            table(
              ["Event", "Got to", "Prize"],
              events.map((e) => ({ cells: [e.name, e.round, e.money] })),
              "career-player-events",
              "career-sums-last",
            ),
          ),
        ]),
    ...(seasons.length === 0
      ? []
      : [
          part(
            "Season by season",
            table(
              ["Season", "Place", "Average", "Won", "Titles"],
              seasons.map((s) => ({ cells: [s.season, s.place, s.average, s.earned, s.titles] })),
              "career-player-seasons",
            ),
          ),
        ]),
    ...(titles.length === 0
      ? []
      : [
          part(
            "Titles",
            ...titles.map((t) => line(t, "career-person-title")),
            ...(view.moreTitles === null ? [] : [line(view.moreTitles)]),
          ),
        ]),
  ];
}

/** The player's own history: the seasons, two curves and what it all came to. */
export const historyPage: PageMaker<"history"> = (hands) => {
  const element = el("div", "career-history hud-scrolls career-fades", "career-history");
  return {
    element,
    title: "Your history",
    draw() {
      const view = historyOf(hands.source());
      element.replaceChildren(
        box(
          "career-curves",
          curve(view.place, "career-curve-place"),
          curve(view.average, "career-curve-average"),
        ),
        table(
          [
            "Season",
            "World Ranking",
            "Average",
            "Won, lost",
            "Prize money",
            "Best result",
            "Difficulty",
          ],
          view.seasons.map((s) => ({
            cells: [
              s.now ? `${s.season}, so far` : s.season,
              s.place,
              s.average,
              s.matches,
              s.earned,
              s.best,
              s.level,
            ],
            you: s.now,
          })),
          "career-seasons",
          "career-seasons",
        ),
        figures(view.totals, "career-totals"),
        box(
          "career-history-ways",
          button("career-link", "career-own-page", "Your page on the tour", () =>
            hands.go({ kind: "player" }),
          ),
          button("career-link", "career-to-names", "Names on the tour", () =>
            hands.go({ kind: "names" }),
          ),
          button("career-link", "career-anew", "Start a new career", () => {
            const { first, last } = playerIn(hands.source());
            hands.ask({
              title: "Start a new career?",
              text: `There is one career at a time. As soon as the new one begins, ${first} ${last} is gone.${staying(hands.names.names)}`,
              answers: [{ id: "anew", name: "Somebody new", pick: () => hands.startAnew() }],
            });
          }),
        ),
      );
    },
  };
};
