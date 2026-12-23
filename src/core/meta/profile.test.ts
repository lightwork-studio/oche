import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { autoplayInput } from "../run/autoplay";
import { startRunSession } from "../run/session";
import { legLost, legWon, runWith } from "./fixtures";
import {
  countRun,
  NEW_PROFILE,
  type Profile,
  readProfile,
  resetProfile,
  withLegInPlay,
} from "./profile";

const count = (profile: Profile, run: Parameters<typeof countRun>[1]): Profile =>
  countRun(profile, run, GAME_CONTENT);

describe("counting a run", () => {
  it("counts a run as it starts, each leg as it ends, and its end", () => {
    const started = count(NEW_PROFILE, runWith([]));
    expect(started.totals).toEqual({ ...NEW_PROFILE.totals, runs: 1 });
    expect(started.counted).toEqual({ run: 1, legs: 0, over: false });

    const one = count(started, runWith([legWon()]));
    expect(one.totals).toEqual({
      runs: 1,
      runsWon: 0,
      runsLost: 0,
      legsWon: 1,
      legsLost: 0,
      riskyWins: 0,
      darts: 15,
      scored: 501,
      tons: 2,
      maximums: 0,
      trebles: 5,
      doubles: 1,
      bulls: 0,
      misses: 1,
      busts: 0,
      gold: 60,
      basePay: 50,
    });
    expect(one.finishes).toEqual({ D16: 1 });
    expect(one.opponents).toEqual({ regular: { won: 1, lost: 0 } });

    const two = count(
      one,
      runWith([
        legWon(),
        legLost({ opponent: "deckhand", risk: "riskier", busts: 2, bulls: 3, maximums: 1 }),
      ]),
    );
    expect(two.totals).toEqual({
      runs: 1,
      runsWon: 0,
      runsLost: 1,
      legsWon: 1,
      legsLost: 1,
      // Losing to the riskier card isn't a win against it.
      riskyWins: 0,
      darts: 33,
      scored: 901,
      tons: 3,
      maximums: 1,
      trebles: 10,
      doubles: 1,
      bulls: 3,
      misses: 2,
      busts: 2,
      gold: 90,
      basePay: 75,
    });
    expect(two.finishes).toEqual({ D16: 1 });
    expect(two.opponents).toEqual({
      regular: { won: 1, lost: 0 },
      deckhand: { won: 0, lost: 1 },
    });
    expect(two.counted).toEqual({ run: 1, legs: 2, over: true });
  });

  it("counts a run once, however often and in whatever pieces it is counted", () => {
    const legs = [legWon(), legWon({}, { finish: "D20", risk: "riskier" }), legLost()];
    const whole = count(NEW_PROFILE, runWith(legs));
    let pieces = NEW_PROFILE;
    for (let n = 0; n <= legs.length; n++) {
      pieces = count(count(pieces, runWith(legs.slice(0, n))), runWith(legs.slice(0, n)));
    }
    expect(pieces).toEqual(whole);
    expect(count(whole, runWith(legs))).toEqual(whole);
    expect(whole.totals).toMatchObject({ runs: 1, legsWon: 2, legsLost: 1, runsLost: 1 });
    expect(whole.totals.riskyWins).toBe(1);
  });

  it("catches up with a run it is behind, such as after the game stopped between two saves", () => {
    const behind = count(NEW_PROFILE, runWith([legWon()]));
    const caughtUp = count(behind, runWith([legWon(), legWon(), legWon()]));
    expect(caughtUp.totals).toMatchObject({ runs: 1, legsWon: 3, darts: 45 });
  });

  it("doesn't count a leg played again from an older save, and goes on after it", () => {
    const three = count(NEW_PROFILE, runWith([legWon(), legWon(), legWon()]));
    // The run came back from its backup, a leg behind, and lost the leg it had won before.
    const again = count(three, runWith([legWon(), legWon(), legLost()]));
    expect(again.totals).toMatchObject({ legsWon: 3, legsLost: 0, darts: 45 });
    // The run is over all the same, and that wasn't counted yet.
    expect(again.totals).toMatchObject({ runsLost: 1 });
    // Won again instead, its next leg counts.
    const on = count(three, runWith([legWon(), legWon(), legWon(), legWon()]));
    expect(on.totals).toMatchObject({ legsWon: 4, darts: 60 });
  });

  it("counts the next run by its number, and never one from before", () => {
    const first = count(NEW_PROFILE, runWith([legWon(), legLost()], { number: 1 }));
    const second = count(first, runWith([legWon()], { number: 2 }));
    expect(second.totals).toMatchObject({ runs: 2, legsWon: 2, legsLost: 1, runsLost: 1 });
    expect(second.counted).toEqual({ run: 2, legs: 1, over: false });
    expect(count(second, runWith([legWon(), legWon(), legWon()], { number: 1 }))).toBe(second);
  });

  it("counts a won run", () => {
    const won = count(NEW_PROFILE, runWith(PLACEHOLDER_LADDER.legs.map(() => legWon())));
    expect(won.totals).toMatchObject({ runsWon: 1, runsLost: 0, legsWon: 9 });
    expect(won.bests.run).toBe(9);
  });

  it("keeps the best of each thing, from a run at any point", () => {
    const run = runWith([
      legWon({ darts: 21, checkout: 40 }, { bestVisit: 180 }),
      legWon({ darts: 14, checkout: 121 }, { bestVisit: 100 }),
    ]);
    const rich = {
      ...run,
      gold: 320,
      score: 4000,
      upgrades: ["wide-lane", "spare-flight", "fat-wire"],
      levels: { "wide-lane": 3 },
    };
    const best = count(NEW_PROFILE, rich);
    expect(best.bests).toEqual({
      visit: 180,
      checkout: 121,
      leg: 14,
      run: 2,
      score: 4000,
      purse: 320,
      level: 3,
      set: 2,
    });
    // A worse run leaves them.
    const worse = count(best, runWith([legWon({ darts: 30, checkout: 2 })], { number: 2 }));
    expect(worse.bests).toEqual(best.bests);
  });

  it("takes the best leg only from legs of 501 or more", () => {
    const short = count(NEW_PROFILE, runWith([legWon({ darts: 6, scored: 301 })]));
    expect(short.bests.leg).toBeNull();
    expect(short.totals.legsWon).toBe(1);
    const long = count(NEW_PROFILE, runWith([legWon({ darts: 17, scored: 701 })]));
    expect(long.bests.leg).toBe(17);
    // A lost leg is no best leg, however few its darts.
    expect(count(NEW_PROFILE, runWith([legLost()])).bests.leg).toBeNull();
  });

  it("counts what is known of a leg from before the tally", () => {
    const old = count(NEW_PROFILE, runWith([legWon({ tally: null })]));
    expect(old.totals).toMatchObject({ legsWon: 1, darts: 15, scored: 501, trebles: 0, tons: 0 });
    expect(old.bests).toMatchObject({ visit: 0, checkout: 32, leg: 15 });
    expect(old.finishes).toEqual({});
    expect(old.opponents).toEqual({});
  });

  it("counts visits by the board's plain values, whatever upgrades made of them", () => {
    // The run says 260 for a visit whose darts are three treble 20s, 230 for one of a ton.
    const boosted = legWon({ bestVisit: 260 }, { bestVisit: 180, tons: 1, maximums: 1 });
    expect(count(NEW_PROFILE, runWith([boosted])).bests.visit).toBe(180);
    const ton = legWon({ bestVisit: 230 }, { bestVisit: 100, tons: 1 });
    const { bests, totals } = count(NEW_PROFILE, runWith([ton]));
    expect(bests.visit).toBe(100);
    expect(totals).toMatchObject({ tons: 1, maximums: 0 });
  });

  it("adds up all gold ever earned, whatever was spent and however the runs end", () => {
    const one = count(NEW_PROFILE, { ...runWith([legWon(), legLost()]), gold: 0 });
    const rich = legWon({}, { gold: 200, basePay: 70 });
    const two = count(one, { ...runWith([rich], { number: 2 }), gold: 5 });
    expect(two.totals).toMatchObject({ gold: 60 + 30 + 200, basePay: 50 + 25 + 70, runs: 2 });
    expect(two.counted.run).toBe(2);
  });

  it("agrees with the darts of a run that was played", () => {
    // The test player wins the first leg of this seed.
    const session = startRunSession("fixture-v2", { ladder: PLACEHOLDER_LADDER });
    const thrown = { darts: 0, trebles: 0, doubles: 0, bulls: 0, misses: 0, gold: 0 };
    for (let i = 0; i < 20_000 && !session.between; i++) {
      for (const event of session.step(autoplayInput(session), 1000 / 60).events) {
        if (event.type !== "landed") continue;
        thrown.gold += event.rewards.reduce((sum, r) => sum + r.gold, 0);
        if (event.rewards.length === 0 && session.state.turn !== 0) continue;
        thrown.darts++;
        const { ring } = event.dart.hit;
        if (ring === "treble") thrown.trebles++;
        if (ring === "double") thrown.doubles++;
        if (ring === "bull" || ring === "outer-bull") thrown.bulls++;
        if (ring === "miss") thrown.misses++;
      }
    }
    const { totals, finishes } = count(NEW_PROFILE, session.run);
    expect(totals).toMatchObject({ ...thrown, legsWon: 1, scored: 501 });
    // Nothing was bought, so it is all base pay.
    expect(totals.basePay).toBe(thrown.gold);
    expect(thrown.darts).toBeGreaterThan(8);
    expect(Object.values(finishes)).toEqual([1]);
  });

  it("looks at the leg in play without counting it", () => {
    const inPlay = legWon({ won: false, checkout: null }, { finish: null, bestVisit: 180 });
    const seen = withLegInPlay(NEW_PROFILE, inPlay);
    expect(seen.totals).toMatchObject({ darts: 15, trebles: 5, legsWon: 0, legsLost: 0 });
    expect(seen.bests.visit).toBe(180);
    expect(seen.counted).toEqual(NEW_PROFILE.counted);
  });
});

describe("resetting the profile", () => {
  it("clears everything, and lets nothing of the run in play bring it back", () => {
    const run = runWith([legWon(), legWon()], { number: 4 });
    const played = {
      ...count(NEW_PROFILE, run),
      unlocks: [{ id: "encore", run: 4 }],
      achievements: [{ id: "first-leg", run: 4 }],
    };
    const reset = resetProfile(played);
    expect(reset).toEqual({ ...NEW_PROFILE, counted: { run: 5, legs: 0, over: true } });
    const on = runWith([legWon(), legWon(), legWon()], { number: 4 });
    expect(count(reset, on)).toEqual(reset);
    // The next run counts from nothing.
    const next = count(reset, runWith([legWon()], { number: 6 }));
    expect(next.totals).toMatchObject({ runs: 1, legsWon: 1, darts: 15 });
    expect(next.bests.run).toBe(1);
  });
});

describe("reading a profile", () => {
  const good = JSON.parse(
    JSON.stringify({
      ...count(NEW_PROFILE, runWith([legWon(), legLost()], { number: 3 })),
      unlocks: [{ id: "encore", run: 2 }],
      achievements: [{ id: "first-leg", run: 1 }],
    }),
  );
  const broken = (change: (p: typeof good) => void) => () => {
    const copy = JSON.parse(JSON.stringify(good));
    change(copy);
    return readProfile(copy, "profile");
  };

  it("reads what it wrote", () => {
    expect(readProfile(good, "profile")).toEqual(good);
    expect(readProfile(JSON.parse(JSON.stringify(NEW_PROFILE)), "profile")).toEqual(NEW_PROFILE);
  });

  it("keeps IDs the game doesn't know: they may come from other content", () => {
    const odd = JSON.parse(JSON.stringify(good));
    odd.unlocks.push({ id: "from-another-game", run: 9 });
    odd.achievements.push({ id: "something-new", run: 9 });
    odd.opponents["old-friend"] = { won: 2, lost: 1 };
    expect(readProfile(odd, "profile")).toEqual(odd);
  });

  it("refuses anything else, naming it", () => {
    const cases: [string, (p: typeof good) => void, RegExp][] = [
      ["no totals", (p) => delete p.totals, /totals is missing/],
      ["no darts", (p) => delete p.totals.darts, /totals\.darts is missing/],
      ["darts below 0", (p) => (p.totals.darts = -1), /totals\.darts must be at least 0/],
      ["part of a dart", (p) => (p.totals.darts = 0.5), /totals\.darts must be a whole/],
      ["darts in words", (p) => (p.totals.darts = "many"), /totals\.darts/],
      ["a total it doesn't know", (p) => (p.totals.hats = 1), /hats isn't a known field/],
      ["a leg in no darts", (p) => (p.bests.leg = 0), /bests\.leg must be at least 1/],
      ["no best visit", (p) => delete p.bests.visit, /bests\.visit is missing/],
      ["a bed off the board", (p) => (p.finishes.D21 = 1), /wrong form/],
      ["a finish below 0", (p) => (p.finishes.D16 = -1), /finishes\.D16 must be at least 0/],
      ["finishes in a list", (p) => (p.finishes = []), /finishes must be an object/],
      ["half an opponent", (p) => (p.opponents.regular = { won: 1 }), /lost is missing/],
      ["an opponent by name", (p) => (p.opponents["The Regular"] = {}), /wrong form/],
      ["an unlock twice", (p) => p.unlocks.push(p.unlocks[0]), /unlocks has encore twice/],
      ["an unlock with no run", (p) => delete p.unlocks[0].run, /run is missing/],
      ["achievements in words", (p) => (p.achievements = "all"), /achievements must be a list/],
      ["no end", (p) => (p.counted.over = 1), /counted\.over must be/],
      ["an unknown field", (p) => (p.bank = 5), /bank isn't a known field/],
      ["nothing", (p) => delete p.counted, /counted is missing/],
    ];
    for (const [what, change, message] of cases) {
      expect(broken(change), what).toThrow(message);
    }
    expect(() => readProfile(null, "profile")).toThrow(/profile must be an object/);
  });
});
