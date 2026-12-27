import type { Called } from "../../core/career/names/show";
import type { RankingLine, RankingName } from "../../core/career/ranking/types";
import { leagueTable } from "../../core/career/tour/pub";
import type { EventPlan } from "../../core/career/tour/types";
import type { PubLeague } from "../../core/career/world/types";
import { type Cut, cutsOf, listAbout, listName, pubLeague } from "./cuts";
import { dateOf, money, plural, shortName, withThe } from "./format";
import {
  type CareerSource,
  calendarIn,
  calledIn,
  defendedIn,
  personIn,
  playerIn,
  rankingIn,
} from "./source";

/**
 * The race that matters to the player now, for the slate in the office: the line of one ranking that is
 * nearest to them, with who stands round it and what is about to drop out of their money. Without a card
 * that is their series, and before that the table of the pub league.
 */
export interface RaceView {
  readonly title: string;
  /** Which list the places are from, where it isn't the one at the top of the page. */
  readonly about: string | null;
  /** What the line gives, or how the table stands. */
  readonly text: string;
  /** How far the player is over or under the line, or null in a table without one. */
  readonly gap: { readonly text: string; readonly tone: "up" | "down" } | null;
  readonly rows: readonly RaceRow[];
  /** The list it is from, to go to, and its name. Null for the pub league. */
  readonly list: RankingName | null;
  readonly listName: string;
}

export interface RaceRow {
  readonly place: number;
  readonly name: string;
  readonly value: string;
  readonly you: boolean;
  /** What drops out of it soon: "−£2,000 in May". */
  readonly drops: string | null;
  /** The line is drawn under this row, with this word on it. */
  readonly line: string | null;
  /** Places are left out between this row and the one before. */
  readonly skipped: boolean;
}

/** How many weeks ahead the race looks for money that drops out. */
export const RACE_WEEKS = 12;

export function raceOf(source: CareerSource): RaceView | null {
  const race = nearestRace(source);
  if (race !== null) return moneyRace(source, race);
  const { pub } = source.career.world;
  return pub.teams.length === 0 ? null : pubTable(pub, calledIn(source));
}

interface Race {
  readonly list: RankingName;
  readonly lines: readonly RankingLine[];
  readonly place: number;
  readonly cut: Cut;
}

/**
 * The line nearest to the player, by how many places away it is for its size and how soon it is drawn.
 * Whoever hasn't got any money yet has no race in a list.
 */
function nearestRace(source: CareerSource): Race | null {
  const { card, id } = playerIn(source);
  const lists: readonly RankingName[] =
    card === null ? ["next", "challenge"] : ["world", "tour", "floor", "continental"];
  let best: { readonly race: Race; readonly far: number } | null = null;
  for (const list of lists) {
    const lines = rankingIn(source, list);
    const place = lines.find(({ person }) => person === id)?.place;
    if (place === undefined) continue;
    for (const cut of cutsOf(list, (name) => rankingIn(source, name), calledIn(source))) {
      const weeks = weeksTo(source, cut);
      if (weeks === null) continue;
      const far = Math.abs(place - cut.after) / cut.after + weeks / 40;
      if (best === null || far < best.far) best = { race: { list, lines, place, cut }, far };
    }
  }
  return best?.race ?? null;
}

/** The next event a line decides about, this season. */
function nextOf(source: CareerSource, { events }: Cut): EventPlan | null {
  return (
    calendarIn(source).find((e) => events.includes(e.kind) && e.week > source.career.world.week) ??
    null
  );
}

/** How many weeks there are left until a line is drawn, or null when it has been this season. */
function weeksTo(source: CareerSource, cut: Cut): number | null {
  if (cut.events.length === 0) return 52 - source.career.world.week;
  const next = nextOf(source, cut);
  return next === null ? null : next.week - source.career.world.week;
}

function titleOf(source: CareerSource, cut: Cut): string {
  const event = nextOf(source, cut)?.name;
  if (event !== undefined) return `The race for ${withThe(event)}`;
  return cut.after === 16 ? `The race for ${calledIn(source).theSchool}` : "The race for a card";
}

function moneyRace(source: CareerSource, { list, lines, place, cut }: Race): RaceView {
  const you = source.career.world.playerId;
  const near = lines.filter(
    (l) => (l.place > cut.after - 3 && l.place <= cut.after + 1) || Math.abs(l.place - place) <= 1,
  );
  const rows = near.map((line, i): RaceRow => {
    const drops = defendedIn(source, line.person, list, RACE_WEEKS);
    const sum = drops.reduce((all, d) => all + d.money, 0);
    const first = drops[0];
    return {
      place: line.place,
      name: shortName(personIn(source, line.person)),
      value: money(line.money),
      you: line.person === you,
      drops:
        sum === 0 || first === undefined
          ? null
          : `${money(-sum)} ${drops.length > 1 ? "from" : "in"} ${dateOf(first.week, 6).month}`,
      line: line.place === cut.after ? cut.name : null,
      skipped: i > 0 && line.place - (near[i - 1]?.place ?? 0) > 1,
    };
  });
  const mine = lines.find((l) => l.place === place)?.money ?? 0;
  // Inside, what counts is the first one outside, and the other way round.
  const inside = place <= cut.after;
  const called = calledIn(source);
  const other = lines.find((l) => l.place === (inside ? cut.after + 1 : cut.after));
  return {
    title: titleOf(source, cut),
    about:
      list === "world"
        ? null
        : `Places in ${withThe(listName(list, called))}. ${listAbout(list, called)}`,
    text: cut.text,
    gap:
      other === undefined
        ? null
        : {
            text: inside
              ? `${money(mine - other.money)} clear of the line`
              : `${money(other.money - mine)} short of the line`,
            tone: inside ? "up" : "down",
          },
    rows,
    list,
    listName: listName(list, called),
  };
}

function pubTable(pub: PubLeague, called: Called): RaceView {
  const [yours] = pub.teams;
  const points = (t: PubLeague["teams"][number]): number => t.won * 2 + t.drawn;
  return {
    title: pubLeague(called),
    about: null,
    text: `${plural(yours?.played ?? 0, "night")} played. Two points for a win.`,
    gap: null,
    rows: leagueTable(pub).map((team, i) => ({
      place: i + 1,
      name: team.name,
      value: plural(points(team), "point"),
      you: team === yours,
      drops: null,
      line: null,
      skipped: false,
    })),
    list: null,
    listName: "",
  };
}
