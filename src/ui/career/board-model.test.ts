import { beforeAll, describe, expect, it } from "vitest";
import { CAREER } from "../../core/career/game";
import { playOn } from "../../core/career/match/fixtures";
import { type LegRecord, playConfig, startCareerMatch } from "../../core/career/match/match";
import { restoreMatch } from "../../core/career/match/save";
import type { MatchSetup } from "../../core/career/match/setup";
import { NO_TALLY } from "../../core/career/match/tally";
import { currentLeg } from "../../core/match/match";
import { summarizePlay } from "../../core/play/play";
import { createRngStream } from "../../core/rng";
import type { CareerNow } from "../../render/career-game";
import { atFloorEvent } from "../../scenarios/career/board";
import { type HudModel, hudModel } from "../hud-model";
import { type BoardModel, boardModel } from "./board-model";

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

function never(): never {
  throw new Error("no match is at the board");
}

/** The board after legs won by each of `winners`. */
function board(
  winners: readonly (0 | 1)[],
  change: Partial<CareerNow> = {},
  length: MatchSetup["length"] = { legs: 3 },
  simulated = 0,
): BoardModel {
  const legs = winners.map(
    (winner, i): LegRecord => ({
      set: length.sets === undefined ? 0 : Math.floor(i / length.legs),
      starter: (i % 2) as 0 | 1,
      winner,
      tallies: [NO_TALLY, { ...NO_TALLY, darts: 15, points: 501, checkout: 40 }],
      played: i >= simulated,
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
    expect(round).toBe(`${base.round} · Best of 5 legs`);
    expect(sets).toBe(false);
    expect(rows[0]).toMatchObject({ name: "Ashdown", you: true, legs: 2, left: 501, first: false });
    expect(rows[1]).toMatchObject({ name: "Vermeer", legs: 1, first: true, active: true });
    // Nothing thrown, no average.
    expect(rows[0].average).toBe("–");
    expect(rows[1].average).toBe("100.2");
  });

  /** The board with a visit, a way out or a clock as the HUD's own model has them. */
  const withModel = (change: Partial<HudModel>, now: Partial<CareerNow> = {}): BoardModel => {
    const { match } = base;
    const model = hudModel(summarizePlay(match.play, playConfig(match)), null, null);
    return boardModel({ ...base, ...now }, { ...model, ...change });
  };

  it("has the sets, and the legs of the set in play", () => {
    const { rows, sets } = board([0, 0, 1], {}, { legs: 2, sets: 3 });
    expect(sets).toBe(true);
    expect(rows.map((r) => [r.sets, r.legs])).toEqual([
      [1, 0],
      [0, 1],
    ]);
  });

  it("has what each has left, and whose visit it is", () => {
    const rng = createRngStream("rests");
    const { match } = playOn(startCareerMatch({ ...setup, firstStarter: 1 }, rng), rng, (m) => {
      const { visits, scores } = currentLeg(m.play.match);
      return visits.length >= 2 && scores[0] !== scores[1] && m.play.turn === 1;
    });
    const { rows } = boardModel(
      { ...base, match },
      hudModel(summarizePlay(match.play, playConfig(match)), null, null),
    );
    expect(rows.map((r) => r.left)).toEqual(currentLeg(match.play.match).scores);
    expect(rows.map((r) => r.active)).toEqual([false, true]);
    expect(rows.map((r) => r.first)).toEqual([false, true]);
  });

  it("has the visit, Bust for one that counts nothing, the way out and the last seconds", () => {
    const visit = {
      ...hudModel(summarizePlay(base.match.play, playConfig(base.match)), null, null).visit,
      ...{ you: true, slots: ["T20", "20", ""], total: 80 },
    };
    expect(withModel({ visit }).visit).toEqual({ you: true, slots: visit.slots, total: "80" });
    expect(withModel({ visit: { ...visit, status: "bust" } }).visit?.total).toBe("Bust");
    expect(withModel({ checkout: ["T20", "D16"] }).checkout).toEqual(["T20", "D16"]);
    const timer = { seconds: 4, fraction: 0.1, urgent: true };
    expect(withModel({ timer }).seconds).toBe(4);
    expect(withModel({ timer: { ...timer, seconds: 12, urgent: false } }).seconds).toBeNull();
    // None of the league's visit at the throw for the start.
    const bull = { stage: "yours", starter: null, off: [null, null] } as const;
    expect(withModel({ visit, checkout: ["T20"] }, { bull })).toMatchObject({
      visit: null,
      checkout: null,
    });
  });

  it("lights whoever throws at the bull", () => {
    const lit = (stage: "yours" | "theirs" | "over"): readonly boolean[] =>
      board([], { bull: { stage, starter: null, off: [null, null] } }).rows.map((r) => r.active);
    expect(lit("yours")).toEqual([true, false]);
    expect(lit("theirs")).toEqual([false, true]);
    expect(lit("over")).toEqual([false, false]);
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

  it("tells a player who joins what was simulated, until they have thrown a leg", () => {
    const joined = (winners: readonly (0 | 1)[], simulated = winners.length) =>
      board(winners, {}, { legs: 3 }, simulated).line;
    expect(joined([0, 1, 0])).toBe("The first 3 legs were simulated. This leg wins you the match");
    expect(joined([1, 1])).toBe("The first 2 legs were simulated. Vermeer plays for the match");
    expect(joined([0, 1, 0, 1], 3)).toBe("This leg decides it");
    expect(board([1], {}, { legs: 2 }, 1).line).toBe(
      "The first leg was simulated. Vermeer plays for the match",
    );
  });

  it("still tells it after the opponent's first visit, until the player throws or has to hurry", () => {
    const { match, rng } = restoreMatch(
      CAREER.takeOn(atFloorEvent("join-1"), "join").match?.snapshot ?? never(),
    );
    const lineAt = (visits: number, darts: number, change: Partial<HudModel> = {}) => {
      const at = playOn(match, rng, ({ play }) => {
        const over = currentLeg(play.match).visits.length;
        return over === visits && play.darts.length === darts && play.phase === "aiming";
      }).match;
      expect(at.play.turn).toBe(visits % 2 === 0 ? 1 : 0);
      const model = hudModel(summarizePlay(at.play, playConfig(at)), null, null);
      return boardModel({ ...base, match: at }, { ...model, ...change }).line;
    };
    const note = "The first 2 legs were simulated. Vermeer plays for the match";
    expect(lineAt(0, 2)).toBe(note);
    expect(lineAt(1, 0)).toBe(note);
    expect(lineAt(1, 0, { timer: { seconds: 4, fraction: 0.1, urgent: true } })).toBeNull();
    expect(lineAt(1, 1)).toBeNull();
    expect(lineAt(2, 0)).toBeNull();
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

it("says who has won, with each player's numbers on their own side", () => {
  const title = (winner: 0 | 1, won: "set" | "match"): string | undefined =>
    board([winner, winner], { won }, { legs: 2, sets: 3 }).card?.title;
  expect(title(0, "match")).toBe("You win");
  expect(title(1, "match")).toBe("Vermeer wins");
  expect(title(1, "set")).toBe("Set to Vermeer");
  // Only the opponent has thrown anything in these legs.
  const { card } = board([1, 1], { won: "set" }, { legs: 2, sets: 3 });
  expect(card).toMatchObject({ won: false, names: ["Ashdown", "Vermeer"], score: "0–1" });
  const of = (label: string) => card?.rows.find((r) => r.label === label)?.values;
  expect(of("Highest finish")).toEqual(["–", "40"]);
  expect(of("Average")?.[1]).toBe("100.2");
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
