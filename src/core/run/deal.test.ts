import { describe, expect, it, vi } from "vitest";
import { BOSS_RULE_FACTORIES } from "../content/boss-rules";
import { type Character, characterOf } from "../content/cast";
import { GAME_CONTENT } from "../content/game";
import { HAZARD_FACTORIES } from "../content/hazards";
import { type Ladder, PLACEHOLDER_LADDER } from "../content/ladder";
import { QUIRK_FACTORIES } from "../content/quirks";
import { type ContentRegistry, loadContent } from "../content/registry";
import type { ContentDef } from "../content/schema";
import { TWIST_FACTORIES } from "../content/twists";
import { UPGRADE_FACTORIES } from "../content/upgrade-factories";
import { VISIT_FACTORIES } from "../content/visit-factories";
import { legWon } from "../meta/fixtures";
import { autoplayInput } from "./autoplay";
import { drawChoice, type OpponentCard } from "./choice";
import { dealKey, dealLeg, hazardsInPlay, legNumbers } from "./deal";
import { type RunState, runStats } from "./run";
import { checksumOf, decodeRunSave, encodeRunSave, SAVE_FORMAT, SAVE_VERSION } from "./save";
import { type RunSession, resumeRunSession, startRunSession } from "./session";

/**
 * What a leg is dealt, and what a save of it is held to: exactly its own draw while the tables are
 * the ones that dealt it, and what the content allows once they have changed.
 */

const LADDER = PLACEHOLDER_LADDER;
const STEP = 1000 / 60;
const TWISTS = GAME_CONTENT.ofKind("twist").map((d) => d.id);
const cards = LADDER.cards;
if (cards === undefined) throw new Error("the ladder has no cards");

/** The game's content with some effects' numbers changed, by content ID. */
function withNumbers(numbers: Record<string, Record<string, number>>): ContentRegistry {
  return contentOf(
    GAME_CONTENT.all.map((d) => ({
      ...d,
      effect: { ...d.effect, numbers: { ...d.effect.numbers, ...numbers[d.id] } },
    })),
  );
}

function contentOf(defs: readonly ContentDef[]): ContentRegistry {
  return loadContent(defs, [
    ...HAZARD_FACTORIES,
    ...TWIST_FACTORIES,
    ...QUIRK_FACTORIES,
    ...BOSS_RULE_FACTORIES,
    ...UPGRADE_FACTORIES,
    ...VISIT_FACTORIES,
  ]);
}

/** Tables a later balance pass might leave, in every way the next tasks will change them. */
const LATER: { ladder: Ladder; content: ContentRegistry } = {
  ladder: {
    ...LADDER,
    venues: LADDER.venues.map((v) =>
      v.id === "harbour-bar"
        ? {
            ...v,
            regulars: ["lamp-keeper", "deckhand", "ferry-captain", "net-mender"],
            hazards: {
              pool: ["last-call", "power-cut", "shuffled-numbers"],
              perLeg: 1,
              maxLevel: 5,
            },
          }
        : v,
    ),
    // The fourth leg is as hard as the fifth was, and the other way round.
    legs: LADDER.legs.map((leg, i) => LADDER.legs[i === 3 ? 4 : i === 4 ? 3 : i] ?? leg),
    cards: {
      ...cards,
      riskier: { twists: ["short-leg", "long-night"], gold: 55 },
      safer: { twists: ["bounty-segment"], gold: 5 },
      rolls: { "bounty-segment": { segment: { min: 15, max: 20 } } },
    },
  },
  content: withNumbers({
    "long-night": { startScore: 601 },
    "happy-hour": { visits: 3 },
    "closing-time": { ms: 7000 },
    "head-start": { points: 100 },
    "stay-on": { points: 140 },
    "quiet-night": { width: 0.6 },
    "rowdy-house": { gold: 3, sway: 1.8 },
    "bounty-segment": { gold: 9 },
    "spinning-board": { degPerSecond: 20, visitsPerLevel: 3 },
    "sticky-floor": { lagMsPerLevel: 150, visitsPerLevel: 1 },
    "unlucky-number": { segment: 7 },
    "same-old-double": { segment: 8 },
    "shuts-number": { hits: 3 },
  }),
};

const won = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null };

/** A run of `seed` waiting at its fourth leg's cards, dealt from today's tables. */
function atCards(seed: string): RunState {
  const { run } = startRunSession(seed, { ladder: LADDER });
  return {
    ...run,
    leg: 3,
    results: [0, 1, 2].map((leg) => ({ leg, ...won })),
    ...dealLeg(LADDER, GAME_CONTENT, seed, 3),
  };
}

/** The first seed whose fourth leg offers `twist`, and the card it is on. */
function seedWith(twist: string): { seed: string; risk: "riskier" | "safer" } {
  for (let n = 0; n < 500; n++) {
    const choice = drawChoice(LADDER, `deal-${n}`, 3);
    for (const risk of ["riskier", "safer"] as const) {
      if (choice?.[risk].twist.id === twist) return { seed: `deal-${n}`, risk };
    }
  }
  throw new Error(`no seed offers ${twist}`);
}

/** A leg under `twist`, dealt today and played for `steps`. */
function playing(twist: string, steps: number): RunSession {
  const { seed, risk } = seedWith(twist);
  const session = resumeRunSession({ run: atCards(seed), leg: null }, { ladder: LADDER });
  session.choose(risk);
  session.nextLeg();
  for (let i = 0; i < steps; i++) session.step(autoplayInput(session), STEP);
  return session;
}

/** Where the leg's next darts land, to its end or for 30 of them. */
function landings(session: RunSession): string[] {
  const darts: string[] = [];
  for (let i = 0; i < 60_000 && session.state.phase !== "leg-over" && darts.length < 30; i++) {
    for (const event of session.step(autoplayInput(session), STEP).events) {
      if (event.type === "landed") {
        const { landing, hit } = event.dart;
        darts.push(`${hit.ring} ${landing.x} ${landing.y} ${JSON.stringify(event.rewards)}`);
      }
    }
  }
  return darts;
}

/** A save file with `data` as it is, and a checksum that matches it. */
function file(data: unknown): string {
  const checksum = checksumOf(SAVE_FORMAT, SAVE_VERSION, JSON.stringify(data));
  return JSON.stringify({ format: SAVE_FORMAT, version: SAVE_VERSION, checksum, data });
}

describe("the deal", () => {
  it("draws the same leg from the same tables as when this was written", () => {
    // A small ladder of its own, so a balance pass doesn't move it. If this fails, the draw itself
    // or the numbers a leg starts with changed: raise `DRAW_EDITION` in deal.ts, so saved legs
    // aren't held to the new ones, and update them here.
    const ladder: Ladder = {
      ...LADDER,
      venues: [
        {
          id: "hall",
          name: "The Hall",
          regulars: ["regular", "pool-shark", "net-mender", "ferry-captain"],
          hazards: { pool: ["power-cut", "last-call", "sticky-floor"], perLeg: 2, maxLevel: 2 },
        },
      ],
      legs: [
        {
          venue: "hall",
          strength: { average: 50, checkoutRate: 0.2 },
          rival: { average: 60, checkoutRate: 0.3 },
        },
        {
          venue: "hall",
          strength: { average: 55, checkoutRate: 0.25 },
          waiting: ["landlady"],
          purse: 30,
          hazards: ["sticky-floor"],
        },
      ],
      cards: {
        riskier: { twists: ["long-night", "stay-on", "bounty-segment"], gold: 40 },
        safer: {
          twists: ["bounty-segment", "stay-on", "happy-hour"],
          gold: 10,
          extra: { "stay-on": 3 },
        },
        rolls: { "bounty-segment": { segment: { min: 1, max: 20 } } },
      },
    };
    const drawn = [0, 1, 2, 3].map((n) => {
      const { hazards, choice } = dealLeg(ladder, GAME_CONTENT, `pin-${n}`, 0);
      const card = (c?: OpponentCard) =>
        `${c?.opponent} ${c?.average} ${c?.quirk} ${c?.twist.id} ${Object.values(c?.twist.numbers ?? {}).join()} ${c?.gold}`;
      return [hazards.join(), card(choice?.riskier), card(choice?.safer)].join(" | ");
    });
    // The numbers each of those legs would start with on its riskier card, by effect. The content
    // is pinned too, so tuning it doesn't move them.
    const content = withNumbers({
      "power-cut": { cap: 3, visitsPerLevel: 2, flickerPerLevel: 0.3 },
      "last-call": { cap: 3, visitsPerLevel: 2, factor: 0.8 },
      "sticky-floor": { cap: 3, visitsPerLevel: 2, lagMsPerLevel: 120 },
      "long-night": { startScore: 701 },
      "stay-on": { points: 100 },
      "bounty-segment": { segment: 20, gold: 4, score: 0 },
      "quiet-night": { width: 0.75 },
      "slow-starter": { visits: 3, cold: 1.5, warm: 0.9 },
      closer: { from: 170, scatter: 0.8 },
    });
    const numbers = [0, 1, 2, 3].map((n) => {
      const seed = `pin-${n}`;
      const dealt = dealLeg(ladder, content, seed, 0);
      const choice = dealt.choice && { ...dealt.choice, picked: "riskier" as const };
      const run = { ...startRunSession(seed, { ladder }).run, ...dealt, choice };
      return legNumbers(run, ladder, content);
    });
    const powerCut = { cap: 2, visitsPerLevel: 2, flickerPerLevel: 0.3 };
    const lastCall = { cap: 2, visitsPerLevel: 2, factor: 0.8 };
    const stickyFloor = { cap: 2, visitsPerLevel: 2, lagMsPerLevel: 120 };
    const closer = { from: 170, scatter: 0.8 };
    expect(numbers).toEqual([
      {
        "power-cut": powerCut,
        "last-call": lastCall,
        "stay-on": { points: 100 },
        "slow-starter": { visits: 3, cold: 1.5, warm: 0.9 },
      },
      {
        closer,
        "last-call": lastCall,
        "sticky-floor": stickyFloor,
        "bounty-segment": { segment: 10, gold: 4, score: 0 },
      },
      {
        closer,
        "power-cut": powerCut,
        "sticky-floor": stickyFloor,
        "long-night": { startScore: 701 },
      },
      {
        closer,
        "power-cut": powerCut,
        "last-call": lastCall,
        "bounty-segment": { segment: 18, gold: 4, score: 0 },
      },
    ]);
    // Somebody's habit brings its own numbers along.
    const habit = dealLeg(ladder, content, "pin-1", 0);
    const second = {
      ...startRunSession("pin-1", { ladder }).run,
      ...habit,
      choice: habit.choice && { ...habit.choice, picked: "safer" as const },
    };
    expect(legNumbers(second, ladder, content)).toMatchObject({
      "same-old-double": { segment: 16 },
      "happy-hour": {},
    });
    // The leg with one opponent, who always waits there, and its hazard that is always there.
    expect(dealLeg(ladder, content, "pin-0", 1)).toMatchObject({
      foe: {
        opponent: "landlady",
        average: 55,
        checkoutRate: 0.25,
        quirk: "last-orders",
        gold: 30,
      },
      choice: null,
      hazards: ["last-call", "sticky-floor"],
    });
    // A twist that clears the hazards leaves them out of the leg's numbers.
    const cleared: RunState = {
      ...startRunSession("pin-0", { ladder }).run,
      ...dealLeg(ladder, content, "pin-0", 0),
    };
    if (cleared.choice === null) throw new Error("the leg has no cards");
    const quiet = {
      ...cleared.choice,
      riskier: {
        ...cleared.choice.riskier,
        quirk: null,
        twist: { id: "quiet-night", numbers: {} },
      },
      picked: "riskier" as const,
    };
    expect(legNumbers({ ...cleared, choice: quiet }, ladder, content)).toEqual({
      "quiet-night": { width: 0.75 },
    });
    expect(drawn).toEqual([
      "power-cut,last-call | pool-shark 60 slow-starter stay-on  40 | ferry-captain 50 closer bounty-segment 19 10",
      "last-call,sticky-floor | ferry-captain 60 closer bounty-segment 10 40 | regular 50 same-old-double happy-hour  10",
      "power-cut,sticky-floor | ferry-captain 60 closer long-night  40 | net-mender 50 shuts-number happy-hour  10",
      "power-cut,last-call | ferry-captain 60 closer bounty-segment 18 40 | net-mender 50 shuts-number stay-on  13",
    ]);
  });

  it("deals a boss's leg one of its two bosses, always with their rule and the hazards it always has", () => {
    const last = LADDER.legs.length - 1;
    const legs = Array.from({ length: 20 }, (_, n) =>
      dealLeg(LADDER, GAME_CONTENT, `boss-${n}`, last),
    );
    const rules: Record<string, string> = {
      chairwoman: "any-other-business",
      "rule-keeper": "seconded",
    };
    for (const { foe, choice, hazards } of legs) {
      expect(choice).toBeNull();
      expect(foe).toEqual({
        opponent: foe?.opponent,
        ...LADDER.legs[last]?.strength,
        quirk: rules[foe?.opponent ?? ""],
        gold: LADDER.legs[last]?.purse,
      });
      expect(hazards).toContain("spotlight");
    }
    expect(new Set(legs.map((l) => l.foe?.opponent))).toEqual(new Set(Object.keys(rules)));
  });

  it("puts nobody at a venue's end whom the run met there as a regular, before they were a boss", () => {
    // The Harbour Bar's last leg, with Osric met on the way to it.
    const met = [legWon({ leg: 3 }, { opponent: "tide-caller" })];
    for (let n = 0; n < 20; n++) {
      const { foe } = dealLeg(LADDER, GAME_CONTENT, `met-${n}`, 5, met);
      expect(foe).toMatchObject({ opponent: "harbourmaster", quirk: "closed-for-inspection" });
    }
  });

  it("names the tables by everything a leg is dealt from, and by nothing else", () => {
    const today = dealKey(LADDER, GAME_CONTENT);
    expect(today).toMatch(/^[0-9a-f]{8}$/);
    const change = (over: Partial<Ladder>): string => dealKey({ ...LADDER, ...over }, GAME_CONTENT);
    const venues = (hazards: object) =>
      change({
        venues: LADDER.venues.map((v, i) =>
          i === 0 && v.hazards ? { ...v, hazards: { ...v.hazards, ...hazards } } : v,
        ),
      });
    const others = {
      "a hazard pool": venues({ pool: ["last-call", "power-cut"] }),
      "a venue's cap": venues({ maxLevel: 3 }),
      "hazards a leg": venues({ perLeg: 2 }),
      "a card pool": change({
        cards: { ...cards, safer: { ...cards.safer, twists: ["happy-hour"] } },
      }),
      "a card's gold": change({ cards: { ...cards, safer: { ...cards.safer, gold: 11 } } }),
      "a twist's extra gold": change({
        cards: { ...cards, riskier: { ...cards.riskier, extra: {} } },
      }),
      "a leg's strength": change({ legs: LATER.ladder.legs }),
      "who plays at a venue": change({
        venues: LADDER.venues.map((v, i) =>
          i === 0 ? { ...v, regulars: [...(v.regulars ?? []), "vice-chair"] } : v,
        ),
      }),
      "a boss's purse": change({
        legs: LADDER.legs.map((l, i) => (i === 2 ? { ...l, purse: 51 } : l)),
      }),
      "a habit's numbers": dealKey(LADDER, withNumbers({ "unlucky-number": { segment: 7 } })),
      "a roll": change({ cards: { ...cards, rolls: LATER.ladder.cards?.rolls ?? {} } }),
      "a hazard's numbers": dealKey(LADDER, withNumbers({ "last-call": { factor: 0.7 } })),
      "a twist's numbers": dealKey(LADDER, withNumbers({ "stay-on": { points: 120 } })),
    };
    for (const [what, key] of Object.entries(others)) expect(key, what).not.toBe(today);
    expect(new Set(Object.values(others)).size).toBe(Object.keys(others).length);
    // Names and upgrades aren't dealt: they may change under a leg in play.
    expect(change({ venues: LADDER.venues.map((v) => ({ ...v, name: "Elsewhere" })) })).toBe(today);
    expect(dealKey(LADDER, withNumbers({ "chalked-fingers": { factor: 0.5 } }))).toBe(today);
  });

  it("names the people by their habit and their lean too, and by nothing else", async () => {
    /** The key when somebody of the cast is as `change` makes them. */
    const keyWith = async (id: string, change: Partial<Character>): Promise<string> => {
      vi.resetModules();
      vi.doMock("../content/cast", async (original) => {
        const cast = await original<typeof import("../content/cast")>();
        const find = (who: string | undefined): Character | null => {
          const found = cast.findCharacter(who);
          return found && who === id ? { ...found, ...change } : found;
        };
        return { ...cast, findCharacter: find };
      });
      try {
        return (await import("./deal")).dealKey(LADDER, GAME_CONTENT);
      } finally {
        vi.doUnmock("../content/cast");
        vi.resetModules();
      }
    };
    const today = dealKey(LADDER, GAME_CONTENT);
    expect(characterOf("jukebox-man")).toMatchObject({ lean: "scorer" });
    expect(await keyWith("jukebox-man", {})).toBe(today);
    expect(await keyWith("jukebox-man", { about: "Nobody knows.", role: "The other one" })).toBe(
      today,
    );
    const others = [
      await keyWith("jukebox-man", { lean: "finisher" }),
      await keyWith("quiz-setter", { lean: "scorer" }),
      await keyWith("jukebox-man", { quirk: "copycat" }),
      await keyWith("jukebox-man", { quirk: "unlucky-number" }),
    ];
    expect(new Set([today, ...others]).size).toBe(others.length + 1);
  });

  it("leaves out everybody the run has met, also when a leg was lost and played again", () => {
    // The leg before was dealt from other tables, by which it was against somebody of this leg's.
    const at = 4;
    const { choice } = dealLeg(LADDER, GAME_CONTENT, "met", at);
    if (choice === null) throw new Error("the fifth leg has no cards");
    const next = choice.riskier.opponent;
    const leg = (index: number, won: boolean) =>
      legWon({ leg: index, won }, { opponent: index === at - 1 ? next : `other-${index}` });
    const legs = Array.from({ length: at }, (_, i) => leg(i, true));
    const straight = dealLeg(LADDER, GAME_CONTENT, "met", at, legs);
    const faces = [straight.choice?.riskier.opponent, straight.choice?.safer.opponent];
    expect(faces).not.toContain(next);
    // With an early loss among the results, the same people were met.
    expect(dealLeg(LADDER, GAME_CONTENT, "met", at, [leg(0, false), ...legs])).toEqual(straight);
  });

  it("gives a leg's hazards the venue's cap, and its twist the number its card rolled", () => {
    const { seed, risk } = seedWith("bounty-segment");
    const run = atCards(seed);
    expect(legNumbers(run, LADDER, GAME_CONTENT)).toEqual(
      Object.fromEntries(
        run.hazards.map((id) => [id, { ...GAME_CONTENT.get(id).effect.numbers, cap: 3 }]),
      ),
    );
    const choice = run.choice && { ...run.choice, picked: risk };
    const numbers = legNumbers({ ...run, choice }, LADDER, GAME_CONTENT);
    expect(numbers["bounty-segment"]).toEqual({
      gold: 4,
      score: 0,
      ...choice?.[risk].twist.numbers,
    });
  });

  it("plays Quiet Night's leg without the hazards it was dealt, which the run keeps", () => {
    const session = playing("quiet-night", 200);
    expect(session.run.hazards).toHaveLength(2);
    expect(hazardsInPlay(session.run, GAME_CONTENT)).toEqual([]);
    const { quirk } = session.foe;
    expect(Object.keys(session.save().leg?.numbers ?? {})).toEqual(
      ["quiet-night", quirk ?? []].flat(),
    );
    expect(() => decodeRunSave(encodeRunSave(session.save()), LADDER)).not.toThrow();
  });
});

describe("a run won before the ladder grew", () => {
  const LAST = LADDER.legs.length - 1;
  /** Somebody new who always waits at each of the two legs the ladder has more here. */
  const NEW = ["raffle-seller", "quiz-setter"];
  /** The ladder with two legs more, at a venue of their own. */
  const LONGER: Ladder = {
    ...LADDER,
    venues: [
      ...LADDER.venues.map((v) => ({
        ...v,
        regulars: (v.regulars ?? []).filter((id) => !NEW.includes(id)),
      })),
      { id: "town-hall", name: "The Town Hall" },
    ],
    legs: [
      ...LADDER.legs,
      ...NEW.map((id) => ({
        venue: "town-hall",
        strength: { average: 90, checkoutRate: 0.45 },
        waiting: [id],
      })),
    ],
  };
  const wonAt = (leg: number): RunState => {
    const { run } = startRunSession("won", { ladder: LADDER });
    const dealt = dealLeg(LADDER, GAME_CONTENT, "won", leg);
    return {
      ...run,
      leg,
      status: "won",
      results: Array.from({ length: leg + 1 }, (_, i) => ({ ...won, leg: i })),
      ...dealt,
      choice: dealt.choice && { ...dealt.choice, picked: "safer" },
    };
  };

  it("stays won on the longer ladder, with the legs and venues it was won on", () => {
    const run = wonAt(LAST);
    const text = encodeRunSave({ run, leg: null });
    expect(decodeRunSave(text, LADDER).run).toEqual(run);
    const read = decodeRunSave(text, LONGER);
    expect(read).toEqual({ run: { ...run, deal: null }, leg: null });
    expect(runStats(read.run, LONGER)).toEqual(runStats(run, LADDER));
    expect(runStats(read.run, LONGER)).toMatchObject({ legs: 13, legsWon: 13, venues: 4 });
    // There is no next leg to go on to, so it can't be won a second time.
    const session = resumeRunSession(read, { ladder: LONGER });
    expect(session.between).toBe(true);
    expect(() => session.nextLeg()).toThrow(/no next leg/);
    // Saved again, and read again, it is the same.
    expect(decodeRunSave(encodeRunSave(session.save()), LONGER)).toEqual(read);
  });

  it("still has to have won every leg, and to end on the last one of the tables that dealt it", () => {
    const read = (run: RunState, ladder = LONGER) =>
      decodeRunSave(encodeRunSave({ run, leg: null }), ladder);
    const lost = { ...won, leg: LAST, won: false, checkout: null };
    const run = wonAt(LAST);
    expect(() => read({ ...run, results: [...run.results.slice(0, -1), lost] })).toThrow(
      /no spare leg/,
    );
    expect(() => read({ ...run, results: run.results.slice(1) })).toThrow(/results/);
    // Today's tables have thirteen legs, so a run they dealt isn't won after twelve.
    expect(() => read(wonAt(LAST - 1), LADDER)).toThrow(/a won run ends on the last leg/);
  });

  it("goes on up the longer ladder when it was still in play", () => {
    const run: RunState = { ...wonAt(LAST), status: "playing", results: wonAt(LAST - 1).results };
    const read = decodeRunSave(encodeRunSave({ run, leg: null }), LONGER);
    expect(runStats(read.run, LONGER)).toMatchObject({ status: "playing", legs: 15, venues: 5 });
  });
});

describe("a leg saved before the tables changed", () => {
  it.each(TWISTS)("goes on dart for dart from a save, today and after any change: %s", (twist) => {
    const straight = playing(twist, 500);
    const text = encodeRunSave(straight.save());
    const key = dealKey(LADDER, GAME_CONTENT);
    const saved = JSON.parse(text).data;
    expect(saved.run.deal).toBe(key);
    const next = landings(straight);
    expect(next.length).toBeGreaterThan(5);

    const today = resumeRunSession(decodeRunSave(text, LADDER), { ladder: LADDER });
    expect(encodeRunSave(today.save())).toBe(text);
    expect(landings(today)).toEqual(next);

    // The pools, caps, rewards, people, strengths and numbers are all others now.
    expect(dealKey(LATER.ladder, LATER.content)).not.toBe(key);
    const read = decodeRunSave(text, LATER.ladder, { content: LATER.content });
    expect(read.run).toMatchObject({ ...saved.run, deal: null });
    expect(read.leg?.numbers).toEqual(saved.leg.numbers);
    const later = resumeRunSession(read, LATER);
    expect(later.twist?.id).toBe(twist);
    // Saved again, it still says it came from other tables, and still loads.
    const again = encodeRunSave(later.save());
    expect(JSON.parse(again).data).toEqual({ ...saved, run: { ...saved.run, deal: null } });
    expect(decodeRunSave(again, LATER.ladder, { content: LATER.content })).toEqual(read);
    expect(landings(later)).toEqual(next);
  });

  it.each([
    ["tide-caller", "unlucky-number"],
    ["avalanche-warden", null],
  ] as const)("goes on as it was against a boss of today as a regular: %s", (opponent, quirk) => {
    // They sat on the riskier card, with the habit they had then or none.
    const { seed } = seedWith("bounty-segment");
    const run = atCards(seed);
    if (run.choice === null) throw new Error("the fourth leg has no cards");
    const riskier = { ...run.choice.riskier, opponent, quirk };
    const old = { ...run, choice: { ...run.choice, riskier }, deal: "00000000" };
    const waiting = decodeRunSave(encodeRunSave({ run: old, leg: null }), LADDER);
    const session = resumeRunSession(waiting, { ladder: LADDER });
    session.choose("riskier");
    session.nextLeg();
    for (let i = 0; i < 900; i++) session.step(autoplayInput(session), STEP);
    expect(session.card).toMatchObject({ opponent, quirk });
    expect(session.quirk?.id ?? null).toBe(quirk);
    expect(session.quirk?.rule ?? false).toBe(false);

    const loaded = resumeRunSession(decodeRunSave(encodeRunSave(session.save()), LADDER), {
      ladder: LADDER,
    });
    expect(loaded.save()).toEqual(session.save());
    const next = landings(session);
    expect(next.length).toBeGreaterThan(5);
    expect(landings(loaded)).toEqual(next);
  });

  it("pays the gold on its card, and deals the leg after it from the new tables", () => {
    const { seed, risk } = seedWith("rowdy-house");
    const run = atCards(seed);
    const text = encodeRunSave({ run, leg: null });
    const saved = decodeRunSave(text, LATER.ladder, { content: LATER.content });
    // The cards it was looking at are still the ones on offer.
    expect(saved.run.choice).toEqual(run.choice);
    const session = resumeRunSession(saved, LATER);
    session.choose(risk);
    session.nextLeg();
    // It starts now, so it is played with the new numbers.
    expect(session.save().leg?.numbers["rowdy-house"]).toEqual({ full: 100, gold: 3, sway: 1.8 });
    for (let i = 0; i < 60_000 && session.state.phase !== "leg-over"; i++) {
      session.step(autoplayInput(session), STEP);
    }
    if (session.run.status === "playing") {
      expect(session.run.gold).toBe(session.state.economy.gold + (run.choice?.[risk].gold ?? 0));
      expect(session.run).toMatchObject(
        dealLeg(LATER.ladder, LATER.content, seed, 4, session.run.results),
      );
    } else {
      expect(session.run.status).toBe("lost");
    }
  });

  it("keeps its cards when both have the same habit, as games before today's dealt them", () => {
    const run = atCards("same-habit");
    if (run.choice === null || run.deal === null) throw new Error("the leg has no cards");
    const { riskier, safer } = run.choice;
    const choice = {
      ...run.choice,
      riskier: { ...riskier, opponent: "regular", quirk: "seen-it-before" },
      safer: { ...safer, opponent: "ski-instructor", quirk: "seen-it-before" },
    };
    const before = { ...run, choice, deal: "0123abcd" };
    const { run: read } = decodeRunSave(encodeRunSave({ run: before, leg: null }), LADDER);
    expect(read.choice).toEqual(choice);
    const session = resumeRunSession({ run: read, leg: null }, { ladder: LADDER });
    session.choose("safer");
    session.nextLeg();
    expect(session.foe).toMatchObject({ opponent: "ski-instructor", quirk: "seen-it-before" });
    expect(session.quirk?.id).toBe("seen-it-before");
    const saved = session.save();
    expect(decodeRunSave(encodeRunSave(saved), LADDER)).toEqual(saved);
  });

  it("is held to its own draw by today's tables, and to what the content allows by others", () => {
    const { seed, risk } = seedWith("stay-on");
    const session = resumeRunSession({ run: atCards(seed), leg: null }, { ladder: LADDER });
    session.choose(risk);
    session.nextLeg();
    const data = JSON.parse(encodeRunSave(session.save())).data;
    const other = risk === "riskier" ? "safer" : "riskier";
    type Data = typeof data;
    const cases: [string, (d: Data) => void, RegExp | null][] = [
      ["another reward", (d) => (d.run.choice[risk].gold = 5000), null],
      ["another hazard", (d) => rename(d, d.run.hazards[0], "last-call"), null],
      ["no hazards", (d) => drop(d, ...d.run.hazards), null],
      ["no cards", (d) => without(d), null],
      ["an easier number", (d) => (d.leg.numbers["stay-on"].points = 60), null],
      ["a number out of range", (d) => (d.leg.numbers["stay-on"].points = 1), /points/],
      ["a number missing", (d) => delete d.leg.numbers["stay-on"].points, /points is missing/],
      ["a number too many", (d) => (d.leg.numbers["stay-on"].x = 1), /x isn't a known field/],
      ["a hazard past any cap", (d) => (d.leg.numbers[d.run.hazards[0]].cap = 99), /cap/],
      ["no numbers for a hazard", (d) => delete d.leg.numbers[d.run.hazards[0]], /is missing/],
      ["a hazard there isn't", (d) => rename(d, d.run.hazards[0], "fog"), /fog is no hazard/],
      ["an upgrade for a twist", (d) => (d.run.choice[other].twist.id = "fat-wire"), /no twist/],
      ["a roll its twist hasn't", (d) => (d.run.choice[other].twist.numbers = { x: 1 }), /x/],
      ["a stranger", (d) => (d.run.choice[other].opponent = "nobody"), /nobody/],
      ["a weaker opponent", (d) => (d.run.choice[other].average = 20), null],
      ["a strength nobody has", (d) => (d.run.choice[other].average = 500), /average/],
      ["a habit there isn't", (d) => (d.run.choice[other].quirk = "fog"), /fog is no quirk/],
      ["a hazard for a habit", (d) => (d.run.choice[other].quirk = "power-cut"), /no quirk/],
      ["no opponent at all", (d) => (d.run.choice = null), /either an opponent or two/],
      [
        "both an opponent and cards",
        (d) => (d.run.foe = { ...d.run.choice[risk], twist: undefined }),
        /either an opponent or two/,
      ],
      [
        "one twist on both cards",
        (d) => (d.run.choice[other].twist = { id: "stay-on", numbers: {} }),
        /both cards have the twist stay-on/,
      ],
      [
        "one opponent on both cards",
        (d) => (d.run.choice[other].opponent = d.run.choice[risk].opponent),
        /both cards are against/,
      ],
    ];
    expect(() => decodeRunSave(file(data), LADDER)).not.toThrow();
    for (const [what, change, message] of cases) {
      const copy = JSON.parse(JSON.stringify(data));
      change(copy);
      // Under the key of today's tables nothing of a deal can be another one.
      expect(() => decodeRunSave(file(copy), LADDER), `${what}, today`).toThrow();
      // Under other tables' the content's own limits hold.
      copy.run.deal = "00000000";
      const read = () => resumeRunSession(decodeRunSave(file(copy), LADDER), { ladder: LADDER });
      if (message === null) expect(read, `${what}, before`).not.toThrow();
      else expect(read, `${what}, before`).toThrow(message);
    }

    /** Takes effects out of the leg, wherever the save names them. */
    function drop(d: Data, ...ids: string[]): void {
      d.run.hazards = d.run.hazards.filter((id: string) => !ids.includes(id));
      for (const slots of [d.leg.numbers, d.leg.play.effects, d.leg.play.inForce]) {
        for (const id of ids) delete slots[id];
      }
    }

    /** Takes the leg's cards away, and its twist with them: one opponent is left. */
    function without(d: Data): void {
      drop(d, "stay-on");
      const { twist: _, ...foe } = d.run.choice[risk];
      d.run.foe = foe;
      d.run.choice = null;
    }

    /** Swaps the leg's hazard `from` for `to`, wherever the save names it. */
    function rename(d: Data, from: string, to: string): void {
      d.run.hazards = d.run.hazards.map((id: string) => (id === from ? to : id));
      const known = GAME_CONTENT.has(to) ? GAME_CONTENT.get(to).effect.numbers : {};
      delete d.leg.numbers[from];
      d.leg.numbers[to] = { ...known, cap: 3 };
      for (const slots of [d.leg.play.effects, d.leg.play.inForce]) {
        slots[to] = slots[from];
        delete slots[from];
      }
    }
  });

  it("says what is missing when a leg of today's tables has none of its hazards or cards", () => {
    const { seed } = seedWith("stay-on");
    const run = atCards(seed);
    const read = (change: Partial<RunState>) =>
      decodeRunSave(encodeRunSave({ run: { ...run, ...change }, leg: null }), LADDER);
    expect(() => read({ hazards: [] })).toThrow(/leg 4 has the hazards .*, not none/);
    const foe = { opponent: "regular", average: 50, checkoutRate: 0.2, quirk: null, gold: 0 };
    expect(() => read({ choice: null, foe })).toThrow(/this isn't who leg 4 is against/);
    expect(() => read({ choice: null })).toThrow(/either an opponent or two/);
    expect(() => read({ hazards: [], choice: null, foe, deal: null })).not.toThrow();
  });

  it("needs a migration when content a save can hold is gone, which loading it says", () => {
    const text = encodeRunSave(playing("stay-on", 300).save());
    const without = contentOf(GAME_CONTENT.all.filter((d) => d.id !== "stay-on"));
    const ladder: Ladder = {
      ...LADDER,
      cards: {
        ...cards,
        riskier: { twists: ["long-night"], gold: 40 },
        safer: { twists: ["happy-hour"], gold: 10 },
      },
    };
    expect(() => decodeRunSave(text, ladder, { content: without })).toThrow(/stay-on is no twist/);
  });
});
