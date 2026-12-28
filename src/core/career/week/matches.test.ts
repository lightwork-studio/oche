import { describe, expect, it } from "vitest";
import { CAREER, TOUR } from "../game";
import { newPlayer } from "../testing/careers";
import type { Career, EventReport, MatchLine, PastEvent } from "../types";
import { closed, KEPT_EVENTS, KEPT_SEASONS, reported, rewarded } from "./matches";
import { endWeek } from "./week";

const line = (event: string, round = "Last 64", won = false): MatchLine => ({
  season: 1,
  week: 10,
  event,
  kind: "open",
  round,
  opponent: 5,
  won,
  score: won ? [4, 1] : [1, 4],
  average: 60,
  theirAverage: 70,
  s180: 0,
  highestFinish: null,
  simulated: false,
});

type Kept = Pick<Career, "events" | "past" | "matches">;
const NOTHING: Kept = { events: [], past: [], matches: [] };

/** With one more match, as the career counts it. */
function played(kept: Kept, match: MatchLine, place: number | null, paid: number): Kept {
  return { ...reported(kept, match, place, paid), matches: [...kept.matches, match] };
}

/** Enough other events to push out the ones before. */
function others(kept: Kept): Kept {
  return Array.from({ length: KEPT_EVENTS }, (_, i) => line(`1:open-2${i}`)).reduce(
    (now, match) => played(now, match, 60, 10),
    kept,
  );
}

describe("an event that others have taken the place of", () => {
  const begun = others(played(NOTHING, line("1:world", "Last 128", true), 50, 300));

  it("stays in short", () => {
    expect(begun.events).toHaveLength(KEPT_EVENTS);
    expect(begun.past).toEqual([
      {
        event: "1:world",
        over: false,
        round: "Last 128",
        won: true,
        place: [50, null],
        money: { paid: 300, prize: 0, tax: 0 },
      },
    ]);
  });

  it("still gets its prize and the place after it, once", () => {
    const paid = rewarded(begun, "1:world", { prize: 1000, tax: 200 });
    const over = closed(paid, new Set(["1:world"]), 40);
    expect(over.past[0]).toMatchObject({
      over: true,
      place: [50, 40],
      money: { paid: 300, prize: 1000, tax: 200 },
    });
    expect(closed(over, new Set(["1:world"]), 30).past).toEqual(over.past);
  });

  it("comes back with its first place and all its matches when the player plays on in it", () => {
    const on = played(begun, line("1:world", "Last 64"), 45, 300);
    expect(on.events.at(-1)).toMatchObject({ event: "1:world", place: [50, null] });
    expect(on.events.at(-1)?.matches.map((m) => m.round)).toEqual(["Last 128", "Last 64"]);
    // Another one has made room for it, and none is there twice.
    expect(on.past.map((e) => e.event)).toEqual(["1:open-20"]);
  });

  it("isn't given a place that nobody wrote down", () => {
    const old: PastEvent = { event: "1:floor-01", over: false, round: "Last 64", won: false };
    const now = closed({ events: [], past: [old] }, new Set([old.event]), 40);
    expect(now.past).toEqual([{ ...old, over: true }]);
  });
});

it("doesn't bring back an event of too long ago when others push it out of the last few", () => {
  const season = KEPT_SEASONS + 3;
  const report = (event: string): EventReport => ({
    event,
    matches: [line(event)],
    place: [60, 60],
    over: true,
  });
  const events = ["1:open-05", "3:open-05", "4:open-05", "5:open-05", "6:open-05"].map(report);
  const next = (kept: Kept, event: string): Kept =>
    played(kept, { ...line(event), season }, 60, 10);
  const first = next({ ...NOTHING, events }, `${season}:open-05`);
  expect(first.past).toEqual([]);
  expect(next(first, `${season}:open-06`).past.map((e) => e.event)).toEqual(["3:open-05"]);
});

it("keeps an event in short whose opponent the world forgets as a season ends", () => {
  const start = CAREER.create(newPlayer("forgotten"));
  const { people } = start.world;
  const known = people.find((p) => p.id !== start.world.playerId)?.id ?? 0;
  const gone = start.world.nextId + 5;
  const report = (event: string, opponent: number): EventReport => ({
    event,
    matches: [{ ...line(event), opponent }],
    place: [60, 55],
    over: true,
    money: { paid: 100, prize: 200, tax: 40 },
  });
  const career: Career = {
    ...start,
    events: [report("1:open-05", gone), report("1:open-06", known)],
    world: { ...start.world, season: 2, week: 1 },
  };
  const turned = endWeek(TOUR, career, { season: 1, week: 52 });
  expect(turned.events.map((e) => e.event)).toEqual(["1:open-06"]);
  expect(turned.past).toEqual([
    {
      event: "1:open-05",
      over: true,
      round: "Last 64",
      won: false,
      place: [60, 55],
      money: { paid: 100, prize: 200, tax: 40 },
    },
  ]);
});

it("lets go of the events of too long ago as a season ends, and only then", () => {
  const start = CAREER.create(newPlayer("long ago"));
  const season = KEPT_SEASONS + 2;
  const past = Array.from(
    { length: season - 1 },
    (_, i): PastEvent => ({ event: `${i + 1}:open-05`, over: true, round: "Final", won: false }),
  );
  const at = (s: number, week: number): Career => ({
    ...start,
    past,
    world: { ...start.world, season: s, week },
  });
  const seasons = (c: Career): readonly number[] =>
    c.past.map(({ event }) => Number(event.split(":")[0]));
  const inYear = endWeek(TOUR, at(season - 1, 11), { season: season - 1, week: 10 });
  expect(seasons(inYear)[0]).toBe(1);
  const turned = endWeek(TOUR, at(season, 1), { season: season - 1, week: 52 });
  expect(seasons(turned)[0]).toBe(season - KEPT_SEASONS);
  expect(seasons(turned)).toHaveLength(KEPT_SEASONS);
});
