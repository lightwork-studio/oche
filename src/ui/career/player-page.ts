import { button, el, text } from "../menu-parts";
import type { PageMaker } from "./page";
import { box, curve, face, figures, label, line, table } from "./parts";
import { historyOf, playerOf } from "./player-model";
import { lookIn } from "./source-look";

/** Anybody's page. */
export const playerPage: PageMaker<"player"> = (hands, page) => {
  const element = el("div", "career-person hud-scrolls", "career-player");
  return {
    element,
    title: "Player",
    draw() {
      const source = hands.source();
      const id = page.person ?? source.career.world.playerId ?? 0;
      const view = playerOf(source, id);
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
            : []),
        ),
        box(
          "career-person-more",
          figures(view.figures, "career-player-figures"),
          label("Where they stand"),
          view.places.length === 0
            ? line("In none of the lists.")
            : figures(
                view.places.map((p) => ({ label: p.list, value: p.place })),
                "career-player-places",
              ),
          label("Season by season"),
          view.seasons.length === 0
            ? line("Nothing on record.")
            : table(
                ["Season", "World Ranking", "Average", "Won", "Titles"],
                view.seasons.map((s) => ({
                  cells: [s.season, s.place, s.average, s.earned, s.titles],
                })),
                "career-player-seasons",
              ),
        ),
      );
    },
  };
};

/** The player's own history: the seasons, two curves and what it all came to. */
export const historyPage: PageMaker<"history"> = (hands) => {
  const element = el("div", "career-history hud-scrolls", "career-history");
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
            "Level",
          ],
          view.seasons.map((s) => ({
            cells: [
              s.now ? `${s.season}, so far` : s.season,
              s.place,
              s.average,
              s.matches,
              s.earned,
              s.titles.length === 0 ? s.best : `Winner, ${s.titles.join(", ")}`,
              s.level,
            ],
            you: s.now,
          })),
          "career-seasons",
          "career-seasons",
        ),
        figures(view.totals, "career-totals"),
        button("career-link", "career-own-page", "Your page on the tour", () =>
          hands.go({ kind: "player" }),
        ),
      );
    },
  };
};
