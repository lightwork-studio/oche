import type { EventId } from "../../core/career/tour/types";
import type { PersonId } from "../../core/career/world/types";
import { button, el, text } from "../menu-parts";
import {
  type DrawView,
  drawOf,
  feedersOf,
  type MatchRef,
  type MatchView,
  nextOf,
  pathOf,
  type RoundView,
  type SideView,
  startOf,
} from "./draw-model";
import type { PageMaker } from "./page";
import { box, createTabs, keepScrolled, label, line, picker, table } from "./parts";
import { findMe } from "./rankings-page";
import { drawsIn, planIn } from "./source";

/** About how many matches a list of results has room for without scrolling. */
const ROOM = 16;

/**
 * A draw. The tree shows a section at a time, with the sections beside it as the overview, and one player
 * can be followed through all of them. Every round is a list as well, which is all there is for one that
 * is drawn anew, a group stage or a league night.
 */
export const drawPage: PageMaker<"draw"> = (hands, page) => {
  const element = el("div", "career-draw", "career-draw");
  let event: EventId | null = page.event ?? drawsIn(hands.source())[0] ?? null;
  let view: DrawView | null = null;
  let mode: "tree" | "rounds" = "tree";
  let section = 0;
  let round = 0;
  let at: MatchRef | null = null;
  /** Whose way through the draw is drawn in. */
  let followed: PersonId | null = null;

  const tabs = createTabs(
    "The draw",
    "career-draw-mode",
    [
      { id: "tree", name: "Tree" },
      { id: "rounds", name: "Rounds" },
    ],
    (id) => {
      mode = id;
      show();
    },
  );
  const me = findMe(() => {
    if (view === null) return;
    const start = startOf(view);
    [section, at, followed] = [start.section, start.at, hands.source().career.world.playerId];
    round = at?.round ?? round;
    show();
    focusMatch();
  });
  const bar = el("div", "career-bar");
  const body = el("div", "career-draw-body");
  const foot = el("div", "career-draw-foot", "career-draw-foot");
  element.append(bar, body, foot);

  const openSection = (index: number): void => {
    section = index;
    at = null;
    // The tree is another one now, and begins at its start.
    keepScrolled(body, show, ".career-rail");
  };
  const focusMatch = (): void => {
    const button = body.querySelector<HTMLElement>("[data-at=true]");
    hands.focus(button);
    button?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const show = (): void => {
    if (view === null) {
      bar.replaceChildren();
      const words = "No draw has been made yet. They do it with a hat.";
      const none = line(words, "career-empty", "career-no-draw");
      none.tabIndex = 0;
      body.replaceChildren(none);
      foot.replaceChildren();
      return;
    }
    const draw = view;
    const hasTree = draw.sections.length > 0;
    if (!hasTree) mode = "rounds";
    tabs.show(mode);
    tabs.element.hidden = !hasTree;
    me.hidden = draw.yours.length === 0;
    if (mode === "tree") {
      body.replaceChildren(rail(draw, section, openSection), tree(draw));
      showFoot(at);
    } else {
      body.replaceChildren(rounds(draw));
      foot.replaceChildren();
    }
  };

  /** Follows whoever won the match, or the first in it, and says more about it under the tree. */
  const pick = (match: MatchView): void => {
    at = { round: match.round, match: match.match };
    const [a, b] = match.sides;
    const yours = match.sides.find((s) => s.you);
    followed = (yours ?? (b.won ? b : a)).person ?? a.person ?? b.person;
    keepScrolled(body, show);
    focusMatch();
  };

  const tree = (draw: DrawView): HTMLElement => {
    const board = el("div", "career-tree hud-chalkboard hud-scrolls", "career-tree");
    const way = new Set(
      followed === null ? [] : pathOf(draw, followed).map((m) => `${m.round}:${m.match}`),
    );
    const on = ({ round, match }: MatchRef): boolean => way.has(`${round}:${match}`);
    const columns = draw.sections[section]?.columns ?? [];
    columns.forEach((column, c) => {
      const { name, matches } = draw.rounds[column.round] as RoundView;
      const part = el("div", "career-column");
      part.append(text(el("div", "career-column-name"), name));
      const cells = el("div", "career-column-cells");
      for (const index of column.matches) {
        const match = matches[index];
        if (match === undefined) continue;
        const ref = { round: column.round, match: index };
        const cell = el("div", "career-cell");
        const next = nextOf(draw.rounds, ref);
        const last = c === columns.length - 1;
        if (next !== null && !last) {
          const both = feedersOf(draw.rounds, next).length > 1;
          cell.dataset.out = both ? (index % 2 === 0 ? "down" : "up") : "straight";
          cell.dataset.way = String(on(ref) && on(next));
        }
        cell.dataset.in = String(c > 0);
        cell.dataset.came = String(c > 0 && feedersOf(draw.rounds, ref).some(on) && on(ref));
        cell.append(matchButton(match, on(ref), pick));
        if (at?.round === ref.round && at.match === index) {
          (cell.firstElementChild as HTMLElement).dataset.at = "true";
        }
        cells.append(cell);
      }
      part.append(cells);
      board.append(part);
    });
    return board;
  };

  const showFoot = (ref: MatchRef | null): void => {
    const match = ref === null ? undefined : view?.rounds[ref.round]?.matches[ref.match];
    const info = match === undefined ? undefined : view?.rounds[match.round];
    if (match === undefined || info === undefined) {
      foot.replaceChildren(
        line(
          view?.winner == null
            ? "Press a match to follow who won it."
            : `${view.winner} won it. Press a match to follow somebody.`,
        ),
      );
      return;
    }
    foot.replaceChildren(
      line(
        [info.name, info.length, info.loser === null ? "" : `${info.loser} for the loser`]
          .filter((t) => t !== "")
          .join(" · "),
      ),
      ...match.sides.flatMap((side, i) => {
        const { person } = side;
        if (person === null) return [];
        const b = button("career-link", `career-open-${i}`, side.name, () =>
          hands.go({ kind: "player", person }),
        );
        return [
          box("career-foot-side", b, line(side.average === "" ? "" : `${side.average} average`)),
        ];
      }),
    );
  };

  const rounds = (draw: DrawView): HTMLElement => {
    const shown = draw.rounds[round] ?? (draw.rounds[0] as RoundView);
    const pages = createTabs(
      "Rounds",
      "career-round",
      draw.rounds.map((r, i) => ({ id: String(i), name: r.name })),
      (id) => {
        round = Number(id);
        show();
      },
    );
    pages.show(String(draw.rounds.indexOf(shown)));
    turnRound = pages.turn;
    const list = el("div", "career-round hud-scrolls career-fades", "career-round-matches");
    list.tabIndex = 0;
    if (shown.groups.length > 0) {
      list.append(
        box(
          "career-groups",
          ...shown.groups.map((g) =>
            table(
              [g.name, "Points", "Legs"],
              g.rows.map((r) => ({ cells: [r.name, String(r.points), r.legs], you: r.you })),
              "career-group",
              "career-group",
            ),
          ),
        ),
      );
    }
    if (shown.teams.length > 0) {
      list.append(
        ...shown.teams.flatMap((t) => [label(t.title), resultsOf(t.matches, "career-team")]),
      );
    } else {
      const known = shown.matches.filter((m) => m.sides.some((s) => s.name !== ""));
      list.append(known.length === 0 ? line("Not drawn yet.") : resultsOf(known));
      // The last rounds have few matches, so what led to them is under them.
      let room = ROOM - known.length;
      for (let r = draw.rounds.indexOf(shown) - 1; r >= 0; r--) {
        const before = draw.rounds[r];
        if (before === undefined || before.matches.length > room) break;
        list.append(label(before.name), resultsOf(before.matches));
        room -= before.matches.length;
      }
    }
    const about = [shown.length, shown.loser === null ? "" : `${shown.loser} for the loser`];
    return box(
      "career-rounds",
      pages.element,
      line(about.filter((t) => t !== "").join(" · ")),
      list,
    );
  };
  let turnRound: ReturnType<typeof createTabs>["turn"] = () => false;

  const load = (): void => {
    const source = hands.source();
    view = event === null ? null : drawOf(source, event);
    if (view === null) return;
    const start = startOf(view);
    [section, at] = [start.section, start.at];
    followed = view.yours.length > 0 ? source.career.world.playerId : winnerOf(view);
    // The last round that has begun.
    round = view.rounds.reduce((last, r, i) => (r.matches.some((m) => m.played) ? i : last), 0);
  };

  return {
    element,
    title: "Draws",
    pages: true,
    draw() {
      const source = hands.source();
      const known = drawsIn(source);
      if (event === null || !known.includes(event)) event = known[0] ?? null;
      load();
      show();
      if (event === null) return;
      const { row } = picker(
        "Event",
        "career-draw-event",
        known.map((id) => {
          const plan = planIn(source, id);
          const old = plan !== null && plan.season !== source.career.world.season;
          return { id, name: `${plan?.name ?? id}${old ? `, season ${plan.season}` : ""}` };
        }),
        event,
        (id) => {
          event = id;
          mode = "tree";
          load();
          show();
        },
      );
      bar.replaceChildren(row, tabs.element, me);
    },
    first: () =>
      body.querySelector<HTMLElement>("[data-at=true]") ??
      body.querySelector<HTMLElement>("button.career-match, .career-round, .career-empty"),
    press(press) {
      if (press === "reroll" && !me.hidden) {
        me.click();
        return true;
      }
      if (press !== "pageLeft" && press !== "pageRight") return false;
      if (mode === "rounds") return turnRound(press);
      const count = view?.sections.length ?? 0;
      if (count === 0) return false;
      openSection((section + (press === "pageRight" ? 1 : -1) + count) % count);
      return true;
    },
  };
};

function winnerOf(view: DrawView): PersonId | null {
  return view.rounds.at(-1)?.matches[0]?.sides.find((s) => s.won)?.person ?? null;
}

/** The sections, each with who is still in it. */
function rail(view: DrawView, open: number, onOpen: (index: number) => void): HTMLElement {
  const list = el("nav", "career-rail hud-scrolls career-fades", "career-sections");
  list.setAttribute("aria-label", "Sections of the draw");
  if (view.sections.length < 2) list.hidden = true;
  view.sections.forEach((s, i) => {
    const b = button("career-section", `career-section-${i}`, "", () => onOpen(i));
    b.setAttribute("aria-current", String(i === open));
    b.dataset.you = String(s.yours);
    b.append(
      text(el("span", "career-section-name"), s.name),
      ...s.who.map((name) => text(el("span", "career-section-who"), name)),
    );
    list.append(b);
  });
  return list;
}

function matchButton(
  match: MatchView,
  followed: boolean,
  onPick: (match: MatchView) => void,
): HTMLElement {
  const testId = `career-match-${match.round}-${match.match}`;
  // While nobody is known in it there is nothing to press.
  const known = match.sides.some(({ name }) => name !== "");
  const b = known
    ? button("career-match", testId, "", () => onPick(match))
    : el("div", "career-match", testId);
  b.dataset.way = String(followed);
  b.dataset.you = String(match.yours);
  b.append(...match.sides.map(sideRow));
  return b;
}

/** Results of a round beside each other. */
function resultsOf(matches: readonly MatchView[], kind?: string): HTMLElement {
  const grid = el("div", kind === undefined ? "career-round-grid" : `career-round-grid ${kind}`);
  grid.append(
    ...matches.map((match) => {
      const item = el("div", "career-result");
      item.dataset.you = String(match.yours);
      item.append(...match.sides.map(sideRow));
      return item;
    }),
  );
  return grid;
}

function sideRow(side: SideView): HTMLElement {
  const row = el("span", "career-match-side");
  row.dataset.won = String(side.won);
  row.dataset.you = String(side.you);
  row.append(
    text(el("span", "career-seed"), side.seed === null ? "" : String(side.seed)),
    text(el("span", "career-match-name"), side.name),
    text(el("span", "career-score"), side.score),
  );
  return row;
}
