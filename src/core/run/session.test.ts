import { describe, expect, it, vi } from "vitest";
import { characterOf } from "../content/cast";
import { jitter, spareDart, tally, trebleWidth } from "../content/fixtures";
import { GAME_CONTENT } from "../content/game";
import {
  drawHazards,
  drawPeople,
  type Ladder,
  opponentAt,
  PLACEHOLDER_LADDER,
} from "../content/ladder";
import { leaning } from "../content/lean";
import type { EffectFactory } from "../content/schema";
import { SHOP } from "../content/shop";
import { createPipeline, NO_EFFECTS } from "../effects/pipeline";
import { currentLeg, type MatchState, replay } from "../match/match";
import { legStats } from "../match/stats";
import { type PlayEvent, summarizePlay, throwParamsOf } from "../play/play";
import { createRng } from "../rng";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { autoplay, autoplayInput } from "./autoplay";
import { drawChoice, drawFoe, type Risk } from "./choice";
import { dealKey } from "./deal";
import {
  awaitsChoice,
  chooseOpponent,
  finishLeg,
  legConfig,
  legEffects,
  legSeed,
  PLAYER,
  type RunState,
  runStats,
  startRun,
} from "./run";
import { decodeRunSave, encodeRunSave } from "./save";
import { type RunSession, resumeRunSession, startRunSession } from "./session";
import { openShop, type ShopItem, shopView } from "./shop";
import { PLAIN_TERMS } from "./terms";

const STEP = 1000 / 60;
const LADDER = PLACEHOLDER_LADDER;
const OPTIONS = { ladder: LADDER };

/** How strong leg `leg` (from 0) is, or its rival. */
function strengthOf(leg: number, who: "strength" | "rival" = "strength") {
  const found = LADDER.legs[leg]?.[who];
  if (found === undefined) throw new Error(`leg ${leg} has no ${who}`);
  return found;
}

/** What each step did, as plain data: the step's events and the leg's phase after it. */
type Trace = string[];

function traceStep(session: RunSession, events: readonly PlayEvent[]): string {
  return JSON.stringify({ leg: session.run.leg, phase: session.state.phase, events });
}

function play(session: RunSession, steps: number, trace: Trace = []): Trace {
  autoplay(session, steps, STEP, (step) => trace.push(traceStep(session, step.events)));
  return trace;
}

/** Every dart the run's legs counted, leg by leg, as `[leg, player, ring, segment]`. */
function dartsOf(trace: Trace): string[] {
  return trace.flatMap((line) => {
    const { leg, events } = JSON.parse(line) as { leg: number; events: PlayEvent[] };
    return events.flatMap((e) =>
      e.type === "landed" ? [`${leg}:${e.dart.hit.ring}:${e.dart.hit.segment}`] : [],
    );
  });
}

describe("a run", () => {
  it("starts on the first of 13 legs across 4 venues, with no gold, run score or upgrades", () => {
    const session = startRunSession("ladder", OPTIONS);
    expect(session.run).toEqual({
      id: "1 ladder",
      seed: "ladder",
      number: 1,
      provisional: false,
      unlocked: GAME_CONTENT.ofKind("upgrade").map((d) => d.id),
      style: "house-darts",
      gear: {
        darts: 3,
        slots: 4,
        sway: 1,
        treble: 1,
        double: 1,
        outerBull: 1,
        bull: 1,
        hazards: 1,
      },
      terms: PLAIN_TERMS,
      ladder: LADDER.id,
      leg: 0,
      legs: 13,
      status: "playing",
      results: [],
      effects: {},
      hazards: drawHazards(LADDER, "ladder", 0),
      upgrades: [],
      levels: {},
      gold: 0,
      score: 0,
      shop: null,
      foe: drawFoe(LADDER, "ladder", 0),
      choice: null,
      deal: dealKey(LADDER, GAME_CONTENT),
    });
    expect(session.run.hazards).toHaveLength(1);
    expect(session.state.match.config).toMatchObject({ players: 2, startScore: 501 });
    expect(session.config.seats.map((s) => s.name)).toEqual([
      "You",
      opponentAt(session.run.foe?.opponent ?? "", strengthOf(0)).name,
    ]);
    expect(runStats(session.run, LADDER)).toMatchObject({
      legs: 13,
      venues: 4,
      venue: { id: "back-room", index: 0 },
    });
  });

  it("plays the same, dart for dart, from the same seed, and differently from another", () => {
    const a = dartsOf(play(startRunSession("same", OPTIONS), 4000));
    const b = dartsOf(play(startRunSession("same", OPTIONS), 4000));
    const c = dartsOf(play(startRunSession("other", OPTIONS), 4000));
    expect(a.length).toBeGreaterThan(20);
    expect(b).toEqual(a);
    expect(c).not.toEqual(a);
  });

  it("names each leg's stream after the run's seed and the leg", () => {
    // Saves hold a position in this stream, so the name can't change without a new save version.
    expect(legSeed({ seed: "s" }, 3)).toBe("s/leg-3");
    expect(legSeed({ seed: "fixture-v1" }, 0)).toBe("fixture-v1/leg-0");
    const first = (leg: number): number => createRng(legSeed({ seed: "s" }, leg)).next();
    expect(first(0)).not.toBe(first(1));
    expect(first(1)).not.toBe(first(2));
  });

  it("plays each leg from its own stream, whatever the legs before it drew", () => {
    // Two runs on the same seed whose first legs go differently: the player throws sooner in one.
    const quick = startRunSession("streams", OPTIONS);
    const slow = startRunSession("streams", OPTIONS);
    for (let i = 0; i < 600; i++) {
      quick.step(autoplayInput(quick, 300), STEP);
      slow.step(autoplayInput(slow, 700), STEP);
    }
    expect(quick.state.match).not.toEqual(slow.state.match);
    // Both win the first leg on paper, and the second leg starts the same in both.
    const won = wonLeg();
    const next = (s: RunSession): RunSession =>
      resumeRunSession({ run: finishLeg(s.run, won, s.state.effects, LADDER), leg: null }, OPTIONS);
    const a = next(quick);
    const b = next(slow);
    expect(a.state).toEqual(b.state);
    expect(play(a, 1500)).toEqual(play(b, 1500));
    expect(a.save()).toEqual(b.save());
  });

  it("moves on to the next leg after a win, and ends when a leg is lost", () => {
    let run: RunState = startRun("ladder", LADDER);
    run = finishLeg(run, wonLeg(), {}, LADDER);
    expect(run).toMatchObject({ leg: 1, status: "playing" });
    expect(run.results).toEqual([
      {
        leg: 0,
        won: true,
        darts: 9,
        scored: 501,
        bestVisit: 180,
        checkout: 141,
        tally: {
          venue: "back-room",
          opponent: drawPeople(LADDER, "ladder")[0]?.own,
          risk: null,
          bestVisit: 180,
          tons: 3,
          maximums: 2,
          trebles: 8,
          doubles: 1,
          bulls: 0,
          misses: 0,
          busts: 0,
          finish: "D12",
          gold: 0,
          basePay: 0,
        },
      },
    ]);
    run = finishLeg(run, lostLeg(), {}, LADDER);
    expect(run).toMatchObject({ leg: 1, status: "lost" });
    expect(run.results[1]).toEqual({
      leg: 1,
      won: false,
      darts: 6,
      scored: 0,
      bestVisit: 0,
      checkout: null,
      tally: {
        venue: "back-room",
        opponent: drawPeople(LADDER, "ladder")[1]?.own,
        risk: null,
        bestVisit: 0,
        tons: 0,
        maximums: 0,
        trebles: 0,
        doubles: 0,
        bulls: 0,
        misses: 6,
        busts: 0,
        finish: null,
        gold: 0,
        basePay: 0,
      },
    });
    expect(() => finishLeg(run, wonLeg(), {}, LADDER)).toThrow(/over/);
    expect(runStats(run, LADDER)).toEqual({
      status: "lost",
      legs: 13,
      legsPlayed: 2,
      legsWon: 1,
      legsLost: 1,
      spares: 0,
      venue: { id: "back-room", name: "The Back Room", index: 0 },
      venues: 4,
      darts: 15,
      average: (501 / 15) * 3,
      bestVisit: 180,
      checkouts: 1,
      bestCheckout: 141,
      gold: 0,
      score: 0,
      total: 0,
      terms: PLAIN_TERMS,
    });
  });

  it("carries the gold and run score from leg to leg, and starts the crowd and streak fresh", () => {
    // The test player wins the first leg of this seed.
    const session = startRunSession("fixture-v2", OPTIONS);
    for (let i = 0; i < 20_000 && session.state.phase !== "leg-over"; i++) {
      session.step(autoplayInput(session), STEP);
    }
    expect(session.run).toMatchObject({ leg: 1, status: "playing" });
    const end = session.state.economy;
    expect(end.gold).toBeGreaterThan(0);
    expect(end.score).toBeGreaterThan(0);
    expect(session.run).toMatchObject({ gold: end.gold, score: end.score });
    expect(runStats(session.run, LADDER)).toMatchObject({ gold: end.gold, score: end.score });
    // Between legs the save holds the run's wallet and no leg.
    expect(session.save()).toMatchObject({ run: { gold: end.gold, score: end.score }, leg: null });

    session.nextLeg();
    expect(session.state.economy).toEqual({
      gold: end.gold,
      score: end.score,
      crowd: 30,
      streak: 0,
    });
    for (let i = 0; i < 20_000 && session.state.economy.gold === end.gold; i++) {
      session.step(autoplayInput(session), STEP);
    }
    // Mid-leg, the run keeps what it had at the start of the leg, and the leg what it has earned.
    const save = session.save();
    expect(save.run.gold).toBe(end.gold);
    expect(save.leg?.play.economy.gold).toBeGreaterThan(end.gold);
    expect(resumeRunSession(save, OPTIONS).state.economy).toEqual(session.state.economy);
  });

  it("keeps the gold and run score a lost leg ended with", () => {
    const run = startRun("lost", LADDER);
    const lost = finishLeg(run, lostLeg(), {}, LADDER, NO_EFFECTS, {
      gold: 17,
      score: 450,
      basePay: 12,
    });
    expect(lost).toMatchObject({ status: "lost", gold: 17, score: 450 });
    expect(runStats(lost, LADDER)).toMatchObject({ gold: 17, score: 450 });
    expect(lost.results.at(-1)?.tally).toMatchObject({ gold: 17, basePay: 12 });
    // Without the leg's wallet, the run keeps its own.
    expect(finishLeg(run, wonLeg(), {}, LADDER)).toMatchObject({ gold: 0, score: 0 });
  });

  it("wins the run by winning the last leg, after every venue's boss", () => {
    let run: RunState = startRun("ladder", LADDER);
    const venues: string[] = [];
    for (let leg = 0; leg < 13; leg++) {
      expect(run).toMatchObject({ leg, status: "playing" });
      venues.push(runStats(run, LADDER).venue.id);
      if (awaitsChoice(run)) run = chooseOpponent(run, "safer");
      run = finishLeg(run, wonLeg(leg % 2), {}, LADDER);
    }
    expect(venues).toEqual([
      ...Array(3).fill("back-room"),
      ...Array(3).fill("harbour-bar"),
      ...Array(3).fill("ski-lodge"),
      ...Array(4).fill("league-final"),
    ]);
    expect(run).toMatchObject({ leg: 12, status: "won" });
    expect(runStats(run, LADDER)).toMatchObject({ legsWon: 13, checkouts: 13 });
    // The bosses pay their purses, and the safer cards 10 gold each.
    expect(run.gold).toBe(60 + 70 + 80 + 100 + 7 * 10);
  });

  it("records a won leg and moves on, and ends the run when a leg in play is lost", () => {
    const session = startRunSession("to-the-end", OPTIONS);
    let ended = 0;
    for (let i = 0; i < 5000 && session.state.phase !== "leg-over"; i++) {
      const step = session.step(autoplayInput(session), STEP);
      ended += step.events.filter((e) => e.type === "legOver").length;
      if (ended === 0) expect(session.run.results).toEqual([]);
    }
    expect(ended).toBe(1);
    expect(session.run).toMatchObject({ leg: 1, status: "playing" });
    expect(session.run.results).toHaveLength(1);
    expect(session.run.results[0]).toMatchObject({ won: true, scored: 501 });
    // The won leg stays at the oche with its result until the next leg starts.
    expect(session.state.phase).toBe("leg-over");
    expect(session.save().leg).toBeNull();
    session.nextLeg(500);
    const met = drawPeople(LADDER, "to-the-end")[1]?.own ?? "";
    expect(session.config.seats[1]).toMatchObject(
      opponentAt(met, leaning(strengthOf(1), characterOf(met).lean)),
    );
    expect(session.state).toMatchObject({ phase: "aiming", turn: 1, guardMs: 500 });

    // The player stops throwing: every visit times out, and the opponent wins the leg.
    const idle = { aim: null, breathe: false, throw: false };
    let steps = 0;
    while (session.state.phase !== "leg-over" && steps++ < 60 * 60 * 10) session.step(idle, STEP);
    expect(session.run).toMatchObject({ leg: 1, status: "lost" });
    expect(session.run.results[1]).toMatchObject({ won: false, scored: 0, checkout: null });
    expect(session.save()).toEqual({ run: session.run, leg: null });
    expect(() => session.nextLeg()).toThrow();
  });

  it("starts each leg with the player and the start alternating, against that leg's opponent", () => {
    for (let leg = 0; leg < 13; leg++) {
      const opponent = opponentAt("net-mender", { average: 60, checkoutRate: 0.26 });
      const config = legConfig(leg, { opponent });
      expect(config.match.firstStarter).toBe(leg % 2);
      expect(config.seats.map((s) => s.name)).toEqual(["You", opponent.name]);
      expect(config.seats[1]).toEqual({ kind: "ai", ...opponent });
    }
  });
});

describe("what a run takes from the player's profile, and keeps for it", () => {
  const ALL = GAME_CONTENT.ofKind("upgrade").map((d) => d.id);
  const FEW = ALL.slice(0, 12);

  /** Every counter of a run, up to its fourth leg, won on paper. */
  function counters(session: RunSession): (readonly (string | null)[])[] {
    const seen: (readonly (string | null)[])[] = [];
    for (let leg = 0; leg < 4; leg++) {
      let { run } = session;
      if (run.choice !== null) run = { ...run, choice: { ...run.choice, picked: "safer" } };
      const next = resumeRunSession(
        { run: finishLeg(run, wonLeg(), {}, LADDER), leg: null },
        OPTIONS,
      );
      // The shop opens when a session ends the leg, so it is rolled here for the run as it is.
      const opened = openShop(next.run, GAME_CONTENT, SHOP);
      seen.push(opened.shop?.offers ?? []);
      session = next;
    }
    return seen;
  }

  it("starts with the number and the upgrades it is given, and refuses others", () => {
    const { run } = startRunSession("meta", OPTIONS, { number: 12, unlocked: [...FEW].reverse() });
    expect(run).toMatchObject({ number: 12, unlocked: FEW });
    for (const number of [0, -1, 1.5, Number.NaN, 2_000_000_000]) {
      expect(() => startRunSession("meta", OPTIONS, { number })).toThrow(/whole number from 1/);
    }
    expect(() => startRunSession("meta", OPTIONS, { unlocked: ["sticky-floor"] })).toThrow(
      /sticky-floor isn't an upgrade/,
    );
  });

  it("deals the same ladder from a seed whatever is unlocked, and the same shops from the same set", () => {
    const all = startRunSession("meta", OPTIONS);
    const few = startRunSession("meta", OPTIONS, { id: "few", number: 3, unlocked: FEW });
    expect(few.run).toEqual({ ...all.run, id: "few", number: 3, unlocked: FEW });
    expect(few.state).toEqual(all.state);
    const fewCounters = counters(few);
    expect(fewCounters.flat().every((id) => id !== null && FEW.includes(id))).toBe(true);
    expect(counters(startRunSession("meta", OPTIONS, { unlocked: FEW }))).toEqual(fewCounters);
    expect(counters(all)).not.toEqual(fewCounters);
    // Three runs through the ladder's shops take their time on a busy machine.
  }, 30_000);

  it("keeps a record of the leg in play, which becomes the finished leg's", () => {
    // The test player wins the first leg of this seed.
    const session = startRunSession("fixture-v2", OPTIONS);
    expect(session.record()).toMatchObject({ won: false, darts: 0, scored: 0, checkout: null });
    let last = session.record();
    let visits = 0;
    for (let i = 0; i < 20_000 && !session.between; i++) {
      session.step(autoplayInput(session), STEP);
      const now = session.record();
      if (now === null) break;
      if (now.darts !== last?.darts) visits++;
      expect(now.darts).toBeGreaterThanOrEqual(last?.darts ?? 0);
      last = now;
    }
    expect(visits).toBeGreaterThan(3);
    // Between legs there is none: the run has it.
    expect(session.record()).toBeNull();
    const [done] = session.run.results;
    expect(done).toMatchObject({ won: true, checkout: 21, tally: { opponent: "regular" } });
    expect(done?.darts).toBe(last?.darts);
    expect(done?.tally?.gold).toBe(session.run.gold);
  });

  it("can start with a stand-in for its number, which it saves, and get its own later", () => {
    const session = startRunSession("meta", OPTIONS, { number: 2, provisional: true });
    expect(session.save().run).toMatchObject({ number: 2, provisional: true });
    const read = decodeRunSave(encodeRunSave(session.save()), LADDER);
    expect(read.run).toMatchObject({ number: 2, provisional: true });
    session.renumber(9);
    expect(session.run).toMatchObject({ number: 9, provisional: false });
    expect(session.save().run).toMatchObject({ number: 9, provisional: false });
  });
});

describe("hazards in a run", () => {
  it("are active in every leg: the venue's draw, capped by the venue, building up as the leg goes", () => {
    const session = startRunSession("hazards", OPTIONS);
    const [id] = session.run.hazards;
    if (id === undefined) throw new Error("the first leg has no hazard");
    expect(session.config.hazards).toEqual([{ id, name: GAME_CONTENT.get(id).name, cap: 2 }]);
    expect(session.config.effects?.effects.map((e) => e.id)).toEqual(
      [id, session.quirk?.id ?? []].flat(),
    );
    // The player lets every visit run out, so the leg goes on long enough to build up.
    const idle = { aim: null, breathe: false, throw: false };
    const level = () => summarizePlay(session.state, session.config).hazards[0]?.level ?? -1;
    const played: number[] = [];
    for (let i = 0; i < 40_000 && session.state.match.winner === null; i++) {
      played.push(level());
      session.step(idle, STEP);
    }
    // From absent to the Back Room's cap of 2, never going back while the leg is played. The
    // finished leg's result shows the levels it ended on, though the states have started again.
    expect(played[0]).toBe(0);
    expect(Math.max(...played)).toBe(2);
    expect(played.every((l, i) => i === 0 || l >= (played[i - 1] ?? 0))).toBe(true);
    session.step(idle, STEP);
    for (let i = 0; i < 200 && session.state.phase !== "leg-over"; i++) session.step(idle, STEP);
    expect(session.state.phase).toBe("leg-over");
    expect(level()).toBe(2);
    expect(session.state.effects[id]).toMatchObject({ level: 0 });
  });

  it("start afresh in every leg: the run keeps none of their states", () => {
    const session = startRunSession("hazards", OPTIONS);
    autoplay(session, 6000, STEP);
    expect(session.run.leg).toBeGreaterThan(0);
    for (const id of drawHazards(LADDER, "hazards", 0)) {
      expect(Object.hasOwn(session.run.effects, id)).toBe(false);
    }
    // The leg in play started its hazards from nothing.
    const leg = startRunSession("hazards", OPTIONS);
    autoplay(leg, 1, STEP);
    for (const id of session.run.hazards) {
      expect(session.state.effects[id]).toMatchObject({ level: expect.any(Number) });
    }
  });

  it("reach the Harbour Bar's cap of 3 and its two hazards a leg, with the board turning there", () => {
    let run = startRun("harbour", LADDER);
    for (let leg = 0; leg < 3; leg++) run = finishLeg(run, wonLeg(leg % 2), {}, LADDER);
    expect(run.leg).toBe(3);
    expect(run.hazards).toEqual(drawHazards(LADDER, "harbour", 3));
    expect(run.hazards).toHaveLength(2);
    const { pipeline, hazards } = legEffects(run, LADDER, createPipeline([]), GAME_CONTENT);
    expect(hazards.map((h) => h.cap)).toEqual([3, 3]);
    expect(pipeline.effects.map((e) => e.id).sort()).toEqual([...run.hazards].sort());
    // Built all the way, each is at the venue's cap and no further.
    const built = Object.fromEntries(run.hazards.map((id) => [id, { visits: 99, level: 3 }]));
    const states = pipeline.initialStates(built);
    for (const effect of pipeline.effects) {
      const next = effect.onVisitEnd?.({ player: 0 } as never, {
        state: states[effect.id] ?? null,
        rng: createRng("cap"),
        owner: 0,
      });
      expect(next).toMatchObject({ level: 3 });
    }
  });

  it("are left out of a ladder that has none", () => {
    const bare: Ladder = {
      ...LADDER,
      id: "bare",
      venues: LADDER.venues.map(({ hazards: _, ...venue }) => venue),
      legs: LADDER.legs.map(({ hazards: _, ...leg }) => leg),
    };
    const session = startRunSession("bare", { ladder: bare });
    expect(session.run.hazards).toEqual([]);
    expect(session.config.hazards).toEqual([]);
  });
});

/** The first seed `<prefix>-<n>` whose fourth leg's `risk` card carries `twist`. */
function seedWith(twist: string, risk: Risk = "riskier", prefix = twist): string {
  for (let n = 0; n < 200; n++) {
    const seed = `${prefix}-${n}`;
    if (drawChoice(LADDER, seed, 3)?.[risk].twist.id === twist) return seed;
  }
  throw new Error(`no seed offers ${twist} on the ${risk} card`);
}

/** A run of `seed` that has won its first `legs` legs, taking the safer card where offered. */
function runAt(seed: string, legs: number): RunState {
  let run = startRun(seed, LADDER);
  for (let leg = 0; leg < legs; leg++) {
    if (awaitsChoice(run)) run = chooseOpponent(run, "safer");
    run = finishLeg(run, wonLeg(leg % 2), {}, LADDER);
  }
  return run;
}

/** Steps `session` with the test player until the leg at the oche is over. */
function finishSessionLeg(session: RunSession): void {
  for (let i = 0; i < 60_000 && session.state.phase !== "leg-over"; i++) {
    session.step(autoplayInput(session), STEP);
  }
  expect(session.state.phase).toBe("leg-over");
}

describe("the opponent choice", () => {
  it("offers two cards from the second venue on: a stronger rival and the leg's own opponent", () => {
    let run = startRun("cards", LADDER);
    const offered: boolean[] = [];
    const people = drawPeople(LADDER, "cards");
    for (let leg = 0; leg < 13; leg++) {
      offered.push(run.choice !== null);
      const choice = run.choice;
      // A leg has either cards or an opponent.
      expect(run.foe === null).toBe(choice !== null);
      if (choice !== null) {
        const { rival, strength } = LADDER.legs[leg] ?? {};
        if (rival === undefined || strength === undefined) throw new Error("no rival");
        // Each card has an opponent with stats, a rule twist and a reward.
        const { own = "", rival: other = "" } = people[leg] ?? {};
        const as = (id: string, at: typeof strength) => leaning(at, characterOf(id).lean);
        expect(choice.riskier).toMatchObject({ ...as(other ?? "", rival), opponent: other });
        expect(choice.safer).toMatchObject({ ...as(own, strength), opponent: own });
        expect(choice.riskier.average).toBeGreaterThan(choice.safer.average);
        const { riskier, safer } = LADDER.cards ?? {};
        expect(riskier?.twists).toContain(choice.riskier.twist.id);
        expect(safer?.twists).toContain(choice.safer.twist.id);
        expect(choice.riskier.gold).toBe(50 + (riskier?.extra?.[choice.riskier.twist.id] ?? 0));
        expect(choice.safer.gold).toBe(10);
        expect(choice.picked).toBeNull();
        run = chooseOpponent(run, leg % 2 === 0 ? "riskier" : "safer");
      }
      run = finishLeg(run, wonLeg(leg % 2), {}, LADDER);
    }
    // Not at the Back Room, and never on a venue's last leg, where its boss waits.
    expect(offered.flatMap((yes, leg) => (yes ? [leg] : []))).toEqual([3, 4, 6, 7, 9, 10, 11]);
  });

  it("draws the same cards for the same seed and leg, and every twist across seeds", () => {
    expect(drawChoice(LADDER, "same", 4)).toEqual(drawChoice(LADDER, "same", 4));
    const seen = new Set<string>();
    const segments = new Set<number>();
    for (let n = 0; n < 60; n++) {
      for (const leg of [3, 4, 6, 7, 9, 10, 11]) {
        const choice = drawChoice(LADDER, `spread-${n}`, leg);
        // Some twists can be on either card, but never on both of a leg's.
        expect(choice?.riskier.twist.id).not.toBe(choice?.safer.twist.id);
        for (const card of [choice?.riskier, choice?.safer]) {
          if (card === undefined) throw new Error(`leg ${leg} has no cards`);
          seen.add(card.twist.id);
          const { segment } = card.twist.numbers;
          if (card.twist.id === "hot-potato") {
            expect(segment).toBeGreaterThanOrEqual(16);
            expect(segment).toBeLessThanOrEqual(20);
          } else if (card.twist.id === "bounty-segment") {
            expect(segment).toBeGreaterThanOrEqual(1);
            expect(segment).toBeLessThanOrEqual(20);
            segments.add(segment ?? 0);
          } else {
            expect(card.twist.numbers).toEqual({});
          }
        }
      }
    }
    const twists = GAME_CONTENT.ofKind("twist").map((d) => d.id);
    expect(twists).toHaveLength(17);
    expect([...seen].sort()).toEqual(twists.sort());
    // The bounty falls on a new number from leg to leg.
    expect(segments.size).toBeGreaterThan(10);
  });

  it("takes nothing from the leg's stream: a leg plays the same whatever its cards", () => {
    // Two seeds' fourth legs against the same card and twist play the same darts as each other
    // would only by chance, but each plays the same darts as itself, picked from a save or not.
    const seed = seedWith("happy-hour", "safer");
    const at = runAt(seed, 3);
    const pickAndPlay = (): string[] => {
      const session = resumeRunSession({ run: at, leg: null }, OPTIONS);
      session.choose("safer");
      session.nextLeg();
      const darts: string[] = [];
      for (let i = 0; i < 3000; i++) {
        for (const e of session.step(autoplayInput(session), STEP).events) {
          if (e.type === "landed") darts.push(`${e.dart.landing.x},${e.dart.landing.y}`);
        }
      }
      return darts;
    };
    const a = pickAndPlay();
    expect(a.length).toBeGreaterThan(6);
    expect(pickAndPlay()).toEqual(a);
    // The cards come from their own stream: the leg's hazards, from theirs, are unchanged.
    expect(at.hazards).toEqual(drawHazards(LADDER, seed, 3));
  });

  it("waits for the pick before the leg starts, then plays the picked card's opponent and twist", () => {
    const seed = seedWith("short-leg");
    const session = resumeRunSession({ run: runAt(seed, 3), leg: null }, OPTIONS);
    expect(session.between).toBe(true);
    expect(awaitsChoice(session.run)).toBe(true);
    // Nothing moves before the pick, and the leg can't start.
    const before = session.state;
    expect(session.step(autoplayInput(session), STEP).events).toEqual([]);
    expect(session.state).toBe(before);
    expect(() => session.nextLeg()).toThrow(/isn't picked/);
    expect(session.save()).toEqual({ run: session.run, leg: null });

    session.choose("riskier");
    expect(() => session.choose("safer")).toThrow(/already picked/);
    // A pick before the leg starts is saved, and comes back.
    const picked = resumeRunSession(session.save(), OPTIONS);
    expect(picked.run.choice?.picked).toBe("riskier");
    session.nextLeg(500);
    expect(session.between).toBe(false);
    expect(() => session.choose("safer")).toThrow(/already/);
    const { opponent, quirk } = session.run.choice?.riskier ?? {};
    const { lean } = characterOf(opponent ?? "");
    const rival = opponentAt(opponent ?? "", leaning(strengthOf(3, "rival"), lean));
    expect(session.config.seats[1]).toEqual({ kind: "ai", ...rival });
    expect(session.config.match.startScore).toBe(301);
    expect(session.state.match.legs[0]?.scores).toEqual([301, 301]);
    expect(session.state.guardMs).toBe(500);
    expect(session.twist).toEqual({
      id: "short-leg",
      name: "Short Leg",
      description: GAME_CONTENT.get("short-leg").description,
      detail: "301 to start",
    });
    expect(session.config.effects?.effects.map((e) => e.id).sort()).toEqual(
      [...session.run.hazards, "short-leg", ...(quirk == null ? [] : [quirk])].sort(),
    );
  });

  it("has a habit's double shut in the player's visits alone, and never once the leg is over", () => {
    const { run } = startRunSession("stripes", OPTIONS);
    const foe = {
      opponent: "vice-chair",
      average: 50,
      checkoutRate: 0.2,
      quirk: "shuts-double",
      gold: 0,
    };
    const session = resumeRunSession(
      { run: { ...run, foe, choice: null, deal: null }, leg: null },
      OPTIONS,
    );
    const seen = new Map<number, Set<string>>();
    for (let i = 0; i < 60_000 && session.state.phase !== "leg-over"; i++) {
      const { turn } = session.state;
      seen.set(turn, (seen.get(turn) ?? new Set()).add(session.shutDoubles.join()));
      session.step(autoplayInput(session), STEP);
    }
    expect(session.state.phase).toBe("leg-over");
    expect([...(seen.get(PLAYER) ?? [])]).toEqual(["20"]);
    expect([...(seen.get(1) ?? [])]).toEqual([""]);
    expect(session.shutDoubles).toEqual([]);
  });

  it("opens the shop first after a won leg, then the next leg's cards, then the leg", () => {
    // A seed whose fourth leg has a short leg on the riskier card, which the test player wins.
    const seed = "order-13";
    expect(drawChoice(LADDER, seed, 3)?.riskier.twist.id).toBe("short-leg");
    const session = resumeRunSession({ run: runAt(seed, 2), leg: null }, OPTIONS);
    finishSessionLeg(session);
    // The third leg was won (the test player beats the Back Room), and the run is in the shop
    // with the fourth leg's cards drawn and waiting.
    expect(session.run).toMatchObject({ leg: 3, status: "playing", choice: { picked: null } });
    expect(session.run.shop).not.toBeNull();
    expect(session.between).toBe(true);
    // No card is picked in the shop, and the leg can't start before the pick.
    expect(() => session.choose("riskier")).toThrow(/after the shop/);
    expect(() => session.nextLeg()).toThrow(/isn't picked/);
    expect(session.run.shop).not.toBeNull();
    // Leaving the shop leaves the cards, saved with no leg in play, and resumed there.
    session.leaveShop();
    expect(() => session.leaveShop()).toThrow(/isn't open/);
    expect(session.run).toMatchObject({ shop: null, choice: { picked: null } });
    expect(session.save()).toEqual({ run: session.run, leg: null });
    const resumed = resumeRunSession(session.save(), OPTIONS);
    expect(resumed.between).toBe(true);
    expect(resumed.step(autoplayInput(resumed), STEP).events).toEqual([]);
    for (const s of [session, resumed]) {
      s.choose("riskier");
      s.nextLeg();
      expect(s.between).toBe(false);
      expect(s.config.match.startScore).toBe(301);
      // The leg starts from the run's gold: the shop spends between legs, never during one.
      expect(s.state.economy.gold).toBe(s.run.gold);
    }
    expect(resumed.save()).toEqual(session.save());

    // Winning the picked card's leg pays its gold before the next shop, which can spend it.
    finishSessionLeg(session);
    expect(session.run.results[3]?.won).toBe(true);
    const darts = session.state.economy.gold;
    expect(session.run.gold).toBe(darts + 65);
    expect(session.run.shop).not.toBeNull();
    expect(shopView(session.run, GAME_CONTENT, SHOP)?.gold).toBe(darts + 65);
    // Spend all the shop takes: rerolls, then the cheapest thing on offer while it sells.
    while (session.shop({ type: "reroll" }).ok);
    for (let bought = true; bought; ) {
      const view = shopView(session.run, GAME_CONTENT, SHOP);
      const items: ShopItem[] = [
        ...(view?.offers ?? []).flatMap((o, offer) =>
          o !== null && o.blocked === null ? [{ offer }] : [],
        ),
        ...(view?.staples ?? []).flatMap((o) => (o.blocked === null ? [{ staple: o.id }] : [])),
      ];
      bought = items.some((item) => session.shop({ type: "buy", item }).ok);
    }
    // More went than the darts alone brought in: the purse paid for some of it.
    expect(session.run.gold).toBeLessThan(40);
  });

  it("plays a leg of 701 and one of 301 to the end: checkout routes, the AI and the result", () => {
    for (const [twist, risk, start] of [
      ["long-night", "safer", 701],
      ["short-leg", "riskier", 301],
    ] as const) {
      const run = runAt(seedWith(twist, risk), 3);
      const session = resumeRunSession({ run, leg: null }, OPTIONS);
      session.choose(risk);
      session.nextLeg();
      expect(summarizePlay(session.state, session.config).scores).toEqual([start, start]);
      const routes = { player: 0, ai: 0 };
      for (let i = 0; i < 60_000 && session.state.phase !== "leg-over"; i++) {
        const play = summarizePlay(session.state, session.config);
        const left = play.scores[play.player ?? 0] ?? 0;
        // A route only from a finish the darts left can reach, for the player and the AI alike.
        if (play.checkout !== null) {
          routes[play.player === PLAYER ? "player" : "ai"]++;
          expect(left).toBeLessThanOrEqual(170);
        }
        session.step(autoplayInput(session), STEP);
      }
      expect(session.state.phase).toBe("leg-over");
      expect(routes.player + routes.ai).toBeGreaterThan(0);
      // The winner, the player or the AI, took the whole start score off with a double.
      const { winner } = session.state.match;
      expect(legStats(session.state.match)[winner ?? -1]?.scored).toBe(start);
      expect(session.run.results[3]?.won).toBe(winner === PLAYER);
      if (winner === PLAYER) expect(session.run.results[3]?.scored).toBe(start);
    }
  });

  it("pays the picked card's gold on a win, and nothing on a loss", () => {
    const at = runAt(seedWith("stay-on"), 3);
    const riskier = chooseOpponent(at, "riskier");
    const wallet = { gold: 120, score: 900, basePay: 80 };
    expect(finishLeg(riskier, wonLeg(1), {}, LADDER, NO_EFFECTS, wallet)).toMatchObject({
      gold: 170,
      score: 900,
    });
    const safer = chooseOpponent(at, "safer");
    const paid = finishLeg(safer, wonLeg(1), {}, LADDER, NO_EFFECTS, wallet);
    expect(paid.gold).toBe(130);
    // The card's gold is part of what the leg paid, and of its base pay.
    expect(paid.results.at(-1)?.tally).toMatchObject({
      gold: 130 - safer.gold,
      basePay: 90,
    });
    expect(finishLeg(riskier, lostLeg(), {}, LADDER, NO_EFFECTS, wallet)).toMatchObject({
      status: "lost",
      gold: 120,
    });
    // A twist that costs the player more pays more: a head start, 15 gold on top of the 50.
    const behind = chooseOpponent(runAt(seedWith("head-start"), 3), "riskier");
    expect(finishLeg(behind, wonLeg(1), {}, LADDER, NO_EFFECTS, wallet).gold).toBe(185);
    // A leg can't be recorded before its opponent is picked.
    expect(() => finishLeg(at, wonLeg(1), {}, LADDER)).toThrow(/never picked/);
  });

  it("keeps a twist's state in its leg only", () => {
    const seed = seedWith("happy-hour", "safer");
    const session = resumeRunSession({ run: runAt(seed, 3), leg: null }, OPTIONS);
    session.choose("safer");
    session.nextLeg();
    expect(session.state.effects["happy-hour"]).toEqual({ visits: 0 });
    finishSessionLeg(session);
    expect(Object.hasOwn(session.run.effects, "happy-hour")).toBe(false);
  });
});

describe("saving and resuming a run mid-leg", () => {
  it("resumes from a save in a fresh module state exactly where it left off, dart for dart", {
    timeout: 60_000,
  }, async () => {
    // The run played straight through, over its first two legs and into the third.
    const straight = startRunSession("resume", OPTIONS);
    const total = 4500;
    const full = play(straight, total);
    expect(dartsOf(full).length).toBeGreaterThan(30);
    expect(straight.run.leg).toBe(2);

    // Cut it at a few telling moments: mid-visit after the player's first dart, a dart in the
    // air, and the opponent lining up.
    const phases = full.map((line) => JSON.parse(line) as { phase: string; events: PlayEvent[] });
    const cuts = [
      phases.findIndex((p) =>
        p.events.some(
          (e) =>
            e.type === "landed" && e.match.some((m) => m.type === "dartThrown" && m.index === 0),
        ),
      ),
      phases.findIndex((p, i) => i > 400 && p.phase === "flight"),
      phases.findIndex((p, i) => i > 2100 && p.phase === "aiming" && p.events.length === 0),
    ];
    expect(cuts.every((c) => c > 0)).toBe(true);

    for (const cut of cuts) {
      const before = startRunSession("resume", OPTIONS);
      const head = play(before, cut + 1);
      const text = encodeRunSave(before.save());

      // A fresh copy of every module, so nothing cached in memory carries over.
      vi.resetModules();
      const fresh = {
        session: await import("./session"),
        save: await import("./save"),
        ladder: await import("../content/ladder"),
        autoplay: await import("./autoplay"),
      };
      const ladder = fresh.ladder.PLACEHOLDER_LADDER;
      const resumed = fresh.session.resumeRunSession(fresh.save.decodeRunSave(text, ladder), {
        ladder,
      });
      expect(resumed.state).toEqual(before.state);
      expect(resumed.run).toEqual(before.run);

      const tail: Trace = [];
      fresh.autoplay.autoplay(resumed, total - cut - 1, STEP, (step) =>
        tail.push(traceStep(resumed, step.events)),
      );
      expect([...head, ...tail]).toEqual(full);
      expect(resumed.state).toEqual(straight.state);
      expect(resumed.save()).toEqual(straight.save());
    }
  });

  it("carries the effects' states from leg to leg and through a save, rule bends and all", () => {
    const make = (factory: EffectFactory, numbers: Record<string, number>) =>
      factory.create({
        id: factory.type,
        priority: factory.priority,
        scope: factory.scope,
        numbers,
      });
    const pipeline = createPipeline([
      make(tally, {}),
      make(jitter, { mm: 3 }),
      make(spareDart, { perLeg: 2 }),
      make(trebleWidth, { factor: 1.3 }),
    ]);
    const options = { ladder: LADDER, pipeline };
    const straight = startRunSession("effects", options);
    expect(straight.run.effects.tally).toMatchObject({ runs: 1, legs: 0 });
    expect(straight.state.board.ringScale.treble).toBeCloseTo(1.3, 12);
    const full = play(straight, 3000);
    expect(straight.run.leg).toBe(1);
    expect(straight.run.effects.tally).toMatchObject({ runs: 1, legs: 1 });
    // The spare dart bent the rules, so the saved actions carry the bends.
    const bent = full.some((line) => line.includes('"dartsAdded"'));
    expect(bent).toBe(true);

    for (const cut of [700, 2400]) {
      const before = startRunSession("effects", options);
      const head = play(before, cut);
      const resumed = resumeRunSession(
        decodeRunSave(encodeRunSave(before.save()), LADDER),
        options,
      );
      expect(resumed.state).toEqual(before.state);
      const tail = play(resumed, 3000 - cut);
      expect([...head, ...tail]).toEqual(full);
      expect(resumed.run).toEqual(straight.run);
    }
  });

  it("goes straight on to the next leg when saved between legs", () => {
    const session = startRunSession("between", OPTIONS);
    const won = wonLeg();
    const between = resumeRunSession(
      { run: finishLeg(session.run, won, {}, LADDER), leg: null },
      OPTIONS,
    );
    expect(between.run.leg).toBe(1);
    expect(between.state).toMatchObject({ phase: "aiming", turn: 1 });
    expect(between.config.seats[1]).toMatchObject({
      id: drawPeople(LADDER, "between")[1]?.own,
      profile: strengthOf(1),
    });
  });

  it("shows a run that was over when saved, without playing on", () => {
    const run = finishLeg(startRun("over", LADDER), lostLeg(), {}, LADDER);
    const session = resumeRunSession({ run, leg: null }, OPTIONS);
    const before = session.state;
    const step = session.step({ aim: null, breathe: false, throw: true }, STEP);
    expect(step.events).toEqual([]);
    expect(session.state).toBe(before);
    expect(() => session.nextLeg()).toThrow();
    expect(session.save()).toEqual({ run, leg: null });
  });

  it("refuses a save whose leg doesn't fit the run", () => {
    const session = startRunSession("misfit", OPTIONS);
    play(session, 200);
    const save = session.save();
    if (save.leg === null) throw new Error("expected a leg in play");
    const over = finishLeg(session.run, lostLeg(), {}, LADDER);
    expect(() => resumeRunSession({ run: over, leg: save.leg }, OPTIONS)).toThrow();
    expect(() =>
      resumeRunSession({ run: { ...save.run, ladder: "elsewhere" }, leg: save.leg }, OPTIONS),
    ).toThrow(/ladder/);
  });

  it("round-trips through the save file", () => {
    const session = startRunSession("file", OPTIONS);
    play(session, 1500);
    const save = session.save();
    expect(decodeRunSave(encodeRunSave(save), LADDER)).toEqual(save);
  });
});

describe("the shop between legs", () => {
  /** Plays the run's leg in play until the shop opens after it, and checks that it did. */
  function toShop(session: RunSession): RunSession {
    for (let i = 0; i < 20_000 && session.run.shop === null; i++) {
      session.step(autoplayInput(session), STEP);
    }
    expect(session.run.shop).not.toBeNull();
    return session;
  }

  /** The leg's darts as `[ring, segment, x, y]` until the leg ends or `steps` are up. */
  function legDarts(session: RunSession, steps: number): string[] {
    const darts: string[] = [];
    for (let i = 0; i < steps && session.state.phase !== "leg-over"; i++) {
      for (const e of session.step(autoplayInput(session), STEP).events) {
        if (e.type === "landed") {
          const { hit, landing } = e.dart;
          darts.push(`${hit.ring}:${hit.segment}:${landing.x}:${landing.y}`);
        }
      }
    }
    return darts;
  }

  it("opens after a won leg, holds play still, and closes when the next leg starts", () => {
    const session = toShop(startRunSession("shop-flow", OPTIONS));
    expect(session.run).toMatchObject({ leg: 1, status: "playing", results: [{ won: true }] });
    expect(session.run.shop).toEqual({ offers: expect.any(Array), rerolls: 0 });
    expect(session.run.shop?.offers).toHaveLength(3);
    // The finished leg stays at the oche, and nothing plays until the player moves on.
    expect(session.leg).toBe(0);
    expect(session.state.phase).toBe("leg-over");
    expect(session.step({ aim: null, breathe: false, throw: true }, STEP).events).toEqual([]);
    expect(session.save()).toEqual({ run: session.run, leg: null });
    session.nextLeg();
    expect(session.run.shop).toBeNull();
    expect(session.leg).toBe(1);
    expect(session.state.phase).toBe("aiming");
    expect(() => session.shop({ type: "reroll" })).not.toThrow();
    expect(session.shop({ type: "reroll" })).toEqual({ ok: false, reason: "closed" });
    expect(() => session.nextLeg()).toThrow(/no next leg/);
  });

  it("doesn't open after a lost leg or the last leg", () => {
    /** Plays the leg in play to the run's end with `input`, counting the shops that open. */
    const playOut = (session: RunSession, throwAfterMs?: number): number => {
      let shops = 0;
      for (let i = 0; i < 40_000 && session.run.status === "playing"; i++) {
        if (session.run.shop !== null) {
          shops++;
          session.nextLeg();
        }
        session.step(autoplayInput(session, throwAfterMs), STEP);
      }
      return shops;
    };
    // A player who never throws lets every visit time out, and loses the first leg.
    const lost = startRunSession("shop-lost", OPTIONS);
    expect(playOut(lost, Number.POSITIVE_INFINITY)).toBe(0);
    expect(lost.run).toMatchObject({ status: "lost", leg: 0, shop: null });
    // A run resumed between legs before the last, which the player wins.
    const start = startRunSession("shop-last", OPTIONS).run;
    const won = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null };
    const last = LADDER.legs.length - 1;
    const run = {
      ...start,
      leg: last,
      results: Array.from({ length: last }, (_, i) => ({ ...won, leg: i })),
      hazards: [],
    };
    const end = resumeRunSession({ run, leg: null }, OPTIONS);
    expect(playOut(end)).toBe(0);
    expect(end.run).toMatchObject({ status: "won", leg: last, shop: null });
  });

  it("plays the upgrades bought in the shop from the next leg on", () => {
    const session = toShop(startRunSession("shop-upgrades", OPTIONS));
    // The effects of the leg at the oche besides its hazards and the opponent's quirk: the run's own and its upgrades.
    const own = (): string[] => {
      const hazards = session.config.hazards?.map((h) => h.id) ?? [];
      const ids = session.config.effects?.effects.map((e) => e.id) ?? [];
      return ids.filter((id) => !hazards.includes(id) && id !== session.quirk?.id);
    };
    expect(own()).toEqual([]);
    const gold = session.run.gold;
    expect(session.shop({ type: "buy", item: { staple: "fresh-flights" } })).toMatchObject({
      ok: true,
    });
    expect(session.shop({ type: "buy", item: { staple: "fresh-flights" } }).ok).toBe(true);
    expect(session.run.gold).toBe(gold - 30);
    // The leg at the oche is finished: what is bought acts from the next one.
    expect(own()).toEqual([]);
    session.nextLeg();
    expect(own()).toEqual(["fresh-flights", "fresh-flights#2"]);
    // Alongside the next leg's hazards, as drawn for it.
    expect(session.config.hazards?.map((h) => h.id)).toEqual(session.run.hazards);
    expect(session.run.hazards.length).toBeGreaterThan(0);
    expect(throwParamsOf(session.state, session.config).sway.amplitudeMm).toBeCloseTo(
      DEFAULT_THROW_PARAMS.sway.amplitudeMm * 0.92 * 0.92,
      9,
    );
    // The leg starts with the gold the shop left.
    expect(session.state.economy.gold).toBe(gold - 30);
  });

  it("plays each upgrade at its level, with the set bonuses, and resumes such a leg as it was", () => {
    const session = toShop(startRunSession("shop-levels", OPTIONS));
    const run: RunState = {
      ...session.run,
      gold: 500,
      upgrades: ["fat-wire", "chalked-fingers"],
      levels: { "fat-wire": 2 },
      shop: { offers: ["fat-wire", "old-faithful", "hot-hand"], rerolls: 0 },
    };
    const inShop = resumeRunSession({ run, leg: null }, OPTIONS);
    // Fat Wire to level 3 for 20 × 2, and Old Faithful for 55 as the second of the Treble Club.
    expect(inShop.shop({ type: "buy", item: { offer: 0 } }).ok).toBe(true);
    expect(inShop.shop({ type: "buy", item: { offer: 1 } }).ok).toBe(true);
    expect(inShop.run).toMatchObject({ gold: 500 - 40 - 55, levels: { "fat-wire": 3 } });
    inShop.nextLeg();
    // The player's treble: level 3, Old Faithful and the set. The opponent's: as it comes.
    const width = inShop.state.boards.map((b) => b.board.ringScale.treble);
    expect(width[0]).toBeCloseTo(1.5 * 1.12 * 1.1, 9);
    expect(width[1]).toBe(1);
    const ids = inShop.config.effects?.effects.map((e) => e.id) ?? [];
    expect(ids).toContain("treble-set-2");
    expect(Object.keys(inShop.state.effects)).not.toContain("treble-set-2");
    play(inShop, 400);
    const saved = inShop.save();
    expect(saved.leg).not.toBeNull();
    const resumed = resumeRunSession(decodeRunSave(encodeRunSave(saved), LADDER), OPTIONS);
    expect(resumed.state).toEqual(inShop.state);
    expect(play(resumed, 2000)).toEqual(play(inShop, 2000));
  });

  it("never lets a leg's gold fall below what the run brought into it", () => {
    const session = toShop(startRunSession("shop-gold", OPTIONS));
    session.shop({ type: "buy", item: { staple: "bar-towel" } });
    session.shop({ type: "reroll" });
    const spent = session.run.gold;
    session.nextLeg();
    let low = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 6000 && session.state.phase !== "leg-over"; i++) {
      session.step(autoplayInput(session), STEP);
      low = Math.min(low, session.state.economy.gold);
      const save = session.save();
      if (save.leg !== null)
        expect(save.leg.play.economy.gold).toBeGreaterThanOrEqual(save.run.gold);
    }
    expect(low).toBeGreaterThanOrEqual(spent);
  });

  it("plays the next leg's darts the same however often the player rerolled", () => {
    // Rolling the counter takes nothing from the legs' streams.
    const plain = toShop(startRunSession("shop-streams", OPTIONS));
    const rolled = toShop(startRunSession("shop-streams", OPTIONS));
    const counters: unknown[] = [rolled.run.shop?.offers];
    for (let i = 0; i < 3; i++) {
      expect(rolled.shop({ type: "reroll" }).ok).toBe(true);
      counters.push(rolled.run.shop?.offers);
    }
    expect(rolled.run.gold).toBe(plain.run.gold - (5 + 10 + 15));
    plain.nextLeg();
    rolled.nextLeg();
    const a = legDarts(plain, 3000);
    expect(a.length).toBeGreaterThan(10);
    expect(legDarts(rolled, 3000)).toEqual(a);
  });

  it("reloads in the shop with the same counter, rerolls and upgrades, and plays on the same", () => {
    const straight = toShop(startRunSession("shop-save", OPTIONS));
    straight.shop({ type: "reroll" });
    straight.shop({ type: "buy", item: { offer: 0 } });
    const saved = straight.save();
    expect(saved.leg).toBeNull();
    const resumed = resumeRunSession(decodeRunSave(encodeRunSave(saved), LADDER), OPTIONS);
    expect(resumed.run).toEqual(straight.run);
    expect(resumed.run.shop?.rerolls).toBe(1);
    expect(resumed.run.shop?.offers[0]).toBeNull();
    // The next reroll costs what it would have without the reload.
    const a = straight.shop({ type: "reroll" });
    const b = resumed.shop({ type: "reroll" });
    expect(b).toEqual(a);
    straight.nextLeg();
    resumed.nextLeg();
    expect(resumed.state).toEqual(straight.state);
    expect(play(resumed, 2000)).toEqual(play(straight, 2000));
    expect(resumed.save()).toEqual(straight.save());
  });

  it("refuses a save with a leg in play while the shop is open", () => {
    const session = startRunSession("shop-misfit", OPTIONS);
    play(session, 200);
    const save = session.save();
    if (save.leg === null) throw new Error("expected a leg in play");
    const shop = { offers: [], rerolls: 0 };
    expect(() =>
      resumeRunSession({ run: { ...save.run, leg: 1, shop }, leg: save.leg }, OPTIONS),
    ).toThrow(/shop/);
  });
});

/**
 * A finished leg: the player (or `starter`) checks out with a nine-darter (180, 180, 141 on
 * T20 T19 D12) while the opponent scores nothing.
 */
function wonLeg(starter = 0): MatchState {
  const t20 = { ring: "treble", segment: 20, score: 60 } as const;
  const t19 = { ring: "treble", segment: 19, score: 57 } as const;
  const d12 = { ring: "double", segment: 12, score: 24 } as const;
  const miss = { ring: "miss", segment: null, score: 0 } as const;
  const misses = [miss, miss, miss];
  const player = [t20, t20, t20, ...misses, t20, t20, t20, ...misses, t20, t19, d12];
  const darts = starter === 0 ? player : [...misses, ...player];
  const match = replay({ firstStarter: starter }, darts).state;
  expect(currentLeg(match).winner).toBe(PLAYER);
  return match;
}

/** A finished leg the opponent wins with a nine-darter while the player misses everything. */
function lostLeg(): MatchState {
  const t20 = { ring: "treble", segment: 20, score: 60 } as const;
  const t19 = { ring: "treble", segment: 19, score: 57 } as const;
  const d12 = { ring: "double", segment: 12, score: 24 } as const;
  const miss = { ring: "miss", segment: null, score: 0 } as const;
  const misses = [miss, miss, miss];
  const match = replay({ firstStarter: 1 }, [
    t20,
    t20,
    t20,
    ...misses,
    t20,
    t20,
    t20,
    ...misses,
    t20,
    t19,
    d12,
  ]).state;
  expect(match.winner).toBe(1);
  return match;
}
