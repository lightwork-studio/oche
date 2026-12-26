import { describe, expect, it } from "vitest";
import { createRng } from "../rng";
import { autoplay } from "../run/autoplay";
import { drawChoice, type OpponentCard } from "../run/choice";
import { type RunState, startRun } from "../run/run";
import { decodeRunSave, encodeRunSave } from "../run/save";
import { resumeRunSession } from "../run/session";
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
/** Somebody for every one of them, and somebody without any. */
const PEOPLE = [...QUIRKS, undefined].map((quirk) => {
  const who = [...CAST.values()].find((c) => c.quirk === quirk);
  if (who === undefined) throw new Error(`nobody has ${quirk}`);
  return { opponent: who.id, quirk: quirk ?? null };
});
const WON = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null };
/** The first legs of the last three venues, which have cards, and their bosses' legs. */
const WITH_CARDS = [3, 6, 9] as const;
const BOSSES = [2, 5, 8] as const;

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
      if (!fits([...hazards, twist, ...(quirk === null ? [] : [quirk])])) continue;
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
      for (const id of [...hazards, twist, quirk ?? ""]) seen.add(id);
      played++;
    }
    expect(played).toBe(200);
    for (const id of [...TWISTS, ...QUIRKS]) expect(seen, id).toContain(id);
    const dealt = WITH_CARDS.flatMap((leg) => venueOf(LADDER, leg).hazards?.pool ?? []);
    for (const id of dealt) expect(seen, id).toContain(id);
  });

  it("is played to its end against a boss, on any of the venue's hazards", () => {
    for (const leg of BOSSES) {
      const { opponent, strength, purse = 0 } = LADDER.legs[leg] ?? {};
      if (opponent === undefined || strength === undefined) throw new Error(`no boss on ${leg}`);
      const quirk = characterOf(opponent).quirk ?? null;
      for (const hazard of venueOf(LADDER, leg).hazards?.pool ?? []) {
        const foe = { opponent, ...strength, quirk, gold: purse };
        const what = `${opponent} + ${hazard}`;
        playOut(runAt(leg, `boss-${hazard}`, { hazards: [hazard], foe }), what);
      }
    }
  });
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
        expect(fits(hazards), hazards.join(" + ")).toBe(true);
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
    const shy = (LADDER.cards?.safer.twists ?? []).map((id): [string, string] => [id, "jukebox"]);
    expect(() => assertLadder(apart(...shy))).toThrow(/two twists/);
  });
});
