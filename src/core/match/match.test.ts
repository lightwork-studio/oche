import { describe, expect, it } from "vitest";
import {
  type BoardGeometry,
  createBoardGeometry,
  NO_MODIFIERS,
  STANDARD_ORDER,
  setSegmentValue,
} from "../board/geometry";
import { type Hit, hitTest } from "../board/hit-test";
import {
  currentLeg,
  currentPlayer,
  DEFAULT_MATCH_CONFIG,
  dartsLeft,
  type LegResult,
  legsToWin,
  type MatchAction,
  type MatchConfig,
  type MatchEvent,
  type MatchState,
  type MatchStep,
  matchActions,
  reduce,
  replay,
  startMatch,
  visitTotal,
} from "./match";
import { legStats } from "./stats";

const REGULATION = createBoardGeometry();
const RADIUS = { S: 130, D: 166, T: 103 } as const;

/**
 * The hit for a dart written in the usual notation, found by `hitTest` at the middle of that bed:
 * `T20`, `D12`, `S5`, `BULL` (50), `OB` (outer bull, 25) or `MISS` (off the board).
 */
function dart(code: string, board: BoardGeometry = REGULATION): Hit {
  if (code === "BULL") return hitTest({ x: 0, y: 0 }, board);
  if (code === "OB") return hitTest({ x: 0, y: 11 }, board);
  if (code === "MISS") return hitTest({ x: 0, y: 200 }, board);
  const bed = code[0];
  const index = STANDARD_ORDER.indexOf(Number(code.slice(1)));
  if ((bed !== "S" && bed !== "D" && bed !== "T") || index < 0) throw new Error(`bad dart ${code}`);
  const rad = (index * 18 * Math.PI) / 180;
  return hitTest({ x: RADIUS[bed] * Math.sin(rad), y: RADIUS[bed] * Math.cos(rad) }, board);
}

/** Darts separated by spaces. `|` between visits is only there for the reader. */
function darts(codes: string, board: BoardGeometry = REGULATION): Hit[] {
  return codes
    .split(/\s+/)
    .filter((c) => c !== "" && c !== "|")
    .map((c) => dart(c, board));
}

function play(step: MatchStep, codes: string): MatchStep {
  let state = step.state;
  const events: MatchEvent[] = [];
  for (const hit of darts(codes)) {
    const next = reduce(state, { type: "throw", hit });
    state = next.state;
    events.push(...next.events);
  }
  return { state, events };
}

function legResults(events: readonly MatchEvent[]): LegResult[] {
  return events.flatMap((e) => (e.type === "legWon" ? [e.result] : []));
}

function ofType<T extends MatchEvent["type"]>(events: readonly MatchEvent[], type: T) {
  return events.filter((e): e is Extract<MatchEvent, { type: T }> => e.type === type);
}

function visitsBy(state: MatchState, player: number, leg = currentLeg(state)) {
  return leg.visits.filter((v) => v.player === player);
}

describe("the dart notation used in these tests", () => {
  it("comes from hitTest on the regulation board", () => {
    expect(dart("T20")).toEqual({ ring: "treble", segment: 20, score: 60 });
    expect(dart("D12")).toEqual({ ring: "double", segment: 12, score: 24 });
    expect(dart("S5")).toEqual({ ring: "single", segment: 5, score: 5 });
    expect(dart("BULL")).toEqual({ ring: "bull", segment: null, score: 50 });
    expect(dart("OB")).toEqual({ ring: "outer-bull", segment: null, score: 25 });
    expect(dart("MISS")).toEqual({ ring: "miss", segment: null, score: 0 });
  });
});

describe("a leg of 501", () => {
  it("replays a 9-darter: 180, 180, then T20 T19 D12 for 141", () => {
    const { state, events } = replay(
      {},
      darts("T20 T20 T20 | S1 S1 S1 | T20 T20 T20 | S1 S1 S1 | T20 T19 D12"),
    );
    expect(visitsBy(state, 0).map((v) => v.scored)).toEqual([180, 180, 141]);
    expect(visitsBy(state, 0).map((v) => v.scoreAfter)).toEqual([321, 141, 0]);
    expect(currentLeg(state).scores).toEqual([0, 495]);
    expect(legResults(events)).toEqual([
      expect.objectContaining({ leg: 0, winner: 0, starter: 0, darts: 9, legsWon: [1, 0] }),
    ]);
    expect(state.winner).toBe(0);
    expect(state.legsWon).toEqual([1, 0]);
    expect(currentPlayer(state)).toBeNull();
    expect(dartsLeft(state)).toBe(0);
    // The last visit's events, in order.
    expect(events.slice(-6).map((e) => e.type)).toEqual([
      "dartThrown",
      "dartThrown",
      "dartThrown",
      "visitEnded",
      "legWon",
      "matchWon",
    ]);
  });

  it("replays the other 9-dart route, 180, T20 T20 T19 for 177, T20 T20 D12 for 144", () => {
    const { state, events } = replay(
      { firstStarter: 1 },
      darts("T20 T20 T20 | MISS MISS MISS | T20 T20 T19 | MISS MISS MISS | T20 T20 D12"),
    );
    expect(visitsBy(state, 1).map((v) => v.scored)).toEqual([180, 177, 144]);
    expect(legResults(events)).toEqual([
      expect.objectContaining({ winner: 1, starter: 1, darts: 9, legsWon: [0, 1] }),
    ]);
    expect(state.winner).toBe(1);
  });

  it("replays a full leg with a bust and a checkout on the third dart", () => {
    const { state, events } = replay(
      {},
      darts(`
        T20 T20 S20 | S20 S1 S5
        T19 T19 S19 | T20 S20 S20
        T20 T20 S20 | T20 T20 T20
        T20 T20     | S19 S19 S19
        T16 MISS D20
      `),
    );
    const leg = currentLeg(state);
    expect(visitsBy(state, 0).map((v) => [v.scoreBefore, v.scored, v.scoreAfter])).toEqual([
      [501, 140, 361],
      [361, 133, 228],
      [228, 140, 88],
      [88, 0, 88], // T20 leaves 28, the second T20 goes below 0
      [88, 88, 0],
    ]);
    expect(visitsBy(state, 1).map((v) => v.scoreAfter)).toEqual([475, 375, 195, 138]);
    expect(leg.visits.map((v) => v.bust)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
      "below-zero",
      null,
      null,
    ]);
    expect(leg.scores).toEqual([0, 138]);
    expect(leg.winner).toBe(0);
    expect(legResults(events)[0]?.darts).toBe(14);
  });
});

describe("busts", () => {
  it("puts the score back to the start of the visit on a bust with the last dart", () => {
    const { state, events } = play(startMatch({ startScore: 70 }), "S20 S20 T20");
    expect(ofType(events, "dartThrown").map((e) => e.dart.scoreAfter)).toEqual([50, 30, 70]);
    expect(ofType(events, "bust")).toEqual([
      { type: "bust", leg: 0, player: 0, reason: "below-zero", score: 70 },
    ]);
    const [visit] = currentLeg(state).visits;
    expect(visit).toMatchObject({ scoreBefore: 70, scoreAfter: 70, scored: 0, bust: "below-zero" });
    expect(visit?.darts).toHaveLength(3);
    expect(currentLeg(state).scores).toEqual([70, 70]);
    expect(currentPlayer(state)).toBe(1);
  });

  it("ends the visit at once on a bust with the first dart", () => {
    const { state, events } = play(startMatch({ startScore: 21 }), "S20");
    expect(ofType(events, "bust")[0]?.reason).toBe("one-left");
    expect(currentLeg(state).visits[0]?.darts).toHaveLength(1);
    expect(currentPlayer(state)).toBe(1);
    expect(dartsLeft(state)).toBe(3);
    // The next dart is player 1's.
    const next = play({ state, events: [] }, "S5");
    expect(currentLeg(next.state).scores).toEqual([21, 16]);
  });

  it("ends the visit at once on a bust with the middle dart", () => {
    const { state } = play(startMatch({ startScore: 45 }), "S20 T20 S19");
    const [bust, next] = currentLeg(state).visits;
    expect(bust).toMatchObject({ player: 0, scoreBefore: 45, scoreAfter: 45, bust: "below-zero" });
    expect(bust?.darts).toHaveLength(2);
    expect(next).toBeUndefined();
    // S20 leaves 25 and T20 goes below 0, so S19 is player 1's.
    expect(currentLeg(state).scores).toEqual([45, 26]);
  });

  it("busts on exactly 1 left on the middle dart", () => {
    const { state } = play(startMatch({ startScore: 45 }), "S5 T13 S20");
    const [bust] = currentLeg(state).visits;
    expect(bust).toMatchObject({ scoreBefore: 45, scoreAfter: 45, scored: 0, bust: "one-left" });
    expect(bust?.darts).toHaveLength(2);
    expect(currentLeg(state).scores).toEqual([45, 25]);
  });

  it("busts on reaching 0 with a single, a treble or the outer bull", () => {
    for (const [startScore, code] of [
      [20, "S20"],
      [60, "T20"],
      [25, "OB"],
    ] as const) {
      const { state, events } = play(startMatch({ startScore }), code);
      expect(ofType(events, "bust")[0]?.reason).toBe("no-double");
      expect(ofType(events, "legWon")).toEqual([]);
      expect(currentLeg(state).scores).toEqual([startScore, startScore]);
      expect(currentPlayer(state)).toBe(1);
    }
  });

  it("busts below 0 on a double or the bull instead of checking out", () => {
    for (const [startScore, code] of [
      [32, "D20"],
      [2, "D2"],
      [49, "BULL"],
    ] as const) {
      const { events } = play(startMatch({ startScore }), code);
      expect(ofType(events, "bust")[0]?.reason).toBe("below-zero");
      expect(ofType(events, "legWon")).toEqual([]);
    }
  });

  it("allows the edges next to a bust: 2 and 3 left, and double 1 from 2", () => {
    const three = play(startMatch({ startScore: 4 }), "S1");
    expect(currentLeg(three.state).scores[0]).toBe(3);
    expect(ofType(three.events, "bust")).toEqual([]);
    const two = play(startMatch({ startScore: 3 }), "S1 D1");
    expect(two.state.winner).toBe(0);
    expect(currentLeg(two.state).visits[0]).toMatchObject({ scored: 3, checkout: true });
    const bust = play(startMatch({ startScore: 2 }), "S1");
    expect(ofType(bust.events, "bust")[0]?.reason).toBe("one-left");
  });

  it("counts a miss as 0 and never busts on it", () => {
    const { state, events } = play(startMatch({ startScore: 2 }), "MISS MISS MISS");
    expect(ofType(events, "bust")).toEqual([]);
    expect(currentLeg(state).visits[0]).toMatchObject({ scored: 0, bust: null });
    expect(currentPlayer(state)).toBe(1);
  });

  it("starts the player's next visit from the restored score", () => {
    const { state, events } = play(startMatch({ startScore: 100 }), "T20 S20 S20 | S1 S1 S1 | S20");
    const starts = ofType(events, "visitStarted");
    expect(starts.map((e) => [e.player, e.score])).toEqual([
      [1, 100],
      [0, 100],
    ]);
    expect(currentLeg(state).scores).toEqual([80, 97]);
  });
});

describe("bull finishes", () => {
  it("replays a 301 leg finished with the 170 checkout, T20 T20 BULL", () => {
    const { state, events } = replay(
      { startScore: 301 },
      darts("T20 T19 S14 | MISS MISS MISS | T20 T20 BULL"),
    );
    const last = visitsBy(state, 0).at(-1);
    expect(last).toMatchObject({ scoreBefore: 170, scored: 170, checkout: true, bust: null });
    expect(last?.darts.at(-1)?.hit.ring).toBe("bull");
    expect(legResults(events)[0]).toMatchObject({ winner: 0, darts: 6 });
  });

  it("checks out on the bull with the first dart and leaves the other darts unthrown", () => {
    const { state, events } = play(startMatch({ startScore: 50 }), "BULL");
    expect(currentLeg(state).visits[0]?.darts).toHaveLength(1);
    expect(legResults(events)[0]).toMatchObject({ winner: 0, darts: 1 });
  });

  it("replays a 701 leg, 180, 180, 180, then T20 T17 BULL for 161", () => {
    const { state, events } = replay(
      { startScore: 701 },
      darts(`
        T20 T20 T20 | MISS MISS MISS
        T20 T20 T20 | MISS MISS MISS
        T20 T20 T20 | MISS MISS MISS
        T20 T17 BULL
      `),
    );
    expect(visitsBy(state, 0).map((v) => v.scoreAfter)).toEqual([521, 341, 161, 0]);
    expect(legResults(events)[0]).toMatchObject({ winner: 0, darts: 12 });
  });
});

describe("match config", () => {
  it("defaults to a single leg of 501 for two players, 3 darts a visit, player 0 first", () => {
    expect(DEFAULT_MATCH_CONFIG).toEqual({
      startScore: 501,
      dartsPerVisit: 3,
      players: 2,
      format: { kind: "firstTo", legs: 1 },
      firstStarter: 0,
    });
    expect(startMatch().state.config).toEqual(DEFAULT_MATCH_CONFIG);
  });

  it("starts every player on the configured start score", () => {
    for (const startScore of [301, 501, 701]) {
      const { state, events } = startMatch({ startScore });
      expect(currentLeg(state).scores).toEqual([startScore, startScore]);
      expect(events).toEqual([
        { type: "legStarted", leg: 0, starter: 0, startScore },
        { type: "visitStarted", leg: 0, player: 0, score: startScore, dartsAllowed: 3 },
      ]);
    }
  });

  it("plays visits of 2 darts", () => {
    const { state } = replay({ dartsPerVisit: 2 }, darts("T20 T20 | S1 S1 | T20"));
    expect(currentLeg(state).visits.map((v) => [v.player, v.darts.length])).toEqual([
      [0, 2],
      [1, 2],
    ]);
    expect(currentLeg(state).scores).toEqual([321, 499]);
    expect(currentPlayer(state)).toBe(0);
    expect(dartsLeft(state)).toBe(1);
  });

  it("plays visits of 4 darts, through to a checkout", () => {
    const { state, events } = replay(
      { dartsPerVisit: 4 },
      darts("T20 T20 T20 T20 | MISS MISS MISS MISS | T20 T20 T20 T19 | MISS MISS MISS MISS | D12"),
    );
    expect(visitsBy(state, 0).map((v) => [v.darts.length, v.scored])).toEqual([
      [4, 240],
      [4, 237],
      [1, 24],
    ]);
    expect(ofType(events, "visitStarted").every((e) => e.dartsAllowed === 4)).toBe(true);
    expect(legResults(events)[0]).toMatchObject({ winner: 0, darts: 9 });
  });

  it("plays visits of 1 dart, alternating every dart", () => {
    const { state } = replay({ dartsPerVisit: 1 }, darts("T20 S1 T20 S1"));
    expect(currentLeg(state).visits.map((v) => v.player)).toEqual([0, 1, 0, 1]);
    expect(currentLeg(state).scores).toEqual([381, 499]);
  });

  it("ends a 4-dart visit early on a bust", () => {
    const { state } = play(startMatch({ startScore: 40, dartsPerVisit: 4 }), "S20 T20");
    expect(currentLeg(state).visits[0]).toMatchObject({ bust: "below-zero" });
    expect(currentLeg(state).visits[0]?.darts).toHaveLength(2);
    expect(currentPlayer(state)).toBe(1);
    expect(dartsLeft(state)).toBe(4);
  });

  it("applies a changed darts-per-visit from the next visit on", () => {
    const first = play(startMatch(), "S1");
    const changed: MatchState = {
      ...first.state,
      config: { ...first.state.config, dartsPerVisit: 4 },
    };
    expect(dartsLeft(changed)).toBe(2);
    const { state } = play({ state: changed, events: [] }, "S1 S1 | S1 S1 S1 S1");
    expect(currentLeg(state).visits.map((v) => v.darts.length)).toEqual([3, 4]);
  });

  it("rejects a config that can't be played", () => {
    const bad: Partial<MatchConfig>[] = [
      { startScore: 1 },
      { startScore: 0 },
      { startScore: 501.5 },
      { startScore: Number.NaN },
      { dartsPerVisit: 0 },
      { dartsPerVisit: 2.5 },
      { players: 0 },
      { format: { kind: "firstTo", legs: 0 } },
      { format: { kind: "bestOf", legs: 4 } },
      { format: { kind: "bestOf", legs: 0 } },
      { format: { kind: "raceTo", legs: 3 } as unknown as MatchConfig["format"] },
      { firstStarter: 2 },
      { firstStarter: -1 },
    ];
    for (const options of bad)
      expect(() => startMatch(options), JSON.stringify(options)).toThrow(RangeError);
  });

  it("rejects a malformed hit", () => {
    const { state } = startMatch();
    const bad = { ring: "single", segment: 20, score: Number.NaN } as const;
    expect(() => reduce(state, { type: "throw", hit: bad })).toThrow(RangeError);
  });

  it("rejects an unknown action", () => {
    const { state } = startMatch();
    const action = { type: "undo" } as unknown as MatchAction;
    expect(() => reduce(state, action)).toThrow("unknown match action: undo");
  });

  it("keeps its own copy of the options", () => {
    const format = { kind: "firstTo" as const, legs: 2 };
    const options = { startScore: 40, format };
    const { state } = startMatch(options);
    format.legs = 1;
    options.startScore = 2;
    expect(state.config).toMatchObject({ startScore: 40, format: { kind: "firstTo", legs: 2 } });
    // A checkout wins one leg of two, so the match goes on.
    const after = reduce(state, { type: "throw", hit: dart("D20") }).state;
    expect(after.winner).toBeNull();
    expect(after.legs).toHaveLength(2);
  });
});

describe("legs and matches", () => {
  // From 40, the starter checks out on D20 with the first dart, so the starter wins every leg.
  const STARTER_WINS = "D20";

  it("alternates the starter across legs, so a first-to-3 match goes to 5 legs", () => {
    const { state, events } = replay(
      { startScore: 40, format: { kind: "firstTo", legs: 3 } },
      darts(Array(5).fill(STARTER_WINS).join(" ")),
    );
    expect(ofType(events, "legStarted").map((e) => e.starter)).toEqual([0, 1, 0, 1, 0]);
    expect(legResults(events).map((r) => r.winner)).toEqual([0, 1, 0, 1, 0]);
    expect(legResults(events).map((r) => r.legsWon)).toEqual([
      [1, 0],
      [1, 1],
      [2, 1],
      [2, 2],
      [3, 2],
    ]);
    expect(state.legs).toHaveLength(5);
    expect(state.legsWon).toEqual([3, 2]);
    expect(state.winner).toBe(0);
    expect(ofType(events, "matchWon")).toEqual([{ type: "matchWon", winner: 0, legsWon: [3, 2] }]);
    expect(() => reduce(state, { type: "throw", hit: dart("S1") })).toThrow("the match is over");
  });

  it("plays best of 5 as first to 3, and best of 3 as first to 2", () => {
    const options = { startScore: 40 } as const;
    const firstTo3 = replay(
      { ...options, format: { kind: "firstTo", legs: 3 } },
      darts("D20 D20 D20 D20 D20"),
    );
    const bestOf5 = replay(
      { ...options, format: { kind: "bestOf", legs: 5 } },
      darts("D20 D20 D20 D20 D20"),
    );
    expect(bestOf5.state.legsWon).toEqual(firstTo3.state.legsWon);
    expect(bestOf5.state.winner).toBe(0);
    expect(legsToWin({ kind: "bestOf", legs: 3 })).toBe(2);
    expect(legsToWin({ kind: "bestOf", legs: 1 })).toBe(1);
    expect(legsToWin({ kind: "firstTo", legs: 4 })).toBe(4);
  });

  it("starts with the configured player and alternates from there", () => {
    const { events } = replay(
      { startScore: 40, firstStarter: 1, format: { kind: "firstTo", legs: 2 } },
      darts("D20 D20 D20"),
    );
    expect(ofType(events, "legStarted").map((e) => e.starter)).toEqual([1, 0, 1]);
  });

  it("starts the next leg fresh after a checkout, and keeps the finished leg", () => {
    const { state, events } = replay(
      { format: { kind: "firstTo", legs: 2 } },
      darts("T20 T20 T20 | T20 T20 T20 | T20 T20 T20 | T20 T20 T20 | T20 T19 D12"),
    );
    expect(state.winner).toBeNull();
    expect(state.legs).toHaveLength(2);
    expect(state.legs[0]).toMatchObject({ winner: 0, current: null, scores: [0, 141] });
    const leg = currentLeg(state);
    expect(leg).toMatchObject({
      index: 1,
      starter: 1,
      scores: [501, 501],
      visits: [],
      winner: null,
    });
    expect(currentPlayer(state)).toBe(1);
    expect(dartsLeft(state)).toBe(3);
    expect(events.slice(-5).map((e) => e.type)).toEqual([
      "dartThrown",
      "visitEnded",
      "legWon",
      "legStarted",
      "visitStarted",
    ]);
  });

  it("rotates turns and starters through three players", () => {
    const { state, events } = replay(
      { startScore: 40, players: 3, format: { kind: "firstTo", legs: 2 } },
      darts("D20 | S1 S1 S1 | D20"),
    );
    // Leg 0: player 0 checks out. Leg 1: player 1 starts and misses the double, player 2 checks out.
    expect(ofType(events, "legStarted").map((e) => e.starter)).toEqual([0, 1, 2]);
    expect(legResults(events).map((r) => r.winner)).toEqual([0, 2]);
    expect(state.legsWon).toEqual([1, 0, 1]);
    expect(currentPlayer(state)).toBe(2);
  });

  it("plays a solo leg with one player", () => {
    const { state } = replay({ players: 1, startScore: 101 }, darts("T20 S1 S20 | D10"));
    expect(currentLeg(state).visits.map((v) => [v.player, v.scoreAfter])).toEqual([
      [0, 20],
      [0, 0],
    ]);
    expect(state.winner).toBe(0);
  });
});

describe("head starts", () => {
  it("start a player that much lower, in every leg", () => {
    const options = { startScore: 501, headStart: [0, 100], format: { kind: "bestOf", legs: 3 } };
    const { state } = startMatch(options as Partial<MatchConfig>);
    expect(currentLeg(state).scores).toEqual([501, 401]);
    // The rival finishes 401: 180, 180, then 1 and the double 20.
    const played = play({ state, events: [] }, "S1 S1 S1 | T20 T20 T20 | S1 S1 S1 | T20 T20 T20");
    const { state: won, events } = play(played, "S1 S1 S1 | S1 D20");
    expect(legResults(events)).toEqual([expect.objectContaining({ winner: 1, darts: 8 })]);
    // The next leg starts the same, with the rival's visit from their own score.
    expect(currentLeg(won).scores).toEqual([501, 401]);
    expect(currentLeg(won).current).toMatchObject({ player: 1, scoreBefore: 401 });
    // The rival took 401 off, not 501.
    expect(legStats({ ...won, legs: won.legs.slice(0, 1) })[1]).toMatchObject({
      scored: 401,
      checkout: 41,
    });
  });

  it("need not name every player, and leave everyone at least 2 to finish", () => {
    expect(currentLeg(startMatch({ headStart: [20] }).state).scores).toEqual([481, 501]);
    expect(currentLeg(startMatch({ startScore: 101, headStart: [0, 99] }).state).scores).toEqual([
      101, 2,
    ]);
    for (const headStart of [[0, 500], [0, -1], [0, 1.5], [0, 0, 10], [501]]) {
      expect(() => startMatch({ headStart }), String(headStart)).toThrow(RangeError);
    }
  });
});

describe("a player's own number of darts", () => {
  it("lasts their visits, while the others have the usual number", () => {
    const four = replay({ visitDarts: [4] }, darts("S1 S1 S1 S1 S1 S1 S1 S1"));
    const { visits, current } = currentLeg(four.state);
    expect(visits.map((v) => [v.player, v.darts.length])).toEqual([
      [0, 4],
      [1, 3],
    ]);
    expect(current).toMatchObject({ player: 0, dartsAllowed: 4 });
    expect(dartsLeft(four.state)).toBe(3);
    const two = replay({ visitDarts: [2, 5] }, darts("S1 S1 S1 S1 S1 S1 S1"));
    expect(currentLeg(two.state).visits.map((v) => v.darts.length)).toEqual([2, 5]);
  });

  it("can win with a dart the others don't have, and adds to by effects as ever", () => {
    const { state } = replay({ startScore: 121, visitDarts: [4] }, darts("S20 S20 S20 S20"));
    expect(currentLeg(state).scores[0]).toBe(41);
    const won = replay({ startScore: 92, visitDarts: [4] }, darts("S20 S20 S20 D16")).state;
    expect(currentLeg(won).winner).toBe(0);
  });

  it("must be whole numbers from 1, for players there are", () => {
    for (const visitDarts of [[0], [2.5], [Number.NaN], [3, 3, 3]]) {
      expect(() => startMatch({ visitDarts }), String(visitDarts)).toThrow(RangeError);
    }
  });
});

describe("staying at the oche", () => {
  it("gives the next visit to a player who scored enough, and to the other one otherwise", () => {
    const { state, events } = replay(
      { stayFrom: 100 },
      darts("T20 S20 S20 | T20 S20 S19 | T20 T20 T20 | S20 S20 S20"),
    );
    // 100 stays, 99 doesn't. The rival's 180 stays too, and their 60 ends it.
    const visits = currentLeg(state).visits.map((v) => [v.player, v.scored]);
    expect(visits).toEqual([
      [0, 100],
      [0, 99],
      [1, 180],
      [1, 60],
    ]);
    expect(currentPlayer(state)).toBe(0);
    expect(currentLeg(state).scores).toEqual([302, 261]);
    expect(ofType(events, "visitEnded")).toHaveLength(4);
  });

  it("counts a bust as nothing scored, and changes nothing without the rule", () => {
    // 120 off 121 leaves 1 and busts, whatever the first two darts scored.
    const bust = replay({ startScore: 121, stayFrom: 100 }, darts("T20 T20 S1")).state;
    expect(currentLeg(bust).visits[0]).toMatchObject({ player: 0, bust: "one-left", scored: 0 });
    expect(currentPlayer(bust)).toBe(1);
    expect(currentPlayer(replay({}, darts("T20 T20 T20")).state)).toBe(1);
    for (const stayFrom of [0, -5, 1.5, Number.NaN]) {
      expect(() => startMatch({ stayFrom }), String(stayFrom)).toThrow(RangeError);
    }
  });

  it("replays the same from the match's own actions", () => {
    const config = { stayFrom: 60, headStart: [0, 40] };
    const { state } = replay(config, darts("T20 S1 S1 | S5 S5 S5 | T20 T20 T20 | S1 S1"));
    expect(replay(config, matchActions(state)).state).toEqual(state);
  });
});

describe("giving way to whoever is behind", () => {
  const order = (config: Partial<MatchConfig>, codes: string): number[] =>
    currentLeg(replay(config, darts(codes)).state).visits.map((v) => v.player);

  it("lets the player with the most left throw next, so many times running", () => {
    const visits = "T20 T20 T20 | S1 S1 S1 | S1 S1 S1 | S1 S1 S1 | S1 S1 S1";
    expect(order({}, visits)).toEqual([0, 1, 0, 1, 0]);
    expect(order({ trailingVisits: 1 }, visits)).toEqual([0, 1, 0, 1, 0]);
    expect(order({ trailingVisits: 2 }, visits)).toEqual([0, 1, 1, 0, 1]);
    expect(order({ trailingVisits: 3 }, visits)).toEqual([0, 1, 1, 1, 0]);
  });

  it("takes turns while they have as much left", () => {
    expect(order({ trailingVisits: 2 }, "S1 S1 S1 | S1 S1 S1 | S1 S1 S1")).toEqual([0, 1, 0]);
  });

  it("refuses a number of visits that isn't one, and replays from its actions", () => {
    for (const trailingVisits of [0, 1.5, Number.NaN]) {
      expect(() => startMatch({ trailingVisits }), String(trailingVisits)).toThrow(RangeError);
    }
    const config = { trailingVisits: 2 };
    const { state } = replay(config, darts("T20 T20 T20 | S1 S1 S1 | S1 S1"));
    expect(replay(config, matchActions(state)).state).toEqual(state);
  });
});

describe("shoving the others back up", () => {
  const config = { shoveFrom: 100, shoveBy: 20 };

  it("puts points back on for a visit big enough, up to where they started", () => {
    const { state } = replay(config, darts("T20 S20 S20 | T20 S20 S19 | T20 T20 T20"));
    // The first shove finds the rival on 501 already, and 99 shoves nobody.
    expect(currentLeg(state).scores).toEqual([221, 422]);
    // What a visit scored is what it scored, whatever a shove did to the score after it.
    expect(legStats(state).map((l) => l.scored)).toEqual([280, 99]);
    const headStart = replay({ ...config, headStart: [0, 40] }, darts("T20 T20 T20")).state;
    expect(currentLeg(headStart).scores).toEqual([321, 461]);
  });

  it("says who went back up and by how much, and nothing when nobody did", () => {
    const { events } = replay(
      config,
      darts("T20 T20 T20 | T20 S1 S1 | T20 S20 S20 | T20 S20 S20 | S1 S1 S1"),
    );
    expect(ofType(events, "shoved")).toEqual([
      // The first 180 finds the rival on 501: nothing to put back.
      { type: "shoved", leg: 0, player: 1, points: 20, scored: 100 },
      { type: "shoved", leg: 0, player: 0, points: 20, scored: 100 },
    ]);
    const near = replay(config, darts("S1 S1 S1 | T20 S20 S20")).events;
    expect(ofType(near, "shoved")).toMatchObject([{ player: 0, points: 3 }]);
  });

  it("is always less than the visit it takes, and never half set", () => {
    for (const bad of [
      { shoveFrom: 100 },
      { shoveBy: 20 },
      { shoveFrom: 20, shoveBy: 20 },
      { shoveFrom: 0, shoveBy: 0 },
    ]) {
      expect(() => startMatch(bad), JSON.stringify(bad)).toThrow(RangeError);
    }
  });
});

describe("modified segment values", () => {
  // Segment 20 is worth 7: single 7, double 14, treble 21.
  const board = createBoardGeometry(setSegmentValue(NO_MODIFIERS, 20, 7));

  it("counts a double as twice the modified value, and finishes on it", () => {
    expect(dart("D20", board)).toEqual({ ring: "double", segment: 20, score: 14 });
    const win = replay({ startScore: 14 }, darts("D20", board));
    expect(win.state.winner).toBe(0);
    const scored = replay({ startScore: 40 }, darts("D20", board));
    expect(currentLeg(scored.state).scores[0]).toBe(26);
  });

  it("still busts a single or treble that reaches 0", () => {
    const { events } = replay({ startScore: 21 }, darts("T20", board));
    expect(ofType(events, "bust")[0]?.reason).toBe("no-double");
  });
});

describe("match state", () => {
  const LEG = darts(`
    T20 T20 S20 | S20 S1 S5
    T19 T19 S19 | T20 S20 S20
    T20 T20 S20 | T20 T20 T20
    T20 T20     | S19 S19 S19
    T16 MISS D20
  `);
  const MATCH: Partial<MatchConfig> = { format: { kind: "bestOf", legs: 3 } };

  it("tracks darts left and the visit total during a visit", () => {
    const start = startMatch();
    expect([currentPlayer(start.state), dartsLeft(start.state), visitTotal(start.state)]).toEqual([
      0, 3, 0,
    ]);
    const one = play(start, "T20");
    expect([dartsLeft(one.state), visitTotal(one.state)]).toEqual([2, 60]);
    const two = play(one, "S19");
    expect([dartsLeft(two.state), visitTotal(two.state)]).toEqual([1, 79]);
    const three = play(two, "S1");
    expect([currentPlayer(three.state), dartsLeft(three.state), visitTotal(three.state)]).toEqual([
      1, 3, 0,
    ]);
  });

  it("never changes the state it is given", () => {
    let state = deepFreeze(startMatch(MATCH).state);
    // A won leg, then a bust in the next one (player 1 goes below 0 from 141): every kind of step runs on a frozen state.
    for (const hit of [
      ...LEG,
      ...darts("T20 T20 T20 | S1 S1 S1 | T20 T20 T20 | S1 S1 S1 | T20 T20 T20"),
    ]) {
      const before = structuredClone(state);
      const next = reduce(state, { type: "throw", hit }).state;
      expect(state).toEqual(before);
      state = deepFreeze(next);
    }
    expect(state.legsWon).toEqual([1, 0]);
    expect(visitsBy(state, 1).at(-1)?.bust).toBe("below-zero");
  });

  it("keeps its own copy of each hit", () => {
    const hit = { ring: "treble", segment: 20, score: 60 } as {
      -readonly [K in keyof Hit]: Hit[K];
    };
    const { state } = reduce(startMatch().state, { type: "throw", hit });
    hit.score = 3;
    expect(currentLeg(state).current?.darts[0]?.hit).toEqual(dart("T20"));
    expect(visitTotal(state)).toBe(60);
  });

  it("replays to the same state and events every time", () => {
    expect(replay(MATCH, LEG)).toEqual(replay(MATCH, LEG));
  });

  it("resumes from a JSON copy of the state at any dart", () => {
    const full = replay(MATCH, LEG);
    for (const cut of [0, 1, 7, 13, LEG.length - 1]) {
      const saved = JSON.stringify(replay(MATCH, LEG.slice(0, cut)).state);
      let state = JSON.parse(saved) as MatchState;
      for (const hit of LEG.slice(cut)) state = reduce(state, { type: "throw", hit }).state;
      expect(state).toEqual(full.state);
    }
  });
});

describe("rules a dart's effects bend", () => {
  /** Throws `code` with `rules`, and returns the step. */
  const throwWith = (
    state: MatchState,
    code: string,
    rules: NonNullable<MatchAction["rules"]> = {},
  ) => reduce(state, { type: "throw", hit: dart(code), rules });

  it("lets a treble finish when its rules say it can", () => {
    const start = startMatch({ startScore: 60 }).state;
    expect(currentLeg(throwWith(start, "T20").state).visits[0]?.bust).toBe("no-double");
    const step = throwWith(start, "T20", { canFinish: true });
    expect(step.state.winner).toBe(0);
    expect(currentLeg(step.state).visits[0]).toMatchObject({ checkout: true, scored: 60 });
  });

  it("stops a double from finishing when its rules say it can't", () => {
    const step = throwWith(startMatch({ startScore: 40 }).state, "D20", { canFinish: false });
    expect(step.state.winner).toBeNull();
    expect(ofType(step.events, "bust")).toMatchObject([{ reason: "no-double", score: 40 }]);
  });

  it("forgives a bust: the dart scores nothing and the visit goes on", () => {
    const start = startMatch({ startScore: 40 }).state;
    const step = throwWith(start, "T20", { forgiveBust: true });
    expect(step.events.map((e) => e.type)).toEqual(["dartThrown", "bustForgiven"]);
    expect(ofType(step.events, "bustForgiven")).toEqual([
      { type: "bustForgiven", leg: 0, player: 0, reason: "below-zero", score: 40 },
    ]);
    expect(ofType(step.events, "dartThrown")[0]?.dart).toEqual({
      hit: dart("T20"),
      scoreBefore: 40,
      scoreAfter: 40,
      outcome: "scored",
      forgiven: "below-zero",
      addedDarts: 0,
    });
    expect(currentPlayer(step.state)).toBe(0);
    expect(dartsLeft(step.state)).toBe(2);
    expect(visitTotal(step.state)).toBe(0);

    // The rest of the visit counts as usual, and the visit keeps what it scored.
    const { state } = play(step, "S10 S10");
    expect(currentLeg(state).visits[0]).toMatchObject({ bust: null, scored: 20, scoreAfter: 20 });
    expect(currentLeg(state).scores).toEqual([20, 40]);
  });

  it("forgives every kind of bust, and ends the visit when it was the last dart", () => {
    for (const [score, code, reason] of [
      [40, "T20", "below-zero"],
      [21, "S20", "one-left"],
      [20, "S20", "no-double"],
    ] as const) {
      const before = play(startMatch({ startScore: score }), "MISS MISS");
      const step = throwWith(before.state, code, { forgiveBust: true });
      expect(ofType(step.events, "bustForgiven")[0]?.reason).toBe(reason);
      expect(currentLeg(step.state).visits[0]).toMatchObject({ bust: null, scoreAfter: score });
      expect(currentPlayer(step.state)).toBe(1);
    }
  });

  it("has nothing to forgive on a dart that doesn't bust", () => {
    const step = throwWith(startMatch().state, "T20", { forgiveBust: true });
    expect(ofType(step.events, "bustForgiven")).toEqual([]);
    expect(ofType(step.events, "dartThrown")[0]?.dart.forgiven).toBeNull();
    const out = throwWith(startMatch({ startScore: 40 }).state, "D20", { forgiveBust: true });
    expect(out.state.winner).toBe(0);
  });

  it("adds darts to the visit in play, even on its last dart", () => {
    const two = play(startMatch(), "S1 S1");
    const step = throwWith(two.state, "S1", { extraDarts: 1 });
    expect(step.events.map((e) => e.type)).toEqual(["dartThrown", "dartsAdded"]);
    expect(ofType(step.events, "dartsAdded")).toEqual([
      { type: "dartsAdded", leg: 0, player: 0, added: 1, dartsAllowed: 4 },
    ]);
    expect(currentPlayer(step.state)).toBe(0);
    expect(dartsLeft(step.state)).toBe(1);

    const { state } = play(step, "S1 | S1 S1 S1 | S1 S1 S1");
    const visits = currentLeg(state).visits;
    expect(visits.map((v) => [v.player, v.darts.length, v.dartsAllowed])).toEqual([
      [0, 4, 4],
      [1, 3, 3],
      [0, 3, 3],
    ]);
  });

  it("adds no darts on a dart that busts or checks out", () => {
    const bust = throwWith(startMatch({ startScore: 40 }).state, "T20", { extraDarts: 2 });
    expect(ofType(bust.events, "dartsAdded")).toEqual([]);
    expect(currentPlayer(bust.state)).toBe(1);
    const out = throwWith(startMatch({ startScore: 40 }).state, "D20", { extraDarts: 2 });
    expect(ofType(out.events, "dartsAdded")).toEqual([]);
    expect(out.state.winner).toBe(0);
    // A forgiven bust counts as scored, so it can add darts.
    const forgiven = throwWith(startMatch({ startScore: 40 }).state, "T20", {
      forgiveBust: true,
      extraDarts: 1,
    });
    expect(dartsLeft(forgiven.state)).toBe(3);
  });

  it("rejects malformed rules", () => {
    const start = startMatch().state;
    for (const rules of [
      { extraDarts: -1 },
      { extraDarts: 1.5 },
      { canFinish: "yes" as unknown as boolean },
    ]) {
      expect(() => throwWith(start, "S1", rules)).toThrow(RangeError);
    }
  });

  it("rebuilds every dart's action from the match, bends included, and replays to the same match", () => {
    let state = startMatch({ startScore: 60 }).state;
    const thrown: MatchAction[] = [
      // Player 0: a forgiven bust, then 2 darts added, then a miss and S1 S1.
      { type: "throw", hit: dart("T20"), rules: { forgiveBust: true } },
      { type: "throw", hit: dart("S1"), rules: { extraDarts: 2 } },
      { type: "throw", hit: dart("S1") },
      { type: "throw", hit: dart("MISS") },
      { type: "throw", hit: dart("S1") },
      // Player 1: a double on 40 that may not finish, so it busts.
      { type: "throw", hit: dart("S20") },
      { type: "throw", hit: dart("D20"), rules: { canFinish: false } },
      // Player 0 on 57: a treble that may finish checks out.
      { type: "throw", hit: dart("T19"), rules: { canFinish: true } },
    ];
    for (const action of thrown) state = reduce(state, action).state;
    expect(state.winner).toBe(0);
    expect(currentLeg(state).visits.map((v) => v.bust)).toEqual([null, "no-double", null]);

    const actions = matchActions(state);
    expect(actions.map((a) => a.rules)).toEqual([
      // It reached 0 on a treble and bust, so it may not finish.
      { canFinish: false, forgiveBust: true },
      { extraDarts: 2 },
      {},
      {},
      {},
      {},
      { canFinish: false },
      { canFinish: true },
    ]);
    const replayed = replay({ startScore: 60 }, actions);
    expect(replayed.state).toEqual(state);
    // Plain hits lose the bends: the treble can't finish.
    expect(
      replay(
        { startScore: 60 },
        actions.map((a) => a.hit),
      ).state.winner,
    ).toBeNull();
  });

  it("lets a dart leave 1 when its rules say it can, and replays that from the match", () => {
    const start = startMatch({ startScore: 21, players: 1 }).state;
    expect(currentLeg(throwWith(start, "S20").state).visits[0]?.bust).toBe("one-left");
    const left = throwWith(start, "S20", { canLeaveOne: true });
    expect(ofType(left.events, "bust")).toEqual([]);
    expect(currentLeg(left.state).scores).toEqual([1]);
    const won = throwWith(left.state, "S1", { canFinish: true, canLeaveOne: true }).state;
    expect(won.winner).toBe(0);
    // Only the dart that left 1 needs the rule.
    const actions = matchActions(won);
    expect(actions.map((a) => a.rules)).toEqual([{ canLeaveOne: true }, { canFinish: true }]);
    expect(replay({ startScore: 21, players: 1 }, actions).state).toEqual(won);
    // A forgiven bust on 1 left the score as it was, and is replayed as that.
    const forgiven = throwWith(start, "S20", { forgiveBust: true }).state;
    expect(matchActions(forgiven)[0]?.rules).toEqual({ forgiveBust: true });
  });

  it("replays from a JSON copy of actions that carry rules", () => {
    const actions: MatchAction[] = [
      { type: "throw", hit: dart("T20"), rules: { extraDarts: 1 } },
      ...darts("T20 T20 T20 | S1 S1 S1").map((hit): MatchAction => ({ type: "throw", hit })),
    ];
    const run = (list: readonly MatchAction[]) =>
      list.reduce((state, action) => reduce(state, action).state, startMatch().state);
    const copy = JSON.parse(JSON.stringify(actions)) as MatchAction[];
    expect(run(copy)).toEqual(run(actions));
    expect(currentLeg(run(actions)).visits[0]?.scored).toBe(240);
  });
});

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
