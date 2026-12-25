import type { MatchMode } from "../../core/career/types";
import { button, el, text } from "../menu-parts";
import { countryName } from "./countries";
import { SIZES } from "./create-model";
import { average, fullName, lengthText, money, percent } from "./format";
import type { PageMaker } from "./page";
import { box, face, figures, heading, line, picker } from "./parts";
import { formText } from "./rankings-model";
import { placeIn, rankingIn } from "./source";
import { lookIn } from "./source-look";

const MODES: readonly {
  readonly mode: MatchMode;
  readonly name: string;
  readonly text: string;
}[] = [
  { mode: "play", name: "Play it", text: "Every leg, from the first dart." },
  { mode: "join", name: "Join at the end", text: "Only the leg that decides it, if there is one." },
  {
    mode: "simulate",
    name: "Let it happen",
    text: "As you have been playing lately, a little less.",
  },
];

/** Before a match: who it is against, what it is about, and how the player wants to take it. */
export const matchPage: PageMaker<"match"> = (hands) => {
  const element = el("div", "career-match-page hud-scrolls", "career-match");
  return {
    element,
    title: "Your match",
    draw() {
      const source = hands.source();
      const { career, api } = source;
      const due = api.due(career);
      if (due === null) {
        element.replaceChildren(line("Nobody is waiting for you.", "career-empty"));
        return;
      }
      const { opponent, event, round, meeting } = due;
      const place = rankingIn(source, "world").find((l) => l.person === opponent.id)?.place;
      const you = placeIn(source, "world");
      const card = box(
        "hud-cardstock career-opponent",
        face(String(opponent.id), lookIn(source, opponent.id)),
        text(el("h2", "career-heading", "career-opponent"), fullName(opponent)),
        ...(opponent.nickname === "" ? [] : [line(`“${opponent.nickname}”`, "career-nickname")]),
        line(`${countryName(opponent.country)}, ${opponent.age} years old`),
        figures(
          [
            { label: "World Ranking", value: place === undefined ? "–" : String(place) },
            { label: "Average", value: average(opponent.average) },
            { label: "Doubles", value: percent(opponent.finishing) },
            { label: "Form", value: formText(opponent.form) },
            { label: "Likes to finish on", value: `D${opponent.double}` },
          ],
          "career-opponent-figures",
        ),
      );
      const ways = MODES.filter(({ mode }) => hands.board || mode === "simulate").map(
        ({ mode, name, text: says }, i) => {
          const b = button(
            i === 0 ? "hud-action" : "hud-action hud-action-quiet",
            `career-take-${mode}`,
            career.match !== null && mode === "play" ? "Back to the board" : name,
            () => hands.takeOn(mode),
          );
          return box("career-way", b, line(says));
        },
      );
      const { row: size } = picker(
        "Length of your matches",
        "career-size",
        (["short", "normal", "real"] as const).map((id) => ({ id, name: SIZES[id].name })),
        career.options.size,
        (id) => hands.change((c) => api.setOptions(c, { size: id })),
      );
      element.replaceChildren(
        card,
        box(
          "career-match-ways",
          heading(event.name, "career-match-event"),
          line(`${round.name}. ${lengthText(due.setup.length)}.`, "career-note"),
          line(
            [
              round.loser === 0 ? "Losing pays nothing." : `Losing pays ${money(round.loser)}.`,
              meeting === null
                ? "You have never met."
                : `Between you two it is ${meeting.won}–${meeting.lost}.`,
              you === null ? "" : `You are ${you} in the World Ranking.`,
            ].join(" "),
          ),
          size,
          ...ways,
          button("career-link", "career-match-draw", "See the draw", () =>
            hands.go({ kind: "draw", event: event.id }),
          ),
        ),
      );
    },
    first: () => element.querySelector<HTMLElement>("[data-testid^=career-take]"),
  };
};
