import { describe, expect, it } from "vitest";
import { legWon } from "../meta/fixtures";
import { createRng } from "../rng";
import { autoplay } from "../run/autoplay";
import { drawChoice, drawFoe, type OpponentCard } from "../run/choice";
import { type RunState, startRun } from "../run/run";
import { decodeRunSave, encodeRunSave } from "../run/save";
import { type RunSession, resumeRunSession } from "../run/session";
import { CAST, characterOf } from "./cast";
import { GAME_CONTENT } from "./game";
import {
  areApart,
  assertLadder,
  assertLadderContent,
  drawHazards,
  type Ladder,
  PLACEHOLDER_LADDER,
  venueOf,
} from "./ladder";
import { OLD_BUSINESS } from "./old-business";

/**
 * What a leg is made of, put together at random: the venue's hazards, a twist and somebody with a habit
 * or a strength, or a boss and their house rule. Every leg is played to its end, picked up from a save on the way, with
 * the pairs left out that the ladder keeps apart.
 */

const LADDER = PLACEHOLDER_LADDER;
const STEP = 1000 / 60;
const TWISTS = GAME_CONTENT.ofKind("twist").map((d) => d.id);
const HAZARDS = GAME_CONTENT.ofKind("hazard").map((d) => d.id);
/** The habits and the strengths. */
const QUIRKS = [...GAME_CONTENT.ofKind("habit"), ...GAME_CONTENT.ofKind("strength")].map(
  (d) => d.id,
);
/** Somebody for every one of them. Everybody a leg draws has one. */
const PEOPLE = QUIRKS.map((quirk) => {
  const who = [...CAST.values()].find((c) => c.quirk === quirk);
  if (who === undefined) throw new Error(`nobody has ${quirk}`);
  return { opponent: who.id, quirk };
});
const WON = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null };
/** The first legs of the last three venues, which have cards. */
const WITH_CARDS = [3, 6, 9] as const;
/** The legs with a boss, and everybody who might wait there with every hazard the leg can have. */
const BOSS_LEGS = LADDER.legs.flatMap(({ waiting }, leg) => (waiting ? [{ leg, waiting }] : []));
const LAST = LADDER.legs.length - 1;
const AGAINST_BOSSES = BOSS_LEGS.flatMap(({ leg, waiting }) =>
  waiting.map((boss) => [boss, leg] as const),
);
/** Every way to have met one boss a venue before the last. */
const WAYS = BOSS_LEGS.slice(0, -1).reduce<readonly string[][]>(
  (all, { waiting }) => all.flatMap((met) => waiting.map((id) => [...met, id])),
  [[]],
);

const fits = (parts: readonly string[]): boolean =>
  !parts.some((a) => parts.some((b) => areApart(LADDER, a, b)));

/** Plays `run`'s leg to its end with the test player, through a save every so often. Returns its darts. */
function playOut(run: RunState, what: string): number {
  let session = resumeRunSession({ run, leg: null }, { ladder: LADDER });
  const { leg } = run;
  for (let i = 0; i < 200 && session.run.results.length === leg; i++) {
    autoplay(session, 600, STEP);
    if (session.run.results.length > leg) break;
    const text = encodeRunSave(session.save());
    session = resumeRunSession(decodeRunSave(text, LADDER), { ladder: LADDER });
    expect(encodeRunSave(session.save()), what).toBe(text);
  }
  const result = session.run.results[leg];
  expect(result, what).toBeDefined();
  return result?.darts ?? 0;
}

function runAt(leg: number, seed: string, change: Partial<RunState>): RunState {
  return {
    ...startRun(seed, LADDER),
    leg,
    results: Array.from({ length: leg }, (_, i) => ({ leg: i, ...WON })),
    deal: null,
    foe: null,
    choice: null,
    ...change,
  };
}

/** Each hazard `leg` can have beside those it always has, that goes with the rule of `boss`. */
function hazardsWith(boss: string, leg: number): readonly (readonly string[])[] {
  const { pool = [] } = venueOf(LADDER, leg).hazards ?? {};
  const always = LADDER.legs[leg]?.hazards ?? [];
  const more = pool.filter((id) => !always.includes(id));
  return more
    .map((id) => pool.filter((other) => other === id || always.includes(other)))
    .filter((hazards) => fits([...hazards, characterOf(boss).quirk ?? ""]));
}

/** Plays the leg of `boss` to its end, in a run that has met the bosses `met`. Returns it as it began. */
function playBoss(
  boss: string,
  leg: number,
  hazards: readonly string[],
  met: readonly string[] = [],
): RunSession {
  const { strength, purse = 0 } = LADDER.legs[leg] ?? {};
  if (strength === undefined) throw new Error(`no leg ${leg}`);
  const foe = { opponent: boss, ...strength, quirk: characterOf(boss).quirk ?? null, gold: purse };
  const plain = runAt(leg, `boss-${hazards.join("-")}`, { hazards, foe });
  const results = plain.results.map((result, i) => {
    const opponent = met[BOSS_LEGS.findIndex((b) => b.leg === i)];
    return opponent === undefined ? result : legWon({ leg: i }, { opponent });
  });
  const run = { ...plain, results };
  playOut(run, [boss, ...met, ...hazards].join(" + "));
  return resumeRunSession({ run, leg: null }, { ladder: LADDER });
}

describe("a leg of anything that goes together", { timeout: 120_000 }, () => {
  it("is played to its end, whatever hazards, twist and habit it has", () => {
    const rng = createRng("mixes");
    const pick = <T>(from: readonly T[]): T => from[rng.int(0, from.length - 1)] as T;
    const seen = new Set<string>();
    let played = 0;
    for (let n = 0; n < 600 && played < 200; n++) {
      const leg = pick(WITH_CARDS);
      const { pool = [] } = venueOf(LADDER, leg).hazards ?? {};
      // Every twist in turn, against anybody, on any two of the venue's hazards.
      const twist = TWISTS[n % TWISTS.length] ?? "";
      const { opponent, quirk } = pick(PEOPLE);
      const two = [pick(pool), pick(pool)];
      const hazards = pool.filter((id) => two.includes(id));
      if (!fits([...hazards, twist, quirk])) continue;
      const card = (who: string, habit: string | null, id: string): OpponentCard => ({
        opponent: who,
        average: 60,
        checkoutRate: 0.26,
        quirk: habit,
        gold: 10,
        twist: {
          id,
          numbers: id.includes("potato") || id.includes("bounty") ? { segment: 16 + (n % 5) } : {},
        },
      });
      const beside = opponent === "deckhand" ? "net-mender" : "deckhand";
      const safer = card(beside, characterOf(beside).quirk ?? null, "quiet-night");
      const other =
        twist === "quiet-night" ? { ...safer, twist: { id: "stay-on", numbers: {} } } : safer;
      const choice = {
        riskier: card(opponent, quirk, twist),
        safer: other,
        picked: "riskier",
      } as const;
      const what = `${n}: ${[leg, opponent, twist, ...hazards].join(" + ")}`;
      const darts = playOut(runAt(leg, `mix-${n}`, { hazards, choice }), what);
      expect(darts, what).toBeLessThan(240);
      for (const id of [...hazards, twist, quirk]) seen.add(id);
      played++;
    }
    expect(played).toBe(200);
    for (const id of [...TWISTS, ...QUIRKS]) expect(seen, id).toContain(id);
    const dealt = WITH_CARDS.flatMap((leg) => venueOf(LADDER, leg).hazards?.pool ?? []);
    for (const id of dealt) expect(seen, id).toContain(id);
  });

  it.each(AGAINST_BOSSES)(
    "is played to its end against %s, on any hazard of leg %i",
    (boss, leg) => {
      for (const hazards of hazardsWith(boss, leg)) playBoss(boss, leg, hazards);
    },
  );

  it.each(WAYS.map((met) => [met.join(", "), met] as const))(
    "is played to its end against the last boss after %s, on any of the final's hazards",
    (_, met) => {
      const boss = LADDER.legs[LAST]?.waiting?.find((id) => characterOf(id).quirk === OLD_BUSINESS);
      if (boss === undefined) throw new Error("nobody brings the rules back");
      for (const hazards of hazardsWith(boss, LAST)) {
        const session = playBoss(boss, LAST, hazards, met);
        expect(session.quirk?.detail).toMatch(/^First /);
      }
    },
  );
});

describe("what the ladder keeps apart", () => {
  it("names pairs the game has, and never deals one, in any leg of many runs", () => {
    const { apart = [] } = LADDER;
    expect(apart.length).toBeGreaterThan(0);
    for (const id of apart.flat()) expect(GAME_CONTENT.has(id), id).toBe(true);
    const dealt = new Set<string>();
    for (let n = 0; n < 150; n++) {
      for (let leg = 0; leg < LADDER.legs.length; leg++) {
        const hazards = drawHazards(LADDER, `apart-${n}`, leg);
        expect(hazards).toHaveLength(venueOf(LADDER, leg).hazards?.perLeg ?? 0);
        const foe = drawFoe(LADDER, `apart-${n}`, leg);
        const all = foe?.quirk ? [...hazards, foe.quirk] : hazards;
        expect(fits(all), all.join(" + ")).toBe(true);
        for (const id of hazards) dealt.add(id);
        const choice = drawChoice(LADDER, `apart-${n}`, leg);
        for (const card of choice === null ? [] : [choice.riskier, choice.safer]) {
          const parts = [...hazards, card.twist.id, ...(card.quirk === null ? [] : [card.quirk])];
          expect(fits(parts), parts.join(" + ")).toBe(true);
          dealt.add(card.twist.id);
        }
      }
    }
    // Nothing is kept out of the game by it.
    for (const id of [...TWISTS, ...HAZARDS]) expect(dealt, id).toContain(id);
  });

  // By what a leg is dealt and not by the list, so that a pair missing from it is noticed. It is the only pair
  // with a rule of the newer bosses, whose legs have no twists.
  it("never brings High Tide to a leg that can have the Tide Table", () => {
    const osric = BOSS_LEGS.find(({ waiting }) => waiting.includes("tide-caller"))?.leg ?? -1;
    let [waits, floods] = [0, 0];
    for (let n = 0; n < 200; n++) {
      const seed = `tides-${n}`;
      for (const leg of [osric, LAST]) {
        const hazards = drawHazards(LADDER, seed, leg);
        expect(hazards, `${seed}, leg ${leg + 1}`).not.toContain("high-tide");
      }
      if (drawFoe(LADDER, seed, osric)?.quirk === "tide-table") waits++;
      if (drawHazards(LADDER, seed, osric - 1).includes("high-tide")) floods++;
    }
    // Both turn up at the venue.
    expect(waits).toBeGreaterThan(0);
    expect(floods).toBeGreaterThan(0);
  });

  it("is refused when it makes no sense or leaves a draw nothing", () => {
    const apart = (...pairs: [string, string][]): Ladder => ({ ...LADDER, apart: pairs });
    expect(() => assertLadder(apart())).not.toThrow();
    expect(() => assertLadder(apart(["one-nail", "one-nail"]))).toThrow(/itself/);
    expect(() => assertLadder(apart(["One Nail", "jukebox"]))).toThrow(/bad ID/);
    expect(() => assertLadderContent(apart(["one-nail", "no-such"]), GAME_CONTENT)).toThrow(
      /no-such/,
    );
    const pool = venueOf(LADDER, 3).hazards?.pool ?? [];
    const alone = pool.slice(1).map((id): [string, string] => [pool[0] ?? "", id]);
    expect(() => assertLadder(apart(...alone))).toThrow(/run out of hazards/);
    // Somebody who waits at a leg keeps hazards from it too.
    const tide = venueOf(LADDER, 5).hazards?.pool ?? [];
    const sunk = tide.slice(1).map((id): [string, string] => ["tide-table", id]);
    expect(() => assertLadder(apart(...sunk))).toThrow(/harbour-bar could run out of hazards/);
    expect(() => assertLadder(apart(["any-other-business", "spotlight"]))).toThrow(/leg 12 always/);
    const shy = (LADDER.cards?.safer.twists ?? []).map((id): [string, string] => [id, "jukebox"]);
    expect(() => assertLadder(apart(...shy))).toThrow(/two twists/);
  });
});
