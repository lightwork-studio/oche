import { describe, expect, it } from "vitest";
import type { Hit } from "../board/hit-test";
import { GAME_CONTENT } from "../content/game";
import { everyoneOn, PLACEHOLDER_LADDER } from "../content/ladder";
import { RARITIES, TRAITS } from "../content/schema";
import { SHOP } from "../content/shop";
import { FIRST_STYLE, PLAIN_GEAR, STYLES } from "../content/styles";
import { replay } from "../match/match";
import { type RunState, startRun } from "../run/run";
import { isStaple } from "../run/shop";
import { recordLeg } from "../run/tally";
import { ACHIEVEMENTS } from "./achievements";
import { legLost, legWon, runWith } from "./fixtures";
import { NEW_PROFILE, type Profile, resetProfile, withLegInPlay } from "./profile";
import { favouriteDouble, lifetimeAverage, progressOf, statOf } from "./stats";
import { track } from "./track";
import { isOpen, lastStyle, openStyles, openUpgrades, UNLOCKS, withMetUnlocks } from "./unlocks";

/** Everyone a run on the ladder can meet. */
const OPPONENTS = everyoneOn(PLACEHOLDER_LADDER);

const see = (profile: Profile, run: RunState, inPlay = null as Parameters<typeof track>[2]) =>
  track(profile, run, inPlay, GAME_CONTENT);
const ids = (list: readonly { readonly id: string }[]): string[] => list.map((e) => e.id);
const with_ = (changed: { [K in "totals" | "bests"]?: Partial<Profile[K]> }): Profile => ({
  ...NEW_PROFILE,
  totals: { ...NEW_PROFILE.totals, ...changed.totals },
  bests: { ...NEW_PROFILE.bests, ...changed.bests },
});

describe("the stats", () => {
  it("work out what the profile doesn't hold", () => {
    const profile: Profile = {
      ...with_({ totals: { runsWon: 2, runsLost: 5, darts: 60, scored: 1000 } }),
      finishes: { D16: 4, D20: 4, D8: 1, BULL: 1, T20: 9, S5: 3 },
      opponents: { regular: { won: 2, lost: 1 }, deckhand: { won: 0, lost: 3 } },
    };
    expect(statOf(profile, "runs-finished")).toBe(7);
    // A leg won on a treble or a single isn't won on a double.
    expect(statOf(profile, "doubles-used")).toBe(4);
    expect(statOf(profile, "favourite-double")).toBe(4);
    expect(favouriteDouble(profile)).toEqual({ bed: "D20", legs: 4 });
    expect(statOf(profile, "opponents-beaten")).toBe(1);
    expect(statOf(profile, "darts")).toBe(60);
    expect(lifetimeAverage(profile)).toBe(50);
    expect(lifetimeAverage(NEW_PROFILE)).toBe(0);
    expect(favouriteDouble(NEW_PROFILE)).toBeNull();
  });

  it("say how far a condition is", () => {
    const profile = with_({ totals: { trebles: 30 }, bests: { leg: 15 } });
    expect(progressOf(profile, { stat: "trebles", atLeast: 40 })).toEqual({
      done: false,
      value: 30,
      goal: 40,
      fraction: 0.75,
    });
    expect(progressOf(profile, { stat: "trebles", atLeast: 30 }).done).toBe(true);
    expect(progressOf(profile, { stat: "trebles", atLeast: 10 }).fraction).toBe(1);
    expect(progressOf(profile, { stat: "best-leg", atMost: 15 }).done).toBe(true);
    expect(progressOf(profile, { stat: "best-leg", atMost: 14 }).done).toBe(false);
    expect(progressOf(NEW_PROFILE, { stat: "best-leg", atMost: 18 })).toEqual({
      done: false,
      value: null,
      goal: 18,
      fraction: 0,
    });
  });
});

describe("the unlocks", () => {
  const upgrades = GAME_CONTENT.ofKind("upgrade").filter((d) => !isStaple(SHOP, d.id));

  it("lock 16 of the 58 upgrades, each of them real and in the list once", () => {
    expect(new Set(ids(UNLOCKS)).size).toBe(UNLOCKS.length);
    const locked = UNLOCKS.filter((u) => u.kind === "upgrade");
    expect(locked).toHaveLength(16);
    expect(upgrades).toHaveLength(58);
    for (const { id } of locked) expect(ids(upgrades), id).toContain(id);
    for (const { id, how } of UNLOCKS) expect(how, id).toMatch(/^[A-Z].*[^.]$/);
  });

  it("leave a new player a full shop: both staples, every rarity, and four or more of every trait", () => {
    const open = openUpgrades(NEW_PROFILE, GAME_CONTENT);
    expect(open).toHaveLength(44);
    for (const { id } of SHOP.staples) expect(open).toContain(id);
    const defs = open.map((id) => GAME_CONTENT.get(id));
    for (const rarity of RARITIES) {
      const count = defs.filter((d) => d.rarity === rarity && !isStaple(SHOP, d.id)).length;
      expect(count, rarity).toBeGreaterThan(0);
    }
    for (const trait of TRAITS) {
      expect(defs.filter((d) => d.traits?.includes(trait)).length, trait).toBeGreaterThanOrEqual(4);
    }
    // Enough to choose from: more than the slots and a few counters hold.
    expect(open.length).toBeGreaterThan(PLAIN_GEAR.slots + SHOP.offers * 4);
  });

  it("lock every starting style but the first", () => {
    const styles = UNLOCKS.filter((u) => u.kind === "style").map((u) => u.id);
    expect(styles).toEqual(STYLES.map((s) => s.id).filter((id) => id !== FIRST_STYLE));
    expect(openStyles(NEW_PROFILE)).toEqual([FIRST_STYLE]);
    const some = { ...NEW_PROFILE, unlocks: [{ id: "handful", run: 1 }] };
    expect(openStyles(some)).toEqual([FIRST_STYLE, "handful"]);
  });

  it("are had from the start by a player who did enough before there were such unlocks", () => {
    const totals = { ...NEW_PROFILE.totals, darts: 300 };
    const counted = { floor: 4, runs: [] };
    const profile = withMetUnlocks({ ...NEW_PROFILE, totals, counted });
    // As no run's, whatever kind it opens, and once.
    expect(profile.unlocks).toEqual([
      { id: "handful", run: 0 },
      { id: "gold-watch", run: 0 },
    ]);
    expect(openStyles(profile)).toEqual([FIRST_STYLE, "handful"]);
    expect(withMetUnlocks(profile)).toBe(profile);
    expect(track(profile, runWith([], { number: 5 }), null, GAME_CONTENT).earned).toEqual([]);
    const less = { ...NEW_PROFILE, totals: { ...totals, darts: 299 }, unlocks: profile.unlocks };
    expect(withMetUnlocks(less)).toBe(less);
    expect(withMetUnlocks(NEW_PROFILE)).toBe(NEW_PROFILE);
  });

  it("offer the last style again, unless the player can't have it", () => {
    expect(lastStyle(NEW_PROFILE)).toBe(FIRST_STYLE);
    const played = { ...NEW_PROFILE, style: "handful" };
    expect(lastStyle(played)).toBe(FIRST_STYLE);
    expect(lastStyle({ ...played, unlocks: [{ id: "handful", run: 1 }] })).toBe("handful");
    expect(lastStyle({ ...played, style: "from-another-game" })).toBe(FIRST_STYLE);
  });

  it("open a style by playing: other doubles, many darts, and lost runs", () => {
    const three = ["D16", "D8", "BULL"].map((finish) => legWon({}, { finish }));
    expect(ids(see(NEW_PROFILE, runWith(three.slice(0, 2))).profile.unlocks)).not.toContain(
      "old-pair",
    );
    expect(ids(see(NEW_PROFILE, runWith(three)).profile.unlocks)).toContain("old-pair");
    let profile = NEW_PROFILE;
    for (let n = 1; n <= 3; n++) {
      expect(ids(profile.unlocks)).not.toContain("all-weathers");
      profile = see(profile, runWith([legLost()], { number: n })).profile;
    }
    expect(ids(profile.unlocks)).toContain("all-weathers");
  });

  it("open what they name, and everything once all are earned", () => {
    expect(isOpen(NEW_PROFILE, "upgrade", "encore")).toBe(false);
    expect(isOpen(NEW_PROFILE, "upgrade", "fat-wire")).toBe(true);
    const some = { ...NEW_PROFILE, unlocks: [{ id: "encore", run: 1 }] };
    expect(isOpen(some, "upgrade", "encore")).toBe(true);
    expect(openUpgrades(some, GAME_CONTENT)).toHaveLength(45);
    const all = { ...NEW_PROFILE, unlocks: UNLOCKS.map(({ id }) => ({ id, run: 1 })) };
    expect(openUpgrades(all, GAME_CONTENT)).toEqual(ids(GAME_CONTENT.ofKind("upgrade")));
  });

  it("are for a new player to earn: none holds at the start, and lost runs alone earn some", () => {
    expect(see(NEW_PROFILE, runWith([])).earned).toEqual([]);
    let profile = NEW_PROFILE;
    for (let n = 1; n <= 12; n++) {
      profile = see(profile, runWith([legLost({ busts: 1, bulls: 1 })], { number: n })).profile;
    }
    expect(profile.totals.legsWon).toBe(0);
    expect(ids(profile.unlocks)).toEqual(
      expect.arrayContaining([
        "second-wind",
        "same-again",
        "hot-hand",
        "lucky-bounce",
        "crowd-pleaser",
      ]),
    );
  });
});

describe("the achievements", () => {
  it("are 25, with an ID, a name and a text of their own", () => {
    expect(ACHIEVEMENTS).toHaveLength(25);
    for (const field of ["id", "name", "how"] as const) {
      expect(new Set(ACHIEVEMENTS.map((a) => a[field])).size, field).toBe(ACHIEVEMENTS.length);
    }
    for (const { id, how } of ACHIEVEMENTS) {
      expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(how, id).toMatch(/^[A-Z].*[^.]$/);
    }
  });

  it("ask for nothing the game doesn't have", () => {
    const goal = (id: string): number => {
      const { condition } = ACHIEVEMENTS.find((a) => a.id === id) ?? ACHIEVEMENTS[0] ?? never();
      return "atLeast" in condition ? condition.atLeast : condition.atMost;
    };
    expect(goal("everyone")).toBe(new Set(OPPONENTS).size);
    // The 20 doubles and the bull.
    expect(goal("every-double")).toBe(21);
    expect(goal("full-set")).toBeLessThanOrEqual(PLAIN_GEAR.slots);
  });
});

describe("a visit being thrown", () => {
  const treble = (segment: number): Hit => ({ ring: "treble", segment, score: 3 * segment });
  const single = (segment: number): Hit => ({ ring: "single", segment, score: segment });
  const MISS: Hit = { ring: "miss", segment: null, score: 0 };
  const T20 = treble(20);
  /** The leg so far: whole visits of the player's, the opponent missing after each, and then `open`. */
  const legOf = (visits: readonly (readonly Hit[])[], open: readonly Hit[]) => {
    const darts = [...visits.flatMap((v) => [...v, MISS, MISS, MISS]), ...open];
    const run = runWith([]);
    const wallet = { gold: run.gold, basePay: 0 };
    return recordLeg(run, replay({}, darts).state, 0, PLACEHOLDER_LADDER, wallet);
  };

  it("adds no darts to a run that is left in the middle of it", () => {
    const left = (visits: readonly Hit[][], open: readonly Hit[]) =>
      track(NEW_PROFILE, runWith([]), legOf(visits, open), GAME_CONTENT, true).profile.totals;
    const nothing = left([], []);
    expect(nothing).toMatchObject({ darts: 0, trebles: 0 });
    expect(left([], [T20]).darts).toBe(0);
    expect(left([], [T20, single(20)]).darts).toBe(0);
    // The visits before it count, and the visit itself once it is over.
    expect(left([[T20, T20, MISS]], [T20, single(20)])).toMatchObject({ darts: 3, trebles: 2 });
    expect(left([[T20, single(20), T20]], [])).toMatchObject({ darts: 3, trebles: 2 });
  });

  it("scores nothing until it is over, so a bust can't take back what earned an unlock", () => {
    // 22 left and 3,980 points in all. A single 20 would make them the 4,000 for Same Again.
    const before = [
      [T20, T20, T20],
      [T20, T20, T20],
      [T20, treble(19), single(2)],
    ];
    const profile = with_({ totals: { scored: 3501 } });
    const earned = (visits: readonly (readonly Hit[])[], open: readonly Hit[]) =>
      ids(track(profile, runWith([]), legOf(visits, open), GAME_CONTENT).earned);
    expect(legOf(before, [])).toMatchObject({ scored: 479 });
    expect(earned(before, [])).not.toContain("same-again");
    expect(earned(before, [single(20)])).not.toContain("same-again");
    expect(earned([...before, [single(20), T20]], [])).not.toContain("same-again");
    expect(earned([...before, [single(20), MISS, MISS]], [])).toContain("same-again");
    // Nor does a run that is left then have them.
    const leg = legOf([], [T20, single(20)]);
    const left = track(NEW_PROFILE, runWith([]), leg, GAME_CONTENT, true).profile;
    expect(left.totals).toMatchObject({ darts: 0, scored: 0 });
  });
});

describe("keeping track", () => {
  it("earns a first leg and an unlock when their conditions come true, once", () => {
    const one = see(NEW_PROFILE, runWith([legWon()], { number: 5 }));
    expect(ids(one.profile.achievements)).toEqual(["first-leg", "first-ton", "leg-18"]);
    expect(one.profile.unlocks).toEqual([]);
    expect(one.earned).toEqual(
      ["first-leg", "first-ton", "leg-18"].map((id) => ({ kind: "achievement", id })),
    );
    const two = see(one.profile, runWith([legWon(), legWon()], { number: 5 }));
    expect(two.earned).toEqual([{ kind: "unlock", id: "prize-cheque" }]);
    expect(two.profile.unlocks).toEqual([{ id: "prize-cheque", run: 5 }]);
    const same = see(two.profile, runWith([legWon(), legWon()], { number: 5 }));
    expect(same.earned).toEqual([]);
    expect(same.profile).toEqual(two.profile);
  });

  it("earns a 180 when it is thrown, and keeps it if the leg is never finished", () => {
    const inPlay = legWon(
      { won: false, darts: 3, scored: 180, bestVisit: 180, checkout: null },
      { finish: null, bestVisit: 180, tons: 1, maximums: 1, trebles: 3 },
    );
    const thrown = see(NEW_PROFILE, runWith([]), inPlay);
    expect(thrown.earned).toEqual([
      { kind: "achievement", id: "first-ton" },
      { kind: "achievement", id: "first-maximum" },
      { kind: "unlock", id: "encore" },
    ]);
    // The visit itself counts once the leg is over.
    expect(thrown.profile.totals).toEqual({ ...NEW_PROFILE.totals, runs: 1 });
    expect(see(thrown.profile, runWith([]), inPlay).earned).toEqual([]);
    const next = see(thrown.profile, runWith([], { number: 2 }));
    expect(ids(next.profile.achievements)).toEqual(["first-ton", "first-maximum"]);
  });

  it("doesn't count a leg in play on top of the same leg, counted before", () => {
    // 35 trebles are counted; 5 more in play would make the 40 of an unlock.
    const legs = [1, 2, 3].map(() => legWon({}, { bestVisit: 60, tons: 0, trebles: 10 }));
    const { profile } = see(NEW_PROFILE, runWith(legs));
    expect(profile.totals.trebles).toBe(30);
    const inPlay = legWon({ won: false, checkout: null }, { finish: null, trebles: 10 });
    expect(withLegInPlay(profile, runWith(legs), inPlay).totals.trebles).toBe(40);
    expect(ids(see(profile, runWith(legs), inPlay).earned)).toContain("hot-hand");
    // Back in an older save, the third leg is played again.
    expect(ids(see(profile, runWith(legs.slice(0, 2)), inPlay).earned)).not.toContain("hot-hand");
    // And a run from before a reset adds nothing.
    const later = resetProfile(profile, 1);
    expect(see(later, runWith(legs), inPlay)).toEqual({ profile: later, earned: [] });
  });

  it("earns nothing by gold the leg in play would only pay when it is won", () => {
    // 20 gold short of an unlock, with 30 in the leg.
    const rich = with_({ totals: { gold: 1980 } });
    const inPlay = legWon({ won: false, checkout: null }, { finish: null, gold: 30 });
    const L = legLost({ gold: 0, basePay: 0 });
    const on = (...results: Parameters<typeof runWith>[0]) => runWith(results, { tier: "tuesday" });
    // Two spare legs left, and one.
    for (const run of [on(), on(L)]) {
      const thrown = see(rich, run, inPlay);
      expect(ids(thrown.earned)).not.toContain("golden-arrows");
      // It is lost, and pays nothing.
      const lost = see(thrown.profile, { ...run, results: [...run.results, L] });
      expect(lost.profile.totals.gold).toBe(1980);
      expect(ids(lost.profile.unlocks)).not.toContain("golden-arrows");
      // Or the player leaves the run for another one.
      const left = track(thrown.profile, run, inPlay, GAME_CONTENT, true);
      expect(left.profile.totals.gold).toBe(1980);
      expect(ids(left.profile.unlocks)).not.toContain("golden-arrows");
    }
    // The last go pays it either way, so there it counts at once.
    const last = see(rich, on(L, L), inPlay);
    expect(ids(last.earned)).toContain("golden-arrows");
    // As it does once the leg is won.
    expect(ids(see(rich, on(legWon({}, { gold: 30 }))).earned)).toContain("golden-arrows");
  });

  it("counts a leg the player leaves for good, and earns what that makes", () => {
    const inPlay = legWon({ won: false, checkout: null }, { finish: null, trebles: 40 });
    const left = track(NEW_PROFILE, runWith([]), inPlay, GAME_CONTENT, true);
    expect(left.profile.totals).toMatchObject({ trebles: 40, legsWon: 0, legsLost: 0 });
    expect(ids(left.earned)).toContain("hot-hand");
    // Back in the run, the same visits don't count twice.
    const back = see(left.profile, runWith([]), inPlay);
    expect(back).toEqual({ profile: left.profile, earned: [] });
  });

  it("changes nothing for a run in play: what it can draw from was set as it started", () => {
    const run = startRun("mid", PLACEHOLDER_LADDER, undefined, GAME_CONTENT, {
      unlocked: openUpgrades(NEW_PROFILE, GAME_CONTENT),
    });
    const { profile } = see(NEW_PROFILE, {
      ...run,
      results: [legWon(), legWon({ leg: 1 })],
      leg: 2,
    });
    expect(ids(profile.unlocks)).toContain("prize-cheque");
    expect(openUpgrades(profile, GAME_CONTENT)).toContain("prize-cheque");
    expect(run.unlocked).not.toContain("prize-cheque");
  });

  it("earns They Heard It Next Door with a Shanghai from 501", () => {
    const run = startRun("shanghai", PLACEHOLDER_LADDER, undefined, GAME_CONTENT);
    const beds: readonly Hit[] = [
      { ring: "treble", segment: 20, score: 60 },
      { ring: "single", segment: 20, score: 20 },
      { ring: "double", segment: 20, score: 421 },
    ];
    const bent = (outright: boolean) =>
      beds.map((hit, i) => ({
        type: "throw" as const,
        hit,
        ...(outright && i === 2 ? { rules: { canFinish: true, outright: true as const } } : {}),
      }));
    const { state } = replay({}, bent(true));
    const leg = recordLeg(run, state, 0, PLACEHOLDER_LADDER, { gold: 0, basePay: 0 });
    const { earned } = see(NEW_PROFILE, { ...run, leg: 1, results: [leg] });
    expect(ids(earned)).toContain("checkout-170");
  });

  it("can earn every unlock and every achievement", () => {
    const every = { ...NEW_PROFILE.totals };
    for (const key of Object.keys(every) as (keyof typeof every)[]) every[key] = 1_000_000;
    const beds = [...Array.from({ length: 20 }, (_, i) => `D${i + 1}`), "BULL"];
    const profile: Profile = {
      ...NEW_PROFILE,
      totals: every,
      bests: {
        visit: 180,
        checkout: 170,
        leg: 9,
        run: 9,
        score: 50_000,
        purse: 5000,
        level: 3,
        set: 4,
      },
      finishes: Object.fromEntries(beds.map((bed) => [bed, 20])),
      opponents: Object.fromEntries(OPPONENTS.map((id) => [id, { won: 1, lost: 0 }])),
    };
    const { earned } = see(profile, runWith([]));
    expect(earned).toHaveLength(ACHIEVEMENTS.length + UNLOCKS.length);
  });
});

function never(): never {
  throw new Error("there are no achievements");
}
