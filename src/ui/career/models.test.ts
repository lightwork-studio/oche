import { describe, expect, it } from "vitest";
import { calledWith, INVENTED } from "../../core/career/names/show";
import type { RankingName } from "../../core/career/ranking/types";
import { sampleSource } from "../../scenarios/career/sample";
import { automaticOf, calendarOf, eventOf } from "./calendar-model";
import { startingPlayer } from "./create-model";
import { cutsOf, listName, listsOf } from "./cuts";
import { drawOf, feedersOf, nextOf, pathOf, startOf } from "./draw-model";
import { matchPreviewOf } from "./match-model";
import { messagesOf, officeOf, stripOf } from "./office-model";
import { historyOf, playerOf } from "./player-model";
import { raceOf } from "./race-model";
import { pickOf, rankingOf } from "./rankings-model";
import { eventResultOf, lastEvents, matchResultOf } from "./results-model";
import { type CareerSource, calendarIn, drawsIn, planIn, rankingIn } from "./source";

/** What the screens say about the careers the scenarios show, which are real ones. */
const tour = sampleSource("tour");
const pub = sampleSource("pub");
const match = sampleSource("match");
const result = sampleSource("result");
const after = sampleSource("after");

const draws = drawsIn(tour).map((id) => drawOf(tour, id));
const drawOfKind = (kind: string) => {
  const id = drawsIn(tour).find((event) => planIn(tour, event)?.kind === kind) ?? "";
  const view = drawOf(tour, id);
  if (view === null) throw new Error(`the sample has no ${kind}`);
  return view;
};

describe("the office", () => {
  it("lays every slot of the week out once, a tournament over several as one line", () => {
    for (const source of [tour, pub]) {
      const { rows } = officeOf(source);
      expect(rows.reduce((sum, r) => sum + r.span, 0)).toBe(5);
      expect(rows.map((r) => r.slot)).toEqual(
        rows.map((_, i) => rows.slice(0, i).reduce((sum, r) => sum + r.span, 0)),
      );
      for (const row of rows) expect(row.free).toBe(row.kind !== "event");
    }
  });

  it("goes on with the week, with the match that is due, and with a question", () => {
    expect(officeOf(tour).goOn.to).toBe("week");
    expect(officeOf(match).goOn).toMatchObject({ to: "match" });
    const asks = sampleSource("asks");
    expect(officeOf(asks).goOn.to).toBe("message");
    expect(messagesOf(asks)[0]).toMatchObject({ asks: true });
  });

  it("counts no draw as news once its event is over", () => {
    const { unread, messages } = officeOf(tour);
    expect(tour.career.messages.filter((m) => !m.read).length).toBeGreaterThan(unread);
    for (const { read, event } of messages) {
      const plan = event === null ? null : planIn(tour, event);
      if (plan?.season === 2) expect(read || plan.kind !== "floor").toBe(true);
    }
  });

  it("shows the race of whoever has a card round their place, and the league table before", () => {
    const race = raceOf(tour);
    expect(race?.list).not.toBeNull();
    const at = race?.rows.findIndex((r) => r.you) ?? -1;
    expect(at).toBeGreaterThanOrEqual(0);
    const league = raceOf(pub);
    expect(league?.list).toBeNull();
    expect(league?.rows).toHaveLength(8);
    expect(league?.rows.filter((r) => r.you)).toHaveLength(1);
  });

  it("says which list's places the race counts, where it isn't the World Ranking's", () => {
    // A world of its own, since a ranking is only added up once for each.
    const only = (name: RankingName) =>
      raceOf({
        ...tour,
        career: { ...tour.career, world: { ...tour.career.world } },
        tour: {
          ...tour.tour,
          ranking: (world, list) => (list === name ? tour.tour.ranking(world, "world") : []),
        },
      });
    expect(only("world")).toMatchObject({ list: "world", about: null });
    for (const list of ["floor", "continental"] as const) {
      const race = only(list);
      expect(race?.list).toBe(list);
      expect(race?.about).toContain(`Places in the ${race?.listName}. `);
    }
  });
});

describe("the calendar", () => {
  it("has the season in order, each month named once", () => {
    const { rows, now } = calendarOf(tour, "all");
    const months = rows.flatMap((r) => r.month ?? []);
    expect(months).toHaveLength(12);
    expect(new Set(months).size).toBe(12);
    expect(rows.slice(0, now).every((r) => r.state === "over")).toBe(true);
    expect(rows[now]?.state).not.toBe("over");
  });

  it("only offers what the player can enter, and says why not for the rest", () => {
    for (const { event, state } of calendarOf(pub, "all").rows) {
      const view = eventOf(pub, event);
      const { ok } = pub.api.previewEvent(pub.career, event);
      if (state === "open") expect(view?.can).toBe(ok);
      if (state === "closed") expect(view).toMatchObject({ action: null, cost: null });
      expect(view?.text).not.toBe("");
    }
    expect(calendarOf(pub, "mine").rows.length).toBeGreaterThan(0);
  });

  it("dates the rounds of the World Championship, which goes on into the new year's last days", () => {
    const world = calendarOf(tour, "majors").rows.find((r) => r.name === "The World Championship");
    const view = eventOf(tour, world?.event ?? "");
    expect(view?.rounds).toHaveLength(7);
    expect(new Set(view?.rounds.map((r) => r.when)).size).toBe(7);
    expect(view?.rounds[0]?.when).toMatch(/^\d+ Dec$/);
  });
});

describe("the draws", () => {
  it("have every match of a tree in exactly one section", () => {
    for (const view of draws) {
      if (view === null) throw new Error("a draw that isn't there");
      const cells = view.sections.flatMap((s) =>
        s.columns.flatMap(({ round, matches }) => matches.map((m) => `${round}-${m}`)),
      );
      const tree = view.rounds.flatMap((r) =>
        r.kind === "tree" ? r.matches.map((m) => `${m.round}-${m.match}`) : [],
      );
      expect(new Set(cells).size).toBe(cells.length);
      expect([...cells].sort()).toEqual([...tree].sort());
      for (const { columns } of view.sections) {
        for (const { matches } of columns) expect(matches.length).toBeLessThanOrEqual(8);
      }
    }
  });

  it("lead a winner from match to match, up to the final", () => {
    for (const view of draws) {
      for (const round of view?.rounds ?? []) {
        for (const at of round.matches) {
          const next = nextOf(view?.rounds ?? [], at);
          if (next === null) continue;
          expect(feedersOf(view?.rounds ?? [], next)).toContainEqual({
            round: at.round,
            match: at.match,
          });
          const winner = at.sides.find((s) => s.won && s.person !== null);
          const there = view?.rounds[next.round]?.matches[next.match];
          if (at.played && there?.sides.every((s) => s.person !== null)) {
            expect(there.sides.map((s) => s.person)).toContain(winner?.person);
          }
        }
      }
    }
  });

  it("open at the player's last match, and follow them through the tree", () => {
    const report = after.career.events.at(-1);
    const view = drawOf(after, report?.event ?? "");
    if (view === null || report === undefined) throw new Error("the event has no draw");
    expect(startOf(view).at).toEqual(view.yours.at(-1));
    const path = pathOf(view, after.career.world.playerId ?? -1);
    const played = path.filter((at) => view.rounds[at.round]?.matches[at.match]?.played);
    expect(played).toHaveLength(report.matches.length);
  });

  it("show the groups with who goes through at the top, as they stood after each round", () => {
    const view = drawOfKind("groups");
    const stages = view.rounds.filter((r) => r.kind === "group");
    expect(stages.map((r) => r.groups.length)).toEqual([8, 8, 8]);
    stages.forEach((stage, played) => {
      for (const { rows } of stage.groups) {
        expect(rows).toHaveLength(4);
        // Two matches in every group and round, two points each.
        expect(rows.reduce((sum, r) => sum + r.points, 0)).toBe(4 * (played + 1));
      }
    });
    const through = view.rounds[3]?.matches.flatMap((m) => m.sides.map((s) => s.person));
    const best = stages.at(-1)?.groups.flatMap((g) => g.rows.slice(0, 2).map((r) => r.person));
    expect(new Set(through)).toEqual(new Set(best));
  });

  it("list a draw made anew for every round without a tree", () => {
    const view = drawOfKind("open-draw");
    expect(view.sections).toEqual([]);
    expect(view.rounds.at(-1)?.matches).toHaveLength(1);
    expect(view.winner).not.toBeNull();
  });

  it("put a league night together by the teams that met", () => {
    const source: CareerSource = sampleSource("pub");
    const night = drawsIn(source).find((id) => planIn(source, id)?.kind === "pub") ?? "";
    const [round] = drawOf(source, night)?.rounds ?? [];
    expect(round?.teams).toHaveLength(4);
    const names = source.career.world.pub.teams.map((t) => t.name);
    for (const { title, matches } of round?.teams ?? []) {
      expect(matches).toHaveLength(4);
      expect(names.filter((name) => title.includes(name))).toHaveLength(2);
    }
  });
});

describe("the rankings", () => {
  it("have everybody in order, the lines at their places and the player where the bar says", () => {
    const { rows, you } = rankingOf(tour, "world");
    expect(rows.map((r) => r.place)).toEqual(rows.map((_, i) => i + 1));
    expect(rows.filter((r) => r.line !== null).map((r) => r.place)).toContain(64);
    expect(stripOf(tour).place).toContain(String(rows[you]?.place));
  });

  it("call every event what the calendar calls it, in the lines and in their sentences", () => {
    // "Seaside Classic": without the article, and without the night or the day of a series.
    const names = calendarIn(tour).map(({ kind, name }) => ({
      kind,
      name: name.replace(/^The /, "").replace(/:.*/, ""),
    }));
    const lists: readonly RankingName[] = [
      "world",
      "tour",
      "floor",
      "continental",
      "challenge",
      "next",
    ];
    /** What a line can be for that isn't an event. The School goes by its short name. */
    const others = ["Circuit Card", "School, final stage"];
    const seen = new Set<string>();
    for (const list of lists) {
      for (const { name, text, events } of cutsOf(list, (id) => rankingIn(tour, id), INVENTED)) {
        const own = events.map((kind) => names.find((n) => n.kind === kind)?.name);
        if (own.length === 0) expect(others).toContain(name);
        else expect(name.split(", ")).toEqual(own);
        // Everything with a capital in the middle of a sentence is a name.
        const rest = [...names.map((n) => n.name), "Circuit Card", "World Ranking"].reduce(
          (left, known) => left.replaceAll(known, ""),
          text.slice(1),
        );
        expect(rest, text).not.toMatch(/[A-Z]/);
        for (const kind of events) seen.add(kind);
      }
    }
    expect(seen.size).toBeGreaterThan(6);
    const text = cutsOf("world", (id) => rankingIn(tour, id), INVENTED).find(
      (c) => c.after === 16,
    )?.text;
    expect(text).toBe("The top 16 are in the Seaside Classic and the Double-In.");
  });

  it("call every series what the calendar calls its events, on the tabs and everywhere else", () => {
    const rows = [...automaticOf(tour), ...automaticOf(pub)].map((r) => r.name);
    for (const kind of ["challenge", "next", "continental"] as const) {
      // "Fledgling Series 7"
      const first = calendarIn(tour).find((p) => p.kind === kind)?.name ?? "";
      const name = first.replace(/ \d+$/, "");
      expect(name).toMatch(/^\w+ (Series|Tour)$/);
      const list = listsOf(INVENTED).find(({ id }) => id === kind);
      expect(name.startsWith(`${list?.name} `)).toBe(true);
      expect(list?.about).toContain(`The ${name}`);
      if (kind !== "continental") expect(listName(kind, INVENTED)).toBe(name);
      expect(rows).toContain(name);
      if (kind === "challenge") {
        expect(stripOf(pub).placeLabel).toBe(name);
        expect(officeOf(pub).way?.text).toContain(`the ${name}, the tour without a card`);
      }
    }
    expect(listsOf(INVENTED).find(({ id }) => id === "tour")?.about).toContain(
      calendarIn(tour)
        .find((p) => p.kind === "continental")
        ?.name.replace(/ \d+$/, "") ?? "-",
    );
  });

  it("tell their tabs apart, however alike the series are called", () => {
    const tabs = (continental: string, challenge: string, next: string) => {
      const events = new Map(Object.entries({ continental, challenge, next }));
      const lists = listsOf(calledWith({ events, careers: [] }));
      const names = lists.map(({ name }) => name);
      expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(lists.length);
      return names.slice(3);
    };
    expect(tabs("Early Tour", "Other Series", "Third Series")).toEqual(["Early", "Other", "Third"]);
    expect(tabs("Very Early Tour", "The Very Other", "Very Early Days")).toEqual([
      "Very Early Tour",
      "Very Other",
      "Very Early Days",
    ]);
    expect(tabs("Very", "Very Same", "very same")).toEqual(["Very", "No card", "Up to 24"]);
    expect(tabs("World Series", "World", "Tours")).toEqual(["World Series", "No card", "Tours"]);
  });

  it("say what drops out, and how far it is to a line", () => {
    const { rows } = rankingOf(tour, "world");
    const first = pickOf(tour, "world", rows[0]?.person ?? 0);
    expect(first.drops.length).toBeGreaterThan(0);
    for (const { sum } of first.drops) expect(sum).toMatch(/^−£/);
    const below = pickOf(tour, "world", rows[64]?.person ?? 0);
    expect(below.line).toContain("short of the line");
  });
});

describe("a match and what comes after it", () => {
  it("shows both players in the same rows before it", () => {
    const view = matchPreviewOf(match);
    expect(view?.you.figures.map((f) => f.label)).toEqual(view?.them.figures.map((f) => f.label));
    expect(matchPreviewOf(tour)).toBeNull();
  });

  it("compares both players after it, with every round on the way", () => {
    const view = matchResultOf(result);
    const report = result.career.events.at(-1);
    expect(view?.rows).toHaveLength(5);
    expect(view?.path).toHaveLength(report?.matches.length ?? 0);
    expect(view?.won).toBe((view?.score[0] ?? 0) > (view?.score[1] ?? 0));
  });

  it("says after the event how far it went, and the place the bar says too", () => {
    const events = lastEvents(after);
    expect(events.length).toBeGreaterThan(0);
    const view = eventResultOf(after, events.at(-1) ?? "");
    expect(view?.path.at(-1)?.won).toBe(view?.won);
    expect(stripOf(after).place).toContain(view?.ranking?.after ?? "nothing");
  });
});

describe("the pages of players", () => {
  it("say what a beginner throws as the guess it is, until there has been a match", () => {
    const beginner = { ...pub, career: pub.api.create(startingPlayer("nobody")) };
    const said = (source: CareerSource) =>
      playerOf(source, source.career.world.playerId ?? 0).figures.find(({ label }) =>
        label.startsWith("Average"),
      )?.value;
    expect(said(beginner)).toMatch(/^about \d+$/);
    expect(said(pub)).toMatch(/^\d+\.\d$/);
    // A new season begins without a match, but not with a new player.
    const january = { ...tour, career: { ...tour.career, matches: [] } };
    expect(tour.career.history.length).toBeGreaterThan(0);
    expect(said(january)).toMatch(/^\d+\.\d$/);
    // The others have been at it for years.
    const { opponent } = match.api.due(match.career) ?? {};
    expect(playerOf(beginner, opponent?.id ?? 1).figures[0]?.value).toMatch(/^\d+\.\d$/);
  });

  it("guess the same before the very first match", () => {
    let career = pub.api.create(startingPlayer("nobody"));
    for (let i = 0; i < 20 && career.world.due === null; i++) career = pub.api.goOn(career);
    expect(career.matches).toEqual([]);
    const view = matchPreviewOf({ ...pub, career });
    const [you, them] = [view?.you, view?.them].map(
      (side) => side?.figures.find((f) => f.label === "Average lately")?.value,
    );
    expect(you).toMatch(/^about \d+$/);
    expect(them).toMatch(/^\d+\.\d$/);
  });

  it("open for everybody who is in a draw or a ranking", () => {
    for (const { id, first } of tour.career.world.people) {
      expect(playerOf(tour, id).name).toContain(first);
    }
  });

  it("say in good English how much more somebody has won", () => {
    const more = tour.career.world.people.flatMap(({ id }) => playerOf(tour, id).moreTitles ?? []);
    expect(more.length).toBeGreaterThan(0);
    for (const words of more) expect(words).toMatch(/^and \d+ more$/);
  });

  it("add the seasons of the player up", () => {
    const { seasons, totals } = historyOf(tour);
    expect(seasons).toHaveLength(3);
    expect(seasons[0]?.now).toBe(true);
    const won = tour.career.history.reduce((sum, s) => sum + s.won, tour.career.season.won);
    expect(totals[0]?.value.startsWith(`${won}–`)).toBe(true);
    // However many events were won, a season stays on a line or two.
    for (const { best } of seasons) expect(best.length).toBeLessThan(60);
  });
});
