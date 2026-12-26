import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { autoplayInput } from "../run/autoplay";
import { MAX_RUN_NUMBER } from "../run/run";
import { startRunSession } from "../run/session";
import { legLost, legWon, runWith } from "./fixtures";
import {
  COUNTED_RUNS,
  countLeft,
  countRun,
  MAX_ENTRIES,
  NEW_PROFILE,
  nextRunNumber,
  ownNumber,
  type Profile,
  readProfile,
  resetProfile,
  stillCounts,
  withLegInPlay,
} from "./profile";

const count = (profile: Profile, run: Parameters<typeof countRun>[1]): Profile =>
  countRun(profile, run, GAME_CONTENT);

describe("counting a run", () => {
  it("counts a run as it starts, each leg as it ends, and its end", () => {
    const started = count(NEW_PROFILE, runWith([]));
    expect(started.totals).toEqual({ ...NEW_PROFILE.totals, runs: 1 });
    expect(started.counted).toEqual({
      floor: 0,
      runs: [
        { run: 1, id: "1 profile", legs: 0, over: null, lostOn: null, left: null, losses: [] },
      ],
    });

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
    // What was counted of the lost leg is kept, should the player get to play it again.
    expect(two.counted.runs).toEqual([
      {
        run: 1,
        id: "1 profile",
        legs: 1,
        over: "lost",
        lostOn: 1,
        left: expect.objectContaining({ darts: 18, gold: 30 }),
        losses: ["deckhand"],
      },
    ]);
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

  it("counts the next run by its number, and goes on with the one before should it come back", () => {
    const first = count(NEW_PROFILE, runWith([legWon(), legLost()], { number: 1 }));
    const second = count(first, runWith([legWon()], { number: 2 }));
    expect(second.totals).toMatchObject({ runs: 2, legsWon: 2, legsLost: 1, runsLost: 1 });
    expect(second.counted.runs).toMatchObject([
      { run: 1, legs: 1, over: "lost" },
      { run: 2, legs: 1, over: null, left: null },
    ]);
    // The backup of the first run holds nothing new.
    for (const legs of [[legWon()], [legWon(), legLost()]]) {
      expect(count(second, runWith(legs, { number: 1 }))).toEqual(second);
    }
    // A run whose file was held as the second one started is still being played.
    const third = count(second, runWith([legWon(), legWon()], { number: 3 }));
    const back = count(third, runWith([legWon(), legWon(), legWon()], { number: 2 }));
    expect(back.totals).toMatchObject({ runs: 3, legsWon: 6 });
    expect(nextRunNumber(back)).toBe(4);
  });

  it("lets go of a run once enough have come after it, and never counts it again", () => {
    let profile = NEW_PROFILE;
    for (let number = 1; number <= COUNTED_RUNS + 2; number++) {
      profile = count(profile, runWith([legWon()], { number }));
    }
    expect(profile.counted.floor).toBe(2);
    expect(profile.counted.runs.map((r) => r.run)).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
    expect(count(profile, runWith([legWon(), legWon()], { number: 2 }))).toBe(profile);
    const third = count(profile, runWith([legWon(), legWon()], { number: 3 }));
    expect(third.totals).toMatchObject({ runs: 10, legsWon: 11 });
    expect([1, 2, 3, 11].map((number) => stillCounts(profile, runWith([], { number })))).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });

  it("puts a lost run right when the player went back to before the loss and won", () => {
    const lost = count(NEW_PROFILE, runWith([legWon(), legLost()]));
    expect(lost.totals).toMatchObject({ runsLost: 1, legsLost: 1, darts: 33 });
    // Back in the leg, nothing changes until it is decided again.
    expect(count(lost, runWith([legWon()]))).toEqual(lost);
    const won = count(lost, runWith([legWon(), legWon()]));
    expect(won.totals).toMatchObject({ runs: 1, runsLost: 0, legsWon: 2, legsLost: 0 });
    expect(won.opponents).toEqual({ regular: { won: 2, lost: 0 } });
    // The leg's darts count once: the most that was thrown in it, either way.
    expect(won.totals).toMatchObject({ darts: 15 + 18, gold: 120 });
    const all = PLACEHOLDER_LADDER.legs.map(() => legWon());
    expect(count(won, runWith(all)).totals).toMatchObject({ runsWon: 1, runsLost: 0, legsWon: 13 });
    // Lost once more, it is the same loss.
    expect(count(lost, runWith([legWon(), legLost()]))).toEqual(lost);
  });

  it("counts the runs won and lost with each style, and remembers the last one started", () => {
    const all = PLACEHOLDER_LADDER.legs.map(() => legWon());
    const started = count(NEW_PROFILE, runWith([], { number: 1, style: "handful" }));
    expect(started).toMatchObject({ styles: {}, style: "handful" });
    const lost = count(started, runWith([legLost()], { number: 1, style: "handful" }));
    expect(lost.styles).toEqual({ handful: { won: 0, lost: 1 } });
    // Won from an older save, it isn't a loss any more.
    const won = count(lost, runWith(all, { number: 1, style: "handful" }));
    expect(won.styles).toEqual({ handful: { won: 1, lost: 0 } });
    const next = count(won, runWith([legLost()], { number: 2 }));
    expect(next).toMatchObject({
      styles: { handful: { won: 1, lost: 0 }, "house-darts": { won: 0, lost: 1 } },
      style: "house-darts",
    });
    // The run before, counted once more, isn't the last one started.
    expect(count(next, runWith(all, { number: 1, style: "handful" }))).toEqual(next);
    expect(resetProfile(next, 2)).toMatchObject({ styles: {}, style: "house-darts" });
    // An older run that is counted late was not the last one.
    const later = countRun(
      NEW_PROFILE,
      runWith([], { number: 2, style: "handful" }, "b"),
      GAME_CONTENT,
    );
    const both = countRun(later, runWith([], { number: 1, style: "old-pair" }, "a"), GAME_CONTENT);
    expect(both.style).toBe("handful");
  });

  it("offers the night and the hints of the last run again, not of an older one counted late", () => {
    const run = (number: number, tier: string, hints: boolean) =>
      runWith([], { number, tier, hints }, `run-${number}`);
    const last = countRun(NEW_PROFILE, run(2, "saturday", false), GAME_CONTENT);
    expect(last).toMatchObject({ tier: "saturday", hints: false });
    const both = countRun(last, run(1, "thursday", true), GAME_CONTENT);
    expect(both).toMatchObject({ tier: "saturday", hints: false, totals: { runs: 2 } });
    const next = countRun(both, run(3, "thursday", true), GAME_CONTENT);
    expect(next).toMatchObject({ tier: "thursday", hints: true });
  });

  it("takes a loss back from whoever the leg was lost to, not from who it is won against", () => {
    const first = count(
      NEW_PROFILE,
      runWith([legWon({}, { opponent: "deckhand" })], { number: 1 }),
    );
    // Another run lost to the one, on the riskier card, and is won against the other.
    const lost = count(
      count(first, runWith([legWon()], { number: 2 })),
      runWith([legWon(), legLost({ opponent: "net-mender" })], { number: 2 }),
    );
    expect(lost.opponents["net-mender"]).toEqual({ won: 0, lost: 1 });
    const won = count(
      lost,
      runWith([legWon(), legWon({}, { opponent: "deckhand" })], { number: 2 }),
    );
    expect(won.opponents).toEqual({
      deckhand: { won: 2, lost: 0 },
      regular: { won: 1, lost: 0 },
      "net-mender": { won: 0, lost: 0 },
    });
    expect(won.totals).toMatchObject({ legsWon: 3, legsLost: 0, runsLost: 0 });
    expect(won.counted.runs.at(-1)).toMatchObject({ over: null, left: null, losses: [] });
  });

  it("tells two runs with the same number apart by their IDs, and counts neither as the other", () => {
    // On the same seed, as when the player types it in again.
    const first = runWith([legWon(), legWon()], { id: "one", number: 1 });
    const one = count(NEW_PROFILE, first);
    const other = runWith([legWon(), legWon(), legWon()], { id: "other", number: 1 });
    expect(count(one, other)).toEqual(one);
    expect(countLeft(one, other, legLost())).toEqual(one);
    expect(withLegInPlay(one, other, legLost())).toEqual(one);
    // It gets the next number, and counts under that.
    expect(ownNumber(one, first)).toBe(1);
    expect(ownNumber(one, other)).toBe(2);
    const both = count(one, { ...other, number: 2 });
    expect(both.totals).toMatchObject({ runs: 2, legsWon: 5 });
    // Should its file still say 1, it is known all the same, also after more runs.
    const later = count(both, runWith([], { number: 3 }, "three"));
    expect(ownNumber(later, other)).toBe(2);
    expect(count(later, other)).toEqual(later);
  });

  it("counts a run once that got two numbers, or a stand-in, under the one it was first counted with", () => {
    const run = (number: number, provisional: boolean, legs: number) =>
      runWith(Array(legs).fill(legWon()), { id: "one", number, provisional });
    const before = count(NEW_PROFILE, runWith([], { number: 6 }, "before"));
    const once = count(before, run(7, false, 1));
    for (const same of [run(9, false, 1), run(1, true, 1), run(3, false, 1)]) {
      expect(ownNumber(once, same)).toBe(7);
      expect(stillCounts(once, same)).toBe(true);
      expect(count(once, same)).toEqual(once);
      expect(countLeft(once, same, legLost()).counted.runs).toMatchObject([{}, { run: 7 }]);
    }
    const on = count(once, run(9, false, 2));
    expect(on.totals).toMatchObject({ runs: 2, legsWon: 2 });
    expect(on.counted.runs).toMatchObject([{ run: 6 }, { run: 7, legs: 2 }]);
    // Another run with a stand-in gets the next number, also when its stand-in is free.
    expect(ownNumber(once, runWith([], { id: "two", number: 20, provisional: true }))).toBe(8);
  });

  it("counts a leg once when it is won, then lost, then won again from older saves", () => {
    const two = count(NEW_PROFILE, runWith([legWon(), legWon()]));
    const lost = count(two, runWith([legWon(), legLost()]));
    expect(lost.totals).toMatchObject({ runsLost: 1, legsWon: 2, legsLost: 0 });
    const on = count(lost, runWith([legWon(), legWon(), legWon()]));
    expect(on.totals).toMatchObject({ runsLost: 0, legsWon: 3, legsLost: 0, darts: 45 });
    expect(on.opponents).toEqual({ regular: { won: 3, lost: 0 } });
  });

  it("counts the visits of a leg the player left, once, whatever becomes of the run", () => {
    const run = runWith([legWon()]);
    const one = count(NEW_PROFILE, run);
    const inPlay = legLost({ gold: 12, basePay: 10, busts: 1 });
    const left = countLeft(one, run, inPlay);
    expect(left.totals).toMatchObject({ darts: 33, busts: 1, gold: 72, basePay: 60 });
    // It isn't a leg won or lost, and the run isn't over.
    expect(left.totals).toMatchObject({ legsWon: 1, legsLost: 0, runsLost: 0 });
    expect(countLeft(left, run, inPlay)).toEqual(left);
    expect(count(left, run)).toEqual(left);
    // The run comes back after all: only the rest of the leg is new.
    expect(withLegInPlay(left, run, inPlay).totals).toEqual(left.totals);
    const whole = count(left, runWith([legWon(), legWon({ darts: 24 }, { busts: 3 })]));
    expect(whole.totals).toMatchObject({ darts: 15 + 24, busts: 3, legsWon: 2, gold: 120 });
    // A leg that was counted, or a run that is over, has nothing left in play.
    expect(countLeft(whole, run, inPlay)).toBe(whole);
    const over = count(NEW_PROFILE, runWith([legLost()]));
    expect(countLeft(over, runWith([legLost()]), inPlay)).toBe(over);
  });

  it("counts whole numbers it can read back, whatever a save holds", () => {
    const huge = Number.MAX_VALUE;
    const odd = legWon(
      { darts: huge, scored: 1e300, checkout: 170.4 },
      { trebles: huge, gold: huge, bestVisit: 1e200 },
    );
    const run = runWith([odd, odd, legWon({ darts: 0, scored: 600, checkout: -5 })]);
    const profile = count(NEW_PROFILE, run);
    expect(readProfile(JSON.parse(JSON.stringify(profile)), "profile")).toEqual(profile);
    expect(profile.totals.darts).toBe(Number.MAX_SAFE_INTEGER);
    expect(profile.bests).toMatchObject({ checkout: 170, leg: 1 });

    // No opponent more than the reader takes.
    const crowd = Object.fromEntries(
      Array.from({ length: MAX_ENTRIES }, (_, i) => [`stranger-${i}`, { won: 1, lost: 0 }]),
    );
    const full = count({ ...NEW_PROFILE, opponents: crowd }, runWith([legWon()]));
    expect(readProfile(JSON.parse(JSON.stringify(full)), "profile")).toEqual(full);
    expect(full.totals.legsWon).toBe(1);
  });

  it("numbers the next run even after the last number there is", () => {
    const over = { floor: MAX_RUN_NUMBER, runs: [] };
    const end = {
      ...NEW_PROFILE,
      daily: { since: MAX_RUN_NUMBER, counted: over, days: [] },
      counted: { floor: MAX_RUN_NUMBER, runs: [] },
    };
    expect(nextRunNumber(end)).toBe(MAX_RUN_NUMBER);
    expect(resetProfile(end, MAX_RUN_NUMBER)).toEqual(end);
    expect(count(end, runWith([legWon()], { number: nextRunNumber(end) }))).toBe(end);
  });

  it("counts a won run", () => {
    const won = count(NEW_PROFILE, runWith(PLACEHOLDER_LADDER.legs.map(() => legWon())));
    expect(won.totals).toMatchObject({ runsWon: 1, runsLost: 0, legsWon: 13 });
    expect(won.bests.run).toBe(13);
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
    expect(two.counted.runs.map((r) => r.run)).toEqual([1, 2]);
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
    const started = count(NEW_PROFILE, runWith([]));
    const seen = withLegInPlay(started, runWith([]), inPlay);
    expect(seen.totals).toMatchObject({ darts: 15, trebles: 5, legsWon: 0, legsLost: 0 });
    expect(seen.bests.visit).toBe(180);
    expect(seen.counted).toEqual(started.counted);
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
    const reset = resetProfile(played, 4);
    const counted = { floor: 4, runs: [] };
    expect(reset).toEqual({ ...NEW_PROFILE, counted, daily: { since: 4, counted, days: [] } });
    const on = runWith([legWon(), legWon(), legWon()], { number: 4 });
    expect(count(reset, on)).toEqual(reset);
    // The next run counts from nothing.
    expect(nextRunNumber(reset)).toBe(5);
    const next = count(reset, runWith([legWon()], { number: 5 }));
    expect(next.totals).toMatchObject({ runs: 1, legsWon: 1, darts: 15 });
    expect(next.bests.run).toBe(1);
    // Nor does a run the profile hasn't seen yet, when it is the one in play.
    expect(resetProfile(NEW_PROFILE, 9).counted.floor).toBe(9);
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
    odd.styles["borrowed-set"] = { won: 1, lost: 1 };
    odd.style = "borrowed-set";
    odd.tiers["borrowed-night"] = { won: 1, lost: 1 };
    odd.tier = "borrowed-night";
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
      ["half a style", (p) => (p.styles = { handful: { lost: 1 } }), /handful\.won is missing/],
      ["a style by name", (p) => (p.styles = { "The Handful": {} }), /wrong form/],
      ["no last style", (p) => delete p.style, /style is missing/],
      ["half a tier", (p) => (p.tiers = { tuesday: { lost: 1 } }), /tuesday\.won is missing/],
      ["a tier by name", (p) => (p.tiers = { "Tuesday Night": {} }), /wrong form/],
      ["no last tier", (p) => delete p.tier, /tier is missing/],
      ["an odd last tier", (p) => (p.tier = "Tuesday Night"), /tier/],
      ["hints in words", (p) => (p.hints = "on"), /hints must be/],
      ["no losses", (p) => delete p.counted.runs[0].losses, /losses is missing/],
      ["a loss by name", (p) => (p.counted.runs[0].losses = ["The Regular"]), /losses\[0\]/],
      [
        "more losses than tries",
        (p) => (p.counted.runs[0].losses = Array(11).fill(null)),
        /losses must have/,
      ],
      [
        "a lost run with no leg",
        (p) => Object.assign(p.counted.runs[0], { over: "lost", lostOn: null }),
        /lostOn is the leg/,
      ],
      [
        "a lost leg of no lost run",
        (p) => Object.assign(p.counted.runs[0], { over: "won", lostOn: 1 }),
        /lostOn is the leg/,
      ],
      ["an odd last style", (p) => (p.style = "The Handful"), /style/],
      ["an opponent by name", (p) => (p.opponents["The Regular"] = {}), /wrong form/],
      ["an unlock twice", (p) => p.unlocks.push(p.unlocks[0]), /unlocks has encore twice/],
      ["an unlock with no run", (p) => delete p.unlocks[0].run, /run is missing/],
      ["achievements in words", (p) => (p.achievements = "all"), /achievements must be a list/],
      ["an odd end", (p) => (p.counted.runs[0].over = 1), /runs\[0\]\.over must be/],
      [
        "a run twice",
        (p) => p.counted.runs.push(p.counted.runs[0]),
        /runs\[1\]\.run comes after 3/,
      ],
      ["a run under the floor", (p) => (p.counted.floor = 3), /runs\[0\]\.run comes after 3/],
      [
        "half a leg left",
        (p) => (p.counted.runs[0].left = { darts: 3 }),
        /left\.scored is missing/,
      ],
      ["an unknown field", (p) => (p.bank = 5), /bank isn't a known field/],
      ["nothing", (p) => delete p.counted, /counted is missing/],
    ];
    for (const [what, change, message] of cases) {
      expect(broken(change), what).toThrow(message);
    }
    expect(() => readProfile(null, "profile")).toThrow(/profile must be an object/);
  });
});
