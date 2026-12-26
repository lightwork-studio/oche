import { describe, expect, it } from "vitest";
import { CAST, findCharacter } from "./cast";
import { FIXTURE_CONTENT, FIXTURE_FACTORIES } from "./fixtures";
import { GAME_CONTENT } from "./game";
import {
  assertLadder,
  assertLadderContent,
  drawHazards,
  drawPeople,
  everyoneOn,
  type Ladder,
  type LadderLeg,
  LEAGUE_FINAL_HAZARDS,
  legOf,
  PLACEHOLDER_LADDER,
  peopleAt,
  type VenueHazards,
  venueOf,
} from "./ladder";
import { loadContent } from "./registry";
import { VENUE_HAZARD_CONTENT } from "./venue-hazards";

describe("the placeholder ladder", () => {
  it("has 13 legs across 4 venues, in order, each venue with two bosses at its end", () => {
    assertLadder(PLACEHOLDER_LADDER);
    expect(PLACEHOLDER_LADDER.legs).toHaveLength(13);
    expect(PLACEHOLDER_LADDER.venues.map((v) => v.id)).toEqual([
      "back-room",
      "harbour-bar",
      "ski-lodge",
      "league-final",
    ]);
    expect(PLACEHOLDER_LADDER.legs.map((_, i) => venueOf(PLACEHOLDER_LADDER, i).index)).toEqual([
      0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3,
    ]);
    const bosses = PLACEHOLDER_LADDER.legs.flatMap((l, i) =>
      l.waiting === undefined ? [] : [[i, ...l.waiting]],
    );
    expect(bosses).toEqual([
      [2, "landlady", "quiz-host"],
      [5, "harbourmaster", "tide-caller"],
      [8, "lodge-keeper", "avalanche-warden"],
      [12, "chairwoman", "rule-keeper"],
    ]);
  });

  it("has a house rule for every boss, and nobody else has one", () => {
    const waiting = PLACEHOLDER_LADDER.legs.flatMap((l) => l.waiting ?? []);
    const ruled = [...CAST.values()].filter(
      ({ quirk }) => quirk !== undefined && GAME_CONTENT.get(quirk).kind === "rule",
    );
    expect(ruled.map((c) => c.id).sort()).toEqual([...waiting].sort());
    // Eight rules of their own, and none that nobody has.
    expect(ruled.map((c) => c.quirk).sort()).toEqual(
      GAME_CONTENT.ofKind("rule")
        .map((d) => d.id)
        .sort(),
    );
    expect(ruled).toHaveLength(8);
  });

  it("has twenty-eight regulars besides the bosses, and everybody in the cast plays", () => {
    const everyone = everyoneOn(PLACEHOLDER_LADDER);
    expect([...everyone].sort()).toEqual([...CAST.keys()].sort());
    const waiting = PLACEHOLDER_LADDER.legs.flatMap((l) => l.waiting ?? []);
    expect(waiting).toHaveLength(8);
    expect(everyone.length - waiting.length).toBe(28);
  });

  it("makes every leg harder than the last one like it, whoever plays it", () => {
    const own = PLACEHOLDER_LADDER.legs.filter((l) => l.waiting === undefined);
    const bosses = PLACEHOLDER_LADDER.legs.filter((l) => l.waiting !== undefined);
    for (const legs of [own, bosses]) {
      for (let i = 1; i < legs.length; i++) {
        const [before, after] = [legs[i - 1]?.strength, legs[i]?.strength];
        expect(after?.average).toBeGreaterThan(before?.average ?? Number.POSITIVE_INFINITY);
        expect(after?.checkoutRate).toBeGreaterThan(before?.checkoutRate ?? 1);
      }
    }
    // A boss pays more than the safer card, the last one the most, and none has a second card.
    const purses = bosses.map((l) => l.purse ?? 0);
    expect(Math.min(...purses)).toBeGreaterThan(PLACEHOLDER_LADDER.cards?.riskier.gold ?? 1e9);
    expect([...purses].sort((a, b) => a - b)).toEqual(purses);
    expect(bosses.every((l) => l.rival === undefined)).toBe(true);
  });

  it("gives every venue a pool of the game's hazards, more of them and higher caps further up", () => {
    assertLadderContent(PLACEHOLDER_LADDER, GAME_CONTENT);
    const hazards = PLACEHOLDER_LADDER.venues.map((v) => v.hazards);
    expect(hazards.map((h) => h?.perLeg)).toEqual([1, 2, 2, 2]);
    expect(hazards.map((h) => h?.maxLevel)).toEqual([2, 3, 4, 4]);
    // Every one of the hazards turns up somewhere.
    const all = new Set(hazards.flatMap((h) => h?.pool ?? []));
    expect([...all].sort()).toEqual(
      GAME_CONTENT.ofKind("hazard")
        .map((d) => d.id)
        .sort(),
    );
  });

  it("gives every venue hazards of its own", () => {
    const own = new Set(VENUE_HAZARD_CONTENT.map((d) => d.id));
    const pools = PLACEHOLDER_LADDER.venues.map((v) => v.hazards?.pool ?? []);
    const signatures = pools.map((pool) => pool.filter((id) => own.has(id)));
    expect(signatures).toEqual([
      ["jukebox", "smoke-bank", "pub-sign"],
      ["heavy-swell", "high-tide"],
      ["iced-rings", "thin-air", "cuckoo-clock"],
      // The jukebox comes along to the final.
      ["spotlight", "jukebox", "boom-mic"],
    ]);
  });

  it("plays the last leg under the spotlight, with one more hazard of the final's", () => {
    const drawn = Array.from({ length: 20 }, (_, i) =>
      drawHazards(PLACEHOLDER_LADDER, `final-${i}`, 12),
    );
    for (const ids of drawn) {
      expect(ids).toHaveLength(2);
      expect(ids).toContain("spotlight");
      for (const id of ids) expect(LEAGUE_FINAL_HAZARDS.pool).toContain(id);
    }
    expect(new Set(drawn.map((ids) => ids.join())).size).toBeGreaterThan(1);
  });

  it("draws each leg's hazards from its venue's pool, the same for the same seed and leg", () => {
    for (let leg = 0; leg < PLACEHOLDER_LADDER.legs.length; leg++) {
      const venue = venueOf(PLACEHOLDER_LADDER, leg);
      const drawn = drawHazards(PLACEHOLDER_LADDER, "draw", leg);
      expect(drawn).toHaveLength(venue.hazards?.perLeg ?? 0);
      expect(new Set(drawn).size).toBe(drawn.length);
      for (const id of drawn) expect(venue.hazards?.pool).toContain(id);
      // In the pool's order.
      const pool = venue.hazards?.pool ?? [];
      expect([...drawn].sort((a, b) => pool.indexOf(a) - pool.indexOf(b))).toEqual(drawn);
      expect(drawHazards(PLACEHOLDER_LADDER, "draw", leg)).toEqual(drawn);
    }
    // Different seeds draw differently across a venue's legs.
    const draws = new Set(
      Array.from({ length: 12 }, (_, i) => drawHazards(PLACEHOLDER_LADDER, `seed-${i}`, 0)[0]),
    );
    expect(draws.size).toBeGreaterThan(1);
  });

  it("refuses a pool that names anything but a hazard the content has", () => {
    const withPool = (pool: string[]): Ladder => ({
      ...PLACEHOLDER_LADDER,
      venues: PLACEHOLDER_LADDER.venues.map((v, i) =>
        i === 0 ? { ...v, hazards: { pool, perLeg: 1, maxLevel: 2 } } : v,
      ),
    });
    expect(() => assertLadderContent(withPool(["no-such-hazard"]), GAME_CONTENT)).toThrow(
      /no-such-hazard/,
    );
    // The fixtures' "test-fog" is a hazard, and "test-wide-treble" is an upgrade.
    const fixtures = loadContent(FIXTURE_CONTENT, FIXTURE_FACTORIES);
    // Without people or cards, whose quirks and twists the fixtures don't have.
    const only = (pool: string[]): Ladder => ({
      id: "hazards-only",
      venues: [{ id: "hall", name: "The Hall", hazards: { pool, perLeg: 1, maxLevel: 2 } }],
      legs: [{ venue: "hall", strength: { average: 50, checkoutRate: 0.2 } }],
    });
    expect(() => assertLadderContent(only(["test-fog"]), fixtures)).not.toThrow();
    expect(() => assertLadderContent(only(["test-wide-treble"]), fixtures)).toThrow(/no hazard/);
  });

  it("offers a stronger rival at every leg from the second venue on but the bosses'", () => {
    expect(PLACEHOLDER_LADDER.legs.map((l) => l.rival !== undefined)).toEqual([
      ...[false, false, false],
      ...[true, true, false],
      ...[true, true, false],
      ...[true, true, true, false],
    ]);
    for (const { rival, strength } of PLACEHOLDER_LADDER.legs) {
      if (rival === undefined) continue;
      expect(rival.average).toBeGreaterThan(strength.average);
      expect(rival.checkoutRate).toBeGreaterThan(strength.checkoutRate);
    }
  });

  it("has cards of the game's twists", () => {
    const cards = PLACEHOLDER_LADDER.cards;
    if (cards === undefined) throw new Error("the ladder has no cards");
    // Every twist of the game is on some card. Two cut both ways, so either card can carry them.
    const { riskier, safer } = cards;
    expect([...new Set([...riskier.twists, ...safer.twists])].sort()).toEqual(
      GAME_CONTENT.ofKind("twist")
        .map((d) => d.id)
        .sort(),
    );
    expect(riskier.twists.filter((id) => safer.twists.includes(id))).toEqual([
      "stay-on",
      "rowdy-house",
    ]);
    // The riskier card always pays more, and most for the twists that cost the player most.
    expect(safer.extra).toBeUndefined();
    expect(riskier.gold).toBeGreaterThan(safer.gold);
    const extra = riskier.extra ?? {};
    for (const gold of Object.values(extra)) expect(gold).toBeGreaterThan(0);
    for (const id of ["short-leg", "head-start", "closing-time"]) expect(extra).toHaveProperty(id);
  });

  it("refuses cards that name anything but a twist, or roll a number their twist doesn't take", () => {
    const cards = PLACEHOLDER_LADDER.cards;
    if (cards === undefined) throw new Error("the ladder has no cards");
    const withCards = (change: Partial<typeof cards>): Ladder => ({
      ...PLACEHOLDER_LADDER,
      cards: { ...cards, ...change },
    });
    expect(() => assertLadderContent(withCards({}), GAME_CONTENT)).not.toThrow();
    const cases: [string, Ladder, RegExp][] = [
      ["an unknown twist", withCards({ safer: { twists: ["no-such"], gold: 1 } }), /no-such/],
      ["a hazard", withCards({ safer: { twists: ["power-cut"], gold: 1 } }), /no twist/],
      [
        "a roll for a twist no card carries",
        withCards({
          safer: { twists: ["bounty-segment"], gold: 10 },
          rolls: { ...cards.rolls, "happy-hour": { visits: { min: 1, max: 3 } } },
        }),
        /no card's twist/,
      ],
      [
        "a number the twist doesn't take",
        withCards({ rolls: { "bounty-segment": { colour: { min: 1, max: 3 } } } }),
        /colour/,
      ],
      [
        "a roll past the number's range",
        withCards({ rolls: { "bounty-segment": { segment: { min: 1, max: 21 } } } }),
        /segment/,
      ],
    ];
    for (const [what, ladder, message] of cases) {
      expect(() => assertLadderContent(ladder, GAME_CONTENT), what).toThrow(message);
    }
  });

  it("refuses a regular with a house rule", () => {
    // Somebody without a rule may wait at a leg.
    const legs = PLACEHOLDER_LADDER.legs;
    const waiting = (id: string): Ladder => ({
      ...PLACEHOLDER_LADDER,
      venues: PLACEHOLDER_LADDER.venues.map((v) => ({
        ...v,
        regulars: (v.regulars ?? []).filter((r) => r !== id),
      })),
      legs: legs.map((l, i) => (i === 2 ? { ...l, waiting: [id] } : l)),
    });
    expect(() => assertLadderContent(waiting("regular"), GAME_CONTENT)).not.toThrow();
    const regulars = ["regular", "pool-shark", "quiz-setter", "landlady"];
    const drawn: Ladder = {
      ...PLACEHOLDER_LADDER,
      venues: PLACEHOLDER_LADDER.venues.map((v, i) => (i === 0 ? { ...v, regulars } : v)),
      legs: legs.map((l, i) => (i === 2 ? { venue: l.venue, strength: l.strength } : l)),
    };
    expect(() => assertLadderContent(drawn, GAME_CONTENT)).toThrow(/landlady/);
  });

  it("names leg and venue lookups past the end", () => {
    expect(() => legOf(PLACEHOLDER_LADDER, 13)).toThrow(RangeError);
    expect(() => venueOf(PLACEHOLDER_LADDER, -1)).toThrow(RangeError);
  });
});

describe("who plays where", () => {
  const seeds = Array.from({ length: 40 }, (_, i) => `people-${i}`);
  const metBy = (seed: string): string[] =>
    drawPeople(PLACEHOLDER_LADDER, seed).flatMap((leg) => [leg.own, leg.rival ?? []].flat());

  it("draws the regulars of every leg from its venue's pool, and nobody twice in a run", () => {
    for (const seed of seeds) {
      const people = drawPeople(PLACEHOLDER_LADDER, seed);
      expect(people).toHaveLength(13);
      people.forEach(({ own, rival }, i) => {
        const leg = legOf(PLACEHOLDER_LADDER, i);
        const pool = venueOf(PLACEHOLDER_LADDER, i).regulars;
        expect(leg.waiting ?? pool).toContain(own);
        expect(rival !== null).toBe(leg.rival !== undefined);
        if (rival !== null) expect(pool).toContain(rival);
      });
      expect(new Set(metBy(seed)).size).toBe(metBy(seed).length);
    }
  });

  it("gives way to somebody new where a run from an older ladder has met who it draws", () => {
    for (const seed of seeds) {
      const drawn = drawPeople(PLACEHOLDER_LADDER, seed);
      drawn.forEach(({ own, rival }, i) => {
        const before = drawn.slice(0, i).map((l) => l.own);
        // Whoever the run's own draw has met changes nothing.
        expect(peopleAt(PLACEHOLDER_LADDER, seed, i, before)).toEqual({ own, rival });
        if (legOf(PLACEHOLDER_LADDER, i).waiting !== undefined) return;
        const met = [...before, own, ...(rival === null ? [] : [rival])];
        const now = peopleAt(PLACEHOLDER_LADDER, seed, i, met);
        expect(now).toEqual(peopleAt(PLACEHOLDER_LADDER, seed, i, met));
        const ahead = drawn.slice(i + 1).flatMap((l) => [l.own, l.rival]);
        const regulars = venueOf(PLACEHOLDER_LADDER, i).regulars ?? [];
        const free = regulars.filter((id) => !met.includes(id) && !ahead.includes(id));
        expect(regulars).toContain(now.own);
        if (free.length > 0) expect(free).toContain(now.own);
        if (rival !== null && free.length > 1) expect(free).toContain(now.rival);
        expect(now.own).not.toBe(now.rival);
      });
    }
  });

  /** The legs bosses wait at, with the two of each. */
  const bossLegs = PLACEHOLDER_LADDER.legs.flatMap((l, i) =>
    l.waiting === undefined ? [] : [{ i, waiting: l.waiting }],
  );

  it("lets the seed say which of a venue's two bosses waits, each venue for itself", () => {
    const many = Array.from({ length: 200 }, (_, i) => drawPeople(PLACEHOLDER_LADDER, `boss-${i}`));
    for (const { i, waiting } of bossLegs) {
      const first = many.filter((people) => people[i]?.own === waiting[0]).length;
      // About every second run, and nobody else ever.
      expect(first).toBeGreaterThan(70);
      expect(first).toBeLessThan(130);
      expect(new Set(many.map((people) => people[i]?.own))).toEqual(new Set(waiting));
    }
    // All sixteen ways through the four venues.
    const ways = new Set(many.map((people) => bossLegs.map(({ i }) => people[i]?.own).join()));
    expect(ways.size).toBe(16);
  });

  it("puts a venue's other boss at its end when an older run met the first as a regular", () => {
    for (const seed of seeds) {
      for (const { i, waiting } of bossLegs) {
        const own = peopleAt(PLACEHOLDER_LADDER, seed, i).own;
        const other = waiting.find((id) => id !== own);
        expect(peopleAt(PLACEHOLDER_LADDER, seed, i, ["regular", own]).own).toBe(other);
        // Whoever has met both meets the one the seed drew.
        expect(peopleAt(PLACEHOLDER_LADDER, seed, i, [...waiting]).own).toBe(own);
      }
    }
  });

  const quirkOf = (id: string | null) => findCharacter(id ?? undefined)?.quirk;
  const alike = (a: string, b: string | null) =>
    quirkOf(a) !== undefined && quirkOf(a) === quirkOf(b);

  it("never deals both cards of a leg the same habit or strength", () => {
    for (let n = 0; n < 5000; n++) {
      const seed = `alike-${n}`;
      drawPeople(PLACEHOLDER_LADDER, seed).forEach(({ own, rival }, i) => {
        expect(alike(own, rival), `${seed}, leg ${i}: ${own} and ${rival}`).toBe(false);
      });
    }
  });

  it("deals it to both where the venue has nobody else left", () => {
    const same = [...CAST.values()].filter((c) => c.quirk === "unlucky-number").map((c) => c.id);
    const other = [...CAST.values()].find((c) => c.quirk === "closer")?.id ?? "";
    const { strength } = legOf(PLACEHOLDER_LADDER, 3);
    const hall = (regulars: readonly string[]): Ladder => ({
      ...PLACEHOLDER_LADDER,
      venues: [{ id: "hall", name: "The Hall", regulars }],
      legs: [{ venue: "hall", strength, rival: { ...strength, average: strength.average + 5 } }],
    });
    for (const seed of seeds) {
      const [alone] = drawPeople(hall(same.slice(0, 2)), seed);
      expect([alone?.own, alone?.rival].sort()).toEqual(same.slice(0, 2).sort());
      const [mixed] = drawPeople(hall([...same.slice(0, 2), other]), seed);
      expect([mixed?.own, mixed?.rival]).toContain(other);
    }
  });

  it("keeps the two cards apart when somebody the run has met makes way", () => {
    let fell = 0;
    for (let n = 0; n < 1000; n++) {
      const seed = `way-${n}`;
      const drawn = drawPeople(PLACEHOLDER_LADDER, seed);
      drawn.forEach(({ own, rival }, i) => {
        if (rival === null) return;
        const before = drawn.slice(0, i).map((l) => l.own);
        for (const met of [[own], [rival], [own, rival]]) {
          const all = [...before, ...met];
          const now = peopleAt(PLACEHOLDER_LADDER, seed, i, all);
          const beside = met.includes(own) ? now.rival : now.own;
          const ahead = drawn.slice(i + 1).flatMap((l) => [l.own, l.rival]);
          const fits = (venueOf(PLACEHOLDER_LADDER, i).regulars ?? []).some(
            (id) => !all.includes(id) && !ahead.includes(id) && id !== beside && !alike(id, beside),
          );
          if (fits) expect(alike(now.own, now.rival), `${seed}, leg ${i}, ${met}`).toBe(false);
          else fell++;
        }
      });
    }
    // Most venues have somebody left for it.
    expect(fell).toBeLessThan(2000);
  });

  it("draws the same people for the same seed, and others for another", () => {
    expect(drawPeople(PLACEHOLDER_LADDER, "again")).toEqual(
      drawPeople(PLACEHOLDER_LADDER, "again"),
    );
    expect(new Set(seeds.map((s) => metBy(s).join())).size).toBe(seeds.length);
  });

  it("brings everybody to the oche sooner or later, some of them early in one run and late in another", () => {
    const legsOf = new Map<string, Set<number>>();
    for (const seed of seeds) {
      drawPeople(PLACEHOLDER_LADDER, seed).forEach(({ own, rival }, i) => {
        for (const id of [own, rival ?? []].flat()) {
          legsOf.set(id, (legsOf.get(id) ?? new Set()).add(i));
        }
      });
    }
    expect([...legsOf.keys()].sort()).toEqual([...CAST.keys()].sort());
    const far = [...legsOf.values()].filter((legs) => Math.max(...legs) - Math.min(...legs) >= 6);
    expect(far.length).toBeGreaterThanOrEqual(2);
  });
});

function withoutCards(ladder: Ladder): Ladder {
  const { cards: _, ...rest } = ladder;
  return rest;
}

function cards(ladder: Ladder, change: Partial<NonNullable<Ladder["cards"]>>): Ladder {
  const table = ladder.cards;
  if (table === undefined) throw new Error("the ladder has no cards");
  return { ...ladder, cards: { ...table, ...change } };
}

describe("assertLadder", () => {
  const base = PLACEHOLDER_LADDER;
  const leg = (venue: string, average = 50, checkoutRate = 0.2) => ({
    venue,
    strength: { average, checkoutRate },
  });
  /** The ladder with one leg changed. */
  const change = (index: number, more: Partial<LadderLeg>): Ladder => ({
    ...base,
    legs: base.legs.map((l, i) => (i === index ? { ...l, ...more } : l)),
  });
  /** The ladder with one venue's regulars changed. */
  const pool = (index: number, regulars: readonly string[]): Ladder => ({
    ...base,
    venues: base.venues.map((v, i) => (i === index ? { ...v, regulars } : v)),
  });
  const bad: [string, Ladder][] = [
    ["no legs", { ...base, legs: [] }],
    ["a bad ID", { ...base, id: "Not An ID" }],
    ["a venue twice", { ...base, venues: [...base.venues, { id: "back-room", name: "Again" }] }],
    ["an unknown venue", { ...base, legs: [...base.legs, leg("moon")] }],
    ["a venue that comes back", { ...base, legs: [...base.legs, leg("back-room")] }],
    ["a venue skipped", { ...base, legs: [leg("back-room"), leg("ski-lodge")] }],
    ["a venue without legs", { ...base, legs: [leg("back-room"), leg("harbour-bar")] }],
    ["a first leg elsewhere", { ...base, legs: [leg("harbour-bar"), leg("ski-lodge")] }],
    ["an average out of range", { ...base, legs: [leg("back-room", 200), ...base.legs.slice(1)] }],
    ["a checkout rate of 1", { ...base, legs: [leg("back-room", 50, 1), ...base.legs.slice(1)] }],
    [
      "a rival no stronger than the leg's own opponent",
      change(3, { rival: legOf(PLACEHOLDER_LADDER, 3).strength }),
    ],
    ["a rival who finishes worse", change(3, { rival: { average: 90, checkoutRate: 0.1 } })],
    ["a rival at a boss's leg", change(2, { rival: { average: 90, checkoutRate: 0.5 } })],
    ["somebody who isn't in the cast", change(2, { waiting: ["nobody"] })],
    ["a regular who isn't in the cast", pool(0, ["regular", "nobody"])],
    ["a regular listed twice", pool(0, ["regular", "regular", "pool-shark"])],
    ["a leg nobody waits at", change(2, { waiting: [] })],
    ["somebody who waits at two legs", change(5, { waiting: ["harbourmaster", "landlady"] })],
    ["somebody who waits at a leg twice", change(2, { waiting: ["landlady", "landlady"] })],
    ["a boss among the regulars", pool(0, ["regular", "pool-shark", "harbourmaster"])],
    ["a venue's other boss among the regulars", pool(0, ["regular", "pool-shark", "quiz-host"])],
    ["a venue with fewer regulars than its legs need", pool(0, ["regular"])],
    [
      "a venue whose regulars may all have been met before",
      pool(1, [...(base.venues[0]?.regulars ?? []), "deckhand", "net-mender"]),
    ],
    ["part of a purse", change(2, { purse: 1.5 })],
    ["a purse past the top", change(2, { purse: 10_001 })],
    ["a purse on a leg with cards", change(3, { purse: 10 })],
    ["a leg that always has a hazard its venue doesn't", change(12, { hazards: ["thin-air"] })],
    [
      "a leg that always has more hazards than fit",
      change(2, { hazards: ["jukebox", "last-call"] }),
    ],
    ["rivals without cards", withoutCards(base)],
    ["a card with no twists", cards(base, { safer: { twists: [], gold: 10 } })],
    [
      "a card with a twist twice",
      cards(base, { safer: { twists: ["happy-hour", "happy-hour"], gold: 10 } }),
    ],
    ["a card with a bad twist ID", cards(base, { safer: { twists: ["Happy Hour"], gold: 10 } })],
    [
      "a safer card that may have no twist left once the riskier one has drawn",
      cards(base, { safer: { twists: ["quiet-night"], gold: 10 } }),
    ],
    [
      "extra gold for a twist the card can't carry",
      cards(base, { safer: { twists: ["happy-hour"], gold: 10, extra: { "long-night": 5 } } }),
    ],
    [
      "part of a gold extra",
      cards(base, { safer: { twists: ["happy-hour"], gold: 10, extra: { "happy-hour": 1.5 } } }),
    ],
    [
      "extra gold taken away",
      cards(base, { safer: { twists: ["happy-hour"], gold: 10, extra: { "happy-hour": -1 } } }),
    ],
    [
      "a card whose extra takes it past the top",
      cards(base, { safer: { twists: ["happy-hour"], gold: 9_999, extra: { "happy-hour": 2 } } }),
    ],
    ["a card paying part of a gold", cards(base, { safer: { twists: ["happy-hour"], gold: 1.5 } })],
    ["a card taking gold", cards(base, { safer: { twists: ["happy-hour"], gold: -1 } })],
    [
      "a card paying past the top",
      cards(base, { riskier: { twists: ["long-night"], gold: 10_001 } }),
    ],
    [
      "a roll upside down",
      cards(base, { rolls: { "bounty-segment": { segment: { min: 20, max: 1 } } } }),
    ],
    [
      "a roll of part numbers",
      cards(base, { rolls: { "bounty-segment": { segment: { min: 1.5, max: 20 } } } }),
    ],
    [
      "a blank name",
      { ...base, venues: base.venues.map((v, i) => (i === 0 ? { ...v, name: " " } : v)) },
    ],
  ];
  const hazards = (h: VenueHazards): Ladder => ({
    ...base,
    venues: base.venues.map((v, i) => (i === 0 ? { ...v, hazards: h } : v)),
  });
  bad.push(
    [
      "a hazard listed twice",
      hazards({ pool: ["power-cut", "power-cut"], perLeg: 1, maxLevel: 2 }),
    ],
    ["a bad hazard ID", hazards({ pool: ["Power Cut"], perLeg: 1, maxLevel: 2 })],
    [
      "more hazards a leg than the pool has",
      hazards({ pool: ["power-cut"], perLeg: 2, maxLevel: 2 }),
    ],
    ["a part of a hazard a leg", hazards({ pool: ["power-cut"], perLeg: 0.5, maxLevel: 2 })],
    ["a hazard cap past the top level", hazards({ pool: ["power-cut"], perLeg: 1, maxLevel: 7 })],
    ["a negative hazard cap", hazards({ pool: ["power-cut"], perLeg: 1, maxLevel: -1 })],
  );
  for (const [what, ladder] of bad) {
    it(`rejects ${what}`, () => {
      expect(() => assertLadder(ladder)).toThrow(RangeError);
    });
  }
});
