import type { RankingName } from "../../core/career/ranking/types";
import type { PersonId } from "../../core/career/world/types";
import { button, el, text } from "../menu-parts";
import { countryName } from "./countries";
import { listsOf } from "./cuts";
import { createLongList } from "./long-list";
import type { Hands, PageMaker } from "./page";
import { box, createTabs, face, figures, label, line } from "./parts";
import { type PickView, pickOf, rankingOf } from "./rankings-model";
import { calledIn } from "./source";
import { lookIn } from "./source-look";

/** The rankings: a list on the slate with a tab for each, and beside it whoever the cursor is on. */
export const rankingsPage: PageMaker<"rankings"> = (hands, page) => {
  const element = el("div", "career-split career-rankings", "career-rankings");
  let list: RankingName = page.list ?? "world";
  let picked: PersonId | null = page.person ?? hands.source().career.world.playerId;
  const lists = () => listsOf(calledIn(hands.source()));
  const tabs = createTabs("Rankings", "career-list", lists(), (id) => {
    list = id;
    draw();
  });
  const about = line("", "career-quiet", "career-list-about");
  const side = el("aside", "career-side hud-scrolls career-fades", "career-pick");
  const rows = createLongList({
    testId: "career-ranking",
    label: "Ranking",
    kind: "career-ranking",
    columns: ["", "Player", "From", "Average lately", "Money"],
    onCursor: ({ id }) => {
      picked = Number(id);
      side.replaceChildren(...pickCard(hands, pickOf(hands.source(), list, picked)));
    },
    onOpen: ({ id }) => hands.go({ kind: "player", person: Number(id) }),
  });
  const empty = line("", "career-empty", "career-ranking-empty");
  const me = findMe(() => {
    rows.find(you);
    rows.control.focus();
  });
  let you = -1;
  const draw = (): void => {
    const view = rankingOf(hands.source(), list);
    you = view.you;
    tabs.call(lists());
    tabs.show(list);
    about.textContent = view.about;
    me.hidden = you < 0;
    empty.hidden = view.empty === null;
    empty.textContent = view.empty ?? "";
    rows.element.hidden = view.empty !== null;
    side.replaceChildren();
    const at = view.rows.findIndex((r) => r.person === picked);
    rows.show(
      view.rows.map((r) => ({
        id: String(r.person),
        cells: [String(r.place), r.name, r.country, r.average, r.money],
        you: r.you,
        line: r.line,
      })),
      at >= 0 ? at : Math.max(0, you),
    );
  };
  element.append(
    box(
      "hud-chalkboard career-slate career-main",
      box("career-bar", tabs.element, me),
      about,
      rows.element,
      empty,
    ),
    side,
  );
  return {
    element,
    title: "Rankings",
    draw,
    pages: true,
    first: () => (rows.control.hidden ? null : rows.control),
    press(press) {
      if (press === "reroll" && you >= 0) {
        me.click();
        return true;
      }
      if (document.activeElement === rows.control) {
        if (rows.press(press)) return true;
        if (press === "left") return tabs.turn("pageLeft");
        if (press === "right") return tabs.turn("pageRight");
      }
      return tabs.turn(press);
    },
  };
};

/** The button that jumps to the player, with the key that does it. */
export function findMe(onFind: () => void): HTMLButtonElement {
  const b = button("career-link career-find", "career-find-me", "", onFind);
  const cap = text(el("kbd", "hud-key"), "R");
  cap.dataset.control = "reroll";
  b.append(text(el("span"), "Find me"), cap);
  return b;
}

function pickCard(hands: Hands, view: PickView): readonly HTMLElement[] {
  const who = el("div", "career-who");
  who.append(
    face(String(view.person), lookIn(hands.source(), view.person)),
    box(
      "career-who-text",
      text(el("div", "career-who-name", "career-pick-name"), view.name),
      ...(view.nickname === "" ? [] : [line(`“${view.nickname}”`, "career-nickname")]),
      line(`${countryName(view.country)}, ${view.about}`),
    ),
  );
  const drops =
    view.drops.length === 0
      ? []
      : [
          box(
            "career-drops",
            label("Drops out soon"),
            ...view.drops.map((d) =>
              box(
                "career-drop",
                text(el("span", "career-drop-when"), d.when),
                text(el("span", "career-drop-what"), d.what),
                text(el("span", "career-drop-sum"), d.sum),
              ),
            ),
            ...(view.more === null ? [] : [line(view.more)]),
          ),
        ];
  return [
    who,
    ...(view.line === null ? [] : [line(view.line, "career-note", "career-pick-line")]),
    figures(view.figures, "career-pick-figures"),
    ...drops,
    button(
      "hud-action hud-action-quiet career-open",
      "career-pick-open",
      view.you ? "Your page" : "Their page",
      () => hands.go({ kind: "player", person: view.person }),
    ),
  ];
}
