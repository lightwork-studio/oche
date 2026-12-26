import type { EventPlan, RoundPlan } from "../../core/career/tour/types";
import type { Person, PersonId } from "../../core/career/world/types";
import { countryName } from "./countries";
import { fullName, lengthText, money, percent } from "./format";
import { averageText, type Figure } from "./office-model";
import { formText } from "./rankings-model";
import { type CareerSource, playerIn, rankingIn } from "./source";

/** The page before a match: both players in the same rows, and what is at stake between them. */
export interface MatchPreview {
  readonly event: string;
  readonly eventId: string;
  readonly round: string;
  readonly length: string;
  /** Said when the player's own matches are shorter than the tour's. */
  readonly theirLength: string | null;
  readonly stakes: readonly Figure[];
  /** How often they have met. */
  readonly met: string;
  readonly you: Side;
  readonly them: Side;
}

export interface Side {
  readonly person: PersonId;
  readonly name: string;
  readonly nickname: string;
  readonly about: string;
  readonly figures: readonly Figure[];
}

export function matchPreviewOf(source: CareerSource): MatchPreview | null {
  const { career, api } = source;
  const due = api.due(career);
  if (due === null) return null;
  const { event, round, opponent, meeting, setup } = due;
  const [length, real] = [lengthText(setup.length), lengthText(round.length)];
  return {
    event: event.name,
    eventId: event.id,
    round: round.name,
    length,
    theirLength:
      length === real ? null : `The others play ${real.slice(0, 1).toLowerCase()}${real.slice(1)}`,
    stakes: stakesOf(event, round),
    met: meeting === null ? "You have never met" : `You have met: ${meeting.won}–${meeting.lost}`,
    you: sideOf(source, playerIn(source)),
    them: sideOf(source, opponent),
  };
}

/** What losing pays, and what is safe for whoever wins. Nothing where a table pays, or nobody. */
function stakesOf(event: EventPlan, round: RoundPlan): readonly Figure[] {
  const at = event.rounds.findIndex(({ name }) => name === round.name);
  const next = event.rounds[at + 1];
  const win = next === undefined ? event.winner : next.loser;
  if (win === 0 && round.loser === 0) return [];
  return [
    { label: next === undefined ? "The winner gets" : "Winning is good for", value: money(win) },
    { label: "Losing pays", value: round.loser === 0 ? "nothing" : money(round.loser) },
  ];
}

function sideOf(source: CareerSource, person: Person): Side {
  const place = rankingIn(source, "world").find((l) => l.person === person.id)?.place;
  return {
    person: person.id,
    name: fullName(person),
    nickname: person.nickname,
    about: `${countryName(person.country)}, ${person.age}`,
    figures: [
      { label: "World Ranking", value: place === undefined ? "–" : String(place) },
      { label: "Average lately", value: averageText(source, person) },
      { label: "Doubles", value: percent(person.finishing) },
      { label: "Form", value: formText(person.form) },
      { label: "Favourite double", value: `D${person.double}` },
    ],
  };
}
