import { planOf, WEEKS, weekIndex } from "../tour/calendar";
import { byStanding } from "../tour/draws";
import { withoutLapsed } from "../tour/entries";
import { type Draft, withoutForgotten } from "../tour/play";
import type { EventPlan } from "../tour/types";
import { livingById } from "../world/find";
import { CARDS, nextGeneration } from "../world/people";
import type { EventResult, Person, PersonId, SeasonLine, Title } from "../world/types";
import { ranking } from "./ranking";

/**
 * Who has a card. The top 64 of the World Ranking keep theirs after the World Championship. The
 * others keep it for its two years. The series give two each, and the School all that are left.
 */

export const SAFE_PLACES = 64;
export const CARD_YEARS = 2;
const SERIES_CARDS = 2;

/** Gives cards to `ids`, good from `season` on. Their World Ranking starts at nothing. */
function giveCards(draft: Draft, ids: readonly PersonId[], season: number): void {
  const lucky = new Set(ids);
  const card = { since: season, until: season + CARD_YEARS - 1 };
  draft.people = draft.people.map((p) => (lucky.has(p.id) ? { ...p, card } : p));
  // The School is over for them, and so is all that isn't for card holders.
  if (draft.playerId !== null && lucky.has(draft.playerId)) {
    Object.assign(draft, withoutLapsed(draft));
  }
}

function freeCards(draft: Draft): number {
  const held = [...livingById(draft.people).values()].filter((p) => p.card !== null).length;
  return CARDS - held;
}

/** After a day of the School's final stage: cards for its finalists, and at last by points. */
export function awardCards(draft: Draft, plan: EventPlan, result: EventResult): void {
  const { winner, finalist } = result;
  const finalists = [winner, finalist].filter((id): id is PersonId => id !== null);
  giveCards(draft, finalists.slice(0, freeCards(draft)), plan.season);
  if (!plan.id.endsWith("school-final-4")) return;
  const living = livingById(draft.people);
  const byPoints = [...draft.school.final]
    .filter((s) => living.get(s.person)?.card === null)
    .sort(byStanding)
    .map((s) => s.person);
  giveCards(draft, byPoints.slice(0, freeCards(draft)), plan.season);
}

/** Turns the year: notes the season, renews and takes cards, and lets everybody get older. */
export function endSeason(draft: Draft): void {
  const { season } = draft;
  const places = new Map(ranking(draft, "world").map((l) => [l.person, l.place]));
  const lines = seasonLines(draft, places);

  draft.people = draft.people.map((p): Person => {
    if (p.retired !== null) return p;
    const line = lines.get(p.id);
    const seasons = line === undefined ? p.seasons : [...p.seasons, line];
    return { ...p, seasons, card: renewed(p, places.get(p.id), season) };
  });

  const next = nextGeneration(draft.people, draft.nextId, draft.playerId, draft.seed, season);
  draft.people = next.people;
  draft.nextId = next.nextId;

  for (const name of ["challenge", "next"] as const) {
    const living = livingById(draft.people);
    const best = ranking(draft, name)
      .map((l) => l.person)
      .filter((id) => living.get(id)?.card === null)
      .slice(0, Math.min(SERIES_CARDS, freeCards(draft)));
    giveCards(draft, best, season + 1);
  }

  // The player may have lost their card, or be too old for the Fledgling Series now.
  Object.assign(draft, withoutLapsed(draft));
  // Those of the year before are forgotten, should nobody have cleared them.
  draft.lapsed = draft.lapsed.filter((id) => planOf(id).season >= season);

  draft.thursday = [];
  draft.school = { first: [], final: [] };
  draft.titles = draft.titles.filter((t) => isKept(t, draft.playerId));
  const living = livingById(draft.people);
  draft.pub = {
    ...draft.pub,
    teams: draft.pub.teams.map((t) => ({
      ...t,
      members: t.members.filter((id) => living.has(id)),
    })),
  };
  draft.people = withoutForgotten(draft);
}

/** Titles below the tour are only kept where the player was in the final. */
function isKept({ kind, winner, finalist }: Title, playerId: PersonId | null): boolean {
  if (winner === playerId || finalist === playerId) return true;
  return kind !== "open" && kind !== "challenge" && kind !== "next";
}

function renewed(p: Person, place: number | undefined, season: number): Person["card"] {
  if (p.card === null) return null;
  if (place !== undefined && place <= SAFE_PLACES) {
    return { ...p.card, until: Math.max(p.card.until, season + 1) };
  }
  return p.card.until > season ? p.card : null;
}

/** The season's line of everybody with a card, and of the player. */
function seasonLines(
  draft: Draft,
  places: ReadonlyMap<PersonId, number>,
): ReadonlyMap<PersonId, SeasonLine> {
  const { season, playerId } = draft;
  const earned = new Map<PersonId, number>();
  for (const r of draft.results) {
    if (r.at < weekIndex(season, 1) || r.at > weekIndex(season, WEEKS)) continue;
    for (const [id, amount] of r.payments) earned.set(id, (earned.get(id) ?? 0) + amount);
  }
  const titles = new Map<PersonId, number>();
  for (const t of draft.titles) {
    if (t.season !== season || t.kind === "open") continue;
    titles.set(t.winner, (titles.get(t.winner) ?? 0) + 1);
  }
  const lines = new Map<PersonId, SeasonLine>();
  for (const p of livingById(draft.people).values()) {
    if (p.card === null && p.id !== playerId) continue;
    lines.set(p.id, {
      season,
      average: p.average,
      place: places.get(p.id) ?? null,
      earned: earned.get(p.id) ?? 0,
      titles: titles.get(p.id) ?? 0,
    });
  }
  return lines;
}
