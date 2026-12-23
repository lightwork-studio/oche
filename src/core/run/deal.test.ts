import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import { HAZARD_FACTORIES } from "../content/hazards";
import { type Ladder, PLACEHOLDER_LADDER } from "../content/ladder";
import { type ContentRegistry, loadContent } from "../content/registry";
import type { ContentDef } from "../content/schema";
import { TWIST_FACTORIES } from "../content/twists";
import { UPGRADE_FACTORIES } from "../content/upgrade-factories";
import { autoplayInput } from "./autoplay";
import { drawChoice } from "./choice";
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
  return loadContent(defs, [...HAZARD_FACTORIES, ...TWIST_FACTORIES, ...UPGRADE_FACTORIES]);
}

/** Tables a later balance pass might leave, in every way the next tasks will change them. */
const LATER: { ladder: Ladder; content: ContentRegistry } = {
  ladder: {
    ...LADDER,
    venues: LADDER.venues.map((v) =>
      v.id === "harbour-bar"
        ? {
            ...v,
            hazards: {
              pool: ["last-call", "power-cut", "shuffled-numbers"],
              perLeg: 1,
              maxLevel: 5,
            },
          }
        : v,
    ),
    // The fourth leg has the fifth's opponents, and the other way round.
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
  }),
};

const won = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null };

/** A run of `seed` waiting at its fourth leg's cards, dealt from today's tables. */
function atCards(seed: string): RunState {
  const { run } = startRunSession(seed, { ladder: LADDER });
  return {
    ...run,
    leg: 3,
    results: [won, won, won],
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
      venues: LADDER.venues.map((v) => ({
        ...v,
        hazards: { pool: ["power-cut", "last-call", "sticky-floor"], perLeg: 2, maxLevel: 2 },
      })),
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
      const { hazards, choice } = dealLeg(ladder, GAME_CONTENT, `pin-${n}`, 5);
      const card = (c?: { twist: { id: string; numbers: object }; gold: number }) =>
        `${c?.twist.id} ${Object.values(c?.twist.numbers ?? {}).join()} ${c?.gold}`;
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
    });
    const numbers = [0, 1, 2, 3].map((n) => {
      const seed = `pin-${n}`;
      const dealt = dealLeg(ladder, content, seed, 5);
      const choice = dealt.choice && { ...dealt.choice, picked: "riskier" as const };
      const run = { ...startRunSession(seed, { ladder }).run, leg: 5, ...dealt, choice };
      return legNumbers(run, ladder, content);
    });
    const powerCut = { cap: 2, visitsPerLevel: 2, flickerPerLevel: 0.3 };
    const lastCall = { cap: 2, visitsPerLevel: 2, factor: 0.8 };
    const stickyFloor = { cap: 2, visitsPerLevel: 2, lagMsPerLevel: 120 };
    expect(numbers).toEqual([
      { "last-call": lastCall, "sticky-floor": stickyFloor, "stay-on": { points: 100 } },
      { "power-cut": powerCut, "last-call": lastCall, "long-night": { startScore: 701 } },
      {
        "power-cut": powerCut,
        "sticky-floor": stickyFloor,
        "bounty-segment": { segment: 2, gold: 4, score: 0 },
      },
      { "power-cut": powerCut, "last-call": lastCall, "stay-on": { points: 100 } },
    ]);
    // A twist that clears the hazards leaves them out of the leg's numbers.
    const cleared: RunState = {
      ...startRunSession("pin-0", { ladder }).run,
      leg: 5,
      ...dealLeg(ladder, content, "pin-0", 5),
    };
    if (cleared.choice === null) throw new Error("the leg has no cards");
    const quiet = {
      ...cleared.choice,
      riskier: { ...cleared.choice.riskier, twist: { id: "quiet-night", numbers: {} } },
      picked: "riskier" as const,
    };
    expect(legNumbers({ ...cleared, choice: quiet }, ladder, content)).toEqual({
      "quiet-night": { width: 0.75 },
    });
    expect(drawn).toEqual([
      "last-call,sticky-floor | stay-on  40 | bounty-segment 12 10",
      "power-cut,last-call | long-night  40 | stay-on  13",
      "power-cut,sticky-floor | bounty-segment 2 40 | stay-on  13",
      "power-cut,last-call | stay-on  40 | bounty-segment 19 10",
    ]);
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
      "a leg's opponents": change({ legs: LATER.ladder.legs }),
      "a roll": change({ cards: { ...cards, rolls: LATER.ladder.cards?.rolls ?? {} } }),
      "a hazard's numbers": dealKey(LADDER, withNumbers({ "last-call": { factor: 0.7 } })),
      "a twist's numbers": dealKey(LADDER, withNumbers({ "stay-on": { points: 120 } })),
    };
    for (const [what, key] of Object.entries(others)) expect(key, what).not.toBe(today);
    expect(new Set(Object.values(others)).size).toBe(Object.keys(others).length);
    // Names, strengths and upgrades aren't dealt: they may change under a leg in play.
    const renamed = LADDER.legs.map((l) => ({
      ...l,
      opponent: { ...l.opponent, name: "Someone", profile: { average: 33, checkoutRate: 0.1 } },
    }));
    expect(change({ legs: renamed })).toBe(today);
    expect(change({ venues: LADDER.venues.map((v) => ({ ...v, name: "Elsewhere" })) })).toBe(today);
    expect(dealKey(LADDER, withNumbers({ "chalked-fingers": { factor: 0.5 } }))).toBe(today);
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
    expect(Object.keys(session.save().leg?.numbers ?? {})).toEqual(["quiet-night"]);
    expect(() => decodeRunSave(encodeRunSave(session.save()), LADDER)).not.toThrow();
  });
});

describe("a run won before the ladder grew", () => {
  const LAST = LADDER.legs.length - 1;
  const top = LADDER.legs[LAST];
  if (top === undefined) throw new Error("the ladder has no legs");
  /** The ladder with a tenth and an eleventh leg, at a venue of their own. */
  const LONGER: Ladder = {
    ...LADDER,
    venues: [...LADDER.venues, { id: "town-hall", name: "The Town Hall" }],
    legs: [...LADDER.legs, { ...top, venue: "town-hall" }, { ...top, venue: "town-hall" }],
  };
  const wonAt = (leg: number): RunState => {
    const { run } = startRunSession("won", { ladder: LADDER });
    const dealt = dealLeg(LADDER, GAME_CONTENT, "won", leg);
    return {
      ...run,
      leg,
      status: "won",
      results: Array.from({ length: leg + 1 }, () => won),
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
    expect(runStats(read.run, LONGER)).toMatchObject({ legs: 9, legsWon: 9, venues: 3 });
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
    const lost = { ...won, won: false, checkout: null };
    const run = wonAt(LAST);
    expect(() => read({ ...run, results: [...run.results.slice(0, -1), lost] })).toThrow(/won/);
    expect(() => read({ ...run, results: run.results.slice(1) })).toThrow(/results/);
    // Today's tables have nine legs, so a run they dealt isn't won after eight.
    expect(() => read(wonAt(LAST - 1), LADDER)).toThrow(/a won run ends on the last leg/);
  });

  it("goes on up the longer ladder when it was still in play", () => {
    const run: RunState = { ...wonAt(LAST), status: "playing", results: Array(LAST).fill(won) };
    const read = decodeRunSave(encodeRunSave({ run, leg: null }), LONGER);
    expect(runStats(read.run, LONGER)).toMatchObject({ status: "playing", legs: 11, venues: 4 });
  });
});

describe("a leg saved before the tables changed", () => {
  it.each(TWISTS)("goes on dart for dart from a save, today and after any change: %s", (twist) => {
    const straight = playing(twist, 900);
    const text = encodeRunSave(straight.save());
    const key = dealKey(LADDER, GAME_CONTENT);
    const saved = JSON.parse(text).data;
    expect(saved.run.deal).toBe(key);
    const next = landings(straight);
    expect(next.length).toBeGreaterThan(5);

    const today = resumeRunSession(decodeRunSave(text, LADDER), { ladder: LADDER });
    expect(encodeRunSave(today.save())).toBe(text);
    expect(landings(today)).toEqual(next);

    // The pools, caps, rewards, opponents' legs and numbers are all others now.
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
      expect(session.run).toMatchObject(dealLeg(LATER.ladder, LATER.content, seed, 4));
    } else {
      expect(session.run.status).toBe("lost");
    }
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

    /** Takes the leg's cards away, and its twist with them. */
    function without(d: Data): void {
      drop(d, "stay-on");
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
    expect(() => read({ choice: null })).toThrow(/leg 4 offers a choice, but the run has none/);
    expect(() => read({ hazards: [], choice: null, deal: null })).not.toThrow();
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
