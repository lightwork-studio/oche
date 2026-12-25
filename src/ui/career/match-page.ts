import type { MatchMode } from "../../core/career/types";
import { button, el, text } from "../menu-parts";
import { SIZES } from "./create-model";
import { matchPreviewOf, type Side } from "./match-model";
import type { PageMaker } from "./page";
import { box, face, figures, line, picker } from "./parts";
import type { CareerSource } from "./source";
import { lookIn } from "./source-look";

const MODES: readonly {
  readonly mode: MatchMode;
  readonly name: string;
  readonly text: string;
}[] = [
  { mode: "play", name: "Play it", text: "Every leg, from the first dart." },
  {
    mode: "join",
    name: "Join at the end",
    text: "Only the leg that decides it, if it comes to one.",
  },
  { mode: "simulate", name: "Let it happen", text: "As you play lately, or a little worse." },
];

/** Before a match: the two of them side by side, what it is about, and how the player wants to take it. */
export const matchPage: PageMaker<"match"> = (hands) => {
  const element = el("div", "career-match-page hud-scrolls career-fades", "career-match");
  return {
    element,
    title: "Your match",
    draw() {
      const source = hands.source();
      const { career, api } = source;
      const view = matchPreviewOf(source);
      if (view === null) {
        element.replaceChildren(line("Nobody is waiting for you.", "career-empty"));
        return;
      }
      const ways = MODES.map(({ mode, name, text: says }) => {
        const main = mode === "play";
        const goesOn = main && career.match !== null;
        const b = button(
          main ? "hud-action" : "hud-action hud-action-quiet",
          `career-take-${mode}`,
          goesOn ? "Back to the board" : name,
          () => hands.takeOn(mode),
        );
        // At the board, there is only the way back to it.
        const shut = !hands.board && mode !== "simulate";
        b.disabled = career.match !== null ? !main : shut;
        const about = goesOn ? "It goes on from where you left it." : says;
        return box("career-way", b, line(shut ? "Not yet. The board isn't up." : about));
      });
      const { row: size } = picker(
        "Length of your matches",
        "career-size",
        (["short", "normal", "real"] as const).map((id) => ({ id, name: SIZES[id].name })),
        career.options.size,
        (id) => hands.change((c) => api.setOptions(c, { size: id })),
      );
      element.replaceChildren(
        box(
          "career-versus",
          sideCard(source, view.you, "you"),
          box(
            "career-versus-middle",
            text(el("h2", "career-match-event", "career-match-event"), view.event),
            line(view.round, "career-match-round", "career-match-round"),
            line(view.length, "career-note", "career-match-length"),
            ...(view.theirLength === null ? [] : [line(view.theirLength)]),
            ...(view.stakes.length === 0 ? [] : [figures(view.stakes, "career-stakes")]),
            line(view.met),
            button("career-link", "career-match-draw", "See the draw", () =>
              hands.go({ kind: "draw", event: view.eventId }),
            ),
          ),
          sideCard(source, view.them, "them"),
        ),
        box("career-ways", ...ways),
        ...(career.match === null ? [size] : []),
      );
    },
    first: () => element.querySelector<HTMLElement>("[data-testid^=career-take]:not(:disabled)"),
  };
};

function sideCard(source: CareerSource, side: Side, who: "you" | "them"): HTMLElement {
  const card = el("section", "hud-cardstock career-side-card", `career-side-${who}`);
  card.append(
    face(String(side.person), lookIn(source, side.person)),
    text(el("h3", "career-heading", `career-side-${who}-name`), side.name),
    line(side.nickname === "" ? "No nickname" : `“${side.nickname}”`, "career-nickname"),
    line(side.about),
    figures(side.figures, `career-side-${who}-figures`),
  );
  return card;
}
