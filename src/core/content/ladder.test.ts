import { describe, expect, it } from "vitest";
import { FIXTURE_CONTENT, FIXTURE_FACTORIES } from "./fixtures";
import { GAME_CONTENT } from "./game";
import {
  assertLadder,
  assertLadderContent,
  drawHazards,
  type Ladder,
  LEAGUE_FINAL_HAZARDS,
  legOf,
  opponentById,
  PLACEHOLDER_LADDER,
  type VenueHazards,
  venueOf,
} from "./ladder";
import { loadContent } from "./registry";
import { VENUE_HAZARD_CONTENT } from "./venue-hazards";

describe("the placeholder ladder", () => {
  it("has 9 legs across 3 venues, 3 at each, in order", () => {
    assertLadder(PLACEHOLDER_LADDER);
    expect(PLACEHOLDER_LADDER.legs).toHaveLength(9);
    expect(PLACEHOLDER_LADDER.venues.map((v) => v.id)).toEqual([
      "back-room",
      "harbour-bar",
      "ski-lodge",
    ]);
    expect(PLACEHOLDER_LADDER.legs.map((_, i) => venueOf(PLACEHOLDER_LADDER, i).index)).toEqual([
      0, 0, 0, 1, 1, 1, 2, 2, 2,
    ]);
  });

  it("finds every opponent by the ID saves name them by, their own leg's and the rivals'", () => {
    for (const { opponent, rival } of PLACEHOLDER_LADDER.legs) {
      expect(opponentById(PLACEHOLDER_LADDER, opponent.id)).toBe(opponent);
      if (rival !== undefined) expect(opponentById(PLACEHOLDER_LADDER, rival.id)).toBe(rival);
    }
    expect(() => opponentById(PLACEHOLDER_LADDER, "nobody")).toThrow(/no opponent nobody/);
  });

  it("puts a stronger opponent at every leg", () => {
    const profiles = PLACEHOLDER_LADDER.legs.map((l) => l.opponent.profile);
    for (let i = 1; i < profiles.length; i++) {
      const [before, after] = [profiles[i - 1], profiles[i]];
      expect(after?.average).toBeGreaterThan(before?.average ?? Number.POSITIVE_INFINITY);
      expect(after?.checkoutRate).toBeGreaterThan(before?.checkoutRate ?? 1);
    }
    const names = PLACEHOLDER_LADDER.legs.map((l) => l.opponent.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("gives every venue a pool of the game's hazards, more of them and higher caps further up", () => {
    assertLadderContent(PLACEHOLDER_LADDER, GAME_CONTENT);
    const hazards = PLACEHOLDER_LADDER.venues.map((v) => v.hazards);
    expect(hazards.map((h) => h?.perLeg)).toEqual([1, 2, 2]);
    expect(hazards.map((h) => h?.maxLevel)).toEqual([2, 3, 4]);
    // Every one of the twelve hazards turns up somewhere, the League Final's pool included.
    const all = new Set([...hazards.flatMap((h) => h?.pool ?? []), ...LEAGUE_FINAL_HAZARDS.pool]);
    expect([...all].sort()).toEqual(
      GAME_CONTENT.ofKind("hazard")
        .map((d) => d.id)
        .sort(),
    );
  });

  it("gives every venue one or two hazards of its own", () => {
    const own = new Set(VENUE_HAZARD_CONTENT.map((d) => d.id));
    const pools = PLACEHOLDER_LADDER.venues.map((v) => v.hazards?.pool ?? []);
    const signatures = [...pools, LEAGUE_FINAL_HAZARDS.pool].map((pool) =>
      pool.filter((id) => own.has(id)),
    );
    expect(signatures).toEqual([
      ["jukebox", "smoke-bank"],
      ["heavy-swell"],
      ["iced-rings", "thin-air"],
      // The jukebox comes along to the final.
      ["spotlight", "jukebox"],
    ]);
  });

  it("has a pool ready for the League Final that a ladder with the venue accepts", () => {
    const last: Ladder = {
      ...PLACEHOLDER_LADDER,
      venues: PLACEHOLDER_LADDER.venues.map((v, i, all) =>
        i === all.length - 1 ? { ...v, hazards: LEAGUE_FINAL_HAZARDS } : v,
      ),
    };
    expect(() => assertLadder(last)).not.toThrow();
    expect(() => assertLadderContent(last, GAME_CONTENT)).not.toThrow();
    const drawn = drawHazards(last, "final", 8);
    expect(drawn).toHaveLength(2);
    for (const id of drawn) expect(LEAGUE_FINAL_HAZARDS.pool).toContain(id);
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
    const only = (pool: string[]): Ladder => {
      // Without the cards, whose twists the fixtures don't have.
      const { cards: _, ...ladder } = withPool(pool);
      return {
        ...ladder,
        venues: ladder.venues.map((v, i) => (i === 0 ? v : { id: v.id, name: v.name })),
      };
    };
    expect(() => assertLadderContent(only(["test-fog"]), fixtures)).not.toThrow();
    expect(() => assertLadderContent(only(["test-wide-treble"]), fixtures)).toThrow(/no hazard/);
  });

  it("offers a stronger rival at every leg from the second venue on, with cards of the game's twists", () => {
    const rivals = PLACEHOLDER_LADDER.legs.map((l) => l.rival !== undefined);
    expect(rivals).toEqual([false, false, false, true, true, true, true, true, true]);
    for (const leg of PLACEHOLDER_LADDER.legs) {
      if (leg.rival === undefined) continue;
      expect(leg.rival.profile.average).toBeGreaterThan(leg.opponent.profile.average);
      expect(leg.rival.profile.checkoutRate).toBeGreaterThan(leg.opponent.profile.checkoutRate);
    }
    const names = PLACEHOLDER_LADDER.legs.flatMap((l) => [l.opponent.name, l.rival?.name ?? []]);
    expect(new Set(names.flat()).size).toBe(names.flat().length);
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

  it("names leg and venue lookups past the end", () => {
    expect(() => legOf(PLACEHOLDER_LADDER, 9)).toThrow(RangeError);
    expect(() => venueOf(PLACEHOLDER_LADDER, -1)).toThrow(RangeError);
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
    opponent: { id: "someone", name: "Someone", profile: { average, checkoutRate } },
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
      {
        ...base,
        legs: base.legs.map((l, i) =>
          i === 3 ? { ...l, rival: { ...l.opponent, id: "twin", name: "Twin" } } : l,
        ),
      },
    ],
    [
      "a rival who finishes worse",
      {
        ...base,
        legs: base.legs.map((l, i) =>
          i === 3
            ? {
                ...l,
                rival: { id: "slow", name: "Slow", profile: { average: 90, checkoutRate: 0.1 } },
              }
            : l,
        ),
      },
    ],
    [
      "a rival with a blank name",
      {
        ...base,
        legs: base.legs.map((l, i) => (i === 3 ? { ...l, rival: { ...l.rival, name: "" } } : l)),
      } as Ladder,
    ],
    [
      "an opponent with a bad ID",
      {
        ...base,
        legs: base.legs.map((l, i) =>
          i === 0 ? { ...l, opponent: { ...l.opponent, id: "The Regular" } } : l,
        ),
      },
    ],
    [
      "one ID for two different opponents",
      {
        ...base,
        legs: base.legs.map((l, i) =>
          i === 1 ? { ...l, opponent: { ...l.opponent, id: "regular" } } : l,
        ),
      },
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
      cards(base, { safer: { twists: ["long-night"], gold: 10 } }),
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
      {
        ...base,
        legs: [
          {
            venue: "back-room",
            opponent: { id: "blank", name: " ", profile: { average: 50, checkoutRate: 0.2 } },
          },
          ...base.legs.slice(1),
        ],
      },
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
