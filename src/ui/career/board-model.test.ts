import { beforeAll, describe, expect, it } from "vitest";
import { CAREER } from "../../core/career/game";
import { type LegRecord, playConfig, startCareerMatch } from "../../core/career/match/match";
import { restoreMatch } from "../../core/career/match/save";
import type { MatchSetup } from "../../core/career/match/setup";
import { NO_TALLY } from "../../core/career/match/tally";
import { summarizePlay } from "../../core/play/play";
import { createRngStream } from "../../core/rng";
import type { CareerNow } from "../../render/career-game";
import { atFloorEvent } from "../../scenarios/career/board";
import { hudModel } from "../hud-model";
import { type BoardModel, boardModel, firstTo } from "./board-model";

let base: CareerNow;
let setup: MatchSetup;
beforeAll(() => {
  const career = CAREER.takeOn(atFloorEvent("model"), "play");
  const due = CAREER.due(career);
  if (career.match === null || due === null) throw new Error("no match is at the board");
  const { match } = restoreMatch(career.match.snapshot);
  setup = { ...match.setup, length: { legs: 3 }, firstStarter: 0 };
  base = {
    event: due.event,
    round: due.round.name,
    names: ["Ashdown", "Vermeer"],
    match,
    bull: null,
    walkOn: null,
    won: null,
    overMs: 0,
    heart: { strength: 0, beat: 0 },
    canSkip: false,
    paused: false,
    held: false,
    lost: false,
    problem: null,
  };
}, 60_000);

/** The board after legs won by each of `winners`. */
function board(
  winners: readonly (0 | 1)[],
  change: Partial<CareerNow> = {},
  length: MatchSetup["length"] = { legs: 3 },
): BoardModel {
  const legs = winners.map(
    (winner, i): LegRecord => ({
      set: length.sets === undefined ? 0 : Math.floor(i / length.legs),
      starter: (i % 2) as 0 | 1,
      winner,
      tallies: [NO_TALLY, { ...NO_TALLY, darts: 15, points: 501, checkout: 40 }],
      played: true,
    }),
  );
  const match = startCareerMatch({ ...setup, length }, createRngStream("model"), legs);
  const now = { ...base, match: { ...match, play: { ...match.play, timeMs: 10 } }, ...change };
  return boardModel(now, hudModel(summarizePlay(now.match.play, playConfig(match)), null, null));
}

describe("the score in the corner", () => {
  it("has both names, the legs, what is left, and a dot for who threw first", () => {
    const { rows, event, round, sets } = board([0, 1, 0]);
    expect(event).toBe(base.event.name);
    expect(round).toBe(`${base.round} · First to 3 legs`);
    expect(sets).toBe(false);
    expect(rows[0]).toMatchObject({ name: "Ashdown", you: true, legs: 2, left: 501, first: false });
    expect(rows[1]).toMatchObject({ name: "Vermeer", legs: 1, first: true, active: true });
    // Nothing thrown, no average.
    expect(rows[0].average).toBe("–");
    expect(rows[1].average).toBe("100.2");
  });

  it("says what a match needs", () => {
    expect(firstTo({ legs: 6 })).toBe("First to 6 legs");
    expect(firstTo({ legs: 5, sets: 3 })).toBe("First to 3 sets");
    expect(firstTo({ legs: 1 })).toBe("One leg");
    expect(firstTo({ legs: 5, sets: 3, doubleIn: true })).toBe("First to 3 sets, double in");
  });
});

describe("the line under the board", () => {
  it("tells of the throw for the start", () => {
    const at = (stage: "yours" | "theirs" | "over", starter: 0 | 1 | null): BoardModel =>
      board([], { bull: { stage, starter, off: [null, null] } });
    expect(at("yours", null).line).toContain("nearer one starts");
    expect(at("yours", null).visit).toBeNull();
    expect(at("over", null).line).toBe("Nothing in it. Both again.");
    expect(at("over", 0).line).toBe("You throw first");
    expect(at("over", 1).line).toBe("Vermeer throws first");
  });

  it("tells what the leg is for, at its start", () => {
    expect(board([]).line).toBe("You throw first");
    expect(board([0]).line).toBeNull();
    expect(board([0, 0]).line).toBe("This leg wins you the match");
    expect(board([1, 1]).line).toBe("Vermeer plays for the match");
    expect(board([0, 1, 0, 1]).line).toBe("This leg decides it");
  });

  it("tells who won the last leg, and with what", () => {
    expect(board([1], { won: "leg" }).line).toBe("Leg to Vermeer: 15 darts, out from 40");
  });
});

it("has a card for a set, with the match so far", () => {
  const { card, line } = board([0, 0], { won: "set" }, { legs: 2, sets: 3 });
  expect(line).toBeNull();
  expect(card).toMatchObject({ kind: "set", won: true, title: "Your set", score: "1–0" });
  expect(card?.rows.map((r) => r.label)).toContain("Average");
});

it("says on the card what couldn't be saved", () => {
  const won = { won: "match" as const, problem: "the disk is full" };
  expect(board([0, 0], won).card?.problem).toBe("the disk is full");
  expect(board([0, 0], { won: "match" }).card?.problem).toBeNull();
});

it("beats with the heart, and is still without one", () => {
  expect(board([]).pulse).toBe(0);
  const [low, high] = [0, 1].map((beat) => board([], { heart: { strength: 0.8, beat } }).pulse);
  expect(low).toBeGreaterThan(0);
  expect(high).toBeGreaterThan(low ?? 1);
});
