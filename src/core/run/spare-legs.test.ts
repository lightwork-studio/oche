import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { TIERS } from "../content/tiers";
import { autoplay, autoplayInput } from "./autoplay";
import { drawChoice, drawFoe } from "./choice";
import { loseLeg } from "./losing";
import { awaitsChoice, finishLeg, ladderOf, legSeed, type NewRun, runStats, startRun } from "./run";
import { checksumOf, decodeRunSave, encodeRunSave, SAVE_FORMAT, SAVE_VERSION } from "./save";
import { type RunSave, type RunSession, resumeRunSession, startRunSession } from "./session";
import {
  attemptAt,
  finalScore,
  NO_HINTS_SCORE,
  PLAIN_TERMS,
  readTerms,
  scoreFactor,
  sparesLeft,
  termsOf,
} from "./terms";

const STEP = 1000 / 60;
const LADDER = PLACEHOLDER_LADDER;
const OPTIONS = { ladder: LADDER };

const start = (seed: string, tier = "tuesday", more: NewRun = {}): RunSession =>
  startRunSession(seed, OPTIONS, { tier, ...more });

/** Goes on to the leg the run is on, against the riskier card where there are two. */
function goOn(session: RunSession): void {
  if (session.run.shop !== null) session.leaveShop();
  if (awaitsChoice(session.run)) session.choose("riskier");
  session.nextLeg();
}

/** Plays with the test player until `leg` (from 0) starts. Throws if it loses the run on the way. */
function playTo(session: RunSession, leg: number): void {
  for (let i = 0; i < 100_000 && !(session.run.leg === leg && !session.between); i++) {
    if (session.run.status !== "playing") throw new Error("the test player lost the run");
    if (session.between) goOn(session);
    session.step(autoplayInput(session), STEP);
  }
}

/** The next `count` landings of both players. */
function landings(session: RunSession, count = 12): string[] {
  const darts: string[] = [];
  for (let i = 0; i < 20_000 && darts.length < count && !session.between; i++) {
    for (const event of session.step(autoplayInput(session), STEP).events) {
      if (event.type !== "landed") continue;
      const { x, y } = event.dart.landing;
      darts.push(`${event.dart.hit.ring} ${x.toFixed(3)},${y.toFixed(3)}`);
    }
  }
  return darts;
}

const again = (save: RunSave): RunSession =>
  resumeRunSession(decodeRunSave(encodeRunSave(save), LADDER), OPTIONS);

/** `save` as a file with `change` made to it, under a checksum that matches. */
function edited(save: RunSave, change: (run: ReturnType<typeof JSON.parse>) => void): string {
  const data = JSON.parse(JSON.stringify(save));
  change(data.run);
  return JSON.stringify({
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    checksum: checksumOf(SAVE_FORMAT, SAVE_VERSION, JSON.stringify(data)),
    data,
  });
}

describe("a run's terms", { timeout: 60_000 }, () => {
  it("are the tier's numbers and the hints', copied as the run starts", () => {
    for (const { id, spares, score } of TIERS) {
      expect(termsOf(id)).toMatchObject({ tier: id, hints: true, spares, hintsScore: 1 });
      expect(scoreFactor(termsOf(id))).toBe(score);
      expect(scoreFactor(termsOf(id, false))).toBe(score * NO_HINTS_SCORE);
    }
    expect(NO_HINTS_SCORE).toBeGreaterThan(1);
    expect(start("terms", "saturday", { hints: false }).run.terms).toEqual(
      termsOf("saturday", false),
    );
    expect(startRunSession("terms", OPTIONS).run.terms).toBe(PLAIN_TERMS);
    expect(() => start("terms", "sunday")).toThrow(/no tier sunday/);
  });

  it("multiply the run score once, where the run is told, and nothing at the oche", () => {
    const plain = startRunSession("score", OPTIONS);
    const rich = startRunSession("score", OPTIONS, { tier: "thursday", hints: false });
    for (const session of [plain, rich]) {
      while (!session.between) session.step(autoplayInput(session), STEP);
    }
    // The same darts are worth the same on both.
    expect(rich.run.score).toBe(plain.run.score);
    expect(rich.run.score).toBeGreaterThan(0);
    expect(runStats(plain.run, LADDER)).toMatchObject({ total: plain.run.score });
    const total = Math.round(rich.run.score * 1.5 * NO_HINTS_SCORE);
    expect(finalScore(rich.run)).toBe(total);
    expect(runStats(rich.run, LADDER)).toMatchObject({ score: rich.run.score, total });
  });

  it("are read back whole, within their limits", () => {
    const good = termsOf("tuesday");
    expect(readTerms(good, "terms")).toEqual(good);
    const cases: [object, RegExp][] = [
      [{ tier: "sunday" }, /terms\.tier: the game has no tier sunday/],
      [{ tier: "constructor" }, /no tier constructor/],
      [{ tier: 4 }, /tier must be text/],
      [{ hints: 1 }, /hints/],
      [{ spares: -1 }, /spares must be at least 0/],
      [{ spares: 1.5 }, /spares must be a whole/],
      [{ spares: 10 }, /spares must be at most 9/],
      [{ tierScore: 0 }, /tierScore must be at least/],
      [{ hintsScore: 11 }, /hintsScore must be at most/],
      [{ wage: "x" }, /wage/],
      [{ luck: 1 }, /luck isn't a known field/],
    ];
    for (const [change, message] of cases) {
      expect(() => readTerms({ ...good, ...change }, "terms"), String(message)).toThrow(message);
    }
    const { wage: _, ...less } = good;
    expect(() => readTerms(less, "terms")).toThrow(/wage is missing/);
  });
});

describe("a spare leg", { timeout: 60_000 }, () => {
  it("plays a lost leg again: the same leg, from what the run had, with new darts", () => {
    const session = start("fixture-v13-1", "tuesday");
    playTo(session, 3);
    // Something is earned in the leg before it is lost.
    const before = session.run;
    for (let i = 0; i < 60_000 && session.state.economy.gold === before.gold; i++) {
      session.step(autoplayInput(session), STEP);
    }
    expect(session.state.economy.gold).toBeGreaterThan(before.gold);
    loseLeg(session);
    const { run } = session;
    expect({ ...run, results: null }).toEqual({ ...before, results: null });
    expect(run).toMatchObject({ status: "playing", leg: 3, shop: null });
    expect(run.results.map((r) => [r.leg, r.won])).toEqual([
      [0, true],
      [1, true],
      [2, true],
      [3, false],
    ]);
    // The player keeps nothing of it, so it says it paid nothing.
    expect(run.results[3]?.tally).toMatchObject({ gold: 0, basePay: 0 });
    expect(run.results[3]?.darts).toBeGreaterThan(0);
    expect([attemptAt(run, 3), sparesLeft(run)]).toEqual([1, 1]);
    expect(runStats(run, LADDER)).toMatchObject({
      legsPlayed: 4,
      legsWon: 3,
      legsLost: 1,
      spares: 1,
    });

    // No shop and no pick: the leg starts again, against the same one, with the same rules.
    expect(session.between).toBe(true);
    expect(session.record()).toBeNull();
    const { foe, twist, config } = session;
    session.nextLeg();
    expect(session.leg).toBe(3);
    expect(session.foe).toEqual(foe);
    expect(session.twist?.id).toBe(twist?.id);
    expect(session.config.match).toEqual(config.match);
    expect(session.state.economy).toMatchObject({ gold: before.gold, score: before.score });
  });

  it("draws each attempt from a stream of its own, the same for the same seed", () => {
    expect(legSeed({ seed: "s" }, 3)).toBe("s/leg-3");
    expect([1, 2].map((n) => legSeed({ seed: "s" }, 3, n))).toEqual([
      "s/leg-3/again-1",
      "s/leg-3/again-2",
    ]);
    const attempts = (): string[][] => {
      const session = start("streams");
      const first = landings(session);
      loseLeg(session);
      session.nextLeg();
      const second = landings(session);
      loseLeg(session);
      session.nextLeg();
      return [first, second, landings(session)];
    };
    const [first, second, third] = attempts();
    expect(new Set([first, second, third].map((d) => d?.join())).size).toBe(3);
    expect(attempts()).toEqual([first, second, third]);
  });

  it("runs out: the run is lost with the first loss that has none, on every tier", () => {
    for (const { id, spares } of TIERS) {
      const session = start("out", id);
      for (let n = 0; n < spares; n++) {
        loseLeg(session);
        expect(session.run.status).toBe("playing");
        expect(() => session.leaveShop()).toThrow(/isn't open/);
        session.nextLeg();
      }
      loseLeg(session);
      expect(session.run).toMatchObject({ status: "lost", leg: 0 });
      expect(session.run.results).toHaveLength(spares + 1);
      expect(sparesLeft(session.run)).toBe(0);
      expect(runStats(session.run, LADDER)).toMatchObject({ legsPlayed: 1, legsWon: 0 });
      expect(() => session.nextLeg()).toThrow(/no next leg/);
      const save = session.save();
      expect(again(save).save()).toEqual(save);
    }
  });

  it("leaves a run that is won a win, and opens the shop after the leg is won", () => {
    const session = start("spare-win", "thursday");
    loseLeg(session);
    session.nextLeg();
    for (let i = 0; i < 60_000 && !session.between; i++) session.step(autoplayInput(session), STEP);
    // The rest of the climb is won on paper: what matters is that a loss is among the results.
    let { run } = session;
    expect(run).toMatchObject({ leg: 1, status: "playing" });
    expect(run.shop).not.toBeNull();
    const { match } = session.state;
    expect(match.winner).toBe(0);
    for (let n = 1; n < LADDER.legs.length; n++) {
      run = { ...run, shop: null };
      if (run.choice !== null) run = { ...run, choice: { ...run.choice, picked: "safer" } };
      run = finishLeg(run, match, {}, LADDER);
    }
    expect(run).toMatchObject({ status: "won", leg: 12 });
    expect(run.results).toHaveLength(14);
    expect(runStats(run, LADDER)).toMatchObject({ legsPlayed: 13, legsWon: 13, legsLost: 1 });
    expect(decodeRunSave(encodeRunSave({ run, leg: null }), LADDER).run).toEqual(run);
  });

  it("meets the same people in later legs as without it, and nobody twice", () => {
    const lost = start("fixture-v13-1", "tuesday");
    loseLeg(lost);
    lost.nextLeg();
    playTo(lost, 3);
    const ladder = ladderOf(lost.run, LADDER);
    const { choice, foe } = lost.run;
    expect(foe).toBeNull();
    expect({ ...choice, picked: null }).toEqual(drawChoice(ladder, "fixture-v13-1", 3));
    expect(drawFoe(ladder, "fixture-v13-1", 3)).toBeNull();
  });
});

describe("saving a run with a spare leg used", { timeout: 60_000 }, () => {
  it("goes on dart for dart from a save in every phase of the run", () => {
    const session = start("fixture-v13-1", "tuesday", {
      hints: false,
      style: "handful",
      number: 5,
    });
    const phases = new Map<string, RunSave>();
    const see = (phase: string): void => {
      phases.set(phase, session.save());
    };
    playTo(session, 3);
    loseLeg(session);
    see("the lost leg is over");
    session.nextLeg();
    see("the leg has started again");
    const until = (done: () => boolean): void => {
      for (let i = 0; i < 60_000 && !done(); i++) session.step(autoplayInput(session), STEP);
      expect(done()).toBe(true);
    };
    until(() => session.state.turn === 0 && session.state.darts.length === 1);
    see("mid-visit, the leg played again");
    until(() => session.state.phase === "flight");
    see("a dart in the air");
    until(() => session.state.turn === 1 && session.state.phase === "aiming");
    see("the opponent's visit");
    until(() => session.between);
    // Won or lost again: either way the run goes on, and it is saved in the shop or before a replay.
    const won = session.run.results.at(-1)?.won;
    see("the leg played again is over");
    if (won) {
      session.leaveShop();
      see("before the pick");
      session.choose("riskier");
      see("after the pick");
    }
    session.nextLeg();
    see("the leg after");
    expect(phases.size).toBeGreaterThanOrEqual(7);
    for (const [phase, save] of phases) {
      const text = encodeRunSave(save);
      const straight = resumeRunSession(save, OPTIONS);
      const loaded = again(save);
      // Between legs with nothing to decide, loading the run starts the leg.
      const waits = save.leg !== null || save.run.shop !== null || awaitsChoice(save.run);
      if (waits) expect(encodeRunSave(loaded.save()), phase).toBe(text);
      for (const s of [straight, loaded]) if (s.between) goOn(s);
      expect(encodeRunSave(loaded.save()), phase).toBe(encodeRunSave(straight.save()));
      const next = landings(straight);
      expect(next.length, phase).toBeGreaterThan(3);
      expect(landings(loaded), phase).toEqual(next);
    }
  });

  it("plays on like the session that was never saved", () => {
    const straight = start("fixture-v13-1", "thursday");
    playTo(straight, 2);
    loseLeg(straight);
    straight.nextLeg();
    for (let i = 0; i < 200; i++) straight.step(autoplayInput(straight), STEP);
    const loaded = again(straight.save());
    expect(landings(loaded, 30)).toEqual(landings(straight, 30));
  });

  it("refuses results no run could have, even under a matching checksum", () => {
    const session = start("fixture-v13-1", "tuesday");
    playTo(session, 3);
    loseLeg(session);
    const save = session.save();
    const read = (change: Parameters<typeof edited>[1]) =>
      decodeRunSave(edited(save, change), LADDER);
    expect(read(() => {})).toEqual(save);
    const cases: [string, Parameters<typeof edited>[1], RegExp][] = [
      ["no terms", (r) => delete r.terms, /terms is missing/],
      ["a tier there isn't", (r) => (r.terms.tier = "sunday"), /no tier sunday/],
      ["no leg on a result", (r) => delete r.results[0].leg, /results\[0\]\.leg is missing/],
      ["a leg skipped", (r) => r.results.splice(1, 1), /results\[1\]\.leg is 2, but leg 1/],
      ["legs out of order", (r) => r.results.reverse(), /leg 0 comes next/],
      ["a leg won twice", (r) => r.results.splice(1, 0, r.results[0]), /leg is 0, but leg 1/],
      ["fewer spare legs than lost", (r) => (r.terms.spares = 0), /no spare leg left/],
      ["over with a spare left", (r) => (r.status = "lost"), /wrong results/],
      ["won too early", (r) => (r.status = "won"), /wrong results/],
      [
        "more losses than spares",
        (r) => r.results.push(r.results[3], r.results[3]),
        /no spare leg left/,
      ],
      ["the loss of a later leg", (r) => (r.results[3].leg = 4), /leg is 4, but leg 3/],
      [
        "a shop",
        (r) => (r.shop = { offers: [], rerolls: 0 }),
        /no shop before a leg is played again/,
      ],
      ["nobody picked", (r) => (r.choice.picked = null), /already played, but without a pick/],
      ["a lost leg with a checkout", (r) => (r.results[3].checkout = 40), /checkout/],
    ];
    for (const [what, change, message] of cases) {
      expect(() => read(change), what).toThrow(message);
    }
  });

  it("holds the leg to what its own tier dealt it", () => {
    for (const { id } of TIERS) {
      const session = start("dealt", id);
      const { run } = decodeRunSave(encodeRunSave(session.save()), LADDER);
      expect(run.deal, id).toBe(session.run.deal);
      expect(run.deal).not.toBeNull();
      const stronger = edited(session.save(), (r) => (r.foe.average += 5));
      expect(() => decodeRunSave(stronger, LADDER), id).toThrow(/isn't who leg 1 is against/);
      // The hazards' caps are the tier's too.
      const data = JSON.parse(encodeRunSave(session.save())).data;
      const [hazard = ""] = data.run.hazards;
      const cap = data.leg.numbers[hazard].cap;
      expect(cap, id).toBe(2 + (TIERS.find((t) => t.id === id)?.hazards ?? 0));
    }
  });

  it("keeps to the terms it was started on, whatever its tier has become", () => {
    const { run } = start("kept", "tuesday").save();
    // Tuesday had three spare legs then, and its score counted for more.
    const old = { ...run, terms: { ...run.terms, spares: 3, tierScore: 0.9 } };
    const { spares, score } = TIERS.find((t) => t.id === "tuesday") ?? {};
    expect([spares, score]).not.toContain(3);
    expect([spares, score]).not.toContain(0.9);
    const session = again({ run: old, leg: null });
    for (let left = 3; left > 0; left--) {
      expect(sparesLeft(session.run)).toBe(left);
      if (session.between) session.nextLeg();
      loseLeg(session);
      expect(session.run.status).toBe("playing");
    }
    expect(sparesLeft(session.run)).toBe(0);
    session.nextLeg();
    loseLeg(session);
    expect(session.run.status).toBe("lost");
    const ended = { ...session.run, score: 1000 };
    expect(finalScore(ended)).toBe(900);
    expect(runStats(ended, LADDER)).toMatchObject({ spares: 0, total: 900 });
  });

  it("starts no run it couldn't save, whatever the tier and the hints", () => {
    for (const { id } of TIERS) {
      for (const hints of [true, false]) {
        const run = startRun("each", LADDER, undefined, GAME_CONTENT, { tier: id, hints });
        expect(decodeRunSave(encodeRunSave({ run, leg: null }), LADDER).run).toEqual(run);
      }
    }
  });

  it("is played on by the test player like any other", () => {
    const session = start("fixture-v13-1", "tuesday");
    loseLeg(session);
    autoplay(session, 6000, STEP);
    expect(session.run.results.length).toBeGreaterThan(1);
  });
});
