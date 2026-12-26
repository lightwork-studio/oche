import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import {
  OLD_BUSINESS,
  oldBusinessDetail,
  quirkEffects,
  quirkNumbers,
} from "../content/old-business";
import { createPipeline } from "../effects/pipeline";
import { legWon } from "../meta/fixtures";
import { createRng } from "../rng";
import { autoplayInput } from "./autoplay";
import { dealLeg, metBy, quirkIdsOf } from "./deal";
import { PLAYER, type RunState } from "./run";
import { decodeRunSave, encodeRunSave } from "./save";
import { type RunSession, resumeRunSession, startRunSession } from "./session";

/** Any Other Business: the last boss's rule is made of those of the bosses the run has met. */

const STEP = 1000 / 60;
const LADDER = PLACEHOLDER_LADDER;
const BOSS_LEGS = LADDER.legs.flatMap(({ waiting }, leg) => (waiting ? [{ leg, waiting }] : []));
const LAST = LADDER.legs.length - 1;

/** The three bosses there were at first, and the three who wait in turn with them. */
const FIRST = ["landlady", "harbourmaster", "lodge-keeper"];
const LATER = ["quiz-host", "tide-caller", "avalanche-warden"];

/** Every way to have met one boss a venue. */
const WAYS = BOSS_LEGS.slice(0, -1).reduce<readonly string[][]>(
  (all, { waiting }) => all.flatMap((met) => waiting.map((id) => [...met, id])),
  [[]],
);

/** The first seed whose last leg is Hortense's. */
const SEED = Array.from({ length: 100 }, (_, i) => `old-business-${i}`).find(
  (seed) => dealLeg(LADDER, GAME_CONTENT, seed, LAST).foe?.quirk === OLD_BUSINESS,
);

/** A run at her leg that has won every one before it, those of the bosses against `met`. */
function atLast(met: readonly (string | null)[]): RunState {
  if (SEED === undefined) throw new Error("nobody meets the last boss");
  const results = Array.from({ length: LAST }, (_, leg) => {
    const opponent = met[BOSS_LEGS.findIndex((b) => b.leg === leg)];
    const won = legWon({ leg }, { opponent: opponent ?? "regular" });
    return opponent === null ? { ...won, tally: null } : won;
  });
  return {
    ...startRunSession(SEED, { ladder: LADDER }).run,
    leg: LAST,
    results,
    ...dealLeg(LADDER, GAME_CONTENT, SEED, LAST),
  };
}

const playing = (met: readonly (string | null)[]): RunSession =>
  resumeRunSession({ run: atLast(met), leg: null }, { ladder: LADDER });

const DART = { player: PLAYER, own: true, leg: 0, index: 0, dartsAllowed: 3, remaining: 300 };
const VISIT = {
  ...{ darts: [], dartsAllowed: 3, scoreBefore: 300, scoreAfter: 300, scored: 0 },
  ...{ bust: null, checkout: false },
};

/** The same session, from its save file. */
const reloaded = (session: RunSession): RunSession =>
  resumeRunSession(decodeRunSave(encodeRunSave(session.save()), LADDER), { ladder: LADDER });

describe("the rules the last boss brings back", () => {
  it("are those of the three bosses the run met, one starting in each of the first three rounds", () => {
    expect(WAYS).toHaveLength(8);
    const starts: Record<string, (n: Readonly<Record<string, Record<string, number>>>) => unknown> =
      {
        landlady: (n) => n[OLD_BUSINESS]?.clockFrom,
        harbourmaster: (n) => n[OLD_BUSINESS]?.shutFrom,
        "lodge-keeper": (n) => n[OLD_BUSINESS]?.feedFrom,
        "quiz-host": (n) => n["quiz-night"]?.from,
        "tide-caller": (n) => (n["tide-table"] ? 1 : undefined),
        "avalanche-warden": (n) => n["snowed-under"]?.from,
      };
    const rounds: Record<string, number> = {
      ...{ harbourmaster: 1, "lodge-keeper": 2, landlady: 3 },
      ...{ "tide-caller": 1, "avalanche-warden": 2, "quiz-host": 3 },
    };
    for (const met of WAYS) {
      const numbers = quirkNumbers(OLD_BUSINESS, met, GAME_CONTENT);
      for (const [boss, start] of Object.entries(starts)) {
        const wanted = met.includes(boss) ? rounds[boss] : undefined;
        expect(start(numbers) || undefined, `${boss} of ${met}`).toBe(wanted);
      }
      const own = quirkEffects(OLD_BUSINESS, met);
      expect(Object.keys(numbers)).toEqual(own);
      expect(own).toHaveLength(1 + met.filter((id) => LATER.includes(id)).length);
      for (const id of own) GAME_CONTENT.createEffect(id, id, numbers[id]);
    }
  });

  it("come back with numbers of their own where three rules at once need others", () => {
    const own = (id: string) => GAME_CONTENT.get(id).effect.numbers;
    expect(quirkNumbers(OLD_BUSINESS, LATER, GAME_CONTENT)).toEqual({
      [OLD_BUSINESS]: { ...own(OLD_BUSINESS), clockFrom: 0, shutFrom: 0, feedFrom: 0 },
      "tide-table": { wide: 1.2, narrow: 0.35, rival: 0.93 },
      "snowed-under": { buries: 3, digs: 3, rival: 1, from: 2 },
      "quiz-night": { stumped: 1.2, sure: 0.8, from: 3 },
    });
  });

  it("are the three there were at first for those bosses, and for a run that doesn't say whom it met", () => {
    const hers = { [OLD_BUSINESS]: GAME_CONTENT.get(OLD_BUSINESS).effect.numbers };
    for (const met of [FIRST, [], ["quiz-host"], ["tide-caller", "avalanche-warden"]]) {
      expect(quirkNumbers(OLD_BUSINESS, met, GAME_CONTENT), met.join()).toEqual(hers);
      expect(quirkEffects(OLD_BUSINESS, met)).toEqual([OLD_BUSINESS]);
    }
    const partly = atLast(["quiz-host", null, "avalanche-warden"]);
    expect(metBy(partly)).toContain("quiz-host");
    expect(quirkIdsOf(partly)).toEqual([OLD_BUSINESS]);
    expect(playing(["quiz-host", null, "avalanche-warden"]).quirk?.detail).not.toMatch(/question/);
  });

  it("are not those of somebody an old run met as a regular, on a card, before they were a boss", () => {
    const run = atLast(FIRST);
    const results = run.results.map((r) =>
      r.leg !== 3 || r.tally === null
        ? r
        : { ...r, tally: { ...r.tally, opponent: "tide-caller", risk: "safer" as const } },
    );
    const old = { ...run, results };
    expect(quirkIdsOf(old)).toEqual([OLD_BUSINESS]);
    const session = resumeRunSession({ run: old, leg: null }, { ladder: LADDER });
    expect(Object.keys(session.save().leg?.numbers ?? {})).not.toContain("tide-table");
    expect(session.quirk?.detail).toMatch(/^First a quarter of the board shuts/);
  });

  it("are read out on the card in the order they come", () => {
    const rule = GAME_CONTENT.get(OLD_BUSINESS);
    expect(oldBusinessDetail(rule, FIRST)).toBe(
      "First a quarter of the board shuts, then two darts in a number feed your rival, then trebles move your clock",
    );
    expect(oldBusinessDetail(rule, LATER)).toBe(
      "First the tide widens one ring and thins the other, then three hits bury a number, then the board asks for a number",
    );
    expect(oldBusinessDetail(rule, [])).toBeNull();
    expect(oldBusinessDetail(GAME_CONTENT.get("quiz-night"), LATER)).toBeNull();
    expect(playing(LATER).quirk?.detail).toBe(oldBusinessDetail(rule, LATER));
  });

  it("leave everybody else's rule alone", () => {
    expect(quirkEffects(null, LATER)).toEqual([]);
    expect(quirkEffects("tide-table", LATER)).toEqual(["tide-table"]);
    expect(quirkNumbers("tide-table", LATER, GAME_CONTENT)).toEqual({
      "tide-table": GAME_CONTENT.get("tide-table").effect.numbers,
    });
  });

  it("start one after another: the tide at once, the snow a round later, the question after that", () => {
    const session = playing(LATER);
    const seen: (readonly [rounds: number, asks: boolean, counts: boolean])[] = [];
    for (let i = 0; i < 60_000 && !session.between && seen.length < 12; i++) {
      session.step(autoplayInput(session), STEP);
      const { state } = session;
      if (state.phase !== "aiming" || state.turn !== PLAYER || state.darts.length !== 1) continue;
      const { rounds } = state.effects["tide-table"] as { rounds: number };
      if (seen.some(([r]) => r === rounds)) continue;
      const snow = state.effects["snowed-under"] as { waits: number };
      seen.push([
        rounds,
        (state.effects["quiz-night"] as { waits: number }).waits === 0,
        snow.waits === 0,
      ]);
      expect(session.quirkNow.some((line) => /question|Right/.test(line))).toBe(rounds >= 2);
    }
    expect(seen.slice(0, 4)).toEqual([
      [0, false, false],
      [1, false, true],
      [2, true, true],
      [3, true, true],
    ]);
  });

  it("ask for no number that is shut or buried", () => {
    // With only the question drawn from the leg's stream, by the seed of the run.
    let dead = 0;
    for (const shuts of ["harbourmaster", "tide-caller"]) {
      const met = ["quiz-host", shuts, "avalanche-warden"];
      const ids = quirkEffects(OLD_BUSINESS, met);
      const numbers = quirkNumbers(OLD_BUSINESS, met, GAME_CONTENT);
      const pipeline = createPipeline(
        ids.map((id) => GAME_CONTENT.createEffect(id, id, numbers[id])),
      );
      for (let n = 0; n < 200; n++) {
        const env = { rng: createRng(`asked-${n}`), owner: PLAYER };
        const visit = { ...VISIT, player: 1 - PLAYER };
        const event = { type: "visitEnded", leg: 0, visit } as const;
        // Two rounds are over, and three numbers lie under the snow, the first question's too.
        const buried = [20, 1 + (n % 19), 1 + ((n + 7) % 19)];
        const states = {
          ...pipeline.initialStates(),
          [OLD_BUSINESS]: { rounds: 1, taken: 0, fed: false },
          "snowed-under": {
            hits: [],
            buried: buried.map((number) => ({ number, dug: [] })),
            waits: 0,
          },
          "quiz-night": { asks: 20, answer: "open", waits: 1 },
        };
        const after = pipeline.afterDart([event], states, DART, env);
        const { asks, waits } = after["quiz-night"] as { asks: number; waits: number };
        expect(waits).toBe(0);
        const plain = { ring: "single", segment: asks, score: asks } as const;
        expect(pipeline.score(plain, after, DART).hit.segment, `the ${asks}`).toBe(asks);
        const own = createRng(`asked-${n}`).int(0, 18);
        const all = Array.from({ length: 19 }, (_, i) => i + 1);
        const without = pipeline.score({ ...plain, segment: all[own] ?? 0 }, after, DART);
        if (without.hit.segment === null) dead++;
      }
    }
    // As a draw from all of them would have.
    expect(dead).toBeGreaterThan(40);
  });

  it.each(WAYS.map((met) => [met.join(", "), met] as const))(
    "play a leg to its end, saved on the way, after %s",
    (_, met) => {
      const session = playing(met);
      let other = playing(met);
      let darts = 0;
      for (let i = 0; i < 90_000 && !session.between && session.run.status === "playing"; i++) {
        const { events } = session.step(autoplayInput(session), STEP);
        other.step(autoplayInput(other), STEP);
        if (!events.some((e) => e.type === "landed")) continue;
        darts++;
        other = reloaded(other);
        expect(other.save()).toEqual(session.save());
      }
      expect(darts).toBeGreaterThan(15);
      expect(session.run.status).not.toBe("playing");
      expect(other.save()).toEqual(session.save());
    },
    60_000,
  );

  it("refuses a save with a rule of a boss the run never met, or without one it did", () => {
    const save = playing(LATER).save();
    const other = playing(FIRST).save();
    if (save.leg === null || other.leg === null) throw new Error("no leg in play");
    const swapped = { ...save, leg: { ...save.leg, numbers: other.leg.numbers } };
    expect(() => decodeRunSave(encodeRunSave(swapped), LADDER)).toThrow(/numbers/);
    const added = { ...other, leg: { ...other.leg, numbers: save.leg.numbers } };
    expect(() => decodeRunSave(encodeRunSave(added), LADDER)).toThrow(/numbers/);
  });

  it("goes on with a leg against her saved before there were others", () => {
    // Other tables dealt it, and its record says whom the run met: the three there were.
    const session = playing(FIRST);
    for (let i = 0; i < 600; i++) session.step(autoplayInput(session), STEP);
    const save = session.save();
    if (save.leg === null) throw new Error("no leg in play");
    expect(Object.keys(save.leg.numbers)).not.toContain("tide-table");
    const old = { ...save, run: { ...save.run, deal: "00000000" } };
    const resumed = resumeRunSession(decodeRunSave(encodeRunSave(old), LADDER), { ladder: LADDER });
    expect(resumed.save().leg).toEqual(save.leg);
    expect(resumed.quirkNow).toEqual(session.quirkNow);
  });
});
