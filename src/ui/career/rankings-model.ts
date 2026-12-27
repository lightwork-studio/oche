import type { RankingLine, RankingName } from "../../core/career/ranking/types";
import type { CountryCode, PersonId } from "../../core/career/world/types";
import { type Cut, cutsOf, listsOf } from "./cuts";
import { dates, fullName, money, percent, plural, shortName } from "./format";
import { averageText } from "./office-model";
import { type CareerSource, calledIn, defendedIn, personIn, planIn, rankingIn } from "./source";

/** The rankings: one list with its lines, and the card of the person the cursor is on. */
export interface RankingView {
  readonly list: RankingName;
  readonly name: string;
  readonly about: string;
  readonly rows: readonly RankRow[];
  /** The index of the player's row, or −1. */
  readonly you: number;
  /** What it says instead of a table. */
  readonly empty: string | null;
}

export interface RankRow {
  readonly person: PersonId;
  readonly place: number;
  readonly name: string;
  readonly country: CountryCode;
  readonly average: string;
  readonly money: string;
  readonly you: boolean;
  /** The line drawn under this row says this: "Circuit Card". */
  readonly line: string | null;
}

export function rankingOf(source: CareerSource, list: RankingName): RankingView {
  const { name, about } = listsOf(calledIn(source)).find(({ id }) => id === list) ?? {
    name: "",
    about: "",
  };
  const ranking = rankingIn(source, list);
  const cuts = new Map(
    cutsOf(list, (id) => rankingIn(source, id), calledIn(source)).map((cut) => [cut.after, cut]),
  );
  const rows = ranking.map(({ person: id, place, money: won }): RankRow => {
    const person = personIn(source, id);
    return {
      person: id,
      place,
      name: fullName(person),
      country: person.country,
      average: averageText(source, person),
      money: money(won),
      you: id === source.career.world.playerId,
      line: cuts.get(place)?.name ?? null,
    };
  });
  return {
    list,
    name,
    about,
    rows,
    you: rows.findIndex(({ you }) => you),
    empty: rows.length === 0 ? "Nobody has won anything here yet." : null,
  };
}

/** Whom the cursor is on, beside the table. */
export interface PickView {
  readonly person: PersonId;
  readonly you: boolean;
  readonly name: string;
  readonly short: string;
  readonly nickname: string;
  readonly country: CountryCode;
  readonly about: string;
  readonly figures: readonly { readonly label: string; readonly value: string }[];
  /** What drops out of this list for them, the next first. */
  readonly drops: readonly { readonly when: string; readonly what: string; readonly sum: string }[];
  /** How many more there are than are shown. */
  readonly more: string | null;
  /** How far they are over or under the nearest line. */
  readonly line: string | null;
}

/** How far ahead the card looks for money that drops out, and how many lines it has for it. */
const WEEKS = 26;
const SHOWN = 5;

export function pickOf(source: CareerSource, list: RankingName, id: PersonId): PickView {
  const person = personIn(source, id);
  const ranking = rankingIn(source, list);
  const mine = ranking.find((l) => l.person === id);
  const drops = defendedIn(source, id, list, WEEKS).filter((d) => d.money > 0);
  const cuts = cutsOf(list, (name) => rankingIn(source, name), calledIn(source));
  return {
    person: id,
    you: id === source.career.world.playerId,
    name: fullName(person),
    short: shortName(person),
    nickname: person.nickname,
    country: person.country,
    about: `${person.age} years old`,
    figures: [
      { label: "Average lately", value: averageText(source, person) },
      { label: "Doubles", value: percent(person.finishing) },
      { label: "Form", value: formText(person.form) },
      { label: "Won so far", value: money(person.earned) },
    ],
    drops: drops.slice(0, SHOWN).map((d) => ({
      when: dates(d.week, 6, d.week, 6),
      what: planIn(source, d.event)?.name ?? "An old result",
      sum: money(-d.money),
    })),
    more: drops.length > SHOWN ? `and ${plural(drops.length - SHOWN, "more result")}` : null,
    line: mine === undefined ? null : lineOf(ranking, mine, cuts),
  };
}

/** `£2,250 short of the Circuit Card`: the next line up, or for whoever is over all of them the first. */
function lineOf(
  ranking: readonly RankingLine[],
  mine: RankingLine,
  cuts: readonly Cut[],
): string | null {
  const up = cuts.filter((c) => c.after < mine.place).at(-1);
  if (up !== undefined) {
    const last = ranking.find((l) => l.place === up.after);
    return last === undefined
      ? null
      : `${money(last.money - mine.money)} short of the line: ${up.name}`;
  }
  const over = cuts.find((c) => c.after >= mine.place);
  const next = over && ranking.find((l) => l.place === over.after + 1);
  return over === undefined || next === undefined
    ? null
    : `${money(mine.money - next.money)} clear of the line: ${over.name}`;
}

/** What form is called, from −5 to 5. */
export function formText(form: number): string {
  if (form >= 3) return "On fire";
  if (form >= 1) return "Good";
  if (form > -1) return "Steady";
  return form > -3 ? "Poor" : "Lost";
}
