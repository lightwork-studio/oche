import { describe, expect, it } from "vitest";
import { NAMED_EVENTS } from "../../core/career/names/events";
import { byStanding } from "../../core/career/names/names";
import { calledWith } from "../../core/career/names/show";
import { everybodyNamed, LONG_NAMES } from "../../scenarios/career/names";
import { type SampleName, sampleSource } from "../../scenarios/career/sample";
import { automaticOf, calendarOf, eventOf, FILTERS } from "./calendar-model";
import { listsOf } from "./cuts";
import { drawOf } from "./draw-model";
import { matchPreviewOf } from "./match-model";
import { moneyOf } from "./money-model";
import { messagesOf, noOpensText, officeOf, stripOf, tipOf, usesOf } from "./office-model";
import { historyOf, playerOf } from "./player-model";
import { raceOf } from "./race-model";
import { pickOf, rankingOf } from "./rankings-model";
import { eventResultOf, lastEvents, matchResultOf } from "./results-model";
import { type CareerSource, calendarIn, calledIn, drawsIn, namedSource } from "./source";

/** With everybody and everything renamed, nobody and nothing may go by an old name anywhere. */
const SAMPLES: readonly SampleName[] = [
  "tour",
  "match",
  "result",
  "after",
  "pub",
  "break",
  "broke",
  "opens",
  "asks",
  "card",
];

/** All that a page is told, in one piece. Who somebody is to the game, for their face, isn't shown. */
function told(source: CareerSource): readonly unknown[] {
  const events = calendarIn(source).map(({ id }) => id);
  const lists = listsOf(calledIn(source));
  const best = byStanding(source.career.world).slice(0, 40);
  return [
    ...[officeOf, stripOf, tipOf, usesOf, messagesOf, noOpensText, raceOf, moneyOf, historyOf].map(
      (of) => of(source),
    ),
    ...[matchPreviewOf, matchResultOf, automaticOf].map((of) => of(source)),
    ...FILTERS.map(({ id }) => calendarOf(source, id)),
    ...events.flatMap((id) => [eventOf(source, id), eventResultOf(source, id)]),
    ...[...new Set([...drawsIn(source), ...lastEvents(source)])].flatMap((id) => [
      drawOf(source, id),
      eventResultOf(source, id),
    ]),
    lists,
    ...lists.map(({ id }) => rankingOf(source, id)),
    ...lists.flatMap(({ id }) => best.slice(0, 5).map((p) => pickOf(source, id, p.id))),
    ...best.map((p) => playerOf(source, p.id)),
  ];
}

function textsIn(value: unknown, into: Set<string>): Set<string> {
  if (typeof value === "string") into.add(value);
  else if (value instanceof Map) textsIn([...value], into);
  else if (typeof value === "object" && value !== null) {
    for (const v of Object.values(value)) textsIn(v, into);
  }
  return into;
}

describe("the names of the player's own", () => {
  it.each(SAMPLES)(
    "stand on every page of %s where an invented one stood",
    { timeout: 60_000 },
    (sample) => {
      const bare = sampleSource(sample);
      const { world } = bare.career;
      const called = calledWith(everybodyNamed(world, LONG_NAMES.words));
      const before = textsIn(told(bare), new Set());
      const after = [...textsIn(told(namedSource(bare, called)), new Set())];
      const people = byStanding(world).map(({ last }) => last);
      const names = [
        ...people,
        "School",
        ...NAMED_EVENTS.map((e) => e.invented.replace(/^The /, "")),
      ];
      const old = new RegExp(
        `(?<![\\p{L}-])(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}-])`,
        "u",
      );
      expect([...before].filter((text) => old.test(text)).length).toBeGreaterThan(20);
      expect(after.filter((text) => old.test(text))).toEqual([]);
      // Nor by what the game says for short.
      // A coach is only somebody "from the league", whichever that was.
      const short = /(?<!hand from )\b(the league|pub league|pub nights?)\b/i;
      expect([...before].filter((text) => short.test(text))).not.toEqual([]);
      expect(after.filter((text) => short.test(text))).toEqual([]);
    },
  );
});
