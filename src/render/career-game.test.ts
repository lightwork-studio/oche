import { beforeAll, describe, expect, it } from "vitest";
import { CAREER } from "../core/career/game";
import { startCareerMatch } from "../core/career/match/match";
import { snapshotMatch } from "../core/career/match/save";
import type { MatchSetup } from "../core/career/match/setup";
import { decodeCareer, encodeCareer } from "../core/career/save/save";
import { newPlayer } from "../core/career/testing/careers";
import { planOf } from "../core/career/tour/calendar";
import type { Career } from "../core/career/types";
import type { PlayEvent } from "../core/play/play";
import { createRngStream } from "../core/rng";
import type { OpponentPace } from "../platform/settings";
import { atFloorEvent } from "../scenarios/career/board";
import { type CareerGame, createCareerGame, LEG_BREAK_MS, PRESS_GUARD_MS } from "./career-game";
import { venueFor } from "./career-venues";
import type { Cues } from "./juice";
import { WALK_ON_CHEER_MS, WALK_ON_MS } from "./walk-on";

const DT = 1000 / 120;
const NO_HANDS = { aim: null, breathe: false, throw: false } as const;
/** Short legs that a dart or two decide, against somebody who rarely gets there. */
const SHORT = { length: { legs: 2 }, startScore: 40 } as const;

let floor: Career;
beforeAll(() => {
  floor = atFloorEvent("game");
}, 60_000);

/** The career with its match at the board, changed as a test needs it. */
function atBoard(change: Partial<MatchSetup> = {}, from = floor): Career {
  const career = CAREER.takeOn(from, "play");
  if (career.match === null) throw new Error("no match is at the board");
  const { snapshot } = career.match;
  const rng = createRngStream(snapshot.rng.seed);
  const match = startCareerMatch({ ...snapshot.setup, ...change }, rng);
  return { ...career, match: { ...career.match, snapshot: snapshotMatch(match, rng) } };
}

interface Table {
  readonly game: CareerGame;
  readonly kept: Career[];
  readonly page: EventTarget & { hidden: boolean };
  /** How often the career had been kept each time the last save was read back. */
  readonly proven: number[];
  done: Career | null;
  left: Career | null;
}

function sitDown(
  career: Career,
  pace: OpponentPace = "normal",
  answer: { readonly note?: string | null; readonly career?: Career } = {},
  unsaved = false,
  more: Partial<Parameters<typeof createCareerGame>[0]> = {},
): Table {
  const page = Object.assign(new EventTarget(), { hidden: false });
  const kept: Career[] = [];
  const proven: number[] = [];
  const table = { kept, page, proven, done: null, left: null } as unknown as {
    -readonly [K in keyof Table]: Table[K];
  };
  table.game = createCareerGame({
    career,
    api: CAREER,
    unsaved,
    page: { events: page, hidden: () => page.hidden },
    pace: () => pace,
    keep(next) {
      kept.push(next);
      return { note: null, ...answer };
    },
    prove: () => proven.push(kept.length),
    onDone: (next) => {
      table.done = next;
    },
    onLeave: (next) => {
      table.left = next;
    },
    ...more,
  });
  return table;
}

/** Plays on with a steady hand at `aim` until `until` says stop, and gives what happened. */
function play(
  game: CareerGame,
  until: (game: CareerGame) => boolean,
  aim: () => { x: number; y: number } = () => ({ x: 0, y: 166 }),
): PlayEvent[] {
  const events: PlayEvent[] = [];
  for (let i = 0; !until(game); i++) {
    if (i > 200_000) throw new Error("it never gets there");
    const { phase, turn, phaseMs } = game.state;
    const ready = turn === 0 && phase === "aiming" && phaseMs > 700;
    events.push(...game.step({ aim: aim(), breathe: true, throw: ready, swayLeft: 0.1 }, DT));
  }
  return events;
}

const past = (game: CareerGame): boolean => game.now().bull === null;
const legs = (game: CareerGame): number => game.now().match.legs.length;

/** What was kept last, as a new window reads it. */
function reopened({ kept }: Table): Career {
  const last = kept.at(-1);
  if (last === undefined) throw new Error("nothing was kept");
  return decodeCareer(encodeCareer(last));
}

/** Whether the match goes on from here, with the player's help, to its end. */
function getsToTheEnd(game: CareerGame): boolean {
  play(game, (g) => {
    const { won, overMs } = g.now();
    if (won === "set" && overMs > PRESS_GUARD_MS) g.goOn();
    return won === "match";
  });
  return game.now().match.score.winner !== null;
}

describe("the throw at the bull", () => {
  it("settles who starts, before the first dart, and the career takes it on", () => {
    const { game, kept } = sitDown(atBoard());
    expect(game.now().bull).toEqual({ stage: "yours", starter: null, off: [null, null] });
    const events = play(game, past, () => ({ x: 0, y: 0 }));
    const landed = events.filter((e) => e.type === "landed");
    expect(landed.length).toBeGreaterThanOrEqual(2);
    expect(landed.length % 2).toBe(0);
    const { match } = game.now();
    expect(kept).toHaveLength(1);
    expect(kept[0]?.match?.snapshot.setup).toEqual(match.setup);
    expect(game.state.turn).toBe(match.setup.firstStarter);
    // The same darts settle it the same way.
    const again = sitDown(atBoard()).game;
    play(again, past, () => ({ x: 0, y: 0 }));
    expect(again.now().match.setup).toEqual(match.setup);
  });

  it("is kept as the dart leaves the hand, so that leaving gets nobody another one", () => {
    const first = sitDown(atBoard());
    const events = play(
      first.game,
      (g) => g.state.phase === "flight",
      () => ({ x: 0, y: -190 }),
    );
    expect(events.filter((e) => e.type === "landed")).toEqual([]);
    // Nobody is told yet, and yet it is settled.
    expect(first.game.now().bull).toMatchObject({ stage: "yours", starter: null });
    expect(first.kept).toHaveLength(1);
    const { game } = sitDown(reopened(first));
    expect(game.now().bull).toBeNull();
    expect(game.state.turn).toBe(1);
    play(first.game, past);
    expect(first.game.now().match.setup).toEqual(game.now().match.setup);
    expect(first.kept).toHaveLength(1);
  });

  it("goes on with other darts after one that settles nothing, also for who comes back", () => {
    const { world } = floor;
    for (let i = 0; i < 40; i++) {
      const from = { ...floor, world: { ...world, seed: `${world.seed}/bull/${i}` } };
      const first = sitDown(atBoard({}, from));
      const middle = () => ({ x: 0, y: 0 });
      play(first.game, (g) => g.now().bull?.stage === "over", middle);
      const { bull } = first.game.now();
      if (bull?.starter !== null) continue;
      const second = sitDown(reopened(first));
      expect(second.game.now().bull?.stage).toBe("yours");
      play(first.game, (g) => g.now().bull?.stage === "yours", middle);
      const theirs = [first, second].map(({ game }) => {
        for (let ms = 0; ms < 600; ms += DT) game.step(NO_HANDS, DT);
        play(game, (g) => g.now().bull?.stage === "over", middle);
        return game.now().bull?.off[1];
      });
      expect(theirs[0]).toBe(theirs[1]);
      expect(theirs[0]).not.toBe(bull.off[1]);
      return;
    }
    throw new Error("the first throw always settles it");
  });

  it("goes to them when the player's dart is miles off", () => {
    const { game } = sitDown(atBoard());
    play(game, past, () => ({ x: 0, y: -190 }));
    expect(game.now().match.setup.firstStarter).toBe(1);
  });

  it("isn't there in the pub league, which goes by the draw sheet", () => {
    const pub = CAREER.goToNextEvent(CAREER.create(newPlayer("pub")));
    const { game } = sitDown(atBoard({}, pub));
    expect(game.now().event.kind).toBe("pub");
    expect(game.now().bull).toBeNull();
    expect(game.venue).toBe("back-room");
  });
});

describe("the opponent's visit", () => {
  /** What the opponent threw in their first visit, and when it was over. */
  const visit = (pace: OpponentPace, press = false) => {
    const { game } = sitDown(atBoard(), pace);
    play(game, past, () => ({ x: 0, y: -190 }));
    let steps = 0;
    while (game.state.phase !== "visit-over") {
      if (press && steps === 60) game.step({ ...NO_HANDS, pressed: true }, DT);
      else game.step(NO_HANDS, DT);
      steps++;
    }
    return { steps, darts: game.state.darts.map((d) => d.landing) };
  };

  it("has the same darts at any pace, and with a press that skips it", () => {
    const [normal, quick, instant, skipped] = [
      visit("normal"),
      visit("quick"),
      visit("instant"),
      visit("normal", true),
    ];
    expect(normal.darts).toHaveLength(3);
    for (const other of [quick, instant, skipped]) expect(other.darts).toEqual(normal.darts);
    expect(quick.steps).toBeLessThan(normal.steps / 2);
    expect(instant.steps).toBeLessThan(60);
    expect(skipped.steps).toBeLessThan(65);
  });

  it("never turns the press that skips it into a dart of the player's", () => {
    const { game } = sitDown(atBoard());
    play(game, past, () => ({ x: 0, y: -190 }));
    for (let i = 0; i < 30; i++) game.step(NO_HANDS, DT);
    const press = { ...NO_HANDS, throw: true, pressed: true };
    // Hammering the button: over the visit, over its darts, and for a moment after.
    const events: PlayEvent[] = [];
    let quiet = 0;
    while (game.state.turn === 1 || quiet < PRESS_GUARD_MS - 2 * DT) {
      events.push(...game.step(press, DT));
      if (game.state.turn === 0) quiet += DT;
    }
    expect(events.filter((e) => e.type === "released" && e.player === 0)).toEqual([]);
    for (let i = 0; i < 40; i++) game.step(NO_HANDS, DT);
    game.step(press, DT);
    expect(game.state.phase).toBe("flight");
  });
});

/** The floor event's match, as if it were one of `event`'s. */
const at = (event: string) => ({
  ...CAREER,
  due(from: Career) {
    const due = CAREER.due(from);
    const plan = planOf(event);
    return due === null ? null : { ...due, event: plan, round: plan.rounds[0] ?? due.round };
  },
});
const PRESS = { ...NO_HANDS, throw: true, pressed: true } as const;
const wait = (
  game: CareerGame,
  ms: number,
  input: Parameters<CareerGame["step"]>[0] = NO_HANDS,
) => {
  const events: PlayEvent[] = [];
  for (let t = 0; t < ms; t += DT) events.push(...game.step(input, DT));
  return events;
};
const released = (events: readonly PlayEvent[]) => events.filter((e) => e.type === "released");

describe("the walk-on", () => {
  const onStage = (career = atBoard(), walksOn: () => boolean = () => true) =>
    sitDown(career, "normal", {}, false, { api: at("3:world"), walksOn }).game;

  it("comes first, by name, and then the throw at the bull begins by itself", () => {
    const game = onStage();
    const { first, last, nickname } = CAREER.player(floor);
    expect(game.now().walkOn).toMatchObject({ name: `${first} ${last}`, nickname, ms: 0 });
    expect(game.state).toMatchObject({ turn: 1, darts: [] });
    expect(wait(game, WALK_ON_MS - 5 * DT)).toEqual([]);
    expect(game.entrance).not.toBeNull();
    wait(game, 6 * DT);
    expect(game.entrance).toBeNull();
    expect(game.now()).toMatchObject({ walkOn: null, bull: { stage: "yours" } });
    expect(game.state.turn).toBe(0);
  });

  it("is only there on a stage, before a match that begins, and where it is wanted", () => {
    expect(onStage().entrance).not.toBeNull();
    expect(onStage(atBoard(), () => false).entrance).toBeNull();
    expect(sitDown(atBoard()).game.entrance).toBeNull();
    const nobody = sitDown(atBoard(), "normal", {}, false, { api: at("3:world") }).game;
    expect(nobody.entrance).toBeNull();
    const hall = sitDown(atBoard(), "normal", {}, false, { walksOn: () => true }).game;
    expect(hall.venue).toBe("sports-hall");
    expect(hall.entrance).toBeNull();
  });

  it("isn't there for a match that goes on, not even one dart in", () => {
    const table = sitDown(atBoard());
    play(table.game, past);
    play(table.game, (g) => g.state.darts.length === 1);
    table.game.leave();
    if (table.left === null) throw new Error("the match wasn't left");
    expect(table.left.match?.snapshot.legs).toEqual([]);
    expect(onStage(table.left).entrance).toBeNull();
    const second = sitDown(atBoard(SHORT));
    play(second.game, (g) => legs(g) === 1);
    second.game.leave();
    if (second.left === null) throw new Error("the match wasn't left");
    expect(onStage(second.left).entrance).toBeNull();
  });

  it("is never played again, nor in the way, wherever a match on the stage is picked up", () => {
    const saves = { api: at("3:world") };
    const first = sitDown(atBoard(SHORT), "normal", {}, false, { ...saves, walksOn: () => true });
    // Closed while walking on, nothing has happened yet, and the match is as it was taken on. The board is
    // told that the player has walked on to this one (`saved-career.ts`).
    wait(first.game, 1000);
    first.page.dispatchEvent(new Event("pagehide"));
    expect(first.kept).toEqual([]);
    const early = sitDown(atBoard(SHORT), "normal", {}, false, { ...saves, walksOn: () => false });
    expect(early.game.entrance).toBeNull();
    expect(early.game.now().bull?.stage).toBe("yours");
    expect(getsToTheEnd(early.game)).toBe(true);

    first.game.step(PRESS, DT);
    expect(first.game.entrance).toBeNull();
    const seen = new Set<string>();
    play(first.game, (g) => {
      const { won, bull, match } = g.now();
      const key = [bull?.stage, won, legs(g), g.state.phase, g.state.turn].join(" ");
      if (match.score.winner !== null) return true;
      if (seen.has(key)) return false;
      seen.add(key);
      first.page.dispatchEvent(new Event("pagehide"));
      // Before the player's dart at the bull has left the hand there is nothing to pick up.
      if (first.kept.length === 0) return false;
      // Even if it were asked for, there is none: the match goes on.
      const { game } = sitDown(reopened(first), "normal", {}, false, {
        ...saves,
        walksOn: () => true,
      });
      expect(game.entrance, key).toBeNull();
      expect(game.now().bull, key).toBeNull();
      expect(getsToTheEnd(game), key).toBe(true);
      return false;
    });
    expect([...seen].some((key) => key.startsWith("yours") && key.includes("flight"))).toBe(true);
    expect([...seen].some((key) => key.includes("leg-over"))).toBe(true);
  });

  it("ends with a press, which throws nothing, nor does the second one of a double click", () => {
    const game = onStage();
    // The press that led here is still under way.
    wait(game, PRESS_GUARD_MS - 3 * DT, PRESS);
    expect(game.entrance).not.toBeNull();
    expect(game.pressSpent).toBe(false);
    wait(game, 1000);
    expect(game.step(PRESS, DT)).toEqual([]);
    expect(game.entrance).toBeNull();
    expect(game.pressSpent).toBe(true);
    wait(game, 90);
    expect(game.pressSpent).toBe(false);
    expect(released(game.step(PRESS, DT))).toEqual([]);
    expect(released(wait(game, PRESS_GUARD_MS - 90 - 4 * DT, PRESS))).toEqual([]);
    wait(game, 100);
    expect(released(game.step(PRESS, DT))).toHaveLength(1);
    expect(game.pressSpent).toBe(false);
  });

  it("throws nothing by a press right after it has ended by itself", () => {
    const game = onStage();
    while (game.entrance !== null) game.step(NO_HANDS, DT);
    expect(released(wait(game, PRESS_GUARD_MS - 3 * DT, PRESS))).toEqual([]);
    wait(game, 100);
    expect(released(game.step(PRESS, DT))).toHaveLength(1);
  });

  it("ends as soon as it isn't wanted any more", () => {
    let wanted = true;
    const game = onStage(atBoard(), () => wanted);
    wait(game, 1000);
    wanted = false;
    game.step(NO_HANDS, DT);
    expect(game.entrance).toBeNull();
    wanted = true;
    game.step(NO_HANDS, DT);
    expect(game.entrance).toBeNull();
  });

  it("gets the house up as the lights change and for the name", () => {
    const game = onStage();
    const none = { callout: null, sounds: [], crowd: null, hitStopMs: 0 } as unknown as Cues;
    const cheers: number[] = [];
    for (let ms = DT; game.entrance !== null; ms += DT) {
      game.step(NO_HANDS, DT);
      if (game.cues?.(none, [], false).crowd?.kind === "cheer") cheers.push(ms);
    }
    expect(cheers).toHaveLength(WALK_ON_CHEER_MS.length);
    WALK_ON_CHEER_MS.forEach((ms, i) => {
      expect(Math.abs((cheers[i] ?? 0) - ms)).toBeLessThan(2 * DT);
    });
  });
});

describe("a press that does something else than throw", () => {
  const LOOK = { ...NO_HANDS, pressed: true } as const;

  it("is spent when it skips the look at the bull, their visit, or takes the darts out", () => {
    const { game } = sitDown(atBoard());
    play(
      game,
      (g) => g.now().bull?.stage === "over",
      () => ({ x: 0, y: -190 }),
    );
    game.step(LOOK, DT);
    expect(game.now().bull).toBeNull();
    expect(game.pressSpent).toBe(true);
    game.step(LOOK, DT);
    expect(game.pressSpent).toBe(false);
    wait(game, PRESS_GUARD_MS + DT);
    expect(game.state.turn).toBe(1);
    game.step(LOOK, DT);
    expect(game.state.phase).toBe("visit-over");
    expect(game.pressSpent).toBe(true);
    wait(game, PRESS_GUARD_MS + DT);
    game.step(LOOK, DT);
    expect(game.pressSpent).toBe(true);
    expect(game.state).toMatchObject({ turn: 0, phase: "aiming" });
    // From here on it is the player's own.
    wait(game, PRESS_GUARD_MS + DT);
    game.step(LOOK, DT);
    expect(game.pressSpent).toBe(false);
  });

  it("is spent when it starts the next leg, by the button too", () => {
    for (const press of [(g: CareerGame) => g.step(LOOK, DT), (g: CareerGame) => g.goOn()]) {
      const { game } = sitDown(atBoard({ length: { legs: 1, sets: 2 }, startScore: 40 }));
      play(game, (g) => g.now().won !== null);
      wait(game, PRESS_GUARD_MS + DT);
      press(game);
      if (game.now().won !== null) game.step(NO_HANDS, DT);
      expect(game.pressSpent).toBe(true);
      expect(game.now().won).toBeNull();
    }
  });
});

describe("legs, sets and the end", () => {
  it("has one config for a leg and another for the next", () => {
    const { game } = sitDown(atBoard(SHORT));
    play(game, past, () => ({ x: 0, y: 0 }));
    const { config } = game;
    play(game, (g) => legs(g) === 1);
    expect(game.config).toBe(config);
    play(game, (g) => g.now().won !== null);
    const from = game.now().overMs;
    let ms = 0;
    while (game.now().won !== null) {
      game.step(NO_HANDS, DT);
      ms += DT;
    }
    expect(from + ms).toBeGreaterThan(LEG_BREAK_MS - 2 * DT);
    expect(from + ms).toBeLessThan(LEG_BREAK_MS + 2 * DT);
    expect(game.config).not.toBe(config);
  });

  it("waits after a set, and goes on with a press", () => {
    const { game } = sitDown(atBoard({ length: { legs: 1, sets: 2 }, startScore: 40 }));
    play(game, (g) => g.now().won !== null);
    expect(game.now().won).toBe("set");
    for (let ms = 0; ms < 3 * LEG_BREAK_MS; ms += DT) game.step(NO_HANDS, DT);
    expect(game.now().won).toBe("set");
    game.goOn();
    game.step(NO_HANDS, DT);
    expect(game.now().won).toBeNull();
    expect(game.state.phase).toBe("aiming");
  });

  it("reads what it kept back in the break, however short, so that the next save needn't", () => {
    for (const press of [false, true]) {
      const { game, kept, proven } = sitDown(atBoard(SHORT));
      // The save the player came to the board with.
      expect(proven).toEqual([0]);
      let breaks = 0;
      play(game, (g) => {
        const { won, overMs } = g.now();
        if (press && won === "leg" && overMs > PRESS_GUARD_MS) g.goOn();
        if (won !== null && proven.at(-1) !== kept.length) breaks++;
        return won === "match" && overMs > 2000;
      });
      expect(breaks).toBeGreaterThan(0);
      expect(proven).toEqual([0, ...kept.map((_, i) => i + 1)]);
    }
  });

  it("keeps every leg, gives the result to the tour and hands the career back", () => {
    const table = sitDown(atBoard(SHORT));
    const { game, kept } = table;
    play(game, (g) => g.now().won === "match");
    const played = legs(game);
    // The throw for the start, and then every leg.
    expect(kept).toHaveLength(1 + played);
    const last = kept.at(-1);
    expect(last?.match).toBeNull();
    expect(last?.matches).toHaveLength(floor.matches.length + 1);
    expect(last?.matches.at(-1)).toMatchObject({ kind: "floor", simulated: false });
    expect(table.done).toBeNull();
    game.resultAction();
    expect(table.done).toBe(last);
    // Closing the page now keeps nothing twice.
    game.step(NO_HANDS, DT);
    table.page.dispatchEvent(new Event("pagehide"));
    expect(kept).toHaveLength(1 + played);
  });
});

describe("coming back", () => {
  const SETS = { length: { legs: 2, sets: 2 }, startScore: 40 } as const;

  it("goes on from the save a won leg makes", () => {
    for (const change of [SHORT, SETS]) {
      const first = sitDown(atBoard(change));
      play(first.game, (g) => legs(g) === 1);
      // The darts are still in the board, and the leg isn't over yet.
      expect(first.game.state.phase).toBe("visit-over");
      const { game } = sitDown(reopened(first));
      expect(legs(game)).toBe(1);
      play(game, (g) => g.now().won !== null);
      expect(game.now().won).toBe("leg");
      play(game, (g) => g.now().won === null);
      expect(getsToTheEnd(game)).toBe(true);
    }
  });

  it("goes on from every moment of a match", () => {
    const first = sitDown(atBoard(SETS));
    const seen = new Set<string>();
    play(first.game, (g) => {
      const { won, bull, match } = g.now();
      if (won === "set" && g.now().overMs > PRESS_GUARD_MS) g.goOn();
      if (match.score.winner !== null) return true;
      const { phase, turn, darts } = g.state;
      const moment = [
        bull?.stage,
        won,
        match.score.sets.length,
        legs(g),
        phase,
        turn,
        darts.length,
      ];
      const key = moment.join(" ");
      if (seen.has(key)) return false;
      seen.add(key);
      first.page.dispatchEvent(new Event("pagehide"));
      if (first.kept.length === 0) return false;
      const { game } = sitDown(reopened(first));
      expect(game.now().won, key).toBe(won);
      expect(getsToTheEnd(game), key).toBe(true);
      return false;
    });
    expect([...seen].filter((k) => k.includes("leg-over")).length).toBeGreaterThan(1);
    expect(seen.size).toBeGreaterThan(20);
  });

  it("comes back to the break after a set, which waits", () => {
    const first = sitDown(atBoard({ length: { legs: 1, sets: 2 }, startScore: 40 }));
    play(first.game, (g) => legs(g) === 1);
    const early = reopened(first);
    play(first.game, (g) => g.now().won === "set");
    first.page.dispatchEvent(new Event("pagehide"));
    for (const career of [early, reopened(first)]) {
      const { game } = sitDown(career);
      play(game, (g) => g.now().won !== null);
      for (let ms = 0; ms < 2 * LEG_BREAK_MS; ms += DT) game.step(NO_HANDS, DT);
      expect(game.now().won).toBe("set");
    }
  });
});

describe("stopping", () => {
  it("keeps the match to the dart when the page is hidden, and goes on the same from there", () => {
    const first = sitDown(atBoard());
    play(first.game, past);
    play(first.game, (g) => g.state.turn === 0 && g.state.darts.length === 2);
    first.page.hidden = true;
    first.page.dispatchEvent(new Event("visibilitychange"));
    expect(first.game.paused).toBe(true);
    const kept = JSON.parse(JSON.stringify(first.kept.at(-1))) as Career;

    const second = sitDown(kept);
    expect(second.game.now().bull).toBeNull();
    expect(second.game.state.darts).toEqual(first.game.state.darts);
    first.game.resume?.();
    // The guard after a pause is over in both before they throw on.
    for (const { game } of [first, second]) {
      for (let ms = 0; ms < 600; ms += DT) game.step(NO_HANDS, DT);
      play(game, (g) => legs(g) === 1);
    }
    expect(second.game.now().match.legs).toEqual(first.game.now().match.legs);
  });

  it("stands still in a pause, throws nothing right after it, and keeps nothing without a change", () => {
    const { game, kept, page } = sitDown(atBoard());
    game.pause?.();
    game.pause?.();
    page.dispatchEvent(new Event("pagehide"));
    expect(kept).toEqual([]);
    expect(game.now()).toMatchObject({ paused: true, held: false });
    game.resume?.();
    game.step({ ...NO_HANDS, throw: true, pressed: true }, DT);
    expect(game.state.darts).toEqual([]);
    game.settingsOver?.(true);
    expect(game.now()).toMatchObject({ paused: false, held: true });
    expect(game.paused).toBe(true);
    game.settingsOver?.(false);
    expect(game.paused).toBe(false);
  });

  it("tries again what couldn't be saved, even if nothing has happened since", () => {
    const answer: { note: string | null } = { note: "the disk is full" };
    const { game, kept, page } = sitDown(atBoard(), "normal", answer);
    play(game, past);
    game.pause?.();
    expect(game.now().problem).toBe("the disk is full");
    const tried = kept.length;
    answer.note = null;
    page.dispatchEvent(new Event("pagehide"));
    expect(kept).toHaveLength(tried + 1);
    expect(game.now().problem).toBeNull();
    page.dispatchEvent(new Event("pagehide"));
    expect(kept).toHaveLength(tried + 1);
  });

  it("tries a result again that couldn't be saved, and says so until it is", () => {
    const answer: { note: string | null } = { note: "the disk is full" };
    const table = sitDown(atBoard(SHORT), "normal", answer);
    const { game, kept, page } = table;
    play(game, (g) => g.now().won === "match" && g.now().overMs > 500);
    expect(game.now().problem).toBe("the disk is full");
    const tried = kept.length;
    page.dispatchEvent(new Event("pagehide"));
    expect(kept).toHaveLength(tried + 1);
    expect(game.now().problem).toBe("the disk is full");
    answer.note = null;
    game.resultAction();
    expect(kept).toHaveLength(tried + 2);
    expect(kept.at(-1)?.matches).toHaveLength(floor.matches.length + 1);
    expect(game.now().problem).toBeNull();
    expect(table.done).toBe(kept.at(-1));
  });

  it("saves a match it was given unsaved at the first pause", () => {
    const { game, kept } = sitDown(atBoard(), "normal", { note: "the disk is full" }, true);
    game.pause?.();
    expect(kept).toHaveLength(1);
    expect(game.now().problem).toBe("the disk is full");
  });

  it("leaves with the match kept", () => {
    const table = sitDown(atBoard());
    play(table.game, past);
    play(table.game, (g) => g.state.turn === 0 && g.state.darts.length === 1);
    table.game.pause?.();
    table.game.leave();
    expect(table.left?.match?.snapshot.play.darts).toHaveLength(1);
    expect(table.left).toBe(table.kept.at(-1));
  });

  it("stops where another window has gone on with the career, and leaves with that one", () => {
    const table = sitDown(atBoard(), "normal", { career: floor });
    play(table.game, (g) => g.state.phase === "flight");
    table.game.pause?.();
    play(table.game, () => table.left !== null || table.game.now().bull === null);
    expect(table.left).toBe(floor);
    expect(table.kept).toHaveLength(1);
    table.game.leave();
    table.game.giveUp();
    expect(table.kept).toHaveLength(1);
    expect(table.done).toBeNull();
  });

  it("gives up: every leg left goes to them, and the match is lost", () => {
    const table = sitDown(atBoard(SHORT));
    play(table.game, (g) => legs(g) === 1);
    table.game.giveUp();
    expect(table.done?.match).toBeNull();
    expect(table.done?.matches.at(-1)).toMatchObject({ won: false });
    expect(table.done?.matches.at(-1)?.score[1]).toBe(2);
    expect(table.done?.season.lost).toBe(floor.season.lost + 1);
  });

  it("simulates the rest from the dart it stands at", () => {
    const table = sitDown(atBoard(SHORT));
    play(table.game, past);
    table.game.simulate();
    expect(table.done?.match).toBeNull();
    expect(table.done?.matches).toHaveLength(floor.matches.length + 1);
  });

  it("joins at the deciding leg without a throw at the bull", () => {
    // Most matches are over before it comes to one, and then the player only hears how they went.
    const { world } = floor;
    const joined = Array.from({ length: 30 }, (_, i) => ({
      ...floor,
      world: { ...world, seed: `${world.seed}/${i}` },
    }))
      .map((career) => CAREER.takeOn(career, "join"))
      .find((career) => career.match !== null);
    if (joined === undefined) throw new Error("no match comes to a deciding leg");
    const { game } = sitDown(joined);
    expect(game.now().bull).toBeNull();
    expect(legs(game)).toBeGreaterThan(0);
  });
});

it("plays an event where it belongs, and the opens in turn", () => {
  expect(venueFor({ id: "1:floor-01", kind: "floor" })).toBe("sports-hall");
  expect(venueFor({ id: "1:world", kind: "world" })).toBe("stage-world");
  const opens = [3, 4, 5].map((n) => venueFor({ id: `1:open-0${n}`, kind: "open" }));
  expect(new Set(opens).size).toBe(3);
});
