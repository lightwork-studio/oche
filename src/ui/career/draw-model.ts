import { groupTables } from "../../core/career/tour/draws";
import { SIDE } from "../../core/career/tour/pub";
import type {
  DrawRound,
  EventDraw,
  EventPlan,
  MatchLength,
  TourMatch,
} from "../../core/career/tour/types";
import type { PersonId } from "../../core/career/world/types";
import { average, lengthText, money, shortName, signed } from "./format";
import { type CareerSource, drawIn, personIn, planIn } from "./source";

/**
 * A draw, ready to be shown. A tree is cut into **sections** of at most eight first matches, which fit a
 * window with every size of writing, and one more for the last rounds, where the sections meet. Rounds
 * that aren't a tree (pairs drawn anew, groups, a league night) are lists.
 *
 * A match is found by its round and its place in the round, everywhere.
 */
export interface DrawView {
  readonly event: string;
  readonly name: string;
  readonly rounds: readonly RoundView[];
  /** The tree in sections, or none for a draw without a tree. */
  readonly sections: readonly Section[];
  /** The player's matches, the first round first. */
  readonly yours: readonly MatchRef[];
  /** Who won, or null while it goes on. */
  readonly winner: string | null;
}

export interface MatchRef {
  readonly round: number;
  readonly match: number;
}

export interface RoundView {
  readonly name: string;
  readonly length: string;
  /** What losing here pays, or null for nothing. */
  readonly loser: string | null;
  readonly kind: DrawRound["kind"];
  readonly matches: readonly MatchView[];
  /** The tables of a group stage. */
  readonly groups: readonly GroupView[];
  /** The teams that met on a league night, with the matches between them, or none. */
  readonly teams: readonly TeamView[];
}

export interface TeamView {
  /** "The Copper Kettle 3–1 The Anchor". */
  readonly title: string;
  readonly matches: readonly MatchView[];
}

export interface GroupView {
  readonly name: string;
  readonly rows: readonly {
    readonly person: PersonId;
    readonly name: string;
    readonly points: number;
    /** Legs won less legs lost: "+3". */
    readonly legs: string;
    readonly you: boolean;
  }[];
}

export interface MatchView extends MatchRef {
  readonly sides: readonly [SideView, SideView];
  readonly played: boolean;
  /** Whether the player is in it. */
  readonly yours: boolean;
}

export interface SideView {
  readonly person: PersonId | null;
  /** The name, "Bye", or "" while nobody is known. */
  readonly name: string;
  readonly seed: number | null;
  readonly score: string;
  readonly average: string;
  readonly won: boolean;
  readonly you: boolean;
}

export interface Section {
  readonly name: string;
  /** Who is still in it, or its best seeds before it begins: for the overview. */
  readonly who: readonly string[];
  readonly yours: boolean;
  /** Its rounds from the left, each with the places of its matches in that round. */
  readonly columns: readonly { readonly round: number; readonly matches: readonly number[] }[];
}

/** How many matches of its widest round a section holds at most. */
export const SECTION_MATCHES = 8;

export function drawOf(source: CareerSource, event: string): DrawView | null {
  const [draw, plan] = [drawIn(source, event), planIn(source, event)];
  if (draw === null || plan === null) return null;
  const you = source.career.world.playerId;
  const seeds = new Map(draw.field.slice(0, draw.seeds).map((id, i) => [id, i + 1]));
  const rounds = plan.rounds.length > 0 ? allRounds(draw, plan) : draw.rounds;
  const views = rounds.map((round, r): RoundView => {
    const { name = `Round ${r + 1}`, length, loser = 0 } = plan.rounds[r] ?? {};
    const matches = round.matches.map((match, m) =>
      matchView(source, match, { round: r, match: m }, seeds, you, {
        // Nobody else comes into a first round or one that is drawn.
        bye: r === 0 || round.kind !== "tree",
      }),
    );
    return {
      name,
      length: length === undefined ? "" : lengthText(length as MatchLength),
      loser: loser === 0 ? null : money(loser),
      kind: round.kind,
      matches,
      groups: round.kind === "group" ? groupsOf(source, plan, draw, r) : [],
      teams: round.kind === "team" ? teamsOf(source, matches) : [],
    };
  });
  const yours = views.flatMap((round) =>
    round.matches.filter((m) => m.yours).map(({ round, match }) => ({ round, match })),
  );
  const last = views.at(-1);
  const final = last?.matches.length === 1 ? last.matches[0] : undefined;
  return {
    event,
    name: plan.name,
    rounds: views,
    sections: sectionsOf(views),
    yours,
    winner: final?.sides.find((s) => s.won)?.name ?? null,
  };
}

/** The rounds that are drawn, and empty ones for the rest of a tree, so it can be seen to its end. */
function allRounds(draw: EventDraw, plan: EventPlan): readonly DrawRound[] {
  const rounds = [...draw.rounds];
  const places = plan.places ?? 1;
  while (rounds.length < plan.rounds.length) {
    const last = rounds.at(-1);
    if (last?.kind !== "tree" || last.matches.length <= places) break;
    const matches = Array.from(
      { length: Math.ceil(last.matches.length / 2) },
      (): TourMatch => ({ a: null, b: null, result: null }),
    );
    rounds.push({ kind: "tree", matches });
  }
  return rounds;
}

function matchView(
  source: CareerSource,
  match: TourMatch,
  at: MatchRef,
  seeds: ReadonlyMap<PersonId, number>,
  you: PersonId | null,
  { bye }: { readonly bye: boolean },
): MatchView {
  const { a, b, result } = match;
  const side = (person: PersonId | null, other: PersonId | null, i: 0 | 1): SideView => {
    const mine = result?.score[i];
    const theirs = result?.score[i === 0 ? 1 : 0];
    return {
      person,
      name:
        person !== null ? shortName(personIn(source, person)) : bye && other !== null ? "Bye" : "",
      seed: person === null ? null : (seeds.get(person) ?? null),
      score: mine === undefined ? "" : String(mine),
      average: result === null ? "" : average(result.averages[i]),
      won: mine !== undefined && theirs !== undefined && mine > theirs,
      you: person !== null && person === you,
    };
  };
  const sides = [side(a, b, 0), side(b, a, 1)] as const;
  return { ...at, sides, played: result !== null, yours: sides.some((s) => s.you) };
}

/** A league night by the teams that met, as they are now: a new autumn makes new teams. */
function teamsOf(source: CareerSource, matches: readonly MatchView[]): readonly TeamView[] {
  const { teams } = source.career.world.pub;
  return Array.from({ length: matches.length / SIDE }, (_, f) => {
    const singles = matches.slice(f * SIDE, (f + 1) * SIDE);
    // Somebody from outside may stand in, so one of the team is enough.
    const name = (i: 0 | 1): string | undefined =>
      teams.find(({ members }) =>
        singles.some(({ sides }) => {
          const { person } = sides[i];
          return person !== null && members.includes(person);
        }),
      )?.name;
    const won = (i: 0 | 1): number => singles.filter((m) => m.sides[i].won).length;
    const [home, away] = [name(0), name(1)];
    const isKnown = home !== undefined && away !== undefined && home !== away;
    return {
      title: isKnown ? `${home} ${won(0)}–${won(1)} ${away}` : `${won(0)}–${won(1)}`,
      matches: singles,
    };
  });
}

/** The groups after round `r`, as they stood then. */
function groupsOf(
  source: CareerSource,
  plan: EventPlan,
  draw: EventDraw,
  r: number,
): readonly GroupView[] {
  const you = source.career.world.playerId;
  const until = { ...draw, rounds: draw.rounds.slice(0, r + 1) };
  return groupTables(plan, until).map((table, g) => ({
    name: `Group ${String.fromCharCode(65 + g)}`,
    rows: table.map(({ person, points, legs }) => ({
      person,
      name: shortName(personIn(source, person)),
      points,
      legs: signed(legs),
      you: person === you,
    })),
  }));
}

/**
 * Which matches lead to match `match` of `round`: two where the round is half as wide as the one before,
 * and one where it is as wide, since the others there are seeds who begin in it.
 */
export function feedersOf(
  rounds: readonly Pick<RoundView, "kind" | "matches">[],
  { round, match }: MatchRef,
): readonly MatchRef[] {
  const [now, before] = [rounds[round], rounds[round - 1]];
  if (now?.kind !== "tree" || before?.kind !== "tree") return [];
  const all = before.matches.length === now.matches.length ? [match] : [match * 2, match * 2 + 1];
  return all.filter((m) => m < before.matches.length).map((m) => ({ round: round - 1, match: m }));
}

/** The match the winner of this one goes to, or null after the last. */
export function nextOf(
  rounds: readonly Pick<RoundView, "kind" | "matches">[],
  { round, match }: MatchRef,
): MatchRef | null {
  const [now, after] = [rounds[round], rounds[round + 1]];
  if (now?.kind !== "tree" || after?.kind !== "tree") return null;
  return {
    round: round + 1,
    match: after.matches.length === now.matches.length ? match : Math.floor(match / 2),
  };
}

function sectionsOf(rounds: readonly RoundView[]): readonly Section[] {
  const first = rounds.findIndex((r) => r.kind === "tree");
  if (first < 0) return [];
  const tree = rounds.slice(first);
  const widest = Math.max(...tree.map((r) => r.matches.length));
  const ends = tree.at(-1)?.matches.length ?? 1;
  // Each section ends in one match of the round in which there are as many matches as sections.
  const count = Math.max(ends, Math.ceil(widest / SECTION_MATCHES));
  const meet = tree.findIndex(
    (r, i) => r.matches.length === count && tree[i + 1]?.matches.length !== count,
  );
  const end = first + (meet < 0 ? tree.length - 1 : meet);
  const whole = count === 1 || end === rounds.length - 1;
  const sections = Array.from({ length: rounds[end]?.matches.length ?? 0 }, (_, s): Section => {
    const columns: { round: number; matches: readonly number[] }[] = [{ round: end, matches: [s] }];
    for (let round = end; round > first; round--) {
      const matches = (columns[0]?.matches ?? []).flatMap((match) =>
        feedersOf(rounds, { round, match }).map((m) => m.match),
      );
      columns.unshift({ round: round - 1, matches });
    }
    return section(rounds, count === 1 ? "The draw" : `Section ${s + 1}`, columns);
  });
  if (whole) return sections;
  const last = rounds.slice(end + 1).map((round, i) => ({
    round: end + 1 + i,
    matches: round.matches.map((_, m) => m),
  }));
  return [...sections, section(rounds, "The last rounds", last)];
}

function section(rounds: readonly RoundView[], name: string, columns: Section["columns"]): Section {
  const matches = columns.flatMap(({ round, matches }) =>
    matches.flatMap((m) => rounds[round]?.matches[m] ?? []),
  );
  const out = new Set(
    matches
      .filter((m) => m.played)
      .flatMap((m) => m.sides.filter((s) => !s.won).map((s) => s.person)),
  );
  const people = new Map(
    matches.flatMap((m) => m.sides.filter((s) => s.person !== null).map((s) => [s.person, s])),
  );
  const left = [...people.values()].filter((s) => !out.has(s.person));
  left.sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999));
  return {
    name,
    who: left.slice(0, 2).map((s) => s.name),
    yours: matches.some((m) => m.yours),
    columns,
  };
}

/** The section and the match the player is to look at first: their last one, or the first section. */
export function startOf(view: DrawView): {
  readonly section: number;
  readonly at: MatchRef | null;
} {
  const at = view.yours.at(-1) ?? null;
  const last = view.rounds.length - 1;
  if (at === null) {
    // Over, it opens where it was decided.
    const section = view.winner === null ? 0 : Math.max(0, view.sections.length - 1);
    const { round, matches } = view.sections[section]?.columns.at(-1) ?? {
      round: last,
      matches: [],
    };
    return { section, at: view.winner === null ? null : { round, match: matches[0] ?? 0 } };
  }
  return { section: Math.max(0, sectionOf(view, at)), at };
}

/** The index of the section a match is in, or −1. */
export function sectionOf({ sections }: DrawView, { round, match }: MatchRef): number {
  return sections.findIndex((s) =>
    s.columns.some((c) => c.round === round && c.matches.includes(match)),
  );
}

/** All matches of one person, the first round first, for the line through the tree. */
export function pathOf({ rounds }: DrawView, person: PersonId): readonly MatchRef[] {
  return rounds.flatMap((round) =>
    round.matches
      .filter((m) => m.sides.some((s) => s.person === person))
      .map(({ round, match }) => ({ round, match })),
  );
}
