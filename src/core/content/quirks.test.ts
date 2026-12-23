import { describe, expect, it } from "vitest";
import { checkoutSolver } from "../ai/checkout";
import { createBoardGeometry, STANDARD_ORDER } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import type { DartInfo, Effect } from "../effects/effect";
import { createPipeline, type EffectPipeline, type EffectStates } from "../effects/pipeline";
import { currentLeg, type MatchState, reduce, startMatch } from "../match/match";
import { BULL_AIM, calmConditions, MIN_VISIT_TIME_MS, NO_AIM } from "../play/conditions";
import { DEFAULT_PLAY_TIMING } from "../play/play";
import { createRng } from "../rng";
import { autoplay } from "../run/autoplay";
import { dealLeg } from "../run/deal";
import { type RunState, startRun } from "../run/run";
import { decodeRunSave, encodeRunSave } from "../run/save";
import { resumeRunSession } from "../run/session";
import { ownedEffects } from "../run/shop";
import { GAME_CONTENT } from "./game";
import { PLACEHOLDER_LADDER } from "./ladder";
import { crowded, QUIRK_CONTENT, quirkDetail, quirkStatus, shutNumbers } from "./quirks";
import { maxLevel } from "./schema";
import { SHOP } from "./shop";
import { UPGRADE_CONTENT } from "./upgrades";

/** The time for a visit, before anything changes it. */
const VISIT_TIME_MS = DEFAULT_PLAY_TIMING.visitTimeMs;
const BEDS = checkoutSolver(createBoardGeometry()).targets;
const HITS = BEDS.map((t) => t.hit);
const bed = (label: string): Hit => {
  if (label === "miss") return { ring: "miss", segment: null, score: 0 };
  const found = BEDS.find((t) => t.label === label);
  if (found === undefined) throw new Error(`no bed ${label}`);
  return found.hit;
};
const dart = (player: 0 | 1, remaining = 501, index = 0): DartInfo => ({
  player,
  own: player === 0,
  leg: 0,
  index,
  dartsAllowed: 3,
  remaining,
});

/** A leg under way: the player throws first, and `pipeline` counts the darts as in the game. */
interface Leg {
  readonly pipeline: EffectPipeline;
  readonly states: EffectStates;
  readonly match: MatchState;
}

/** A leg with the quirk `id`, after `visits` in turn, each of three beds by their labels. */
function legAfter(id: string, ...visits: string[]): Leg {
  return play({ ...start([GAME_CONTENT.createEffect(id)]) }, ...visits);
}

function start(effects: readonly Effect[], startScore = 100_001): Leg {
  const pipeline = createPipeline(effects);
  const { state } = startMatch({ players: 2, startScore });
  return { pipeline, states: pipeline.initialStates(), match: state };
}

function play({ pipeline, states, match }: Leg, ...visits: string[]): Leg {
  const labels = visits.flatMap((v) => v.split(" "));
  for (const label of labels) {
    const { current, scores } = currentLeg(match);
    if (current === null) throw new Error("the leg is over");
    const player = current.player === 0 ? 0 : 1;
    const info = dart(player, scores[player], current.darts.length);
    const { sources, ...scored } = pipeline.score(bed(label), states, info);
    const step = reduce(match, { type: "throw", hit: scored.hit, rules: scored });
    const env = { rng: createRng("quirks"), owner: 0 };
    states = pipeline.afterDart(step.events, states, info, env, sources);
    match = step.state;
  }
  return { pipeline, states, match };
}

const conditionsOf = ({ pipeline, states }: Leg, visitTimeMs = VISIT_TIME_MS) =>
  pipeline.conditions(calmConditions(visitTimeMs), states);
const scoreOf = ({ pipeline, states }: Leg, player: 0 | 1, label: string) =>
  pipeline.score(bed(label), states, dart(player)).hit.score;
const shutOf = (id: string, { states }: Leg, yours = true) =>
  shutNumbers(GAME_CONTENT.get(id), states[id] ?? null, yours);
const statusOf = (id: string, { states }: Leg) =>
  quirkStatus(GAME_CONTENT.get(id), states[id] ?? null, states[id] ?? null);

describe("the copycat", () => {
  it("throws at whatever number the player's last dart hit", () => {
    const aim = (...visits: string[]) => conditionsOf(legAfter("copycat", ...visits)).rivalAim;
    expect(aim()).toBe(NO_AIM);
    expect(aim("T20")).toBe(20);
    expect(aim("T20 T20 S5")).toBe(5);
    expect(aim("T20 T20 Bull")).toBe(BULL_AIM);
    expect(aim("T20 T20 25")).toBe(BULL_AIM);
    // A dart that misses leaves them to choose for themselves.
    expect(aim("T20 T20 miss")).toBe(NO_AIM);
    // Their own darts change nothing.
    expect(aim("T20 T20 S5", "T19 T19")).toBe(5);
    expect(aim("T20 T20 S5", "T19 T19 T19")).toBe(5);
    expect(statusOf("copycat", legAfter("copycat", "T20 T20 S5"))).toEqual(["Going for the 5"]);
    expect(statusOf("copycat", legAfter("copycat", "Bull"))).toEqual(["Going for the bull"]);
    expect(statusOf("copycat", legAfter("copycat"))).toEqual([]);
  });
});

describe("the unlucky number", () => {
  it("throws them wide for one visit, after a dart in any ring of the 13", () => {
    const wide = (...visits: string[]) =>
      conditionsOf(legAfter("unlucky-number", ...visits)).rivalScatter;
    expect(wide("T20 T20 T20")).toBe(1);
    for (const hit of ["S13", "D13", "T13"]) expect(wide(`T20 ${hit} T20`)).toBe(1.8);
    // Through their visit, and not a dart longer.
    expect(wide("S13 T20 T20", "T20 T20")).toBe(1.8);
    expect(wide("S13 T20 T20", "T20 T20 T20")).toBe(1);
    // Their own 13 doesn't bother them.
    expect(wide("T20 T20 T20", "S13 S13")).toBe(1);
  });
});

describe("the one who shuts up shop", () => {
  it("shuts a number the player hits twice in a visit for the player's next, and opens it after", () => {
    const twice = legAfter("shuts-number", "T20 S20 T19");
    expect(scoreOf(twice, 0, "T20")).toBe(0);
    expect(scoreOf(twice, 0, "S20")).toBe(0);
    expect(scoreOf(twice, 0, "T19")).toBe(57);
    // Never for the rival.
    expect(scoreOf(twice, 1, "T20")).toBe(60);
    expect(shutOf("shuts-number", twice)).toEqual([20]);
    expect(shutOf("shuts-number", twice, false)).toEqual([]);
    expect(statusOf("shuts-number", twice)).toEqual(["The 20 is shut"]);
    const next = play(twice, "T20 T20 T20", "T19 T18 T17");
    expect(scoreOf(next, 0, "T20")).toBe(60);
    // Once each, or into the bull, shuts nothing.
    expect(shutOf("shuts-number", legAfter("shuts-number", "T20 T19 T18"))).toEqual([]);
    expect(shutOf("shuts-number", legAfter("shuts-number", "Bull Bull Bull"))).toEqual([]);
  });

  it("counts a dart in the shut number as a miss: no points, no pay, and no finish", () => {
    const { pipeline, states } = legAfter("shuts-number", "S20 S20 S1");
    const scored = pipeline.score(bed("D20"), states, dart(0, 40));
    expect(scored).toMatchObject({ hit: { ring: "miss", segment: null, score: 0 } });
    expect(scored.canFinish).toBe(false);
  });

  it("finds the number hit twice, and of two the one hit last", () => {
    const hits = (labels: string) => labels.split(" ").map((l) => ({ hit: bed(l) }));
    expect(crowded(hits("S20 T20 S5"))).toBe(20);
    expect(crowded(hits("S20 T5 S5"))).toBe(5);
    expect(crowded(hits("S20 S1 S5"))).toBe(0);
    expect(crowded(hits("S20 S20 S5 S5"))).toBe(5);
    expect(crowded(hits("S20 S20 S5"), 3)).toBe(0);
  });
});

describe("the same old double", () => {
  it("finishes on the 16 alone while there is enough left, and not after the player hits it", () => {
    const finishes = (leg: Leg, player: 0 | 1, remaining: number): string[] =>
      BEDS.filter(
        ({ hit }) =>
          (hit.ring === "double" || hit.ring === "bull") &&
          hit.score === remaining &&
          leg.pipeline.score(hit, leg.states, dart(player, remaining)).canFinish,
      ).map((t) => t.label);
    const calm = legAfter("same-old-double");
    expect(finishes(calm, 1, 32)).toEqual(["D16"]);
    for (const left of [40, 36, 34, 50]) expect(finishes(calm, 1, left), `${left}`).toEqual([]);
    // With less than that left, any double will do, so they are never stuck.
    for (let n = 1; n < 16; n++) expect(finishes(calm, 1, 2 * n)).toEqual([`D${n}`]);
    // The player finishes on whatever they like, before and after.
    const hit = legAfter("same-old-double", "T20 S16 T20");
    for (const leg of [calm, hit]) {
      expect(finishes(leg, 0, 40)).toEqual(["D20"]);
      expect(finishes(leg, 0, 32)).toEqual(["D16"]);
    }
    for (let left = 2; left <= 50; left++) expect(finishes(hit, 1, left)).toEqual([]);
    expect(statusOf("same-old-double", hit)).toEqual(["No finish next visit"]);
    // For their next visit only.
    expect(finishes(play(hit, "T20 T20 T20"), 1, 32)).toEqual(["D16"]);
  });
});

describe("the bosses' house rules", () => {
  it("Last Orders: the rival's trebles take the player's time, and the player's win it back", () => {
    const time = (...visits: string[]) =>
      conditionsOf(legAfter("last-orders", ...visits)).visitTimeMs;
    expect(time()).toBe(VISIT_TIME_MS);
    expect(time("S20 S20 S20", "T20 T19 S20")).toBe(VISIT_TIME_MS - 2000);
    expect(time("S20 S20 S20", "T20 T19 S20", "T20 S20 S20")).toBe(VISIT_TIME_MS - 1000);
    // Never more than the visit had, and never more off than the rule allows.
    expect(time("T20 T20 T20")).toBe(VISIT_TIME_MS);
    const trebles = Array.from({ length: 8 }, () => ["S20 S20 S20", "T20 T20 T20"]).flat();
    expect(time(...trebles)).toBe(VISIT_TIME_MS - 7000);
    expect(statusOf("last-orders", legAfter("last-orders", "S1 S1 S1", "T20 S1 S1"))).toEqual([
      "1 second off your clock",
    ]);
  });

  it("Closed for Inspection: a quarter is shut for both, and the next one every round", () => {
    let leg = legAfter("closed-for-inspection");
    const seen: number[][] = [];
    for (let round = 0; round < 8; round++) {
      const shut = shutOf("closed-for-inspection", leg);
      expect(shutOf("closed-for-inspection", leg, false)).toEqual(shut);
      expect(statusOf("closed-for-inspection", leg)).toEqual([`Shut: ${shut.join(", ")}`]);
      seen.push([...shut]);
      for (const player of [0, 1] as const) {
        for (const segment of STANDARD_ORDER) {
          for (const [ring, times] of [
            ["S", 1],
            ["D", 2],
            ["T", 3],
          ] as const) {
            expect(scoreOf(leg, player, `${ring}${segment}`)).toBe(
              shut.includes(segment) ? 0 : times * segment,
            );
          }
        }
        expect([scoreOf(leg, player, "25"), scoreOf(leg, player, "Bull")]).toEqual([25, 50]);
      }
      // It moves on after both have thrown, not after the player alone.
      leg = play(leg, "S1 S1 S1");
      expect(shutOf("closed-for-inspection", leg)).toEqual(shut);
      leg = play(leg, "S1 S1 S1");
    }
    // Five neighbours at a time. Every number is shut one round in four, and the 20 not at first.
    for (let at = 0; at < 5; at++) {
      const four = seen.slice(at, at + 4).flat();
      expect(four.sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    }
    expect(seen.slice(0, 3).flat()).not.toContain(20);
  });

  it("Second Helpings: two of the player's darts in one number make the rival's next visit better", () => {
    const scatter = (...visits: string[]) =>
      conditionsOf(legAfter("second-helpings", ...visits)).rivalScatter;
    expect(scatter("T20 T19 T18")).toBe(1);
    expect(scatter("T20 T20 S5")).toBeLessThan(1);
    expect(scatter("T20 T20 S5", "T20 T20")).toBeLessThan(1);
    expect(scatter("T20 T20 S5", "T20 T20 T20")).toBe(1);
    // Two trips to the bull feed nobody: it is no number.
    expect(scatter("Bull Bull S5")).toBe(1);
    expect(statusOf("second-helpings", legAfter("second-helpings", "T20 T20 S5"))).toEqual([
      "Well fed: throws better next visit",
    ]);
  });

  it("Any Other Business: brings the three back one after another", () => {
    const round = ["T20 T20 S1", "T19 T19 S1"];
    const at = (rounds: number, ...more: string[]) =>
      legAfter(
        "any-other-business",
        ...Array.from({ length: rounds }, () => round).flat(),
        ...more,
      );
    const doing = (rounds: number) => {
      const leg = at(rounds);
      const shut = shutOf("any-other-business", leg);
      const open = STANDARD_ORDER.find((n) => !shut.includes(n));
      return {
        shut: shut.length > 0,
        fed: conditionsOf(at(rounds, `S${open} S${open} miss`)).rivalScatter < 1,
        // The clock moves with the rival's trebles of the round that is on.
        clock: conditionsOf(at(rounds, "S2 S3 S5", "T1 T11 T14")).visitTimeMs < VISIT_TIME_MS,
      };
    };
    expect(doing(0)).toEqual({ shut: false, fed: false, clock: false });
    expect(doing(1)).toEqual({ shut: true, fed: false, clock: false });
    expect(doing(3)).toMatchObject({ shut: true, clock: false });
    expect(doing(4)).toMatchObject({ shut: true, fed: true, clock: false });
    expect(doing(5)).toMatchObject({ shut: true, clock: true });
    expect(quirkDetail(GAME_CONTENT.get("any-other-business"))).toBe(
      "Round 2: a quarter of the board shut. Round 4: two darts in a number feed your rival. Round 6: trebles move your clock",
    );
  });
});

describe("every quirk", () => {
  it("says what it is and what to do in words, with nothing but its own numbers", () => {
    for (const def of QUIRK_CONTENT) {
      expect(def.description, def.id).toMatch(/^[A-Z].*[.]$/);
      // A description names no number: those are the detail's, which follows the data.
      expect(def.description, def.id).not.toMatch(/\d/);
      expect(quirkDetail(def), def.id).not.toBe(def.description);
    }
    expect(quirkDetail(GAME_CONTENT.get("unlucky-number"))).toBe("Put a dart in the 13");
    expect(quirkDetail(GAME_CONTENT.get("last-orders"))).toBe(
      "1 second a treble, 7 seconds at most",
    );
  });

  it("starts each leg from nothing", () => {
    for (const { id } of QUIRK_CONTENT) {
      const effect = GAME_CONTENT.createEffect(id);
      const { states } = legAfter(id, "T20 T20 S16", "T20 T20 T20", "S13 S13 S16");
      expect(states[id], id).not.toEqual(effect.initialState);
      const env = { state: states[id] ?? null, rng: createRng("end"), owner: 0 };
      expect(effect.onLegEnd?.({ winner: 0 } as never, env), id).toEqual(effect.initialState);
    }
  });

  it("refuses a saved state its leg's darts couldn't have left", () => {
    const refuse = (id: string, state: unknown, visits: string[], message: RegExp) => {
      const { match } = legAfter(id, ...visits);
      const { visits: done, current } = currentLeg(match);
      const own = done.filter((v) => v.player === 0);
      const leg = { visits: own, darts: current?.player === 0 ? current.darts : [] };
      const check = GAME_CONTENT.createEffect(id).assertState;
      expect(() => check?.(state as never, leg as never), id).toThrow(message);
    };
    refuse("copycat", { last: 5 }, ["T20"], /last must be 20: 5/);
    refuse("copycat", { last: 20, extra: 1 }, ["T20"], /extra isn't a field/);
    refuse("unlucky-number", { on: true }, ["T20 T20 T20"], /needs a dart in the 13/);
    refuse("unlucky-number", { on: 1 }, ["S13"], /true or false/);
    refuse("shuts-number", { shut: 5 }, ["T20 T20 S5"], /shut must be 20: 5/);
    refuse("same-old-double", { on: true }, ["T20"], /needs a dart in the 16/);
    refuse("last-orders", { rounds: 0, taken: 8, fed: false }, [], /taken must be/);
    refuse("last-orders", { rounds: -1, taken: 0, fed: false }, [], /rounds must be/);
    refuse("second-helpings", { rounds: 0, taken: 0, fed: true }, ["T20 S1 S5"], /two|2 darts/);
    refuse("second-helpings", { rounds: 0, taken: 0 }, [], /has no fed/);
    refuse("last-orders", null, [], /must be an object/);
  });
});

/** Sets of upgrades as full as a dart case gets, each at its top level, and none at all. */
function builds(count: number): Effect[][] {
  const rng = createRng("quirk-builds");
  const sets = Array.from({ length: count }, () => {
    const pool = UPGRADE_CONTENT.map((d) => d.id);
    const ids = Array.from(
      { length: SHOP.slots },
      () => pool.splice(rng.int(0, pool.length - 1), 1)[0] ?? "",
    );
    const levels = Object.fromEntries(
      ids.map((id) => [id, maxLevel(GAME_CONTENT.get(id))] as const).filter(([, l]) => l > 1),
    );
    return [...ownedEffects({ upgrades: ids, levels }, GAME_CONTENT)];
  });
  return [[], ...sets];
}

/** The scores up to 170 that `player` can't finish from, with the states as they are. */
function deadEnds(pipeline: EffectPipeline, states: EffectStates, player: 0 | 1): number[] {
  const open = new Set<number>();
  const dead: number[] = [];
  for (let left = 2; left <= 170; left++) {
    const ok = HITS.some((hit) => {
      const scored = pipeline.score(hit, states, dart(player, left));
      const next = left - scored.hit.score;
      return scored.hit.score > 0 && (next === 0 ? scored.canFinish : open.has(next));
    });
    if (ok) open.add(left);
    else dead.push(left);
  }
  return dead;
}

describe("no quirk makes a leg impossible", () => {
  const RULES = QUIRK_CONTENT.filter((d) => d.kind === "rule").map((d) => d.id);

  it("leaves every score the upgrades can finish a way out in this round or the next", () => {
    for (const upgrades of builds(8)) {
      const plain = createPipeline(upgrades);
      const without = deadEnds(plain, plain.initialStates(), 0);
      for (const id of ["closed-for-inspection", "any-other-business"]) {
        const pipeline = createPipeline([...upgrades, GAME_CONTENT.createEffect(id)]);
        const initial = pipeline.initialStates();
        const dead = Array.from({ length: 4 }, (_, i) =>
          deadEnds(pipeline, { ...initial, [id]: { rounds: 4 + i, taken: 0, fed: false } }, 0),
        );
        dead.forEach((scores, i) => {
          // What one round leaves no way out of, the next has one for. A dart in a shut number costs nothing.
          const next = dead[(i + 1) % 4] ?? [];
          expect(
            scores.filter((s) => next.includes(s) && !without.includes(s)),
            `${id}, round ${5 + i}`,
          ).toEqual([]);
        });
      }
    }
  });

  it("leaves the rival a way to finish, under any twist", () => {
    const twists = GAME_CONTENT.ofKind("twist").map((d) => d.id);
    for (const { id } of QUIRK_CONTENT.filter((d) => d.kind === "habit")) {
      for (const twist of twists) {
        const pipeline = createPipeline([twist, id].map((e) => GAME_CONTENT.createEffect(e)));
        expect(deadEnds(pipeline, pipeline.initialStates(), 1), `${id}, ${twist}`).toEqual([]);
      }
    }
  });

  it("leaves the player time to throw, with every upgrade, hazard and twist that touches the clock", () => {
    const hazards = PLACEHOLDER_LADDER.venues.flatMap((v) =>
      (v.hazards?.pool ?? []).map((id) => {
        const cap = v.hazards?.maxLevel ?? 0;
        return { effect: GAME_CONTENT.createEffect(id, id, { cap }), cap };
      }),
    );
    for (const id of RULES) {
      for (const upgrades of builds(8)) {
        for (const { effect, cap } of hazards) {
          const rule = GAME_CONTENT.createEffect(id);
          const pipeline = createPipeline([...upgrades, effect, rule]);
          let deep = effect.initialState;
          for (let i = 0; i < cap * 20; i++) {
            const env = { state: deep as never, rng: createRng("deep"), owner: 0 };
            deep = effect.onVisitEnd?.({ player: 0 } as never, env) ?? deep;
          }
          const states = {
            ...pipeline.initialStates(),
            [effect.id]: deep,
            [id]: { rounds: 30, taken: 7, fed: true },
          };
          const { visitTimeMs, rivalScatter } = conditionsOf({ pipeline, states } as Leg);
          expect(visitTimeMs, `${id}, ${effect.id}`).toBeGreaterThanOrEqual(MIN_VISIT_TIME_MS);
          expect(rivalScatter).toBeGreaterThan(0.5);
        }
      }
    }
  });

  it.each([2, 5, 8, 12])(
    "plays the boss of leg %i to its end, with saves on the way",
    {
      timeout: 60_000,
    },
    (leg) => {
      const won = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null };
      for (const seed of ["boss-a", "boss-b"]) {
        const run: RunState = {
          ...startRun(seed, PLACEHOLDER_LADDER),
          leg,
          results: Array.from({ length: leg }, () => won),
          ...dealLeg(PLACEHOLDER_LADDER, GAME_CONTENT, seed, leg),
        };
        let session = resumeRunSession({ run, leg: null }, { ladder: PLACEHOLDER_LADDER });
        expect(session.quirk?.rule).toBe(true);
        for (let i = 0; i < 400 && !session.between && session.run.status === "playing"; i++) {
          autoplay(session, 150, 1000 / 60);
          if (session.run.leg !== leg) break;
          const text = encodeRunSave(session.save());
          const again = resumeRunSession(decodeRunSave(text, PLACEHOLDER_LADDER), {
            ladder: PLACEHOLDER_LADDER,
          });
          expect(encodeRunSave(again.save())).toBe(text);
          session = again;
        }
        expect(session.run.results.length).toBeGreaterThan(leg);
      }
    },
  );
});
